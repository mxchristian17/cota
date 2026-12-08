import type { SolidProps } from '../document/types'
import { activePathMap, activeWithOrigin, isInactive } from './solidActive'
import { getParam, nodeAt, short, solidChildren } from './solidParams'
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
  label: string
  summary: string
  /** `off`: no se evalúa porque está dentro de algo suprimido o retrocedido. */
  state: HistoryState
  /** Se puede suprimir (todo menos la base de la columna de la raíz). */
  canSuppress: boolean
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

/** Nombre de la operación para el panel. */
export const opLabel = (p: SolidProps): string => LABELS[p.op] ?? p.op

const v = (p: SolidProps, k: string): string => short(getParam(p, k) ?? 0)
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`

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
      return `h ${v(p, 'height')}, ${plural(p.profile.length, 'profile point')}`
    case 'REVOLVE':
      return `${v(p, 'angle')}°`
    case 'SWEEP':
      return plural(p.path.length, 'path point')
    case 'LOFT':
      return plural(p.sections.length, 'section')
    case 'UNION':
    case 'SUBTRACT':
    case 'INTERSECT':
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

/** Cadena de un nodo, de la base a él: [{ node, path }]. */
function chain(node: SolidProps, path: string): Array<{ node: SolidProps; path: string }> {
  const out: Array<{ node: SolidProps; path: string }> = []
  for (let n: SolidProps | undefined = node, p = path; n; p = join(p, 0)) {
    out.push({ node: n, path: p })
    n = solidChildren(n)[0]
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
        label: opLabel(n),
        summary: opSummary(n),
        state: own ?? (gone ? 'off' : 'active'),
        canSuppress: !(spine && i === 0),
      })
      if ('operands' in n) n.operands.slice(1).forEach((t, k) => walk(t, join(p, k + 1), depth + 1, false, gone || isInactive(n)))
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
  if (on && isSpinePath(p) && !solidChildren(node).length) return { ok: false, error: 'The base of the solid cannot be suppressed (nothing would be left).' }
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
  for (let d = 0; n; d++, n = solidChildren(n)[0]) if (mark(n, 'rolledBack', d < depth)) changed++
  return { ok: true, props, changed }
}

/** Vuelve a evaluar todas las operaciones retrocedidas. */
export function rollForward(root: SolidProps): HistoryEdit {
  return rollbackTo(root, '')
}

/** Cuántas operaciones de la columna están retrocedidas. */
export function rolledBackCount(root: SolidProps): number {
  let k = 0
  for (let n: SolidProps | undefined = root; n; n = solidChildren(n)[0]) if (n.rolledBack) k++
  return k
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
    if (n.op === 'FILLETEDGE' || n.op === 'CHAMFEREDGE') {
      const topo = solidTopology(n.solid)
      if (topo) {
        const tol = Math.max(topo.diag * 1e-3, 1e-6)
        const lost = n.edges.filter((r) => !nearestEdge(topo, r.at, tol)).length
        if (lost) out.push({ path: origin.get(n) ?? path, message: `${lost} of ${plural(n.edges.length, 'edge')} not found on the solid below: pick them again or undo the change.` })
      }
    }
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
