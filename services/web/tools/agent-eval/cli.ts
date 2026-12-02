import { main } from './run'

/** Entrada de `npm run agent:eval:*` (por `launch.mjs`): el primer argumento elige el comando. */
process.exitCode = await main(process.argv.slice(2))
