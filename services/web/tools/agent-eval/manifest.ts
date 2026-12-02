import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Manifiesto de una corrida en vivo: un registro por caso y repetición con lo necesario para elegir videos de
 * muestra (resultado, duración, candidato automático y valoración manual). Va en la carpeta de la corrida
 * (`manifest.json` y `manifest.md`) junto con `report.md`; el índice liviano (sin videos) se copia a la carpeta de
 * índice que se configure (`writeIndex`).
 */

export const MANIFEST_VERSION = 1

/** Resultado del caso: los de la eval más `interrupted` (cuota, Stop o un corte de la corrida). */
export type RecordStatus = 'passed' | 'failed' | 'diverged' | 'error' | 'interrupted'

export interface Rating {
  /** Valoración manual de 1 a 5 (vacía hasta que alguien mira el video). */
  stars: number | null
  note: string
}

export interface ManifestRecord {
  runId: string
  /** Fecha y hora del intento (ISO). */
  date: string
  commit: string
  appVersion: string
  /** Marca que mostró la app (título de la página). */
  brand: string
  provider: string
  model: string
  via: 'browser' | 'server' | 'replay'
  case: string
  title: string
  category: string
  rep: number
  prompt: string
  status: RecordStatus
  /** Verificaciones que pasaron sobre el total. */
  score: { passed: number; total: number }
  calls: number
  tokens: { input: number; output: number }
  toolErrors: number
  /** Duración del video (o del turno si no hubo video), en segundos. */
  durationSec: number
  /** Ruta del video relativa a la carpeta de grabaciones (`COTA_REC_DIR`), o null si no quedó. */
  video: string | null
  videoSha256: string | null
  thumb: string | null
  size: string
  /** Guardas violadas (`kind@where: lo encontrado`; nunca keys ni emails). */
  guards: string[]
  /** El caso está marcado como apto para video. */
  videoCase: boolean
  /** Candidato automático para video de muestra. */
  showcase: boolean
  rating: Rating
  detail?: string
}

export interface Manifest {
  version: number
  runId: string
  records: ManifestRecord[]
}

export const SHOWCASE_MIN_SEC = 20
export const SHOWCASE_MAX_SEC = 240

/** Candidato: apto para video, pasó, sin errores de herramientas, sin guardas violadas, con video de 20 s a 4 min. */
export function isShowcase(r: Pick<ManifestRecord, 'status' | 'toolErrors' | 'guards' | 'durationSec' | 'video' | 'videoCase'>): boolean {
  return r.videoCase && r.status === 'passed' && r.toolErrors === 0 && r.guards.length === 0 && !!r.video && r.durationSec >= SHOWCASE_MIN_SEC && r.durationSec <= SHOWCASE_MAX_SEC
}

export async function sha256File(path: string): Promise<string> {
  const h = createHash('sha256')
  for await (const chunk of createReadStream(path)) h.update(chunk as Buffer)
  return h.digest('hex')
}

export const recordKey = (r: Pick<ManifestRecord, 'case' | 'rep'>): string => `${r.case}-r${r.rep}`

/** Agrega o reemplaza el registro del caso y repetición, conservando la valoración manual si ya la tenía. */
export function upsert(m: Manifest, r: ManifestRecord): Manifest {
  const old = m.records.find((x) => recordKey(x) === recordKey(r))
  const rec = old && (old.rating.stars !== null || old.rating.note) ? { ...r, rating: old.rating } : r
  const records = [...m.records.filter((x) => recordKey(x) !== recordKey(r)), rec].sort((a, b) => a.rep - b.rep || a.case.localeCompare(b.case))
  return { ...m, records }
}

/** Valoraciones manuales de `from` sobre los registros de `into` (el índice se edita a mano y no se pisa). */
export function keepRatings(into: Manifest, from: Manifest | null): Manifest {
  if (!from) return into
  const rated = new Map(from.records.filter((r) => r.rating.stars !== null || r.rating.note).map((r) => [recordKey(r), r.rating]))
  return { ...into, records: into.records.map((r) => (rated.has(recordKey(r)) ? { ...r, rating: rated.get(recordKey(r))! } : r)) }
}

const pct = (n: number, d: number): string => (d ? `${Math.round((100 * n) / d)} %` : '—')
const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ')

