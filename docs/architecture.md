# Architecture

Cota is a **thick client with an optional thin server**. The whole CAD engine (document, commands,
geometry, snapping, rendering, booleans, dimensions, layouts, file formats and PDF) runs in the browser. The
Python server only stores users and drawings, converts DWG and calls LLMs.

```mermaid
flowchart TB
  subgraph Browser["Browser — services/web (TypeScript, React, Three.js)"]
    UI["ui/ (React)<br/>menus · command line · palettes · dialogs · status bar · unfolded view cube"]
    ST["store/store.ts (Zustand)<br/>app state, undo/redo, files, viewports"]
    subgraph Core["core/ — framework-free, unit-tested without a DOM"]
      DOC["document/ — DocumentModel (JSON)"]
      CMD["commands/ — CommandEngine + 240 commands"]
      GEO["geom/ · editing/ · snap/ · ucs · view"]
      ANN["dimension/ · hatch/ · text/ · linetype/ · fields/"]
      LAY["layout/ · drawing/ · projection/"]
      IO["io/ — DXF · OBJ · PDF · local files · API client"]
    end
    R["render/ — Viewport, CameraController, CSG (three-bvh-csg)"]
  end
  subgraph Server["Optional server — services/api (FastAPI)"]
    API["routers: auth · documents · config · convert · ai"]
    SVC["services + SQLModel"]
    DB[("SQLite / PostgreSQL")]
    DWG["LibreDWG (external programs)"]
  end
  UI <--> ST
  ST <--> Core
  ST <--> R
  R <--> Core
  IO -- "REST JSON, same origin /api" --> API
  API --> SVC --> DB
  SVC --> DWG
```

## Repository layout

```text
services/web/          Web app (the CAD)
  src/core/            CAD engine, no React or Three.js dependencies in most modules
  src/render/          Three.js viewports, cameras, CSG evaluation
  src/ui/              React components
  src/store/store.ts   Application state and the glue between UI, engine and renderer
  tests/e2e/           Playwright end-to-end tests
services/api/          Optional server
  app/routers/         HTTP endpoints
  app/services/        Business logic (documents, auth, DWG, the agent's model calls)
  app/models/          SQLModel tables
  alembic/             Database migrations
  tests/               pytest
docs/                  Documentation
examples/              Sample drawings
```

## The document

`core/document/` holds the **DocumentModel**: the single source of truth, serialized as JSON in `.cota`
files and in the database. It contains layers, linetypes, UCSs, named views, dimension and multileader
styles, block definitions, layouts (paper space with their entities and page setup), system variables and the
model-space entities.

Entities are **parametric**: a `CIRCLE` stores center, radius and normal; a `SOLID3D` stores a tree of
operations (`BOX`, `CYLINDER`, `EXTRUDE`, `REVOLVE`…, combined by `UNION` / `SUBTRACT` / `INTERSECT` and
modified by `FILLETEDGE` / `CHAMFEREDGE`). Meshes are never stored; they are recomputed deterministically when
a drawing is opened. Every change increments `doc.revision`, which is how the renderer knows it has to redraw.

Other entity types are `LINE`, `ARC`, `POLYLINE` (with bulges and widths), `RECTANGLE`, `ELLIPSE`, `SPLINE`,
`TEXT` (single-line and multiline), `HATCH`, `INSERT` (block references, also used for drawing views), `ATTDEF`,
`DIMENSION` (including leaders), `VIEWPORT`, `SHADE` (shaded drawing views) and `MESH3D` (imported meshes).

## The command engine

`core/commands/CommandEngine.ts` is a small interpreter. A command is an object with a name, aliases, a
description and an async `run(ctx)` function:

```ts
export const circleCommand: Command = {
  name: 'CIRCLE',
  aliases: ['C'],
  description: 'Draw a circle: center + radius/Diameter, 3P, 2P or Ttr',
  async run(ctx) {
    const center = await ctx.getPoint('Specify center point for circle or [3P/2P/Ttr]: ', { keywords: ['3P', '2P', 'Ttr'] })
    // …
    ctx.doc.addEntity({ type: 'CIRCLE', layer: ctx.currentLayerId(), props: { center, radius } })
  },
}
```

`ctx.getPoint`, `getDistance`, `getAngle`, `getString`, `getSelection` and their variants suspend the command
until the user answers, by typing or by clicking. The engine resolves the input in one pipeline: coordinate
parsing (`coords.ts`, UCS-aware), object snaps, ortho and tracking, selection sets and keyword matching.
Commands also receive `ctx.app`, a narrow interface to the application (views, files, dialogs).

