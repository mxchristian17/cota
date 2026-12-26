import type { SolidProps } from '../document/types'
import { activePathMap, activeWithOrigin, isInactive, isWhole } from './solidActive'
import { takeMarks } from './solidShape'
import { getParam, nodeAt, reanchorAbove, short, solidChildren, type RefReport } from './solidParams'
import { nearestEdge, solidTopology } from './topology'

/**
 * Historial paramétrico de un sólido. El árbol CSG se lee como el de un CAD paramétrico: la **columna** es la
 * cadena de primeros hijos desde la raíz hasta una hoja (la base) y, leída de abajo hacia arriba, el orden en que se
 * hizo. Los demás operandos de una booleana son sus herramientas y se listan anidados, con la misma lectura. Las rutas
 * son las de `solidParams` (`SOLIDPARAM`, el agente).
 */

export type HistoryState = 'active' | 'suppressed' | 'rolledBack' | 'off'

export interface HistoryItem {
  /** Ruta del nodo (la de `SOLIDPARAM`). */
  path: string
  node: SolidProps
  /** Sangría: 0 en la columna de la raíz, +1 por cada herramienta anidada. */
  depth: number
  /** Paso dentro de su cadena (1 = la base). */
  step: number
  /** Está en la columna de la raíz (se puede retroceder hasta él). */
  spine: boolean
  /** Es la herramienta de una booleana (la raíz de una cadena anidada). */
  tool: boolean
  /** Es la base de su cadena: el primer paso, sin nada antes. */
  base: boolean
  /** Nombre que se muestra: el del usuario o el de su tipo. */
  label: string
  /** El tipo de operación («Extrude»), aunque tenga nombre propio. */
  kind: string
  summary: string
  /** `off`: no se evalúa porque está dentro de algo suprimido o retrocedido. */
  state: HistoryState
  /** Se puede suprimir o borrar (todo menos la base de la columna de la raíz). */
  canSuppress: boolean
  /** Se puede llevar un paso antes o un paso después en su cadena (que sirva lo decide `moveOperation`). */
  canEarlier: boolean
  canLater: boolean
}

const LABELS: Record<string, string> = {
  BOX: 'Box',
  CYLINDER: 'Cylinder',
  CONE: 'Cone',
  SPHERE: 'Sphere',
  PRISM: 'Prism',
  TORUS: 'Torus',
  EXTRUDE: 'Extrude',
  REVOLVE: 'Revolve',
  SWEEP: 'Sweep',
  LOFT: 'Loft',
  BREP: 'Imported solid',
  UNION: 'Union',
  SUBTRACT: 'Subtract',
  INTERSECT: 'Intersect',
  SHELL: 'Shell',
  FILLETEDGE: 'Fillet',
  CHAMFEREDGE: 'Chamfer',
}

const FROM: Record<string, string> = { EXTRUDE: 'Extrude', REVOLVE: 'Revolve', SLICE: 'Slice' }

/** Tipo de la operación para el panel. */
export const opKind = (p: SolidProps): string => ('operands' in p && p.from ? FROM[p.from] : (LABELS[p.op] ?? p.op))

/** Nombre de la operación para el panel: el que le puso el usuario o el de su tipo. */
export const opLabel = (p: SolidProps): string => p.name || opKind(p)

