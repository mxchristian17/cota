import { makeEngine } from '../../test/engineHarness'
import type { DocumentData } from '../../core/document/types'
import { CASES } from './cases'
import { SEPARATE_DAY, type EvalCase } from './cases/types'
import { plantSeed, runEvalCase, type EvalOutcome, type HarnessOptions } from './harness'
import { CassetteReplay, type Cassette } from './replayProvider'

/**
 * Lo que la corrida en vivo y el replay grabable (`tools/agent-eval/`) toman del harness, para que el navegador y la
 * eval de CI midan igual:
 * - `seedDocument`: el dibujo inicial del caso, que el runner abre en la app antes de grabar;
 * - `judgeCassette`: el veredicto. Lo que el modelo respondió en el navegador queda en un cassette y se reproduce con
 *   el harness (mismo motor, mismas verificaciones que `eval.replay.test.ts`). Si el navegador y el harness no
 *   coinciden, el caso queda `diverged`.
 */

export function caseById(id: string): EvalCase | undefined {
  return CASES.find((c) => c.id === id)
}

/**
 * Casos por id (en el orden pedido) o todos menos los de días aparte (los de sub-agentes: se piden por
 * id); avisa de los que no existen.
 */
export function selectCases(ids: readonly string[]): EvalCase[] {
  if (!ids.length) return CASES.filter((c) => !SEPARATE_DAY.has(c.category))
  const missing = ids.filter((id) => !caseById(id))
  if (missing.length) throw new Error(`Unknown case(s): ${missing.join(', ')}`)
  return ids.map((id) => caseById(id)!)
}

/** Dibujo inicial del caso (semilla) como lo guarda la app: el runner lo abre en el navegador. */
export async function seedDocument(c: EvalCase, opts: HarnessOptions = {}): Promise<DocumentData> {
  const h = makeEngine()
  await plantSeed(h, c.seed, opts)
  return h.doc.toJSON()
}

/** Veredicto de un caso a partir de lo que respondió el modelo (el cassette grabado en el navegador). */
export function judgeCassette(c: EvalCase, cassette: Cassette, opts: HarnessOptions = {}): Promise<EvalOutcome> {
  return runEvalCase(c, new CassetteReplay(cassette), opts)
}
