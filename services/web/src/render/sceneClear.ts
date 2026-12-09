import type * as THREE from 'three'

/**
 * Saca todos los hijos de `group` en tiempo lineal. `Object3D.clear()` de three los quita de a uno desde el
 * principio (`splice(0, 1)` por hijo): con decenas de miles de objetos sueltos (cotas, lo elegido) cada redibujo movía
 * cientos de millones de elementos. Como `remove`, deja al hijo sin padre y avisa `removed` (las etiquetas HTML se
 * borran con ese aviso) y `childremoved` al grupo.
 */
export function clearChildren(group: THREE.Object3D): void {
  const kids = group.children
  if (!kids.length) return
  group.children = []
  for (const child of kids) {
    child.parent = null
    child.dispatchEvent({ type: 'removed' })
    group.dispatchEvent({ type: 'childremoved', child })
  }
}

/**
 * Saca de `group` los hijos desde el índice `from` (lo recién agregado) en tiempo lineal y los devuelve sin padre, para
 * pasarlos a otro grupo. `remove` de a uno busca cada hijo en la lista: al pasar miles de objetos elegidos al resaltado
 * era cuadrático (1,1 s con 2000 inserciones). Avisa como `remove`.
 */
export function takeChildren(group: THREE.Object3D, from: number): THREE.Object3D[] {
  const kids = group.children
  if (from >= kids.length) return []
  const taken = kids.slice(from)
  kids.length = from
  for (const child of taken) {
    child.parent = null
    child.dispatchEvent({ type: 'removed' })
    group.dispatchEvent({ type: 'childremoved', child })
  }
  return taken
}