To add a command:

1. Create it in `core/commands/impl/`.
2. Register it in `core/commands/registry.ts`.
3. Add it to a menu in `core/ui/menus.ts`.
4. Write unit tests with the engine harness (`src/test/engineHarness.ts`), which runs commands headless with
   scripted input.
5. Regenerate the reference: `UPDATE_DOCS=1 npx vitest run commandsDoc`.

`HELP` and the command reference are generated from the registry, so they are always in sync.

**Undo/redo** works by document snapshots taken around every command that changes the document. View changes
are recorded in the same history.

## Rendering

`render/Viewport.ts` owns a Three.js scene per viewport. It runs a render loop that re-syncs the scene when
`doc.revision` changes, so commands never talk to the renderer directly. It also handles picking (raycasting
plus screen-space tests), grips, the crosshair, snap glyphs and previews of the command in progress.

- **Cameras** (`CameraController`): orthographic and perspective around an orbit target; standard and
  named views; zoom history.
- **Booleans** (`render/csg.ts`): the solid tree is evaluated with three-bvh-csg and cached by content.
  Fillets and chamfers of edges derive the topology from the mesh (`core/editing/topology.ts`) and add or
  subtract swept tools.
- **Solid history** (`core/editing/solidHistory.ts`): the solid tree read as ordered operations. The `suppressed`
  and `rolledBack` flags live inside the tree, so every transform keeps them; `activeSolid`
  (`core/editing/solidActive.ts`) gives the tree that is evaluated by the mesh, the topology and the exact kernel
  (the same object when nothing is flagged, so cache keys do not change). A kernel failure carries the path of the
  node that failed. Parameters are read from the geometry of each node (`solidParams.ts`, `solidShape.ts`) and never
  stored apart, so they work in older files and stay right after moving or rotating the solid. `solidSketch.ts` turns
  an operation into 2D entities and back; an open edit lives in the document (`featureEdit`), so it is saved and undone
  like everything else.
- **Visual styles:** wireframe 2D/3D, hidden, shaded and shaded with edges, per viewport.
- **Snapping** (`core/snap/`) is measured in screen pixels through the camera projection, so it works on 3D
  geometry in any view.
- **Large drawings:** lines, arcs, text strokes and dimensions without a TrueType font are merged into a few batched
  buffers per color and draw order, so a drawing of 500,000 objects is a handful of draw calls; selected objects are
  drawn on top as an overlay without rebuilding the batches. `DocumentModel` keeps a lazy id → entity index (rebuilt
  when the spaces being searched change), so a command on 10,000 objects no longer scans every list per object.
  Opening adopts the freshly parsed file without copying it, saving serializes without a deep copy, and the scene is
  emptied in linear time (`render/sceneClear.ts`). Texts and dimensions with a TrueType font keep their HTML labels
  in place: a pick recolors them (`TextLabel.sel`) and draws the picked geometry on top, and `takeChildren` moves the
  new objects to the highlight in one step. Silhouettes of 3D solids are cached per part and reused while the view
  and the part's mesh or topology stay the same.

## Annotation and drawing production

- `core/dimension/`: dimension geometry, formatting, styles (`DIM*` variables and overrides, the included IRAM and
  ISO styles), standard symbols and ISO 286 classes in the dimension text (`symbols.ts`), associativity and automatic
  dimensioning (`autodim.ts`). Geometric tolerance frames and datum symbols are dimensions with `dimType`
  `TOLERANCE` or `DATUM`: `gdt.ts` (pure) parses and writes the classic DXF frame text (six cells per row) and lays out
  the frame; `dimGeometry.ts` (`gdtParts`) draws it, and `io/dxfDim.ts` writes the native `TOLERANCE` entity with
  Cota XDATA for the leader and the datum symbol.
- `core/hatch/`: boundary detection with islands, pattern library and fills.
- `core/text/`: single-line and multiline text with a stroke font for exact output.
- `core/layout/`: paper sizes, page setup, viewport scaling and clipping, templates and the title block.
- `core/drawing/` and `core/projection/`: drawing views from the 3D model — orthographic projection with
  visible and hidden edges, silhouettes, shading.
- `core/io/pdf.ts`: a dependency-free vector PDF writer; `layoutPlot.ts` plots a sheet at 1:1 with
  viewport clipping, lineweights and plot styles.

