import type { DocumentModel } from '../core/document/DocumentModel'
import type { XrefPathType } from '../core/document/types'
import { fileHandleAt, type FsDirHandle, type FsFileHandle } from '../core/io/fileSystem'
import { joinPath } from '../core/io/paths'
import { xrefCandidates, xrefFileName, xrefPathFor, xrefPathTypeOf } from '../core/io/xref'
import { applyXrefContent, bindXref, detachXref, unloadXref, xrefBlocks, xrefInsertCount, type XrefContent } from '../core/io/xrefLink'
import { blockNameFromFile } from '../core/commands/impl/io'
import { refreshJointRefs } from '../core/assembly/jointRefs'
import { applyJointSolve } from '../core/assembly/joints'
import type { XrefAttachOptions, XrefDefaults, XrefHooks, XrefOp, XrefPick, XrefRow, XrefStatus } from '../core/commands/types'

/**
 * Piezas vinculadas: dónde está la fuente de cada referencia externa, su estado (cargada, no encontrada,
 * descargada, con cambios), la lectura de las fuentes, la recarga y el aviso de cambios. Sin DOM: el store le pasa el
 * dibujo, la carpeta de trabajo, el lector de archivos y los temporizadores, así se prueba con una carpeta en memoria.
 *
 * Costo: nada mientras el dibujo no tenga referencias vinculadas a la carpeta de trabajo (sin temporizador); con ellas,
 * una consulta de fecha y tamaño por fuente cada `POLL_MS` con la pestaña visible.
 */

/** Cada cuánto se mira si cambiaron las fuentes (sólo con la pestaña visible). */
export const POLL_MS = 5000

/** Un archivo elegido del equipo (un `File` del navegador). */
export interface DeviceFile {
  name: string
  lastModified: number
  size?: number
  text(): Promise<string>
  arrayBuffer?(): Promise<ArrayBuffer>
}

/** De dónde se lee una referencia: un archivo de la carpeta de trabajo o uno elegido del equipo. */
export type XrefSource = { kind: 'handle'; handle: FsFileHandle; folder: string; fileName: string } | { kind: 'file'; file: DeviceFile; fileName: string }

/** Un archivo listo para leer. */
export interface XrefFile {
  name: string
  modified: number
  size?: number
  text(): Promise<string>
  bytes(): Promise<ArrayBuffer>
}

/** Aviso no bloqueante: una fuente cambió, o faltan fuentes al abrir. */
export interface XrefNotice {
  kind: 'changed' | 'missing'
  names: string[]
}

export interface XrefHost {
  doc: DocumentModel
  print(line: string): void
  workspace(): FsDirHandle | null
  /** Carpeta del dibujo abierto dentro de la carpeta de trabajo ('' = la raíz). */
  drawingFolder(): string
  /** Ruta del dibujo abierto en la carpeta de trabajo (para no vincularlo consigo mismo); null si no es de ahí. */
  drawingPath(): string | null
  /** Lee una fuente (DWG, DXF, `.cota` o STEP). */
  read(file: XrefFile): Promise<XrefContent>
  /** Factor de las unidades de una fuente a las del dibujo. */
  unitFactor(units: string | undefined): number
  /** Selector de archivos del equipo. */
  pickDevice(): Promise<DeviceFile | null>
  /** El estado de las referencias cambió: refrescar la interfaz. */
  changed(): void
  notice(n: XrefNotice | null): void
  setInterval(cb: () => void, ms: number): unknown
  clearInterval(id: unknown): void
  /** ¿La pestaña está visible? */
  visible(): boolean
}

interface Runtime {
  source?: XrefSource
  status: XrefStatus
  message?: string
}

const stampOf = (f: { modified: number; size?: number }) => ({ modified: f.modified, ...(f.size !== undefined ? { size: f.size } : {}) })
const sameStamp = (a: { modified: number; size?: number } | undefined, b: { modified: number; size?: number }) =>
  !!a && a.modified === b.modified && (a.size === undefined || b.size === undefined || a.size === b.size)

