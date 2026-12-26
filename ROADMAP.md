# Roadmap

This is the public backlog of Cota: what is planned, roughly in the order it will be tackled. Items move to the
[changelog](CHANGELOG.md) when they ship. Ideas and votes are welcome in
[Discussions](https://github.com/mxchristian17/cota/discussions) or as issues.

Status: **next** = being worked on or up next · **planned** = designed, waiting its turn · **idea** = open for
discussion.

## Files and interoperability

| Status | Item |
|---|---|
| done | **DWG in the browser**: open and save `.dwg` files with no server (a permissively licensed reader, in a background thread), checked against a standard sample drawing saved in every DWG/DXF version. |
| done | **3D solids from DWG/DXF with faces**: 3DSOLID, REGION and BODY open as meshes of their faces, read from their ACIS model (2.15.0); since 2.50.0 they open as exact solids you can fillet, subtract and measure, and since 2.51.0 EXPORT DWG/DXF writes them back as ACIS solids. |
| done | **WIPEOUT masks** from DWG/DXF: they cover what is under them and are exported back as WIPEOUT (2.23.0). |
| done | **Blocks from DXF/DWG as Cota blocks**: named blocks open as block definitions and each `INSERT` as an insert, with its attribute values (invisible and constant ones included), nested blocks, scale, rotation and extrusion; anonymous blocks, external references and inserts whose attributes were moved are expanded as before (2.44.0). |
| done | **DWG export: blocks and layouts**: `EXPORT DWG` and `EXPORT DXF` keep native blocks (nested and unused ones too) with their inserts and attribute values, and every layout with its paper, margins, title block and viewports, so the file opens in another CAD program with the same structure and comes back the same when reopened in Cota; `BLOCKEXPORT 1` explodes them as before. Full list in [DWG and DXF coverage](docs/dwg-coverage.md) (2.56.0). |
| planned | STEP/IGES: test the import with real-world parts and assemblies. |
| done | **STEP export with the assembly tree**: `EXPORT STEP` writes each block with solids as a part or subassembly shared by its block references, each block reference as a component with its placement, name and color, and the drawing as the root assembly; Cota reads it back as the same blocks and block references (2.57.0). |
| done | **STEP with exact solids**: STEP files open as exact solids with their assembly tree, names and colors, and `EXPORT STEP` writes the solids of the drawing (2.52.0). |

## Modeling

| Status | Item |
|---|---|
| next | EXTRUDE with a live solid preview; the height follows the side of the cursor. |
| done | **Exact solid kernel**: booleans, fillets and chamfers of 3D solids are built with an exact B-rep kernel (OpenCascade compiled to WebAssembly, loaded only for 3D solids, `SOLIDKERNEL`), so any subset of edges of a sphere cut by a box rounds cleanly and a sphere–plane circle is one edge; the mesh stays as the fallback (2.39.0). |
| next | **Exact topology**: edges, faces and snaps of solids taken from the B-rep instead of the mesh, exact projected views and exact mass properties. |
| done | **Per-object lineweight** (ByLayer by default, `LWEIGHT`) and a toggle to show lineweights in the model (`LWDISPLAY`, LWT in the status bar) (2.4.0, 2.25.0). |
| done | **Isolate / hide objects and quick select** (`ISOLATEOBJECTS`, `HIDEOBJECTS`, `QSELECT`), also from the context menu (2.3.0). |
| done | **Edit a block by double-clicking it**: the block definition opens in the Block Editor (`BEDIT`, `BSAVE`, `BCLOSE`), as in the classic block editor, and saving updates every insert of that block (2.37.0). |
| planned | Drawing in a UCS seen edge-on (the cursor stays on the view plane through the base point). |
| done | **Solid history**: `SOLIDHISTORY` lists the operations of a solid in order, with editable parameters, suppress and unsuppress, roll back and roll forward, and rebuild errors on the operation that fails; `-SOLIDHISTORY` does the same in scripts (2.58.0). |
| done | **Parametric control of solids**: the history is in Properties, with every parameter of every operation, also in drawings made before; edit the sketch of an operation, the tool of a boolean or the edges of a fillet, and name, move or delete operations (`EDITFEATURE`, `ENDFEATURE`) (2.85.0). |
| done | **Materials per face and mapping**: a material for each face of a solid, eight ways to lay a texture, moved on the model, and turned, milled, ground and knurled finishes (2.86.0). |
| done | **Standard parts**: bolts, socket screws, nuts and washers from M3 to M36, placed on holes and shafts with the size they need, changed later from Properties and counted in the parts list (`PARTS`, `-PARTS`) (2.87.0). |
| next | More standard parts: countersunk and button screws, set screws, lock nuts, large and spring washers, then retaining rings, keys and bearings. |
| idea | Sketches with geometric and dimensional constraints, and dimensions with a name that depend on one another. |

## Drawings to standard

| Status | Item |
|---|---|
| done | **IRAM and ISO dimensioning**: an `ISO-35` style (3.5 mm text), tolerances with the same decimals in the IRAM styles, *Load standard styles* for older drawings, the standard symbols (⌀, SR, □, ⌴, ⌵, ↧, `4×`, `× 45°`, reference) with `DIMSYMBOL` or the dimension's right-click menu, and ISO 286 fit classes (`H7`, `g6`, `H7/g6`) as checked text (2.60.0). |
| done | **Geometric tolerances**: feature control frames (`TOLERANCE`, ISO 1101) with a dialog or typed rows, datum symbols (`DATUM`, ISO 5459) and frames at the end of `LEADER`/`QLEADER`, saved to DXF and DWG as native `TOLERANCE` entities (2.66.0). |
| done | **Surface texture, welding and edge symbols**: `SURFTEXTURE` (ISO 21920-1), `WELDSYMBOL` (ISO 2553, system A) and `EDGESYMBOL` (ISO 13715), each with its own dialog and a live preview, also typed in one line for scripts and agents; they follow the dimension style and are saved to DXF and DWG as one object each that Cota reads back as an editable symbol (2.69.0). |
| idea | Deviations computed from an ISO 286 fit class, instead of typing them with `DIMTP` and `DIMTM`. |

## Command line for professional use

| Status | Item |
|---|---|
| planned | **Faster command line**: smarter autocomplete (by usage, aliases and system variables), searchable history, and editable aliases in a file. |
| planned | Dynamic input next to the cursor (length, angle and coordinates typed in place) with keyboard-only workflows end to end. |
| done | **Point filters** (`.X`, `.Y`, `.Z`, `.XY`, `.XZ`, `.YZ`): build a point from coordinates of other points at any point prompt, for example to copy a part only along X; also on the right-click menu (2.64.0). |
| done | **Scripts**: several commands as one operation (one undo step), pasted in the command line, typed in `SCRIPT`, loaded from a `.scr` file or shared as a link (2.6.0). |
| idea | Recording macros from what you do. |
| done | **TRIM and EXTEND by window**: a click on empty space opens a crossing window, and object snap markers stay hidden while picking what to trim (2.40.0). |
| done | **Zoom during a window selection keeps its first corner** where it was in the drawing, so you can zoom in to pick exactly what the box takes (2.40.0). |
| done | **MTEXT edited in place**: a text window on the drawing itself, with the formatting toolbar, as in the classic CAD (2.42.0). |
| done | **Sticky notes**: notes pasted on the drawing with the look of a sticky note (yellow, violet and the usual colors), a close button, a corner to resize them with the text fitting the note, double-click to edit the text. They lie on the working UCS like a rectangle, on the working plane or on the face of any solid. Dragging one of their end or mid grips draws a leader to where you point, with object snaps. Saved in `.cota` files; other formats leave them out. (2.41.0). |
| done | **Properties palette like the classic CAD one**: a type selector with counts, collapsible categories on a name/value grid, `*VARIES*`, Layer and Transparency for any selection, and edits applied to every object of a type in one undo step. Derived values and the linetype of objects that do not draw one are read-only, and invalid values change nothing (2.59.0). |

## AI agents

| Status | Item |
|---|---|
| done | **Agent panel**: in the browser with your own API key (2.7.0) and with the optional server (Docker), where the key and the conversations live on the server (2.8.0). |
| done | Providers: Anthropic, OpenAI, Google Gemini and OpenRouter or any OpenAI-compatible endpoint (2.7.0), and DeepSeek with its own key (2.19.0). |
| done | Direct Kimi (Moonshot) and GLM (Z.ai, free Flash models) presets; DeepSeek moves to `deepseek-flash` (2.54.0). |
| done | **Sub-agents**: the main agent can launch helpers for parallel work, each with its own model. With at least one model profile (up to 3, in the panel settings or on the server), the agent gets `delegate`: up to 3 sub-agents at once, one level deep, with step and token caps; their drawing steps and approvals queue one at a time, Stop reaches them and "Undo turn" reverts them too. Each one shows as a collapsible thread in the panel (2.55.0). |
| done | **Scene context on demand** (objects in a box with bounding boxes and descriptions shipped in 2.7.0): the agent asks for a list of objects with their bounding boxes and short descriptions, picks what it needs, and can limit its context to one or more virtual boxes in space (on a large scene it only loads the region it is working on). You set the boxes with `AGENTBOX` or "Limit to selection" in the agent panel, and the agent with `set_context_boxes` after `list_regions` (2.54.0). |
| done | **Parametric geometry for agents**: objects are passed by their parameters (a cylinder is its axis, radius and height; a fillet is its edge and radius), never as raw vertices, to keep token use low. `describe_object` shows a solid as its history with a path per node, `set_params` changes one value in one undo step (fillets follow their edges) and `pick_edges` lists edges with stable reference points (2.54.0). |
| done | Context meter and a `COMPACT` command that summarizes a long conversation to free context (2.7.0). |
| done | **MCP server**: external agents (desktop and coding assistants) model in the drawing open in Cota with the same tools, through the Cota bridge `cota-mcp.mjs` (2.20.0). |
| done | **Scripting API**: `window.cota` drives the open drawing from a script on the page with the agent's tools (`run`, `query`, `describe`, `setParams`, `undo`, any tool with `call`, and `call`/`change`/`selection` events). Each call that changes the drawing is one undo step, and it follows the agent's approval mode and command policy. A Node example drives Cota through the MCP bridge (2.55.0). |
| idea | Headless Cota: run scripts without a browser tab (batch drawings, parametric parts). |

## Mobile and on site

| Status | Item |
|---|---|
| done | **Mobile view for the job site**: a reduced phone interface to open drawings, orbit comfortably with touch, measure with DIST and switch the visual style (shaded, wireframe, hidden) from big on-screen buttons; also views, layers only on screen and layouts. Not the full editor (2.10.0). |
| done | **Full editor on a phone**: it fits the width of the screen, with the menus on a second row, the panels over the drawing and a button back to the mobile view (2.44.0). |

## Mechanisms and assemblies

| Status | Item |
|---|---|
| done | **Assembly browser**: `ASSEMBLY` shows the component tree of the blocks with solids, with quantities, selects, isolates or hides a component, and lists the parts with a CSV download; `BCOUNT` counts block references, nested ones included (2.57.0). |
| done | **Joints between parts**: `JOINT` joins two components with a rigid, revolute, slider or cylindrical joint, or a coincident, concentric, distance or angle constraint; the `ASSEMBLY` dialog changes the angle or offset and the parts move, with grounded parts and redundant or conflicting joints reported (2.61.0). |
| planned | **More joints and limits**: planar joints, parallel and tangent constraints, and travel and angle limits on each joint. |
| done | **Animations and video**: `ANIMATE` drives joint angles and offsets, orbits the camera or goes through saved views, and explodes the assembly, with keyframes, easing and repeat; play it in the drawing and export it as GIF or WebM (2.62.0). |
| done | **Linked parts**: `XATTACH` attaches a `.cota` drawing, DWG, DXF or STEP part as an external reference (Attachment or Overlay, relative, full or no path) and `XREF` shows its status and reloads, unloads, detaches, binds or repaths it. The drawing keeps the link and a copy; changed files are reloaded on open and announced while you work, and reloading keeps block references, layer changes and joints (2.65.0). |
| planned | **Mechanisms**: ready-made crank–slider, four-bar linkage and cam setups, and a joint that drives the others by a ratio. |
| planned | **Gear contact**: a gear rolling against another gear or a rack, with the correct ratio. |
| idea | Interference and collision checks while the mechanism moves. |
| idea | Exploded views and a bill of materials in layouts. |

## Precision gears

| Status | Item |
|---|---|
| planned | **Gear calculator**: spur and helical involute gears from module, number of teeth, pressure angle, helix angle and profile shift; center distance, contact ratio, backlash and tooth thickness. |
| planned | **Gear drawing**: exact involute and trochoid root profile as 2D geometry and as a solid, ready for manufacturing. |
| planned | Data table for drawings (module, teeth, pressure angle, shift, quality grade, span and pin measurements). |
| idea | Racks, internal gears, bevel gears and worm drives. |
| idea | Strength check (bending and pitting) following the usual standards. |

## Rendering and simulation

| Status | Item |
|---|---|
| done | **Auto-smooth shading**: facets that meet at less than a set angle (`SMOOTHANGLE`, 12° by default, also in OPTIONS) are shaded as one smooth surface, so cylinders, fillets and spheres look round instead of faceted, while real edges stay crisp (2.36.0). |
| idea | **Real physics**: rigid bodies, gravity, contacts and friction, motors on joints. |
| idea | Mass properties for assemblies (mass, center of gravity, inertia) with materials. |

## Manufacturing (CAM)

| Status | Item |
|---|---|
| idea | **2.5D milling**: facing, contours, pockets, drilling and tapping cycles from Cota geometry. |
| idea | **Turning**: profiles, grooving and threading on lathes. |
| idea | Toolpath simulation with material removal. |
| idea | G-code post-processors for common controllers (GRBL, LinuxCNC, and the usual industrial dialects). |
| idea | Tool and material library with feeds and speeds. |

## Performance and quality

| Status | Item |
|---|---|
| done | **Models with fillets open fast**: while the exact kernel works each solid shows a quick sketch instead of an approximate fillet, several threads share the work, and the results are kept in the browser, so reopening a drawing does not compute them again (2.44.0). |
| done | **Large 2D drawings**: batched dimensions, an id index for edits, opening and saving without extra copies and a linear scene clear: on a 500,000-object drawing, in the benchmark panning goes from about 785 ms to 4 ms per frame, a window selection from minutes to about 12 s, a click from 15 s to 0.3 s, and opening uses half the memory. An opt-in benchmark of large models lives in `tests/perf` (2.63.0). |
| done | **Selection in heavy models**: picking texts, block references or dimensions with fonts in a large drawing highlights on top without rebuilding it, and silhouettes of 3D solids are kept per part, so picking or moving one part does not recompute the others (2.67.0). |
| done | **Heavy models after an edit**: faster solid topology on open and less garbage per redraw in COPY and UNDO (2.70.0), the Properties palette with thousands of mixed objects (2.71.0), a copy for undo prepared while the drawing sits still (2.76.0), and large drawings that redraw only the runs of objects that changed (2.78.0). |
| planned | Drawing views: small glitches near rounded edges in some projections. |
| done | **Session log and `TRACEBACK`**: Cota keeps a log of everything done since the window was opened, with all its parameters: commands and every input, geometry created or edited, selections, view and visual style changes, settings. It lives until the window is closed. `TRACEBACK` exports the last *n* lines or the last *n* minutes to a file, detailed enough that an agent can replay that interval exactly and reproduce a bug found by you or by a user. (2.38.0). |
| done | **Photorealistic rendering**: `RENDER` turns the model into a realistic image on your own computer (WebGPU, with a WebGL 2 fallback), with a material library and editor, studio, sun and night light, camera, PNG and EXR (2.81.0) |
| done | **Render scenes**: cameras and lights placed on the model, previews on demand, a library by families with your own libraries, HDRI environments, rendered animations and render tools for agents (2.82.0) |
| done | **Themes**: four ready-made themes for the whole interface, and your own ones to edit and share (2.84.0) |