## Interface, preferences and the installable app

- **Toolbars:** `core/ui/toolbars.ts` defines the 23 toolbars as data (buttons are command macros, Object Snap
  buttons are transparent overrides, combos for layer, linetype and dimension style). `core/ui/toolbar.ts` holds the
  pure docking logic (several toolbars per edge, order, floating position) and `ui/Toolbar.tsx` renders the docks,
  floating toolbars, the context menu and the TOOLBAR dialog. Icons are hand-drawn SVG in `ui/icons.ts`.
- **Properties palette:** `core/editing/propertyGrid.ts` (pure) builds, for the selection and the chosen type, the
  type selector with counts and the categories (General, Geometry, Text, Pattern, Attributes, Misc) with `*VARIES*`;
  the fields of each type come from `entityFields` (`core/editing/props.ts`). An editable row always changes
  something: derived values, the linetype of objects that do not draw one and anything on a locked layer are
  read-only, and `fieldError` rejects invalid values. The store applies an edit to every object with
  `setEntitiesField` / `setEntitiesCommon`, which try it on copies first: no change adds no undo step, a change adds
  one. `ui/PropertiesPanel.tsx` only draws the grid.
- **Preferences:** `core/ui/prefs.ts` stores the interface and display setup in `localStorage` with a timestamp;
  with a session, the same object goes to `PUT /config`, and at sign-in the most recent copy wins.
- **Documentation site:** `tools/docsSite.ts` is a Vite plugin that turns the Markdown of `docs/` into static pages
  under `/docs/` (side navigation from `docs/SUMMARY.md`, search index, GitHub-style anchors), separate from the app:
  no React and no engine code. `npm run dev` serves the same pages. `docs/commands.md` is generated from the command
  registry by `commandsDoc.test.ts`.
- **App:** `public/manifest.webmanifest` makes it installable; `tools/serviceWorker.ts` is a Vite plugin that emits
  `sw.js` at build time with the list of that build's files (registered only in production). `ui/appWindow.ts`
  handles the install prompt and full screen (Fullscreen API with Keyboard Lock for <kbd>Esc</kbd>).

## Files and storage

- `core/io/dxf*.ts` and `core/io/obj.ts` read and write DXF and OBJ in the browser. The DXF writer produces R2000
  with handles: `core/io/dxfStructure.ts` builds the block records, the BLOCKS section, the layout dictionary and the
  handle and owner of every record, so blocks go as BLOCK/INSERT with their attributes and each layout as a LAYOUT
  with its paper space and VIEWPORTs. DWG is written from that DXF in the browser (`dxfTextToDwg` in
  `core/io/dwg.ts`), with the LibreDWG conversion on the server as a fallback. The store picks native blocks and
  layouts or the expanded drawing with `BLOCKEXPORT`.
- STEP is read and written by the exact kernel (OpenCascade in WebAssembly) in a worker (`core/io/step.worker.ts`).
  `stepRead.ts` turns the XCAF document into blocks, block references and exact solids. For export,
  `core/io/stepTree.ts` (pure, no kernel) builds the assembly from the drawing: one definition per block with 3D
  content, bottom-up, with its own solids and its components (rigid placements; a block reference with scale or
  mirror is expanded in place), plus the loose solids, each with the color seen in Cota. `stepWrite.ts` writes one
  XCAF part or assembly per definition, shared by its instances, under a root named after the drawing.
- `core/assembly/structure.ts` (pure) gives the component tree, the block counts with nested references multiplied
  (`BCOUNT`) and the parts list with its CSV; `ui/AssemblyDialog.tsx` (`ASSEMBLY`) selects, isolates or hides the
  top-level block references through `core/editing/isolation.ts`.
- Joints (`JOINT`): `core/assembly/jointRefs.ts` turns a picked face, edge or point of a component into a plane, axis
  or point; `core/assembly/jointSolver.ts` (pure) places the components: in sequence for chains and trees (exact for
  frame joints, the smallest move for constraints), then Levenberg–Marquardt for loops, and reports redundant or
  conflicting joints. `core/assembly/joints.ts` reads the components and joints of the drawing (`joints` and
  `grounded` in the document) and writes the new block reference matrices in one undo step; the `ASSEMBLY` dialog
  edits the joint values live.

