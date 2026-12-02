import { ABOUT } from '../core/about'

/**
 * Bienvenida del primer minuto (PRD105): cuándo se muestra, qué ejemplos ofrece y con qué marca. Datos puros, sin
 * React, para la UI y los tests.
 */

/** Marca de la bienvenida: el nombre del producto y, si es público, su repositorio y Sponsors. */
export const WELCOME_BRAND: { name: string; repoUrl?: string; sponsorUrl?: string } = {
  name: ABOUT.name,
  repoUrl: ABOUT.url,
  sponsorUrl: 'https://github.com/sponsors/mxchristian17',
}

/** Clave de `localStorage`: la bienvenida ya se cerró una vez en este navegador. */
export const WELCOME_SEEN_KEY = 'welcome.seen.v1'

/** Ejemplo que ofrece la bienvenida (lo declara `tools/examples.ts` sólo si sus archivos están en el repo). */
export interface WelcomeExample {
  /** Archivo del dibujo dentro de `examples/`. */
  file: string
  /** Imagen de la tarjeta dentro de `examples/`. */
  image: string
  title: string
  note: string
}

export interface WelcomeContext {
  /** `location.search` */
  search: string
  /** `location.hash` */
  hash: string
  /** `navigator.webdriver`: tests y automatización. */
  webdriver: boolean
  /** Vista de celular o pantalla de teléfono. */
  phone: boolean
  /** Ya se cerró una vez. */
  seen: boolean
  /** El dibujo inicial ya tiene objetos (un enlace, una carpeta o la nube lo abrieron). */
  hasContent: boolean
}

/** ¿Se muestra la bienvenida al arrancar? `?welcome=1` la fuerza (salvo en el celular). */
export function shouldShowWelcome(c: WelcomeContext): boolean {
  if (c.phone) return false
  if (new URLSearchParams(c.search).get('welcome') === '1') return true
  if (c.webdriver || c.seen || c.hasContent) return false
  return !c.hash.startsWith('#script=')
}

/** Lectura y escritura de `localStorage` que no fallan (modo privado, almacenamiento bloqueado). */
export function welcomeSeen(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): boolean {
  try {
    return storage?.getItem(WELCOME_SEEN_KEY) === '1'
  } catch {
    return false
  }
}

export function markWelcomeSeen(storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(WELCOME_SEEN_KEY, '1')
  } catch {
    // Sin almacenamiento la bienvenida vuelve a salir la próxima vez: no es un error.
  }
}

/** Ejemplos disponibles en este build. */
export function welcomeExamples(): WelcomeExample[] {
  return typeof __COTA_EXAMPLES__ === 'undefined' ? [] : __COTA_EXAMPLES__
}

/** URL de un archivo de `examples/` relativa a la base del sitio (`/`, `/cota/`). */
export function exampleUrl(file: string, base = import.meta.env.BASE_URL): string {
  return `${base.endsWith('/') ? base : `${base}/`}examples/${encodeURIComponent(file)}`
}

/** Las líneas de «Empezar a dibujar»: una placa con un agujero, como en el README. */
export const FIRST_COMMANDS: { cmd: string; note: string }[] = [
  { cmd: 'RECTANGLE 0,0 @100,60', note: 'a 100 × 60 rectangle' },
  { cmd: 'EXTRUDE', note: 'click it, Enter, 10' },
  { cmd: 'CYLINDER 30,30 10 30', note: 'a cylinder through it' },
  { cmd: 'SUBTRACT', note: 'plate, Enter, cylinder, Enter' },
]
