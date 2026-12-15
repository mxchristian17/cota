/**
 * Trabajo de los viewports para los ratos libres: el store registra cómo programarlo (junto con la copia
 * para deshacer, cuando el dibujo está quieto y no hay un comando, un script ni una vista previa en curso) y un viewport
 * lo pide cuando le queda algo pendiente.
 */
let request: () => void = () => {}

/** El store indica cómo programar el trabajo de los ratos libres. */
export function onIdleWorkRequest(fn: () => void): void {
  request = fn
}

/** Un viewport pide que se programe (ver `Viewport.idleWork`). */
export function requestIdleWork(): void {
  request()
}
