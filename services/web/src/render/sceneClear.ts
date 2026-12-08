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
