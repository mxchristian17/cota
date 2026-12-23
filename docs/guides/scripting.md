# Scripting Cota (`window.cota`)

A script on the Cota page (the browser console, a bookmarklet, an extension) can work on the drawing you have open
with `window.cota`: the same tools Cota's own agent uses, with the same rules. A program on your computer (Node, Python
or any MCP client) reaches the same tools through the Cota bridge, as shown [at the end](#from-node-through-the-mcp-bridge).

Running Cota without a browser (*headless*) is still an idea on the roadmap: scripts work on a drawing open in a tab.

## Quick start

Open Cota, open the browser console (F12 ▸ Console) and paste:

```js
// A plate, then undo it
const plate = await cota.run('RECTANGLE 0,0 @100,60\nCIRCLE 50,30 4')
console.log(plate.ok, plate.ids.length) // true 2
await cota.undo() // the whole batch goes away: one call, one undo step
```

With **Ask before running** (the default in the agent panel), Cota asks you before each batch, as it does with its
agent: the panel opens with a card that says *A script on this page (window.cota) asks*, a preview of the batch, and
**Run** and **Reject**. Choose **Run automatically** in the panel to let scripts run without asking.

## What you can call

| Method | Agent tool | What it does |
|---|---|---|
| `cota.run(script)` | `run_commands` | Runs a script of commands and inputs, as typed at the command line (one per line or separated by spaces). |
| `cota.query(filter?)` | `query_objects` | Lists objects: `{ types, layer, box: { min, max }, limit, offset }`. |
| `cota.describe(ids)` | `describe_object` | All the parameters of some objects (an id or a list); a 3D solid as its history, with the path of each parameter. |
| `cota.setParams(id, path, value)` | `set_params` | Changes one parameter of a 3D solid by its path (`height`, `0.1.radius`…). |
| `cota.undo(steps?)` | `undo` | Undoes the last steps (1 to 20). |
| `cota.call(tool, args?)` | any | Any tool of the catalog: `get_drawing`, `select`, `set_properties`, `measure`, `check_geometry`, `pick_edges`, `capture_view`, `list_regions`, `get_render_scene`, `edit_render_scene`, `edit_materials`, `edit_animation`, `render_preview`, `render_image`, `read_doc`. |
| `cota.tools()` | | The catalog: name, description and JSON Schema of each tool. |
| `cota.on(event, fn)`, `cota.off(event, fn)` | | Events (below). `on` returns the function that stops listening. |

`cota.version` is the version of Cota and `cota.apiVersion` the version of this API (it changes only if a method
changes in a way that breaks scripts).

Every method returns a promise of a result:

```ts
{ ok: boolean, text: string, ids: string[], warnings: string[], image?: string }
```

- `text` is what the agent reads: the transcript of the batch, the objects created or changed, the summary…
- `ids` are the objects the call created or changed; for `query`, the objects it listed.
- `warnings` are problems found in the geometry it created or changed (zero length, duplicates, out of scale…).
- `image` is a picture (a data URL): the view as PNG from `capture_view`, or a quick render as JPEG from `render_preview`.

A call that fails does not throw: it resolves with `ok: false` and the reason in `text`. Check `ok`.

## One call, one undo step

Each call that changes the drawing is exactly one step of **Undo** (Ctrl+Z), however many commands its batch has:
`run`, `setParams`, `set_properties` and `select` (a selection is a step too, as when you select by hand). Calls that
only read (`query`, `describe`, `get_drawing`, `measure`…) add none. `cota.undo()` is the same Undo as Ctrl+Z: it
undoes the last step of the drawing, also if it was yours.

## Approval and safety

`window.cota` follows the rules of Cota's agent, so a script on the page can do no more than the agent can:

- **Ask before running** asks you before each batch (`run`, `setParams`); **Run automatically** does not. Reading,
  selecting, changing properties and undoing never ask, as with the agent.
- Commands that act outside the drawing (save, export, open or import files, print, the clipboard, purge) always ask,
  also in **Run automatically**.
- Commands that drive the agent, the account or the application (`AGENT`, `PROMPT`, `LOGIN`, `CLOUD`, `OPTIONS`,
  `SCRIPT`…) never run: the batch stops there.
- The arguments are copied as plain JSON data and checked against the schema of the tool before anything runs (`NaN`
  and `Infinity` arrive as `null` and are refused).
- Calls run one at a time, in order, even if the script does not wait for them. While the agent is running a turn, or
  a batch waits for your OK in the panel, calls return `ok: false` with the reason: call again later.
- Scripts see and work on the whole drawing: they do not use or change the agent's context boxes. Nothing in
  `window.cota` reaches the agent's conversations or your API keys.
- `window.cota` is frozen and read-only: another script on the page cannot replace its methods.

## Events

```js
// Listen to changes
const off = cota.on('change', (e) => console.log('drawing changed, revision', e.revision))
cota.on('call', (e) => console.log(e.tool, e.ok ? 'ok' : 'failed', e.ids))
await cota.run('CIRCLE 0,0 5')
off()
```

| Event | When | Data |
|---|---|---|
| `call` | After each call of `window.cota`. | `{ tool, ok, ids }` |
| `change` | The drawing changed (by you, the agent or a script). The preview of a batch waiting for approval does not count. | `{ revision }` |
| `selection` | The selection changed. | `{ ids }` |

## Examples

Each example starts from an empty drawing.

```js
// Bolt circle
// Eight Ø8 holes on a Ø120 bolt circle, around a Ø80 bore, in one batch (one undo step).
const holes = Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 4
  return `CIRCLE ${(60 * Math.cos(a)).toFixed(3)},${(60 * Math.sin(a)).toFixed(3)} 4`
})
const flange = await cota.run(['CIRCLE 0,0 80', 'CIRCLE 0,0 40', ...holes].join('\n'))
if (!flange.ok) throw new Error(flange.text)
```

```js
// Color the small holes
await cota.run('CIRCLE 0,0 4\nCIRCLE 20,0 4\nCIRCLE 40,0 10')
const found = await cota.query({ types: ['CIRCLE'] })
// describe gives one JSON object per line (3D solids: their history instead).
const circles = (await cota.describe(found.ids)).text.split('\n').map((line) => JSON.parse(line))
const small = circles.filter((c) => c.props.radius < 5).map((c) => c.id)
await cota.call('set_properties', { ids: small, color: '#ff0000' })
```

```js
// Change a solid by its parameters
const box = await cota.run('BOX 0,0,0 40,30,0 20')
const id = box.ids[0]
console.log((await cota.describe(id)).text) // … BOX origin=0,0,0 width=40 depth=30 height=20
await cota.setParams(id, 'height', 35) // one undo step; fillets and chamfers above find their edges again
```

```js
// Failures are results
const refused = await cota.run('OPTIONS')
console.log(refused.ok, refused.text) // false … OPTIONS is not allowed for the agent: it changes the application settings.
const wrong = await cota.setParams('nope', 'height', '35')
console.log(wrong.text) // Invalid arguments for set_params: value must be a number, got string.
```

## From Node: through the MCP bridge

A program on your computer drives Cota through the **Cota bridge**, `cota-mcp.mjs` (see
[External agents](../external-agents.md) to get it): the program starts the bridge and speaks
[MCP](https://modelcontextprotocol.io) to it over stdin and stdout, and Cota, with **External agent** turned on in
the agent panel (⚙), runs each call on the open drawing. The calls are the same tools as `window.cota`, with the same
approval: the first time, Cota asks you to allow the bridge (it shows the session code the bridge prints), and with
**Ask before running** each batch waits for your OK.

Save this script next to `cota-mcp.mjs` and run `node cota-script.mjs` (Node 18 or later, no dependencies):

```js
// cota-script.mjs — draws a flange on the drawing open in Cota, through the Cota bridge (MCP over stdio).
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const bridgeFile = process.env.COTA_BRIDGE ?? fileURLToPath(new URL('./cota-mcp.mjs', import.meta.url))
// The bridge prints its session code on stderr: Cota shows the same code when it asks you to allow it.
const bridge = spawn(process.execPath, [bridgeFile, '--port', process.env.COTA_PORT ?? '7468'], { stdio: ['pipe', 'pipe', 'inherit'] })
const replies = new Map()
let nextId = 1
createInterface({ input: bridge.stdout }).on('line', (line) => {
  const msg = JSON.parse(line)
  replies.get(msg.id)?.(msg)
  replies.delete(msg.id)
})
const send = (msg) => bridge.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n')
const rpc = (method, params) =>
  new Promise((resolve) => {
    const id = nextId++
    replies.set(id, resolve)
    send({ id, method, params })
  })

/** Calls a Cota tool and returns its text; throws if it failed. */
async function call(name, args = {}) {
  const { result, error } = await rpc('tools/call', { name, arguments: args })
  const text = error?.message ?? result.content.find((c) => c.type === 'text')?.text ?? ''
  if (error || result.isError) throw new Error(`${name}: ${text}`)
  return text
}

try {
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'cota-script', version: '1.0.0' } })
  send({ method: 'notifications/initialized' })
  // Waits up to 15 s for Cota to connect, then says what to do.
  const holes = Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI) / 3
    return `CIRCLE ${(45 * Math.cos(a)).toFixed(3)},${(45 * Math.sin(a)).toFixed(3)} 5`
  })
  console.log(await call('run_commands', { script: ['CIRCLE 0,0 60', 'CIRCLE 0,0 25', ...holes].join('\n') }))
  console.log(await call('query_objects', { types: ['CIRCLE'], limit: 3 }))
} finally {
  bridge.kill()
}
```

The bridge only listens on `127.0.0.1` and only the Cota tab you allowed can answer it. An MCP client library
(`@modelcontextprotocol/sdk` for Node or `mcp` for Python) can replace the few lines of `rpc`.

## Limits

- A tab with Cota open is needed (headless is an idea on the roadmap).
- `window.cota` does not offer `set_context_boxes` (the context boxes belong to the agent's conversation) nor the
  agent's sub-agents.
- In **Ask before running**, the preview of a large batch may be skipped: the card then shows only its text.
- `cota.undo()` and Ctrl+Z share one history: if you edit the drawing while a script runs, `undo` may undo your step.

**See also:** [Modeling agent](agent.md) · [External agents](../external-agents.md)
