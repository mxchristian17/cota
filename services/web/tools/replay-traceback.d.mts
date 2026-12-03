// Tipos de `replay-traceback.mjs` para importarlo desde las pruebas e2e.
import type { Page } from '@playwright/test'

export interface TraceFile {
  events: Array<{ time: string; a: string; args: unknown[] }>
  doc: unknown
}
export function parseTrace(text: string): TraceFile
export function replayInPage(page: Page, trace: TraceFile, pauseMs?: number): Promise<{ doc: unknown; notes: string[]; agent: string[] }>