```mermaid
flowchart LR
  pick[JOINT: face, edge or point] --> refs[jointRefs: plane / axis / point]
  refs --> doc[(Drawing: joints, grounded)]
  dlg[ASSEMBLY: angle, offset] --> doc
  doc --> solver[jointSolver: sequential + LM]
  solver --> mats[Block reference matrices, one undo step]
```
- External references (`XATTACH`, `XREF`): a block definition with `xref` (path, path type, Attachment/Overlay, the
  file found, its date and size) keeps the link and a copy of the content. `core/io/xref.ts` resolves the path
  (relative, full from the root of the working folder, or only the name) and `core/io/xrefLink.ts` (pure) reads a
  `.cota`, DWG, DXF or STEP source into the definition with `PART|layer` layers and `PART|block` blocks, keeping the
  block references and their joints. `store/xrefs.ts` reloads on open and watches the files (date and size, only while
  there are references loaded from the working folder and the tab is visible). `EXPORT` writes a reference to a DWG or
  DXF as an external reference (block flags 4/8 and its path) and the others as ordinary blocks.
- Animations (`ANIMATE`): `core/animation/timeline.ts` (pure) evaluates an animation at a time `t`: joint values,
  camera orbit or a path through saved views, and the explode factor, from keyframes with easing and repeat.
  `core/animation/apply.ts` solves every frame from the starting positions with the joint solver, so a frame is the
  same whether it is played, scrubbed or exported. `store/animation.ts` plays the preview without undo steps and puts
  the parts and the camera back when it stops. Video export draws the frames one by one through the viewport's
  capture methods (waiting for the exact solids of the moved parts) and encodes them in the browser:
  `core/animation/gif.ts` (palette per frame, LZW) or `core/animation/video.ts` (WebM with `MediaRecorder`).

```mermaid
flowchart LR
  anim[(Drawing: animations)] --> tl[timeline: values at t]
  tl --> apply[apply: solve joints, explode]
  apply --> view[Viewport: preview frame]
  view -->|capture| enc{Encoder}
  enc --> gif[GIF]
  enc --> webm[WebM]
```
- **Rendering** (`RENDER`): `src/render/realistic/` turns the model into plain arrays (triangles, UVs in meters, rounded
  edges) and talks to an engine through the `RenderEngine` interface. `engines/webgpu` is a workspace package with its
  own version of three.js: a WebGPU path tracer with Open Image Denoise. `engineGl.ts` is the WebGL 2 fallback, and
  `denoiseGl.ts` runs Open Image Denoise there, with the network for guides without noise
  (`denoise-guided.tza`): `denoiseNet.ts` reads the weights and cuts the image into
  tiles, and `denoiseGuides.ts` draws the color and normals that guide it. Both engines load
  the first time a picture is asked for. The light (studio, sky, night) and the library textures are calculated; the
  photo environments (`public/render/hdri/`) are fetched from the same origin when chosen. The **Scene** view is the
  `Viewport` of the model with handles for cameras, lights and the environment (`render/scene/handles.ts`): the engine
  starts only for a preview or a final image, and is released when the view closes. `convert.ts` keeps equal parts once, in local coordinates; `prepare.worker.ts` rounds the edges and
  calculates textures and sky outside the page, and `budget.ts` sets the limits of each device. The library samples in
  `public/render/library/` are made by the app itself: run `tools/material-thumbs.mjs` after changing the library.
  `agent/sceneTools.ts` gives the same operations to the agent. `ui/render/` has the view and the panels; every edit goes through `editRender` in the store, one undo
  step per gesture.
- **Materials and mapping per face** live in the solid: `SolidProps.looks` (a point and the normal of each painted face) and
  `SolidProps.mapping`. `core/editing/faceLooks.ts` finds them in the topology and makes them follow the part through every
  edit; `render/faceLooks.ts` passes them to the triangles. `realistic/faceUv.ts` lays textures face by face,
  `realistic/mapping.ts` has the other types, `scene/mapGizmo.ts` the handles, and `realistic/finish.ts` calculates the
  machined finishes.
- **Standard parts** (`core/parts/`): a part is a block (`BlockDef.part` keeps its family, size and length) with common solids
  built from nominal dimensions. `tables.ts` has the dimensions, `shapes.ts` the solids, `library.ts` the families, `seat.ts`
  finds the hole, shaft or face under the cursor, `fit.ts` the size for it, `stack.ts` the washers and the nut of a set and
  `hole.ts` the hole for a face that has none. The panel writes `-PARTS`, so everything goes through the command line. Two
  independent sources are compared for the dimensions, and `tables.ts` says where there is only one; no table of a standard
  or of a manufacturer is copied.
