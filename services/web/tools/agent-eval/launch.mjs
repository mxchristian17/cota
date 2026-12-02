#!/usr/bin/env node
/* global process, URL */
/**
 * Entrada de `npm run agent:eval:*`: corre `cli.ts` con el module runner de Vite y la configuración de la app (las
 * mismas transformaciones que usan los tests), sin dependencias extra.
 *
 * Uso: node tools/agent-eval/launch.mjs <live|replay|index|denylist> [opciones]
 */
import { fileURLToPath } from 'node:url'
import { createServer, createServerModuleRunner } from 'vite'

const root = fileURLToPath(new URL('../../', import.meta.url))
const server = await createServer({
  root,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
})
const runner = createServerModuleRunner(server.environments.ssr, { hmr: false })
try {
  await runner.import('/tools/agent-eval/cli.ts')
} catch (err) {
  process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`)
  process.exitCode = 1
} finally {
  await runner.close()
  await server.close()
}