const v = (p: SolidProps, k: string): string => short(getParam(p, k) ?? 0)
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`

/** Medidas de un perfil rectangular o redondo; vacío si es otra cosa. */
function profileNote(p: SolidProps): string {
  if (getParam(p, 'width') !== null) return `${v(p, 'width')} × ${v(p, 'depth')}`
  return getParam(p, 'radius') !== null ? `r ${v(p, 'radius')}` : ''
}

/** Resumen corto de los parámetros de un nodo. */
export function opSummary(p: SolidProps): string {
  switch (p.op) {
    case 'BOX':
      return `${v(p, 'width')} × ${v(p, 'depth')} × ${v(p, 'height')}`
    case 'CYLINDER':
      return `r ${v(p, 'radius')}, h ${v(p, 'height')}`
    case 'CONE':
      return `r ${v(p, 'radius')}/${v(p, 'radiusTop')}, h ${v(p, 'height')}`
    case 'SPHERE':
      return `r ${v(p, 'radius')}`
    case 'PRISM':
      return `${v(p, 'sides')} sides, r ${v(p, 'radius')}, h ${v(p, 'height')}`
    case 'TORUS':
      return `R ${v(p, 'radius')}, r ${v(p, 'tube')}`
    case 'EXTRUDE':
      return `${profileNote(p) || plural(p.profile.length, 'profile point')}, h ${v(p, 'height')}`
    case 'REVOLVE':
      return `${v(p, 'angle')}°`
    case 'SWEEP':
      return [profileNote(p), plural(p.path.length, 'path point')].filter(Boolean).join(', ')
    case 'LOFT':
      if (getParam(p, 'taper') !== null) return `${[profileNote(p), `h ${v(p, 'height')}`].filter(Boolean).join(', ')}, taper ${v(p, 'taper')}°`
      return plural(p.sections.length, 'section')
    case 'UNION':
    case 'SUBTRACT':
    case 'INTERSECT':
      if (p.from === 'SLICE') return `plane at ${v(p, 'offset')}`
      if (isWhole(p)) return [getParam(p, 'height') === null ? '' : `h ${v(p, 'height')}`, getParam(p, 'angle') === null ? '' : `${v(p, 'angle')}°`, 'profile with holes'].filter(Boolean).join(', ')
      return plural(p.operands.length - 1, 'tool')
    case 'SHELL':
      return `wall ${v(p, 'thickness')}`
    case 'FILLETEDGE':
      return `r ${v(p, 'radius')}, ${plural(p.edges.length, 'edge')}`
    case 'CHAMFEREDGE':
      return `${v(p, 'd1')} × ${v(p, 'd2')}, ${plural(p.edges.length, 'edge')}`
    default:
      return ''
  }
}

const join = (path: string, i: number): string => (path === '' ? String(i) : `${path}.${i}`)

/** Ruta de la columna de la raíz (`''`, `0`, `0.0`…). */
export const isSpinePath = (path: string): boolean => path === '' || /^0(\.0)*$/.test(path)

/** El paso anterior de una operación en su cadena; undefined si es la base. */
const before = (n: SolidProps): SolidProps | undefined => (isWhole(n) ? undefined : solidChildren(n)[0])

/** Cadena de un nodo, de la base a él: [{ node, path }]. */
function chain(node: SolidProps, path: string): Array<{ node: SolidProps; path: string }> {
  const out: Array<{ node: SolidProps; path: string }> = []
  for (let n: SolidProps | undefined = node, p = path; n; p = join(p, 0)) {
    out.push({ node: n, path: p })
    n = before(n)
  }
  return out.reverse()
}

/** Las operaciones del sólido en el orden del panel (la base arriba; las herramientas debajo de su operación). */
export function historyItems(root: SolidProps): HistoryItem[] {
  const out: HistoryItem[] = []
  const walk = (node: SolidProps, path: string, depth: number, spine: boolean, off: boolean): void => {
    const list = chain(node, path)
    // Sin la base, la cadena entera (una herramienta) no se evalúa.
    const gone = off || isInactive(list[0].node)
    list.forEach(({ node: n, path: p }, i) => {
      const own = n.suppressed ? 'suppressed' : n.rolledBack ? 'rolledBack' : null
      out.push({
        path: p,
        node: n,
        depth,
        step: i + 1,
        spine,
        tool: !spine && i === list.length - 1,
        base: i === 0,
        label: opLabel(n),
        kind: opKind(n),
        summary: opSummary(n),
        state: own ?? (gone ? 'off' : 'active'),
        canSuppress: !(spine && i === 0),
        canEarlier: i > 1,
        canLater: i > 0 && i < list.length - 1,
      })
      // Lo de adentro de una región extruida o de un corte no son pasos: van en los parámetros de esa operación.
      if ('operands' in n && !n.from) n.operands.slice(1).forEach((t, k) => walk(t, join(p, k + 1), depth + 1, false, gone || isInactive(n)))
    })
  }
  walk(root, '', 0, true, false)
  return out
}

export type HistoryEdit = { ok: true; props: SolidProps; changed: number } | { ok: false; error: string }

/** Copia del árbol con `fn` aplicada al nodo de `path`. */
function editAt(root: SolidProps, path: string, fn: (n: SolidProps) => void): SolidProps {
  const next = structuredClone(root)
  fn(nodeAt(next, path) as SolidProps)
  return next
}

/** Pone o saca la marca `key` de un nodo; devuelve si cambió. */
function mark(n: SolidProps, key: 'suppressed' | 'rolledBack', on: boolean): boolean {
  if (!!n[key] === on) return false
  if (on) n[key] = true
  else delete n[key]
  return true
}

/** Suprime (`on`) o activa una operación del historial por su ruta. */
export function setSuppressed(root: SolidProps, path: string, on: boolean): HistoryEdit {
  const p = path.trim()
  const node = nodeAt(root, p)
  if (!node) return { ok: false, error: `No node "${p}" in this solid. Use List to see the paths.` }
  if (on && isSpinePath(p) && !before(node)) return { ok: false, error: 'The base of the solid cannot be suppressed (nothing would be left).' }
  let changed = 0
  const props = editAt(root, p, (n) => (changed = mark(n, 'suppressed', on) ? 1 : 0))
  return { ok: true, props, changed }
}

/**
 * Retrocede el sólido hasta la operación de `path` (de la columna de la raíz): las posteriores quedan sin evaluar
 * hasta `rollForward`. La supresión manual no se toca.
 */
export function rollbackTo(root: SolidProps, path: string): HistoryEdit {
  const p = path.trim()
  if (!isSpinePath(p) || !nodeAt(root, p)) return { ok: false, error: `"${p}" is not an operation of the main chain. Use List to see the paths (the main chain is "", 0, 0.0…).` }
  const depth = p === '' ? 0 : p.split('.').length
  let changed = 0
  const props = structuredClone(root)
  let n: SolidProps | undefined = props
  for (let d = 0; n; d++, n = before(n)) if (mark(n, 'rolledBack', d < depth)) changed++
  return { ok: true, props, changed }
}

/** Vuelve a evaluar todas las operaciones retrocedidas. */
export function rollForward(root: SolidProps): HistoryEdit {
  return rollbackTo(root, '')
}

/** Cuántas operaciones de la columna están retrocedidas. */
export function rolledBackCount(root: SolidProps): number {
  let k = 0
  for (let n: SolidProps | undefined = root; n; n = before(n)) if (n.rolledBack) k++
  return k
}

// --- Cambios en las operaciones ------------------------------------------------------------------------

export type HistoryChange = { ok: true; props: SolidProps; refs: RefReport } | { ok: false; error: string }

const missing = (p: string): { ok: false; error: string } => ({ ok: false, error: `No node "${p}" in this solid. Use List to see the paths.` })
const parentOf = (path: string): { path: string; i: number } => {
  const parts = path.split('.')
  return { path: parts.slice(0, -1).join('.'), i: Number(parts[parts.length - 1]) }
}

/** Pone `node` en `path` (la raíz incluida). Las marcas cuelgan de la raíz: quedan en la que haya. */
function putAt(root: SolidProps, path: string, node: SolidProps): SolidProps {
  if (path === '') return takeMarks(node, root)
  const up = parentOf(path)
  const parent = nodeAt(root, up.path) as SolidProps
  if ('operands' in parent) parent.operands[up.i] = node
  else if ('solid' in parent) parent.solid = node
  return root
}

/** Borra una operación: la pieza queda como si no se hubiera hecho. Una booleana sin herramientas desaparece con la última. */
export function deleteOperation(root: SolidProps, path: string): HistoryChange {
  const p = path.trim()
  if (!nodeAt(root, p)) return missing(p)
  const next = structuredClone(root)
  const node = nodeAt(next, p) as SolidProps
  const below = before(node)
  let props: SolidProps
  let changed = p
  if (below) props = putAt(next, p, below)
  else if (isSpinePath(p)) return { ok: false, error: 'The base of the solid cannot be deleted (erase the solid instead).' }
  else {
    // Es la base de una herramienta: se va la herramienta entera.
    let tool = p
    while (parentOf(tool).i === 0) tool = parentOf(tool).path
    const up = parentOf(tool)
    const bool = nodeAt(next, up.path) as Extract<SolidProps, { operands: SolidProps[] }>
    bool.operands.splice(up.i, 1)
    changed = up.path
    props = bool.operands.length > 1 ? next : putAt(next, up.path, bool.operands[0])
  }
  return { ok: true, props, refs: reanchorAbove(root, props, changed) }
}

/** Aristas de un empalme o chaflán que no están en el sólido que tiene debajo. */
function lostEdges(n: SolidProps): number {
  if (n.op !== 'FILLETEDGE' && n.op !== 'CHAMFEREDGE') return 0
  const topo = solidTopology(n.solid)
  if (!topo) return 0
  const tol = Math.max(topo.diag * 1e-3, 1e-6)
  return n.edges.filter((r) => !nearestEdge(topo, r.at, tol)).length
}

/** Nodo `n` con otro paso anterior. */
const over = (n: SolidProps, below: SolidProps): SolidProps =>
  ('operands' in n ? { ...n, operands: [below, ...n.operands.slice(1)] } : { ...n, solid: below }) as SolidProps

/**
 * Lleva una operación un paso antes (`earlier`) o después en su cadena. Se rechaza si una de las dos que se cruzan se queda sin sus aristas: depende de la otra, como en un CAD paramétrico.
 */
export function moveOperation(root: SolidProps, path: string, earlier: boolean): HistoryChange {
  const p = path.trim()
  if (!nodeAt(root, p)) return missing(p)
  // Siempre se cruza `top` con la que tiene debajo.
  if (!earlier && (p === '' || parentOf(p).i !== 0)) return { ok: false, error: 'It is already the last operation.' }
  const at = earlier ? p : parentOf(p).path
  const next = structuredClone(root)
  const top = nodeAt(next, at) as SolidProps
  const low = before(top)
  const base = low && before(low)
  if (!low || !base) return { ok: false, error: earlier ? 'It is already the first operation after the base.' : 'The base of the solid stays first.' }
  const { threads, looks, mapping, ...bare } = top
  const lower = over(bare as SolidProps, base)
  const upper = over(low, lower)
  const [a, b] = [opLabel(top), opLabel(low)]
  if (lostEdges(lower) > lostEdges(top)) return { ok: false, error: `${a} cannot go before ${b}: it uses edges that ${b} creates or changes.` }
  if (lostEdges(upper) > lostEdges(low)) return { ok: false, error: `${b} cannot go after ${a}: it uses edges that ${a} removes or changes.` }
  if (threads) upper.threads = threads
  if (looks) upper.looks = [...(upper.looks ?? []), ...looks]
  if (mapping) upper.mapping = mapping
  // El punto de retroceso no se mueve con las operaciones.
  mark(lower, 'rolledBack', !!low.rolledBack)
  mark(upper, 'rolledBack', !!top.rolledBack)
  const props = putAt(next, at, upper)
  return { ok: true, props, refs: reanchorAbove(root, props, at) }
}

export type BooleanOp = 'UNION' | 'SUBTRACT' | 'INTERSECT'

/** Cambia una booleana entre unión, resta e intersección. */
export function setOperation(root: SolidProps, path: string, op: BooleanOp): HistoryChange {
  const p = path.trim()
  const node = nodeAt(root, p)
  if (!node) return missing(p)
  if (!('operands' in node) || node.from) return { ok: false, error: `${opLabel(node)} is not a union, subtract or intersect.` }
  const props = editAt(root, p, (n) => void ((n as { op: string }).op = op))
  return { ok: true, props, refs: reanchorAbove(root, props, p) }
}

/** Le pone nombre a una operación (vacío = el de su tipo). */
export function renameOperation(root: SolidProps, path: string, name: string): HistoryChange {
  const p = path.trim()
  const node = nodeAt(root, p)
  if (!node) return missing(p)
  const t = name.trim()
  const props = editAt(root, p, (n) => {
    if (t && t !== opKind(n)) n.name = t
    else delete n.name
  })
  return { ok: true, props, refs: { kept: 0, lost: 0 } }
}

/**
 * Suma una operación donde está el punto de retroceso (la barra de fin de pieza de un CAD paramétrico): por encima de lo que se ve y por debajo de lo retrocedido. Sin retroceso, arriba de
 * todo. `wrap` arma la operación sobre el sólido que se ve.
 */
export function insertOperation(root: SolidProps, wrap: (below: SolidProps) => SolidProps): SolidProps {
  let at: string | null = null
  for (const { node, path } of chain(root, '')) {
    if (!node.rolledBack) continue
    at = join(path, 0)
    break
  }
  if (at === null) return wrap(root)
  const next = structuredClone(root)
  return putAt(next, at, wrap(nodeAt(next, at) as SolidProps))
}

/** Una herramienta con pasos retrocedidos pierde el retroceso, que es de la pieza entera: esos pasos quedan suprimidos y se activan de a uno. */
export function settleRollback(p: SolidProps): SolidProps {
  const next = structuredClone(p)
  for (let n: SolidProps | undefined = next; n; n = before(n)) {
    if (!n.rolledBack) continue
    delete n.rolledBack
    n.suppressed = true
  }
  return next
}

/** Fallo del núcleo exacto con la ruta del nodo en el árbol que recibió (`'0'` = su raíz, `'0.1'`…). */
export interface KernelFailure {
  op: string
  message: string
  path?: string
}

export interface HistoryIssue {
  /** Ruta del nodo en el árbol completo. */
  path: string
  message: string
}

/**
 * Por qué una operación no se reconstruye: aristas de empalmes y chaflanes que ya no tocan el sólido de abajo y, si se
 * pasa, el fallo del núcleo exacto en su nodo.
 */
export function historyIssues(root: SolidProps, kernel?: KernelFailure | null): HistoryIssue[] {
  const out: HistoryIssue[] = []
  const { props, origin } = activeWithOrigin(root)
  const visit = (n: SolidProps, path: string): void => {
    const lost = lostEdges(n)
    if (lost && 'edges' in n) out.push({ path: origin.get(n) ?? path, message: `${lost} of ${plural(n.edges.length, 'edge')} not found on the solid below: pick them again or undo the change.` })
    solidChildren(n).forEach((c, i) => visit(c, join(path, i)))
  }
  visit(props, '')
  if (kernel && kernel.op !== 'INIT') {
    const kp = kernel.path ?? '0'
    const full = activePathMap(root).get(kp === '0' ? '' : kp.replace(/^0\./, '')) ?? ''
    const known = out.find((i) => i.path === full)
    const msg = `The exact kernel could not build this ${kernel.op} (${kernel.message}); the solid is shown with the mesh.`
    if (known) known.message += ` ${msg}`
    else out.push({ path: full, message: msg })
  }
  return out
}

/** Líneas de `-SOLIDHISTORY` ▸ List: paso, ruta, tipo, resumen, estado y errores. */
export function historyLines(root: SolidProps, issues: HistoryIssue[] = []): string[] {
  const byPath = new Map(issues.map((i) => [i.path, i.message]))
  return historyItems(root).map((it) => {
    const state = it.state === 'active' ? '' : it.state === 'off' ? ' (inactive)' : it.state === 'rolledBack' ? ' (rolled back)' : ' (suppressed)'
    const err = byPath.get(it.path)
    return `${'  '.repeat(it.depth)}${it.step}. ${it.label}${it.tool ? ' [tool]' : ''} ${it.summary} — path ${it.path === '' ? '""' : it.path}${state}${err ? ` ERROR: ${err}` : ''}`
  })
}
