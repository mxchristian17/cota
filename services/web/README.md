# services/web — the CAD app

The Cota web app: the whole CAD engine and its user interface. TypeScript, React, Vite, Three.js,
three-bvh-csg and Zustand.

```bash
npm install
npm run dev          # http://localhost:5173
```

| Script | What it does |
| --- | --- |
| `npm run dev` | Development server with hot reload (proxies `/api` to `http://localhost:8000`) |
| `npm run build` | Type-check and build the static site into `dist/` |
| `npm run preview` | Serve the built site |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright; run `npx playwright install chromium` once) |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run agent:eval:live` | Run the AI agent evaluation live with free-tier keys and record one video per case (local only, Linux; see [tools/agent-eval](tools/agent-eval/README.md)) |
| `npm run agent:eval:replay` | Replay the recorded agent answers in the browser, optionally recorded (`--record`) |
| `npm run agent:eval:index` | Copy the light index of a run (manifest, report, thumbnails; no videos) to another folder |
| `npm run agent:eval:denylist` | Regenerate the hashed list of names the agent must not mention (`src/agent/eval/denylist.hashes.ts`) |

Build without the optional server (no login, files only): `VITE_CLOUD=off npm run build`. Serve from a
subfolder: `COTA_BASE=/cota/ npm run build`.

- `src/core/` — the CAD engine (document, commands, geometry, snapping, dimensions, layouts, file formats, PDF).
  Most of it has no React or Three.js dependency and is tested headless.
- `src/render/` — Three.js viewports, cameras and boolean evaluation.
- `src/ui/` — React components.
- `src/store/store.ts` — application state; connects the UI, the engine and the viewports.
- `src/agent/` — the AI agent: provider presets and adapters (`providers.ts`; Z.ai's GLM retries network failures,
  `NETWORK_RETRY_MS`), tool loop, tools, geometry checks (`checks.ts`), error classes (`errors.ts`),
  tool argument validation (`validate.ts`), the model table (`models.ts`), the batch preview on a copy of the
  drawing (`preview.ts`, drawn by `render/agentOverlay.ts`), the turn cards (`turns.ts`, `ui/AgentTurnCard.tsx`),
  the policy for sensitive commands (`policy.ts`) and the pairing with the external agent bridge (`external.ts`).
  Context boxes (`context.ts`) limit what the agent reads of a large drawing: they live in the conversation's `meta`,
  the user sets them with AGENTBOX (`core/agentBridge.ts`) or the chips of `ui/AgentContextBar.tsx`, the agent with
  `set_context_boxes`, and the views draw them (`render/agentOverlay.ts`).
  Solids are read and changed by their parameters (`params.ts`): `describe_object` gives the history with a path per
  node, `pick_edges` the edge reference points and `set_params` runs SOLIDPARAM (`core/editing/solidParams.ts`),
  whose fillets and chamfers find their edges again by signature (`reanchorEdge` in `core/editing/topology.ts`).
  Agent turns go to TRACEBACK as `agent` events (`traceAgent` in `core/session/traceLog.ts`) and each batch as the
  store action `runAgentScript`; `tools/replay-traceback.mjs` replays them, one undo step per turn.
  Sub-agents (`subagents.ts`): with at least one model profile (`ui/AgentProfiles.tsx`; in server mode saved with
  `PUT /ai/profiles` and sent as `profile` to `/agent/step`) the agent gets `delegate`, up to 3 sub-agents at once,
  one level deep (no `delegate` or `undo`), capped at 12 model calls and 150,000 tokens each. Their model calls run in
  parallel; every tool, approval and preview goes through the turn's queue (`scheduler.ts`), one at a time. Each one
  shows as a collapsible thread (`ui/AgentThread.tsx`).
  The scripting API (`scriptingApi.ts`) publishes `window.cota` from `main.tsx` (`installScriptingApi`: a frozen,
  read-only property). `createScriptingApi(deps)` is pure (tests build it on the engine with
  `src/test/scriptingHarness.ts`); `scriptingDeps()` in `agentStore.ts` connects it to the app: the drawing without
  context boxes (`browserHost(false)`), the panel's mode and its approval card (`askOutside`, shared with the
  bridge), and `change`/`selection` events from the store (`watchDrawing`, silent during the *Ask* preview). Calls
  run one at a time, never during an agent turn or a pending approval, and go to TRACEBACK with `source: "script"`.
  The guide's examples run in `scriptingGuide.test.ts`.
- `src/agent/eval/` — the AI agent evaluation set: 38 cases with automatic checks, replayed by `npm test` from
  recorded answers (no network, no keys).
- `tools/agent-eval/` — the live runner and recorder for that set.

See [architecture](../../docs/architecture.md) and [self-hosting](../../docs/self-hosting.md) for the
environment variables.