- **Threads in the picture**: `render/threadRelief.ts` replaces the cylindrical face of a cosmetic thread with its helical
  surface, only in the final image and only when a thread takes 2.5 pixels or more.

```mermaid
flowchart LR
  doc[(Drawing: materials, render setup)] --> conv[convert: arrays]
  conv <--> work[workers: edges, textures, sky]
  conv --> eng{RenderEngine}
  eng --> gpu[WebGPU + denoise]
  eng --> gl[WebGL 2 + denoise]
  ui[Render view, Materials panel] -->|editRender| doc
  agent[Agent tools] -->|editRender| doc
  ui --> ses[session: preview, final image, PNG and EXR]
  ses --> eng
```
- `core/io/fileSystem.ts` uses the File System Access API for a working folder on disk.
- `core/io/apiClient.ts` talks to the server same-origin under `/api` (the Vite dev server or Nginx proxies it),
  so no CORS setup is needed. `core/io/backend.ts` turns the server features off when the app is built with
  `VITE_CLOUD=off`.

## The server

FastAPI, SQLModel, Alembic. Endpoints (all under `/api` when proxied):

| Router | Endpoints |
| --- | --- |
| `auth` | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| `documents` | `GET/POST /documents`, `GET/PUT/DELETE /documents/{id}`, `GET/POST /documents/{id}/versions`, `GET /documents/{id}/versions/{n}` (versions kept on each save when versioning is on: up to 200 per document, deleted with it) |
| `config` | `GET/PUT /config` (user settings) |
| `convert` | `GET /convert/status`, `POST /convert/dwg-to-dxf`, `POST /convert/dxf-to-dwg` |
| `ai` | `GET/PUT /ai/config` (the user's LLM provider and key), `PUT /ai/profiles` (sub-agent model profiles) |
| `agent` | `POST /agent/step`, `GET /agent/conversations`, `PUT /agent/conversations/{id}`, `DELETE /agent/conversations/{id}`, `GET /agent/usage` |
| system | `GET /health` |

Sessions are JWTs in an HTTP-only cookie. User LLM keys are encrypted with Fernet. `/agent/step` makes one model
call with the user's key (the tool loop runs in the browser) and, when the provider fails, answers with a class in
the `X-Agent-Error` header (`auth`, `quota` with `Retry-After`, `context_overflow`, `network`, `provider`), never
with the provider's own message. Each step first takes a place within the user's limits (`services/agent_limits.py`,
table `agent_usage`: calls per minute and tokens per day, one conditional UPDATE, valid with several instances); over
a limit it answers 429 with `X-Agent-Error: limit` and `Retry-After`. Every step logs one `agent_step` line on the
`cota.agent` logger (`agent_service.log_step`: user, provider, model, latency, tokens, outcome; never content or
keys), and `GET /agent/usage` sums the user's `agent_usage` rows for the agent settings. Sub-agent model profiles
(up to 3, each with its own encrypted key) live in the `profiles` list of the user's `_ai` config (JSON, no
migration); `/agent/step` with `profile` uses that model and counts in the same limits. In production the server
fails to start with default secrets, SQLite or no host allowlist. See [self-hosting](self-hosting.md).

## Testing

| Suite | Command | Scope |
| --- | --- | --- |
| Unit (web) | `npm test` in `services/web` | Engine, geometry, commands (headless), file formats, PDF |
| End-to-end | `npx playwright install chromium` once, then `npm run test:e2e` | The app in a real browser, driven like a user |
| Types | `npm run typecheck` | |
| Agent eval (replay) | Part of `npm test`; alone, `npx vitest run src/agent/eval` | The modeling agent on 38 cases, from recorded answers, without network or keys |
| Agent eval (live) | `npm run agent:eval:live` in `services/web` (local, Linux) | The same cases in the browser with free-tier models, recorded on video; see [the runner](../services/web/tools/agent-eval/README.md) |
| Server | `.venv/bin/pytest` in `services/api` | Endpoints and services |
| Performance (opt-in) | `npx playwright test -c playwright.perf.config.ts` in `services/web` | Generated large models (2D up to 500,000 objects, blocks, DXF/DWG, solids, STEP): open, pan/zoom/orbit latency, selection, MOVE/COPY/UNDO, save and memory; see [CONTRIBUTING](../CONTRIBUTING.md#performance) |
