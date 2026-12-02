import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { EvalProvider } from './quotas'

/**
 * Estado de una corrida en vivo (`state.json` en su carpeta): qué casos y repeticiones están hechos, cuáles faltan y
 * cuántas veces se intentó cada uno. Con `--resume` la corrida sigue otro día sin repetir lo hecho (ni gastar
 * pedidos en ello) y el reporte junta todos los días.
 */

export const STATE_VERSION = 1

/** `pending`: falta; `interrupted`: se cortó (cuota, Stop) y se vuelve a correr; `done`: tiene resultado. */
export type ItemStatus = 'pending' | 'interrupted' | 'done'

export interface RunItem {
  case: string
  rep: number
  status: ItemStatus
  attempts: number
  /** Último intento (ISO). */
  at?: string
  /** Resultado del caso (passed/failed/diverged/error) cuando está hecho. */
  outcome?: string
}

export interface RunPlan {
  provider: EvalProvider
  model: string
  /** `browser`: el navegador llama al proveedor; `server`: el backend local (Docker) lo llama. */
  via: 'browser' | 'server'
  size: string
  reps: number
  cases: string[]
}

export interface RunState extends RunPlan {
  version: number
  runId: string
  createdAt: string
  /** Días (AAAA-MM-DD, hora local) en que se trabajó en la corrida. */
  days: string[]
  items: RunItem[]
}

const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)

const pad = (n: number): string => String(n).padStart(2, '0')

/** Id de corrida: fecha y hora local, proveedor y modelo (`20261201-1530-gemini-gemini-3-5-flash-lite`). */
export function newRunId(plan: Pick<RunPlan, 'provider' | 'model'>, at = new Date()): string {
  const d = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}`
  return `${d}-${plan.provider}-${slug(plan.model)}`
}

/** Plan nuevo: cada caso × cada repetición, en orden de repetición (primero todos los casos una vez). */
export function newState(plan: RunPlan, runId: string, at = new Date()): RunState {
  const items: RunItem[] = []
  for (let rep = 1; rep <= plan.reps; rep++) for (const c of plan.cases) items.push({ case: c, rep, status: 'pending', attempts: 0 })
  return { version: STATE_VERSION, runId, createdAt: at.toISOString(), days: [], ...plan, items }
}

export const itemKey = (i: Pick<RunItem, 'case' | 'rep'>): string => `${i.case}-r${i.rep}`

/** Lo que queda por correr (interrumpidos incluidos), opcionalmente sólo de algunos casos. */
export function pending(s: RunState, only?: readonly string[]): RunItem[] {
  return s.items.filter((i) => i.status !== 'done' && (!only?.length || only.includes(i.case)))
}

export const isComplete = (s: RunState): boolean => s.items.every((i) => i.status === 'done')

function update(s: RunState, item: Pick<RunItem, 'case' | 'rep'>, patch: Partial<RunItem>): RunState {
  const key = itemKey(item)
  if (!s.items.some((i) => itemKey(i) === key)) throw new Error(`${key} is not part of run ${s.runId}`)
  return { ...s, items: s.items.map((i) => (itemKey(i) === key ? { ...i, ...patch } : i)) }
}

/** Empieza un intento: suma el intento y anota el día. */
export function markStarted(s: RunState, item: Pick<RunItem, 'case' | 'rep'>, at = new Date()): RunState {
  const day = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
  const cur = s.items.find((i) => itemKey(i) === itemKey(item))
  const next = update(s, item, { attempts: (cur?.attempts ?? 0) + 1, at: at.toISOString() })
  return next.days.includes(day) ? next : { ...next, days: [...next.days, day] }
}

export const markDone = (s: RunState, item: Pick<RunItem, 'case' | 'rep'>, outcome: string): RunState => update(s, item, { status: 'done', outcome })

export const markInterrupted = (s: RunState, item: Pick<RunItem, 'case' | 'rep'>): RunState => update(s, item, { status: 'interrupted', outcome: 'interrupted' })

export async function saveState(dir: string, s: RunState): Promise<void> {
  // Escritura atómica: un corte a mitad de camino no deja un state.json roto.
  const tmp = join(dir, 'state.json.tmp')
  await writeFile(tmp, JSON.stringify(s, null, 2) + '\n')
  await rename(tmp, join(dir, 'state.json'))
}

export async function loadState(dir: string): Promise<RunState> {
  const s = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8')) as RunState
  if (s.version !== STATE_VERSION || !Array.isArray(s.items)) throw new Error(`${dir}/state.json has an unknown format`)
  return s
}

/** La corrida a retomar: la indicada o la más reciente sin terminar del mismo proveedor y modelo. */
export async function findResumable(root: string, plan: Pick<RunPlan, 'provider' | 'model'>, runId?: string): Promise<{ dir: string; state: RunState } | null> {
  if (runId) {
    const dir = join(root, runId)
    return { dir, state: await loadState(dir) }
  }
  const names = (await readdir(root, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory()).map((d) => d.name)
  for (const name of names.sort().reverse()) {
    const state = await loadState(join(root, name)).catch(() => null)
    if (state && state.provider === plan.provider && state.model === plan.model && !isComplete(state)) return { dir: join(root, name), state }
  }
  return null
}
