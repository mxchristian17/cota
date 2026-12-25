import type { SolidProps } from '../document/types'

/**
 * Árbol activo de un sólido: lo que se evalúa cuando el historial tiene operaciones suprimidas
 * (`suppressed`) o posteriores al punto de retroceso (`rolledBack`). Sin dependencias: lo usan el render, la topología
 * y el Worker del núcleo exacto.
 *
 * - Una operación marcada (booleana, vaciado, empalme, chaflán) se reemplaza por su primer hijo.
 * - Una hoja marcada se quita con su cadena: la herramienta de una booleana desaparece; una booleana sin herramientas
 *   queda como su base.
 * - Sin marcas devuelve el mismo objeto (las claves de caché, que son el JSON del árbol, no cambian).
 */

/** Los sólidos de los que sale un nodo. */
export const solidInputs = (p: SolidProps): SolidProps[] =>
  'operands' in p ? p.operands : 'solid' in p && p.solid ? [p.solid] : []

/** La booleana es una sola operación con su propio boceto (una región extruida o revolucionada): su primer hijo no es un paso anterior. */
export const isWhole = (p: SolidProps): boolean => 'operands' in p && (p.from === 'EXTRUDE' || p.from === 'REVOLVE')

const join = (path: string, i: number): string => (path === '' ? String(i) : `${path}.${i}`)

/** El nodo tiene alguna marca del historial. */
export const isInactive = (p: SolidProps): boolean => !!(p.suppressed || p.rolledBack)

/** Algún nodo del árbol tiene marca. */
export function hasInactive(p: SolidProps): boolean {
  return isInactive(p) || solidInputs(p).some(hasInactive)
}

/** ¿Hay caras pintadas, o con otro mapeo, en el árbol? */
export const hasLooks = (p: SolidProps): boolean => !!p.looks || !!p.mapping || solidInputs(p).some(hasLooks)

/** ¿Alguna cara lleva la textura apoyada de otra forma? */
export const hasMapping = (p: SolidProps): boolean => !!p.mapping || !!p.looks?.some((l) => l.mapping) || solidInputs(p).some(hasMapping)

/** El árbol sin lo que no cambia la forma (materiales y mapeo): pintar no obliga a recalcular. El mismo objeto si no tiene. */
export function withoutLooks(p: SolidProps): SolidProps {
  if (!hasLooks(p)) return p
  const { looks: _looks, mapping: _mapping, ...q } = p
  void [_looks, _mapping]
  if ('operands' in q) return { ...q, operands: q.operands.map(withoutLooks) } as SolidProps
  return ('solid' in q && q.solid ? { ...q, solid: withoutLooks(q.solid) } : q) as SolidProps
}

/** Resuelve las marcas de `p`; null = la cadena entera se quita. `origin` anota la ruta completa de cada nodo activo. */
function resolve(p: SolidProps, path: string, origin: Map<SolidProps, string>): SolidProps | null {
  const ch = solidInputs(p)
  if (isInactive(p)) return ch.length && !isWhole(p) ? resolve(ch[0], join(path, 0), origin) : null
  if (!ch.length) {
    origin.set(p, path)
    return p
  }
  if ('operands' in p) {
    const base = resolve(p.operands[0], join(path, 0), origin)
    if (!base) return null
    let same = base === p.operands[0]
    const tools: SolidProps[] = []
    for (let i = 1; i < p.operands.length; i++) {
      const t = resolve(p.operands[i], join(path, i), origin)
      if (t) tools.push(t)
      if (t !== p.operands[i]) same = false
    }
    const out = same ? p : tools.length ? ({ ...p, operands: [base, ...tools] } as SolidProps) : base
    if (out !== base) origin.set(out, path)
    return out
  }
  const blend = p as Extract<SolidProps, { solid: SolidProps }>
  const child = resolve(blend.solid, join(path, 0), origin)
  if (!child) return null
  const out = child === blend.solid ? p : ({ ...blend, solid: child } as SolidProps)
  origin.set(out, path)
  return out
}

/** Árbol activo y, para cada nodo activo, su ruta en el árbol completo. */
export function activeWithOrigin(root: SolidProps): { props: SolidProps; origin: Map<SolidProps, string> } {
  const origin = new Map<SolidProps, string>()
  if (!hasInactive(root)) return { props: root, origin }
  let props = resolve(root, '', origin)
  // La base de la raíz no se suprime (el historial lo impide); un archivo que la trae marcada se evalúa entero.
  if (!props) return { props: root, origin: new Map() }
  // Las roscas cuelgan de la raíz: si la raíz quedó afuera, pasan a la nueva.
  if (props !== root && root.threads && !props.threads) props = { ...props, threads: root.threads }
  return { props, origin }
}

/** Árbol que se evalúa, sin operaciones apagadas ni materiales por cara (sin marcas: el mismo objeto). */
export function activeSolid(root: SolidProps): SolidProps {
  return withoutLooks(hasInactive(root) ? activeWithOrigin(root).props : root)
}

/** Ruta del árbol completo de cada ruta del árbol activo (`''` = la raíz activa). */
export function activePathMap(root: SolidProps): Map<string, string> {
  const { props, origin } = activeWithOrigin(root)
  const out = new Map<string, string>()
  const walk = (p: SolidProps, path: string): void => {
    out.set(path, origin.get(p) ?? path)
    solidInputs(p).forEach((c, i) => walk(c, join(path, i)))
  }
  walk(props, '')
  return out
}
