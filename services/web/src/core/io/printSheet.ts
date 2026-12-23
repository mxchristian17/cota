import type { PdfPage } from './pdf'
import { pageMm, pageSvg } from './pdfSvg'

/**
 * Impresión del navegador: la hoja del ploteo queda en la página, oculta en pantalla, y al imprimir es lo único que
 * se ve (`@media print` en `styles.css`), en un papel de su tamaño y a escala real.
 */
const HOST = 'print-sheet'

/** La hoja ya la puso PLOT ▸ Print: el `beforeprint` que sigue no la cambia. */
let placed = false

function place(page: PdfPage): HTMLElement {
  document.getElementById(HOST)?.remove()
  const [w, h] = pageMm(page)
  const host = document.createElement('div')
  host.id = HOST
  host.setAttribute('aria-hidden', 'true')
  host.innerHTML = `<style>@page { size: ${w}mm ${h}mm; margin: 0; }</style>${pageSvg(page)}`
  document.body.append(host)
  return host
}

/** PLOT ▸ Print: abre el diálogo de impresión del sistema con esta hoja. */
export async function printSheet(page: PdfPage): Promise<void> {
  // Las imágenes se decodifican antes: si no, el navegador puede imprimir la hoja sin ellas.
  await Promise.all([...place(page).querySelectorAll('image')].map((el) => decode(el.getAttribute('href')!)))
  placed = true
  window.print()
}

async function decode(src: string): Promise<void> {
  const img = new Image()
  img.src = src
  await img.decode().catch(() => undefined)
}

/**
 * Imprimir desde el menú del navegador: `page` arma la hoja de la pestaña actual. Queda puesta hasta la próxima impresión
 * (algunos teléfonos vuelven a armar la vista previa después de `afterprint`).
 */
export function watchBrowserPrint(page: () => PdfPage): () => void {
  const before = () => {
    if (!placed) place(page())
    placed = false
  }
  const after = () => {
    placed = false
  }
  window.addEventListener('beforeprint', before)
  window.addEventListener('afterprint', after)
  return () => {
    window.removeEventListener('beforeprint', before)
    window.removeEventListener('afterprint', after)
  }
}
