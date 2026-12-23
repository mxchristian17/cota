/** Lo que la vista de Render ofrece, mientras está abierta, a quien pide imágenes desde afuera. */
export interface RenderControl {
  /** Empieza la imagen final; vuelve cuando el motor ya está calculando, o no pudo. */
  image(): Promise<void>
  /** Renderiza la animación elegida; vuelve al terminar. */
  film(): Promise<void>
  /** Baja la imagen que se está viendo. */
  savePng(): Promise<boolean>
  cancel(): void
  /** Le deja el equipo a otra imagen: pausa la vista previa o, en un celular, suelta el motor. Falso si eso perdería una imagen terminada. */
  rest(): boolean
  resume(): void
}

let current: RenderControl | null = null
export const renderControl = (): RenderControl | null => current
export function offerControl(c: RenderControl): () => void {
  current = c
  return () => {
    if (current === c) current = null
  }
}