/** Un archivo listo para leer, de una fuente. */
async function fileOf(src: XrefSource): Promise<XrefFile> {
  if (src.kind === 'file') {
    const f = src.file
    return { name: src.fileName, modified: f.lastModified, size: f.size, text: () => f.text(), bytes: async () => (f.arrayBuffer ? f.arrayBuffer() : (new TextEncoder().encode(await f.text()).buffer as ArrayBuffer)) }
  }
  const f = (await src.handle.getFile()) as Awaited<ReturnType<FsFileHandle['getFile']>> & { size?: number }
  return {
    name: src.fileName,
    modified: f.lastModified,
    size: f.size,
    text: () => f.text(),
    bytes: async () => (f.arrayBuffer ? f.arrayBuffer() : (new TextEncoder().encode(await f.text()).buffer as ArrayBuffer)),
  }
}

const sourceKey = (s: XrefSource | undefined): string | null => (s?.kind === 'handle' ? joinPath(s.folder, s.fileName).toLowerCase() : null)
const errorText = (err: unknown) => (err instanceof Error && err.message ? err.message : 'invalid file?')

export function createXrefController(host: XrefHost) {
  const { doc } = host
  const runtime = new Map<string, Runtime>()
  let timer: unknown = null

  const info = (name: string): Runtime => {
    let r = runtime.get(name)
    if (!r) runtime.set(name, (r = { status: 'missing' }))
    return r
  }
  const statusOf = (name: string): XrefStatus => {
    const def = doc.getBlock(name)
    if (def?.xref?.unloaded) return 'unloaded'
    return runtime.get(name)?.status ?? 'missing'
  }

  /** Referencias que se vigilan: cargadas desde la carpeta de trabajo. */
  const watched = (): string[] => xrefBlocks(doc).flatMap((b) => (!b.xref!.unloaded && runtime.get(b.name)?.source?.kind === 'handle' && runtime.get(b.name)?.status === 'loaded' ? [b.name] : []))
  /** Arranca o para el temporizador según haya algo que vigilar (un dibujo sin referencias no tiene ninguno). */
  const ensureWatch = () => {
    const any = watched().length > 0
    if (any && timer === null)
      timer = host.setInterval(() => {
        if (host.visible()) void poll()
      }, POLL_MS)
    else if (!any && timer !== null) {
      host.clearInterval(timer)
      timer = null
    }
  }

  /** Mira si cambió alguna fuente vigilada (fecha o tamaño). Devuelve cuántas pasaron a «Needs reloading». */
  let polling = false
  const poll = async (): Promise<number> => {
    if (polling) return 0
    polling = true
    const changed: string[] = []
    try {
      for (const name of watched()) {
        const r = runtime.get(name)!
        const def = doc.getBlock(name)
        if (r.source?.kind !== 'handle' || !def?.xref) continue
        try {
          const f = (await r.source.handle.getFile()) as { lastModified: number; size?: number }
          if (!sameStamp(def.xref.stamp, { modified: f.lastModified, size: f.size })) {
            r.status = 'changed'
            changed.push(name)
          }
        } catch {
          r.status = 'missing'
          r.message = 'the file is no longer in the working folder'
          changed.push(name)
        }
      }
    } finally {
      polling = false
    }
    if (changed.length) {
      const names = changed.filter((n) => runtime.get(n)?.status === 'changed')
      if (names.length) {
        host.print(`An external reference has changed: ${names.join(', ')}. Reload it with XREF (or the notice).`)
        host.notice({ kind: 'changed', names })
      }
      ensureWatch()
      host.changed()
    }
    return changed.length
  }

  /** Busca la fuente de una referencia por su ruta guardada, desde la carpeta del dibujo (`folder`). */
  const locateSource = async (path: string, folder = host.drawingFolder()): Promise<XrefSource | null> => {
    const dir = host.workspace()
    if (!dir) return null
    for (const c of xrefCandidates(path, folder)) {
      const h = await fileHandleAt(dir, c.folder, c.file).catch(() => null)
      if (h) return { kind: 'handle', handle: h, folder: c.folder, fileName: c.file }
    }
    return null
  }

  const pickOf = (src: XrefSource): XrefPick => ({ fileName: src.fileName, folder: src.kind === 'handle' ? src.folder : null, source: src })

  /** Ruta guardada para una fuente: relativa, completa o sólo el nombre (uno del equipo sólo puede ser el nombre). */
  const pathFor = (src: XrefSource, type: XrefPathType): { path: string; pathType: XrefPathType } =>
    src.kind === 'handle' ? { path: xrefPathFor(type, host.drawingFolder(), src.folder, src.fileName), pathType: type } : { path: src.fileName, pathType: 'none' }

  /** Lee una fuente; el motivo si no se pudo. */
  const readSource = async (src: XrefSource): Promise<{ content: XrefContent; stamp: { modified: number; size?: number } } | string> => {
    try {
      const f = await fileOf(src)
      return { content: await host.read(f), stamp: stampOf(f) }
    } catch (err) {
      return `"${src.fileName}" could not be read (${errorText(err)})`
    }
  }

  /** Recarga lo leído: contenido, fecha y, si alguna unión toca sus piezas, las caras de las uniones (`JOINT ▸ Update`). */
  const applyRead = (loaded: Array<{ name: string; content: XrefContent; stamp: { modified: number; size?: number }; src: XrefSource; path?: { path: string; pathType: XrefPathType } }>): string[] => {
    const lines: string[] = []
    const ids = new Set<string>()
    for (const { name, content, stamp, src, path } of loaded) {
      const def = doc.getBlock(name)
      if (!def?.xref) continue
      const { unloaded: _u, ...link } = def.xref
      void _u
      doc.setBlock({ ...def, xref: { ...link, ...(path ?? {}), file: src.fileName, stamp } })
      const n = applyXrefContent(doc, name, content)
      Object.assign(info(name), { source: src, status: 'loaded', message: undefined })
      lines.push(`${name}: reloaded from "${src.kind === 'handle' ? joinPath(src.folder, src.fileName) : src.fileName}" (${n} object(s)).`)
      for (const e of doc.modelEntities) if (e.type === 'INSERT' && e.props.name === name) ids.add(e.id)
    }
    if (ids.size && doc.joints.some((j) => ids.has(j.a.id) || ids.has(j.b.id))) {
      const { joints, lost } = refreshJointRefs(doc)
      const { moved } = applyJointSolve(doc)
      lines.push(`${joints.length} joint(s) updated${lost ? ` (${lost} reference(s) no longer found on the part: their saved position is used)` : ''}; ${moved} component(s) moved.`)
    }
    return lines
  }

  /**
   * Reload, Unload, Detach, Bind e Insert. `before` corre justo antes de cambiar el dibujo (el administrador guarda ahí
   * su paso de deshacer, después de leer las fuentes).
   */
  const run = async (op: XrefOp, names: string[], before?: () => void): Promise<string[]> => {
    const defs = names.map((n) => doc.getBlock(n)).filter((b) => !!b?.xref)
    if (!defs.length) return ['No external reference found.']
    const lines: string[] = []
    if (op === 'reload') {
      const loaded: Parameters<typeof applyRead>[0] = []
      for (const def of defs) {
        const r = info(def!.name)
        const src = r.source ?? (await locateSource(def!.xref!.path))
        if (!src) {
          Object.assign(r, { status: 'missing', message: undefined })
          lines.push(`${def!.name}: "${def!.xref!.path}" not found${def!.entities.length ? ' (the copy saved in the drawing stays)' : ''}.`)
          continue
        }
        const read = await readSource(src)
        if (typeof read === 'string') {
          Object.assign(r, { status: 'error', message: read })
          lines.push(`${def!.name}: ${read}.`)
          continue
        }
        loaded.push({ name: def!.name, ...read, src })
      }
      if (loaded.length) {
        before?.()
        lines.unshift(...applyRead(loaded))
        host.notice(null)
      }
    } else {
      before?.()
      for (const def of defs) {
        const name = def!.name
        if (op === 'unload') {
          lines.push(unloadXref(doc, name) ? `${name}: unloaded (Reload brings it back).` : `${name}: already unloaded.`)
        } else if (op === 'detach') {
          const n = detachXref(doc, name)
          runtime.delete(name)
          lines.push(`${name}: detached (${n} reference(s) erased).`)
        } else {
          bindXref(doc, name, { insert: op === 'insert' })
          runtime.delete(name)
          lines.push(`${name}: bound as a block of this drawing (${op === 'insert' ? 'Insert' : 'Bind'}).`)
        }
      }
    }
    ensureWatch()
    host.changed()
    return lines
  }

  /** Otra fuente para una referencia (ubicarla si falta): la lee, guarda la ruta nueva y recarga. */
  const relink = async (name: string, src: XrefSource, pathType: XrefPathType | undefined, before?: () => void): Promise<string> => {
    const def = doc.getBlock(name)
    if (!def?.xref) return `"${name}" is not an external reference.`
    const read = await readSource(src)
    if (typeof read === 'string') {
      Object.assign(info(name), { status: 'error', message: read })
      host.changed()
      return `${name}: ${read}.`
    }
    before?.()
    const type = src.kind === 'handle' ? (pathType ?? (def.xref.pathType === 'none' ? 'none' : def.xref.pathType ?? 'relative')) : 'none'
    const lines = applyRead([{ name, ...read, src, path: pathFor(src, type) }])
    ensureWatch()
    host.changed()
    return lines.join(' ')
  }

  /** Nueva ruta tecleada (`-XREF Path`): se guarda y se recarga si se encuentra. */
  const setPath = async (name: string, path: string, before?: () => void): Promise<string> => {
    const def = doc.getBlock(name)
    if (!def?.xref) return `"${name}" is not an external reference.`
    const src = await locateSource(path)
    if (!src) {
      before?.()
      doc.setBlock({ ...def, xref: { ...def.xref, path, pathType: xrefPathTypeOf(path) } })
      Object.assign(info(name), { source: undefined, status: 'missing', message: undefined })
      ensureWatch()
      host.changed()
      return `${name}: path set to "${path}"; the file was not found (the copy saved in the drawing stays).`
    }
    return relink(name, src, xrefPathTypeOf(path), before)
  }

  /** Cambia el tipo de ruta guardada (la fuente tiene que estar en la carpeta de trabajo). */
  const setPathType = (name: string, type: XrefPathType, before?: () => void): string => {
    const def = doc.getBlock(name)
    const src = runtime.get(name)?.source
    if (!def?.xref) return `"${name}" is not an external reference.`
    if (src?.kind !== 'handle') return `${name}: its file is not in the working folder, so only its name can be saved.`
    before?.()
    const p = pathFor(src, type)
    doc.setBlock({ ...def, xref: { ...def.xref, ...p } })
    host.changed()
    return `${name}: path saved as "${p.path}".`
  }

  /**
   * Al abrir un dibujo: busca la fuente de cada referencia desde la carpeta del dibujo (`folder` null = no se abrió de la
   * carpeta de trabajo: no se busca). Una fuente con la misma fecha y tamaño no se lee (queda la copia); una cambiada se
   * recarga; una que falta deja la copia y un aviso. `known` = las que ya se leyeron al abrir (DWG/DXF); con `quiet`
   * (DWG/DXF: el diálogo ya buscó y pidió las que faltan) las demás quedan "no encontradas" sin buscar ni avisar.
   */
  const resolveOnOpen = async (folder: string | null, known?: Map<string, XrefSource>, opts: { quiet?: boolean } = {}): Promise<void> => {
    reset()
    const defs = xrefBlocks(doc)
    if (!defs.length) return
    const missing: string[] = []
    const loaded: Parameters<typeof applyRead>[0] = []
    let same = 0
    for (const def of defs) {
      const r = info(def.name)
      if (def.xref!.unloaded) {
        r.status = 'unloaded'
        continue
      }
      const k = known?.get(def.name)
      if (k) {
        Object.assign(r, { source: k, status: 'loaded' })
        continue
      }
      const src = folder !== null && !opts.quiet ? await locateSource(def.xref!.path, folder) : null
      if (!src) {
        missing.push(def.name)
        continue
      }
      r.source = src
      const f = await fileOf(src).catch(() => null)
      if (f && def.entities.length && sameStamp(def.xref!.stamp, stampOf(f))) {
        r.status = 'loaded'
        same++
        continue
      }
      const read = await readSource(src)
      if (typeof read === 'string') {
        Object.assign(r, { status: 'error', message: read })
        missing.push(def.name)
        continue
      }
      loaded.push({ name: def.name, ...read, src })
    }
    for (const line of applyRead(loaded)) host.print(line)
    if (opts.quiet) {
      ensureWatch()
      host.changed()
      return
    }
    const parts = [same || known?.size ? `${same + (known?.size ?? 0)} loaded` : '', loaded.length ? `${loaded.length} updated from their files` : '', missing.length ? `${missing.length} not found (shown from the copy saved in the drawing)` : '']
    host.print(`External references: ${parts.filter(Boolean).join(', ') || 'all unloaded'}.`)
    if (missing.length) host.notice({ kind: 'missing', names: missing })
    ensureWatch()
    host.changed()
  }

  /** Dibujo nuevo u otro dibujo: se olvida todo (sin temporizador). */
  const reset = () => {
    runtime.clear()
    if (timer !== null) host.clearInterval(timer)
    timer = null
    host.notice(null)
  }

  const defaults = (pick: XrefPick): XrefDefaults => {
    const src = pick.source as XrefSource | undefined
    const key = sourceKey(src)
    const same = key ? xrefBlocks(doc).find((b) => sourceKey(runtime.get(b.name)?.source) === key) : undefined
    let name = same?.name ?? blockNameFromFile(pick.fileName)
    if (!same) for (let i = 2; doc.getBlock(name); i++) name = `${blockNameFromFile(pick.fileName)} (${i})`
    return pick.folder !== null ? { name, pathType: 'relative', pathTypes: ['relative', 'full', 'none'] } : { name, pathType: 'none', pathTypes: ['none'] }
  }

  const define = async (pick: XrefPick, opts: XrefAttachOptions): Promise<{ name: string; created: boolean; unitFactor: number } | string> => {
    const src = pick.source as XrefSource | undefined
    if (!src) return 'No file was chosen.'
    const key = sourceKey(src)
    if (key && key === host.drawingPath()?.toLowerCase()) return 'A drawing cannot reference itself.'
    const same = key ? xrefBlocks(doc).find((b) => sourceKey(runtime.get(b.name)?.source) === key) : undefined
    if (same) return { name: same.name, created: false, unitFactor: 1 }
    const name = opts.name.trim()
    if (!name || /[<>/\\":;?*|=,`]/.test(name)) return `Invalid reference name "${opts.name}".`
    if (doc.getBlock(name)) return `A block named "${name}" already exists.`
    const read = await readSource(src)
    if (typeof read === 'string') return read
    const p = pathFor(src, opts.pathType)
    doc.setBlock({ name, entities: [], xref: { ...p, ...(opts.overlay ? { overlay: true } : {}), file: src.fileName, stamp: read.stamp } })
    applyXrefContent(doc, name, read.content)
    Object.assign(info(name), { source: src, status: 'loaded', message: undefined })
    ensureWatch()
    host.changed()
    return { name, created: true, unitFactor: read.content.units ? host.unitFactor(read.content.units) : 1 }
  }

  /** Un archivo de la carpeta de trabajo como elección para vincular. */
  const pickAt = async (folder: string, fileName: string): Promise<XrefPick | null> => {
    const dir = host.workspace()
    const h = dir ? await fileHandleAt(dir, folder, fileName).catch(() => null) : null
    return h ? pickOf({ kind: 'handle', handle: h, folder, fileName }) : null
  }

  const browse = async (): Promise<XrefPick | null> => {
    const f = await host.pickDevice()
    return f ? pickOf({ kind: 'file', file: f, fileName: f.name }) : null
  }

  const locate = async (path: string): Promise<XrefPick | null> => {
    const src = await locateSource(path)
    return src ? pickOf(src) : null
  }

  const rows = (): XrefRow[] =>
    xrefBlocks(doc).map((b) => {
      const r = runtime.get(b.name)
      const src = r?.source
      return {
        name: b.name,
        status: statusOf(b.name),
        overlay: !!b.xref!.overlay,
        path: b.xref!.path,
        pathType: b.xref!.pathType ?? xrefPathTypeOf(b.xref!.path),
        found: src ? (src.kind === 'handle' ? joinPath(src.folder, src.fileName) : `${src.fileName} (this device)`) : null,
        instances: xrefInsertCount(doc, b.name),
        ...(r?.message ? { message: r.message } : {}),
      }
    })

  const hooks: XrefHooks = {
    browse,
    locate,
    defaults,
    define,
    run: (op, names) => run(op, names),
    setPath: (name, path) => setPath(name, path),
    rows,
  }

  return {
    hooks,
    run,
    setPath,
    setPathType,
    relink,
    resolveOnOpen,
    poll,
    reset,
    rows,
    pickAt,
    browse,
    /** Fuente conocida de una referencia (para abrirla). */
    sourceOf: (name: string): XrefSource | undefined => runtime.get(name)?.source,
    /** ¿Hay fuentes vigiladas? (el store mira al volver el foco sólo entonces) */
    watching: () => timer !== null,
    /** Nombre del archivo de una ruta guardada. */
    fileName: xrefFileName,
  }
}

export type XrefController = ReturnType<typeof createXrefController>
