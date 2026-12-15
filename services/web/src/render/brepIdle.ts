import type { BrepProps } from '../core/document/types'
import { sysvars } from '../core/commands/sysvars'
import { backgroundPending, cancelBackground, foregroundBusy, forgetKernelResult, kernelAvailable, kernelResult, maxWorkers, requestKernelBackground, SPAWN_BACKLOG } from './occtKernel'

/**
 * Conversión en los ratos libres: lo que quedó como malla y se puede calcular exacto (las piezas importadas sin convertir)
 * se va calculando solo mientras el usuario no hace nada y Cota tampoco. Va por la cola de baja prioridad del núcleo
 * (`requestKernelBackground`), en tandas chicas; cualquier acción del usuario (`noteActivity`) la corta: lo que no
 * empezó sale de la cola y se retoma cuando vuelve la calma.
 */

/** Calma: sin teclas, clics, ruedita ni movimiento del cursor en este tiempo. */
export const IDLE_AFTER_MS = 2000
const TICK_MS = 500

let lastActivity = typeof performance !== 'undefined' ? performance.now() : 0
let source: () => BrepProps[] = () => []
/** ¿Cota está ocupada (un comando en curso, leyendo un archivo, convirtiendo todo)? La responde el store. */
let busy: () => boolean = () => false
let timer: ReturnType<typeof setInterval> | null = null
/** Lista de piezas de la última vuelta y por dónde iba (se rehace cuando cambia el dibujo). */
let pieces: BrepProps[] = []
let cursor = 0
let listRev = -1
let revision: () => number = () => 0
/** La lista entera ya tiene resultado (o se pidió): no se vuelve a recorrer hasta que cambie el dibujo o se corte. */
let exhausted = false

/** El usuario hizo algo: se corta lo de baja prioridad que no empezó. */
export function noteActivity(): void {
  lastActivity = performance.now()
  if (!backgroundPending()) return
  cancelBackground()
  // Lo que se sacó de la cola está detrás del cursor: la próxima vuelta empieza de nuevo (saltea lo ya calculado).
  cursor = 0
  exhausted = false
}

/** ¿El usuario está quieto hace rato? (`ms`: cuánto, por defecto `IDLE_AFTER_MS`). */
export const userIdle = (now = performance.now(), ms = IDLE_AFTER_MS): boolean => now - lastActivity >= ms

/**
 * Conecta el planificador: de dónde salen las piezas (las del dibujo, con las copias de los bloques), la revisión del
 * dibujo (para rehacer la lista) y si Cota está ocupada. Arranca el reloj.
 */
export function startIdleConversion(opts: { pieces: () => BrepProps[]; revision: () => number; busy: () => boolean }): void {
  source = opts.pieces
  revision = opts.revision
  busy = opts.busy
  timer ??= setInterval(tick, TICK_MS)
}

export function stopIdleConversion(): void {
  if (timer) clearInterval(timer)
  timer = null
  cancelBackground()
}

/** Cuántos pedidos de baja prioridad mantener en la cola: los que dan trabajo a todos los Workers. */
const target = (): number => SPAWN_BACKLOG * maxWorkers()

/** Pieza importada para refinar: la clave de su teselado fino y la pieza. */
export interface RefineItem {
  key: string
  props: BrepProps
}

/** Quiénes dicen qué piezas se ven grandes (cada vista, de la más grande a la más chica). */
const refineSources = new Set<() => RefineItem[]>()

/** Registra una vista que pide refinar sus piezas grandes; devuelve con qué darla de baja. */
export function addRefineSource(fn: () => RefineItem[]): () => void {
  refineSources.add(fn)
  return () => refineSources.delete(fn)
}

/**
 * Tope de triángulos de las mallas finas del refinado: lo que se vio grande hace más tiempo se suelta primero (vuelve a
 * la malla de pantalla). Con el tope, la memoria queda acotada aunque se recorra todo el ensamble de cerca.
 */
export const REFINE_BUDGET_TRIS = 2_000_000
/** Claves finas pedidas por el refinado, de la vista hace más tiempo a la más reciente. */
const refined = new Map<string, true>()
const REFINED_MAX_KEYS = 5000

/** Pide el teselado fino de lo que se ve grande (hasta `want` pedidos) y suelta lo viejo si se pasa del tope. */
function refineTick(want: number): number {
  if (!refineSources.size) return 0
  const wanted = new Set<string>()
  let added = 0
  for (const src of refineSources)
    for (const it of src()) {
      if (wanted.has(it.key)) continue
      wanted.add(it.key)
      refined.delete(it.key)
      refined.set(it.key, true) // al final: lo visto más recientemente
      if (added >= want || kernelResult(it.key)) continue
      requestKernelBackground(it.key, it.props, true)
      added++
    }
  trimRefined(wanted)
  return added
}

const trisOf = (key: string): number => {
  const r = kernelResult(key)
  return r?.ok ? r.mesh.indices.length / 3 : 0
}

/** Suelta las mallas finas más viejas (las que no se ven ahora) mientras se pasen del tope. */
export function trimRefined(keep: ReadonlySet<string>, budget = REFINE_BUDGET_TRIS): void {
  let tris = 0
  for (const k of refined.keys()) tris += trisOf(k)
  for (const k of [...refined.keys()]) {
    if (tris <= budget && refined.size <= REFINED_MAX_KEYS) break
    if (keep.has(k)) continue
    tris -= trisOf(k)
    forgetKernelResult(k)
    refined.delete(k)
  }
}

/** Una vuelta: si hay calma, se completa la tanda de baja prioridad con las próximas piezas sin resultado. */
export function tick(now = performance.now()): number {
  if (sysvars.SOLIDIDLE !== 1 || sysvars.SOLIDKERNEL !== 'OCCT') {
    if (backgroundPending()) cancelBackground() // se apagó (SOLIDIDLE): lo que esperaba sale de la cola
    return 0
  }
  if (!kernelAvailable() || !userIdle(now) || busy() || foregroundBusy()) return 0
  // Primero lo que el usuario está mirando de cerca: el teselado fino de las piezas grandes en pantalla.
  const refinedNow = refineTick(target() - backgroundPending())
  const rev = revision()
  if (rev !== listRev) {
    pieces = source()
    cursor = 0
    listRev = rev
    exhausted = false
  }
  if (exhausted) return refinedNow
  let added = 0
  const want = target() - backgroundPending()
  while (added < want && cursor < pieces.length) {
    const p = pieces[cursor++]
    const key = JSON.stringify(p)
    if (kernelResult(key)) continue
    requestKernelBackground(key, p)
    added++
  }
  if (cursor >= pieces.length && !added) exhausted = true
  return added + refinedNow
}
