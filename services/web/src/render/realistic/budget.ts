/** Cuánto puede pedirle el render a este equipo. No hay forma de preguntar la memoria de la GPU: se arranca prudente. */
export interface Budget {
  kind: 'phone' | 'small' | 'desktop'
  /** Triángulos con los que se puede empezar sin avisar. */
  triangles: number
  /** Triángulos hasta los que se redondean filos. */
  softTriangles: number
  /** Lado de las texturas calculadas, de las imágenes de los materiales y del cielo. */
  texture: number
  image: number
  sky: number
  /** Lo mismo para la foto de un HDRI, y lo más que puede pesar el archivo que se importa. */
  photo: number
  photoFile: number
  /** Lado largo de la vista previa y píxeles de la imagen final. */
  live: number
  finalPixels: number
}

const BUDGETS: Record<Budget['kind'], Budget> = {
  phone: { kind: 'phone', triangles: 700_000, softTriangles: 250_000, texture: 512, image: 1024, sky: 1024, photo: 1024, photoFile: 32e6, live: 480, finalPixels: 1920 * 1280 },
  small: { kind: 'small', triangles: 2_000_000, softTriangles: 600_000, texture: 1024, image: 2048, sky: 2048, photo: 2048, photoFile: 120e6, live: 720, finalPixels: 3840 * 2160 },
  desktop: { kind: 'desktop', triangles: 6_000_000, softTriangles: 1_500_000, texture: 1024, image: 4096, sky: 2048, photo: 4096, photoFile: 400e6, live: 960, finalPixels: 8192 * 8192 },
}

export interface Device {
  /** Dedo en vez de mouse. */
  touch: boolean
  /** Lado corto de la pantalla, en píxeles CSS. */
  screen: number
  /** GB, si el navegador lo dice. */
  memory?: number
}

export function budgetFor(d: Device): Budget {
  if (d.touch && d.screen < 600) return BUDGETS.phone
  if (d.memory !== undefined && d.memory <= 2) return BUDGETS.phone
  return d.touch || (d.memory ?? 8) <= 4 ? BUDGETS.small : BUDGETS.desktop
}

export function deviceBudget(): Budget {
  return budgetFor({
    touch: window.matchMedia?.('(pointer: coarse)').matches ?? false,
    screen: Math.min(window.screen?.width ?? 1920, window.screen?.height ?? 1080),
    memory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
  })
}

/** La imagen final, achicada si no entra en el equipo (con la misma proporción). */
export function finalSize(width: number, height: number, b: Budget): [number, number] {
  const k = Math.min(1, Math.sqrt(b.finalPixels / (width * height)))
  return [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))]
}