export function manifestMarkdown(m: Manifest): string {
  const rows = m.records.map((r) =>
    [
      r.case,
      String(r.rep),
      r.status,
      `${r.score.passed}/${r.score.total}`,
      String(r.calls),
      String(r.tokens.input + r.tokens.output),
      `${Math.round(r.durationSec)} s`,
      r.showcase ? 'sí' : '',
      r.rating.stars === null ? '' : `${r.rating.stars}/5`,
      r.video ? `\`${r.video}\`` : '',
      cell(r.guards.join('; ')),
    ].join(' | '),
  )
  return [
    `# Corrida ${m.runId}`,
    '',
    'Generado por la eval del agente. `showcase` = candidato automático; `rating` se completa a mano en `manifest.json`.',
    '',
    '| Caso | Rep. | Resultado | Verif. | Llamadas | Tokens | Duración | Candidato | Valoración | Video | Guardas |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r} |`),
    '',
  ].join('\n')
}

/** Reporte de la corrida con los números del criterio de calidad: al menos una repetición y todas. */
export function runReport(m: Manifest, info: { provider: string; model: string; reps: number; cases: string[]; days: string[] }): string {
  const byCase = new Map<string, ManifestRecord[]>()
  for (const r of m.records) byCase.set(r.case, [...(byCase.get(r.case) ?? []), r])
  const finished = info.cases.filter((c) => (byCase.get(c) ?? []).filter((r) => r.status !== 'interrupted').length >= info.reps)
  const anyPass = finished.filter((c) => byCase.get(c)!.some((r) => r.status === 'passed'))
  const allPass = finished.filter((c) => byCase.get(c)!.filter((r) => r.status !== 'interrupted').every((r) => r.status === 'passed'))
  const done = m.records.filter((r) => r.status !== 'interrupted')
  const avg = (f: (r: ManifestRecord) => number): string => (done.length ? (done.reduce((s, r) => s + f(r), 0) / done.length).toFixed(1) : '—')
  const count = (s: RecordStatus): number => m.records.filter((r) => r.status === s).length
  return [
    `# Reporte de la corrida ${m.runId}`,
    '',
    `- Proveedor y modelo: ${info.provider} · \`${info.model}\``,
    `- Días: ${info.days.join(', ') || '—'}`,
    `- Casos terminados: ${finished.length} de ${info.cases.length} (× ${info.reps} repeticiones)`,
    `- Pasan en al menos una repetición: ${anyPass.length} (${pct(anyPass.length, finished.length)})`,
    `- Pasan en todas las repeticiones: ${allPass.length} (${pct(allPass.length, finished.length)})`,
    `- Resultados: ${count('passed')} passed, ${count('failed')} failed, ${count('diverged')} diverged, ${count('error')} error, ${count('interrupted')} interrupted`,
    `- Promedio por caso: ${avg((r) => r.calls)} llamadas, ${avg((r) => r.tokens.input + r.tokens.output)} tokens, ${avg((r) => r.durationSec)} s`,
    `- Candidatos para muestra: ${m.records.filter((r) => r.showcase).length}`,
    '',
  ].join('\n')
}

export async function readManifest(path: string): Promise<Manifest | null> {
  try {
    const m = JSON.parse(await readFile(path, 'utf8')) as Manifest
    return m.version === MANIFEST_VERSION && Array.isArray(m.records) ? m : null
  } catch {
    return null
  }
}

export async function writeManifest(dir: string, m: Manifest, report: string): Promise<void> {
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(m, null, 2) + '\n')
  await writeFile(join(dir, 'manifest.md'), manifestMarkdown(m))
  await writeFile(join(dir, 'report.md'), report)
}

/** Miniaturas que se copian al índice (más grandes no: el índice está en git). */
export const THUMB_MAX_BYTES = 50 * 1024

/**
 * Copia el índice liviano de una corrida (manifiesto, reporte y miniaturas chicas) a `<indexDir>/<run-id>/`. Los
 * videos nunca se copian: el manifiesto los nombra relativos a la carpeta de grabaciones. Las valoraciones hechas a
 * mano en el índice se conservan.
 */
export async function writeIndex(runDir: string, indexDir: string): Promise<{ dir: string; thumbs: number }> {
  const m = await readManifest(join(runDir, 'manifest.json'))
  if (!m) throw new Error(`${runDir} has no manifest.json`)
  const dir = join(indexDir, m.runId)
  await mkdir(join(dir, 'thumbs'), { recursive: true })
  const merged = keepRatings(m, await readManifest(join(dir, 'manifest.json')))
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(merged, null, 2) + '\n')
  await writeFile(join(dir, 'manifest.md'), manifestMarkdown(merged))
  await copyFile(join(runDir, 'report.md'), join(dir, 'report.md')).catch(() => undefined)
  let thumbs = 0
  for (const name of await readdir(join(runDir, 'thumbs')).catch(() => [] as string[])) {
    const src = join(runDir, 'thumbs', name)
    if (!name.endsWith('.jpg') || (await stat(src)).size > THUMB_MAX_BYTES) continue
    await copyFile(src, join(dir, 'thumbs', name))
    thumbs++
  }
  return { dir, thumbs }
}
