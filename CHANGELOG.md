# Changelog

All notable changes to Cota are documented here. The project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [2.89.0] — 2026-12-26

### Added
- **Clean images in every browser.** Render now cleans the noise at the end in browsers without WebGPU too: the final image,
  each frame of an animation, the preview when it finishes, PNG and EXR. It runs on your computer, in short steps, so the
  page keeps responding.

### Changed
- **Clean the noise at the end** is always in *Image*, and exposure and tone change on the clean image without starting over.
- In browsers without WebGPU, the quick pictures of the agent ask for fewer light rays, now that they are cleaned.

## [2.88.0] — 2026-12-26

### Added
- **Ten more standard parts:** countersunk (ISO 10642) and button head (ISO 7380-1) socket screws, set screws (ISO 4026,
  ISO 4027 and ISO 4029), threaded rod (DIN 976-1), thin (ISO 4035) and lock (ISO 7040) nuts, large (ISO 7093-1)
  and spring lock (DIN 127 B) washers.
- **Add the washers and the nut:** a screw brings them in the same click, and its length counts them.
- **On a face with no hole**, `PARTS` makes it: a clearance hole, with its counterbore or countersink, or a tapped one. The hole
  is in the history of the solid.
- `Set` and `Hole` in `-PARTS`.

### Changed
- In a hole with a counterbore, a part goes to the bottom of it.
- A search such as `nut`, `washer` or `allen` alone picks the common one.

### Fixed
- <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes the parts placed from the `PARTS` panel. A command that a script left waiting had no undo step.

## [2.87.0] — 2026-12-26

### Added
- **Standard parts.** `PARTS` opens a panel with hexagon bolts (ISO 4014 and ISO 4017), socket head screws (ISO 4762), nuts
  (ISO 4032) and washers (ISO 7089), from M3 to M36. Search by standard, name or size, and see each part before placing it.
- A click on a hole centers the part on it, and its size and length come from the hole. Nuts and washers go onto shafts.
- **Properties › Standard part** changes the standard, size or length without moving the part, for one or for all the equal
  ones.
- The parts list of `ASSEMBLY` describes each standard part, and its CSV has the standard, size and length in columns.
- Download a part on its own as a drawing, STEP or DXF. `-PARTS` places parts from the command line and in scripts.
- **Threads with their real profile in the final image** of Render, on standard parts and on any thread made with `THREAD`.

### Fixed
- Asking for the final image right after opening Render, or while the scene was loading, gave a preview 960 pixels wide.
- `THREAD` did not recognize some holes and shafts as cylinders, depending on their diameter and position.
- **Remember this key?** was cut off at the bottom of the agent settings.

## [2.86.0] — 2026-12-25

### Added
- **Materials on single faces.** In Render, switch from **Parts** to **Faces** and pick the faces of a solid; **Similar faces**
  adds the ones with the same shape and size. The material follows its face when the part changes, is copied, cut or joined.
- **Mapping:** how a texture is laid on each part or face. Automatic, planar, box, cylindrical, spherical, shrink wrap,
  rings or one per face, moved, rotated and resized on the model.
- **Machined finishes:** turned, milled, ground and knurled, with their feed, depth and direction. Seven are ready in the
  library.
- The agent can choose faces and lay textures with `edit_materials`.
- **The whole agent in the phone view**, with **Save…** and **Undo** in its menu.
- `SELECTLAYER`, also in the right-click menu as **Select All on Layer**: selects everything on the layers of what is
  selected.

### Changed
- Without a mapping of its own, a texture is unrolled on shafts, holes, cones and fillets at real size. Before, they were
  covered as a box and the grain was cut.
- The Scene view shows textures in the same place as the final image.

### Fixed
- **File › Open recent** closed with a quick click or a tap right after opening.

## [2.85.0] — 2026-12-25

### Added
- **The history of a solid is in Properties.** Select a solid and every operation is there: open one to change its
  dimensions, its position or its name, and it is marked in the drawing. `SOLIDHISTORY` shows the same list.
- **More parameters:** the position of every operation, the width and depth of a rectangular profile, the radius of a
  round one, the taper or direction of an extrusion and the plane of a cut. Drawings made before have them too. Fields
  take calculations, such as `80/2`.
- `EDITFEATURE` and `ENDFEATURE`: **edit the sketch** of an operation, the **tool** of a boolean, or the **edges** of a
  fillet or chamfer, and the solid is rebuilt.
- Name, move and delete operations, and change a boolean between union, subtraction and intersection. In scripts,
  `-SOLIDHISTORY` has `Delete`, `Earlier`, `Later`, `Operation` and `Name`.

### Changed
- A new operation on a rolled-back solid goes in at that point. Before, it went after the rolled-back ones.
- Undo and redo keep a solid selected when it was the only thing selected.
- Extruding or revolving a region with holes, and a tapered or oblique extrusion, are one operation in the history.

### Fixed
- The volume and the booleans of a loft were wrong because its walls faced inward, and the caps of a concave profile
  were filled beyond its outline.
- `STRETCH` moved objects hidden with `HIDEOBJECTS` or `ISOLATEOBJECTS`.
- Long dashes, curly quotes, `…`, `•` and `€` came out as a box in the `PLOT` preview and when printing from the browser.

## [2.84.0] — 2026-12-23

### Added
- **Themes** for the whole interface and the drawing area: **Cota** (the original one, unchanged and still the default),
  **Light**, **Classic** (black drawing area) and **High contrast**. Choose one in the welcome screen, in `OPTIONS`, with the
  new `THEME` command or in the phone menu.
- **Your own themes**: change a color of any theme and Cota makes a new one with it, adjusting the other tones so the text
  can be read. Name it, copy it, and share it as a file. Colors you had already changed are kept as "My colors".

### Fixed
- White lines were invisible after choosing a light background, until the next redraw.

## [2.83.0] — 2026-12-23

### Added
- **Save as DXF or DWG.** `SAVE plan.dxf` (or `.dwg`) writes a real copy in that format, in your working folder or as a
  download. Your drawing stays in its `.cota` file.
- **Save Drawing As**, with a name and a file type: <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>, or the first
  <kbd>Ctrl</kbd>+<kbd>S</kbd> when there is no working folder or account. It works the same in every browser.
- **Print** from `PLOT`, besides saving the PDF: the model or a layout, with its paper, orientation and scale. The dialog
  reminds you to print at actual size.
- *Plot…* in the right-click menu of the Model tab.

### Changed
- <kbd>Ctrl</kbd>+<kbd>P</kbd> opens `PLOT`, and printing from the browser menu prints the current tab, not the interface.
- **Exported DXF files follow the format strictly** (2004 version): complete tables, units, handles and object classes.
  Other programs that check the file before opening it can now read it, with accents in layers, blocks and texts.
- Dimension style names keep their spaces and accents, and styles keep their leader arrow, when they go through DXF.

### Fixed
- A Cota drawing renamed to `.dxf` or `.dwg` opened blank. Files are now recognized by what they contain, wherever you
  open them, and a `.dxf` that is not a DXF says so and leaves your drawing alone.
- The status bar buttons no longer move when the coordinates change.
- The `PLOT` preview drew some stroke texts twice, with solid letters over them.

## [2.82.0] — 2026-12-23

### Added
- **Render has a Scene view.** It is your model, with the same navigation as Model: place cameras and lights with two
  clicks (where they go, what they look at), drag them, look through a camera and pick parts to give them a material.
- **Several cameras per drawing**, each with its lens, focus and exposure, and three kinds of lights: panel, spot and
  bulb.
- **Library by families:** 136 materials in wood, melamine and boards, metal, glass, stone and ceramic, fabric and
  leather, paint and plastic, construction and light, with subfamilies, search and favorites. There are 24 melamines and
  4 raw boards.
- **Your own material libraries**, with folders, saved inside the drawing. They can be exported and imported.
- **HDRI environments:** seven photos included (CC0) and import of `.hdr` and `.exr` files. They light the model,
  surround it and receive its shadow, and are saved inside the drawing.
- **Animation in Render:** a timeline with two new tracks, a camera path and the sun, and **Render animation**, which
  makes every frame with the render engine and saves WebM, GIF or numbered PNG images.
- **Render tools for the agent**, for external agents and for scripts: read and edit the scene, materials and
  animations, look at a preview and correct it, and make the final image (always with your OK). The agent panel also
  opens inside Render.

### Changed
- **Nothing renders until you ask.** **Preview** makes the picture that gets sharper while you watch, **Render image** the
  final one, and **Auto update** brings back the picture that follows every change. The engine is not loaded before that.
- The panels are now the scene on the left, the settings of what you picked on the right, and tabs on a phone.

### Fixed
- A final image is no longer cut when exact solids finish converting in the background.
- In the agent panel with its settings open, the message box stays in view on low screens.

## [2.81.2] — 2026-12-22

### Fixed
- **Render opens much larger models, also on phones.** Every part now carries only the triangles that can be told apart
  in the final image: its surface moves by about a third of a pixel, and it is made finer again when the camera gets
  closer. If a model still does not fit in the device, Cota uses a little less detail before giving up.
- **Imported assemblies no longer get stuck on "Preparing the model".** The preparation used to start over each time more
  parts were converted to exact solids in the background.
- When the render engine cannot be loaded, Render says so instead of staying on "Starting the render engine".

### Changed
- The WebGL 2 engine no longer keeps copies of the model in memory once the graphics card has it.
- Imported parts are rendered with the exact normals of their surfaces, as in the model view.
- The studio light has more to reflect: a furnished room that is only visible in reflections. The background is still
  plain and neutral.

## [2.81.1] — 2026-12-22

### Added
- Two rendered examples that open with their materials, light and camera: a sideboard and a house. See
  [examples](examples/README.md).

### Fixed
- **Going back from Render to Model no longer shows an error.** The WebGL 2 engine failed while closing and kept its
  memory, so each visit made the page heavier. Now everything it used is released.

### Changed
- **Render is much lighter.** Equal parts are converted and kept in memory once, edges are rounded only where the
  camera can see it and with far fewer triangles, and the heavy work runs outside the page, so the window keeps
  responding while the scene is prepared.
- **Phones and small computers have their own limits** for textures, preview and final size. When a drawing is too
  large for the device, Cota says so before starting and lets you go back or render it anyway.
- The material library opens with its samples ready, without using the graphics card.

## [2.81.0] — 2026-12-22

### Added
- **Photorealistic rendering.** The new **Render** view (button, tab next to Model, or `RENDER`) turns the model into a
  realistic image, calculated on your own computer: nothing is uploaded. It opens full screen with studio light already
  set, and the picture gets sharper while you work. It uses WebGPU and cleans the noise; without WebGPU it falls back to
  WebGL 2 and says so. See the [rendering guide](docs/guides/rendering.md).
- **Materials.** A library of woods, metals, stones, fabrics, glass, plastics and paints, and an editor with every
  parameter: color, roughness, metal, transparency, relief, reflection, varnish, sheen, own light and their textures,
  calculated by Cota or from your own pictures, at real size. Apply them with a click or by dragging, to one part or
  to many: what differs shows `*VARIES*`, and a change is one undo step.
- **Materials from the drawing.** `MATERIALS` opens the library and the editor as a panel in the model view, `MATASSIGN`
  assigns one by name and Properties has a **Render material** row. They are saved in the `.cota` and travel with
  `COPY`, blocks, the clipboard and `MATCHPROP`.
- **Light, camera and image.** Studio, dramatic, night, sun and sky with clouds, and overcast light, plus your own
  lights; lens, straight verticals and depth of field; PNG (with a transparent background) and EXR.

## [2.80.2] — 2026-12-19

### Fixed
- **Long command prompts no longer push the page sideways.** A prompt that lists many options, such as `INSERT` with a
  large block library, stayed on one line and widened the command row past the window, so the whole page scrolled
  sideways and most of the screen went blank. The prompt now shrinks and ends in «…», the input keeps a usable width,
  and the full text is in the prompt's tooltip and in the command history.

### Documentation
- **Video tutorial.** The README (English, Spanish and Portuguese) links a 12-minute tutorial in Spanish: from an
  empty screen to a design desk modeled in 3D, with its parts list, an assembly drawing, part drawings with automatic
  dimensions and the PDF. It is narrated by a synthetic voice and has subtitles.

## [2.80.1] — 2026-12-16

### Security
- **Vite 8.3.8.** The build tool moves from 8.3.5 to 8.3.8, a patch release of the same line, which closes an advisory
  about the development server when it is exposed to the network (GHSA-p4f5-76q4-ffq7). The app does not change.

## [2.80.0] — 2026-12-16

### Fixed
- **AUTODIM with concentric arcs.** A ring made with OFFSET of a rounded outline (R100 outside, R50 inside at each
  corner) placed both radius dimensions on the same 45° line, so their texts landed on top of each other; a hole
  centered on a rounded corner did the same with the corner radius. Now the largest arc keeps its dimension through
  the middle of the arc and the smaller ones (and the hole) move a quarter of the arc to either side, always within
  the arc. The number and order of the dimensions do not change.

## [2.79.0] — 2026-12-16

### Fixed
- **AUTODIM with concentric circles.** Diameter dimensions of circles that share a center (a cone or a stepped shaft
  seen end-on, a counterbore) all left the center at 45°, so their texts landed on top of each other. Now the largest
  goes to 60° and the next one to 30°, both in the upper right where no linear dimension is placed; a third and a
  fourth go to 120° and −30°. A circle with its own center still goes to 45°, and the number and order of the
  dimensions do not change.

## [2.78.0] — 2026-12-15

### Performance
- **Large drawings redraw only what changed.** In drawings with more than 5,000 objects the display lists are now
  built in about 32 runs of consecutive objects, inside the same draw batches as before. When a command changes some
  objects, the runs it did not touch copy their already-built part of each batch instead of walking and tessellating
  their objects again. A content fingerprint of each run decides what changed; for block references it is taken per
  reference (not per expanded piece), and when there is nothing to compare with yet (right after opening) it is
  taken while the drawing sits still. Layer, linetype, style, background, lineweight or variable changes, REGEN and
  block redefinitions still rebuild everything. In the benchmark, UNDO is 33–49 % faster and COPY 17–45 % faster on a
  50,000-object drawing and on 5,000 block references; opening, memory and navigation stay within the range of the
  previous version. The draw order no longer bakes the object count into the geometry: it is a shared shader value.

## [2.77.0] — 2026-12-15

### Fixed
- **Fillets and chamfers as wide as the face.** FILLETEDGE and CHAMFEREDGE with a size equal to the width of a
  neighboring face (a full round on a 2 mm edge band with radius 2) now build with the exact kernel. When every other
  attempt fails, a last one uses the size × (1 − 1e-4) and removes the hairline face it leaves; the volume matches the
  full round. Before, these fell back to the approximate mesh with a warning.
- **Clean edges on narrow fillets.** Narrow fillets, mostly on imported parts, no longer show saw-tooth edges or fans
  of lines in 2D/3D wireframe and shaded views: triangles of the same exact face now always form one face, whatever
  the angle between them. Silhouettes of exact solids follow the smooth surface instead of the triangle edges.

## [2.76.0] — 2026-12-15

### Performance
- **Commands start without copying the whole drawing.** Each command that changes the drawing keeps a copy for undo.
  That copy is now prepared while the drawing sits still (in 4 ms slices, never during a command, a script, an agent
  preview, an animation or its preview) and the command takes it ready instead of copying everything when it starts:
  about 45 ms less per command with 50,000 objects and 165–300 ms less with 200,000. If anything changed in the
  meantime, the copy is made as before. Undo and redo are unchanged. The prepared copy uses as much memory as one undo
  step (meshes and images share their data, as in every undo step).

## [2.75.0] — 2026-12-15

### Fixed
- **Depth in perspective views.** The near clipping plane now follows the distance to the view target (1/1000 of it)
  instead of a fixed 0.1. Seen whole in perspective, a large scene (say 25 m across, with the camera about 30 m away)
  no longer mixes faces a few millimeters apart: a door 2 mm in front of a panel used to show the panel through it in
  stripes. Depth precision is now the same at any distance.

## [2.74.0] — 2026-12-15

### Changed
- **Smoother imported parts up close.** While you are idle (`SOLIDIDLE` on), imported solids that fill more than
  160 pixels on screen (the 48 largest in view) are re-tessellated finer in the background and drawn with that mesh
  and its edges, so faces and arcs no longer look faceted when you zoom in. Memory for the finer meshes is capped
  at 2 million triangles; parts seen longest ago go back to their regular mesh first. Background redraws in large
  assemblies now wait for a calm period proportional to their cost, so they do not land when you only paused
  briefly.

## [2.73.0] — 2026-12-15

### Added
- **Versioning on every save.** With `VERSIONING` on, each save also keeps a numbered version of the drawing; the
  drawing itself is always the latest. The first time you save a new drawing, a bar at the top asks whether to keep
  versions, without blocking the command line. In a working folder the versions go to a hidden
  `.versions/<name>/` folder next to the drawing; in your account the server keeps up to 200 per drawing, outside
  the drawing count. Autosave does not keep versions.
- `VERSIONS` lists them and opens one as an unsaved drawing: `SAVE` makes it the current drawing again and keeps it as
  a new version, so nothing is overwritten.
- API: `POST/GET /documents/{id}/versions` and `GET /documents/{id}/versions/{n}`, with the migration
  `cota_005_document_versions`.

## [2.72.0] — 2026-12-15

### Added
- **File › Open recent.** The last drawings you opened or saved, newest first, with their folder and when you
  worked on them. Click one to open it: one from another folder asks for the browser permission and becomes the
  working folder, and unsaved changes are asked about first, as with `OPEN`. A file that is no longer there is removed
  from the list. **Clear recent list** empties it. The list keeps the last 12 drawings, in this browser.
- `OPENRECENT` does the same from the command line: a numbered list, then the number to open or **Clear**.

## [2.71.0] — 2026-12-15

### Performance
- **Selecting and editing many objects at once is faster.** The highlight of the picked lines, circles, arcs and
  polylines is drawn as one batch instead of one object per piece, the Properties panel checks a change without
  copying the whole selection, and very large line batches grow in fixed blocks instead of being copied again. With
  100,000 objects, selecting everything is about 30% faster and changing the color of everything from the Properties
  panel about 35% faster. In the benchmark COPY drops by 20% on a 50,000-object 2D drawing and by about 30% on a
  5,000-block drawing.
- Measured against the previous version in alternating runs and in both orders. No metric got worse beyond the spread
  between runs.

## [2.70.0] — 2026-12-15

### Performance
- **COPY and UNDO are faster on large drawings.** Lines, circles and arcs are drawn without creating an object per
  point, and their batches are filled in place. On a large drawing the picked objects are now always highlighted on
  top of the batches, so COPY rebuilds the drawing once instead of twice. In the benchmark COPY drops by 40% on a
  50,000-object 2D drawing and by 36% on a 5,000-block drawing; UNDO by 15% and 25%.
- Each change was measured against the previous version in alternating runs and in both orders. No metric got worse
  beyond the spread between runs.

## [2.69.0] — 2026-12-09

### Added
- **Surface texture, welding and edge symbols.** Three new commands place the symbols that mechanical drawings use,
  each with its own dialog and a live preview:
  - `SURFTEXTURE` (`ROUGHNESS`): surface texture symbol (ISO 21920-1). Choose the process (any, material removal
    required or not allowed), the requirement lines, manufacturing method, lay, machining allowance and *all around
    the outline*. Place it rotated or with a leader.
  - `WELDSYMBOL` (`WELD`): welding symbol (ISO 2553, system A). Arrow side and other side with 14 weld symbols, size,
    length, surface shape and blended toes; identification line above or below, weld all around, field weld, backing
    strip and the tail with the welding process.
  - `EDGESYMBOL` (`EDGESYM`): edge symbol (ISO 13715). Size with its sign or as limits, size position, and the general
    note for the title block with its exceptions.
- `-SURFTEXTURE`, `-WELDSYMBOL` and `-EDGESYMBOL` work from the command line, for scripts and agents. The first prompt
  takes the whole specification, for example `MRR|Ra 3,2|LAY=M`.
- The symbols are dimensions: they follow the dimension style and work with grips, MOVE, ROTATE, SCALE, MIRROR, the
  Properties palette (*Symbol*), double-click to edit, PDF output and batched drawing.
- **DXF and DWG.** Each symbol is saved as an insert of an anonymous block with its geometry, so other programs show
  it as one object, plus extended data with its content. Cota reads it back as an editable symbol, even after another
  program moved or rotated it. Drawings without these symbols are saved exactly as before.
- New buttons on the *Dimension* toolbar and a *Dimension › Surface, weld and edge symbols* menu.

## [2.68.0] — 2026-12-09

### Performance
- **Faster solid topology, same result.** Welding the vertices of a solid's mesh now finds identical points by an
  exact key before searching the spatial grid, and edge matching uses numeric keys. The topology of boxes, cylinders,
  spheres and booleans is byte-for-byte the same as before. Opening a 300-solid model spends 19% less time building
  topology (weld −58%), which shows as −6% on open and −7% on COPY in the benchmark. No metric got worse.

## [2.67.0] — 2026-12-09

### Performance
- **Picking in large drawings no longer rebuilds them.** Clicking a text, an attribute, a block reference with texts or
  a dimension with a TrueType font used to rebuild every batch of the drawing. Now the pick is highlighted on top, and
  the text labels are recolored in place. In the benchmark, a click on a 5,000-block drawing drops from 1.9 s to 55 ms.
  A window selection is about twice as fast: −55% on the block drawing and −46% on a 50,000-object 2D drawing.
- **Silhouettes of 3D solids are kept per part.** Picking a solid no longer recomputes the silhouettes of every part,
  and moving one recomputes only its own. On a 300-solid model a click is 17% faster, COPY 33% and UNDO 74%.
- Moving thousands of picked objects to the highlight takes linear time. Before, it grew with the square of the count.
- Each change was measured against the previous version with the opt-in benchmark, in alternating runs and in both
  orders. No metric got worse beyond the spread between runs.

## [2.66.0] — 2026-12-09

### Added
- **Geometric tolerances.** `TOLERANCE` (`TOL`) places a feature control frame (ISO 1101) from the **Geometric
  Tolerance** dialog: the 14 characteristics, ⌀, value and material condition (Ⓜ, Ⓛ, Ⓢ) for two tolerances, three
  datums, projected tolerance zone (Ⓟ) and datum identifier, with a live preview. Double-click a frame to edit it.
  `-TOLERANCE` takes typed rows such as `POS|D0.1(M)|A|B`, and scripts and AI agents use that path. See
  [TOLERANCE](docs/reference/dimension.md#tolerance).
- **Datum symbols.** `DATUM` (`DATUMSYMBOL`) places a datum feature symbol (ISO 5459): it proposes the next free
  letter and draws a filled or open triangle.
- **Frames on leaders.** `LEADER` (Enter at the first text line › `Tolerance`) and `QLEADER` (`Settings` ›
  `Tolerance`) end in a frame.
- Frames and datum symbols use the dimension style, move, copy, rotate, scale and mirror (a mirrored frame stays
  readable), and show their content in the Properties palette. Dimension toolbar buttons and a **Geometric
  tolerances** section in the Dimension menu.

### Changed
- **DXF and DWG:** `TOLERANCE` entities open as editable frames instead of being broken into lines and text, and
  frames are saved as native `TOLERANCE` entities with six cells per row, as classic desktop CAD writes them. Datum
  symbols and frame leaders also go as lines and solids for other programs.
- `LEADER` asks for one more <kbd>Enter</kbd> when you leave the annotation empty (`[Tolerance/None] <None>`).

## [2.65.0] — 2026-12-09

### Added
- **Linked parts (external references).** `XATTACH` (`XA`) attaches a part or subassembly from its own file (a `.cota`
  drawing, DWG, DXF or STEP part) from the working folder or your computer: Attachment or Overlay, relative path (the
  default), full path from the root of the working folder or no path, plus point, scale (a part in other units
  proposes the scale that converts it) and rotation. `-XATTACH` does the same from the command line, for scripts.
  See [XATTACH](docs/reference/insert.md#xattach).
- **External References manager.** `XREF` (`XR`, `EXTERNALREFERENCES`, `ER`) lists each reference with its status
  (Loaded, Not found, Unloaded, Needs reloading) and reloads, unloads, detaches, binds (`PART$0$layer` layers) or
  inserts it, opens its file, or changes its path type or file. `-XREF` offers `?/Bind/Detach/Path/Unload/Reload/
  Overlay/Attach`. Each action is one undo step.
- **The drawing keeps the link and a copy** of each reference. Opening it from the working folder skips the files
  that did not change, reloads the ones that changed as part of opening, and shows the saved copy with a notice for
  missing ones.
- **Change notice.** While references are loaded from the working folder, their files are checked every 5 seconds
  with the tab visible and when you come back to the window. A changed one shows **An external reference has
  changed** › **Reload**. Without references there is no timer.
- **Reload keeps your work**: block references (id, point, scale, rotation), color and visibility of the `PART|layer`
  layers, and joints, which find their faces again and are solved.
- **DXF and DWG export** writes a reference to a DWG or DXF file as an external reference with its path and type;
  one to a `.cota` drawing or a STEP part goes as an ordinary block.

## [2.64.0] — 2026-12-09

### Added
- **Point filters** `.X`, `.Y`, `.Z`, `.XY`, `.XZ` and `.YZ`, as in classic desktop CAD. At any point prompt, inside
  any command, type a filter. `of:` then asks for the point to take those coordinates from (click, snap or typed),
  and `(need YZ):` asks for the missing ones: from another point, through another filter, or as a number when only
  one is left. Coordinates are in the current UCS. At these steps `@` is the base point of the command, so `COPY`,
  a base point, `.X` of another part and `@` copies only along X. The preview follows the cursor with the
  coordinates already taken held fixed. See [Object snaps](docs/reference/object-snaps.md#point-filters).
- **Right-click menu at a point prompt**: From, Mid Between 2 Points and Point Filters.

## [2.63.2] — 2026-12-08

### Fixed
- **Outlines of imported parts while rotating the view.** An imported part is first drawn with the mesh from the
  file. When the exact kernel finished it in the background, the redraw waited for you to stop working, and in the
  meantime the part had no silhouettes: in wireframe a shaft lost its sides exactly while you orbited. Silhouettes now
  use the mesh that is on screen.
- **Round circles in wireframe.** Edges of imported parts were drawn with the tolerance of their faces (0.1% of the
  part size), so on a long, thin shaft a circle came out as a 10-sided polygon. Drawn edges now use a tenth of that
  tolerance, with 24 to 96 segments per full circle (16 to 48 on phones). Faces are unchanged.

## [2.63.1] — 2026-12-08

### Fixed
- **Saving as DWG no longer drops block references or linetypes** when a block or a linetype has the same name as a
  layer (for example a layer `7` and a block `7`, or a layer and a linetype both called `CENTER`). The DWG writer
  looked each name up in every table, layers first, so those references of the block were left out of the file and
  those objects lost their linetype. The missing block references came with native blocks in DWG export (2.56.0).
  Saving as DXF was not affected.

## [2.63.0] — 2026-12-08

### Performance
- **Large drawings are much faster.** In the new benchmark, on a 500,000-object 2D drawing: input-to-frame latency
  while panning drops from about 785 ms to 4 ms (zoom 373 → 5 ms, orbit 736 → 11 ms), a click selection from 15.4 s to
  0.3 s, a window selection from about 9 minutes to 12 s, and opening from 17.5 s to 11 s with half the memory
  (1,362 → 691 MB). MOVE, COPY and UNDO of 10,000 objects are 1.4–3.4× faster on large drawings, and a 200,000-object DXF
  opens in about half the time and memory.
- Dimensions without a TrueType font are drawn in the shared batches instead of two scene objects each; a selected
  dimension is still highlighted on top.
- Finding an object by id uses an index instead of scanning every list, so commands on thousands of objects no longer
  slow down with the size of the drawing.
- Opening a `.cota` file no longer copies the parsed drawing, and saving no longer deep-copies it before writing.
- The scene is emptied in linear time, and arcs and circles compute their plane once per arc instead of per point.
- Associative hatch updates are skipped when the drawing has none.

### Added
- An opt-in performance benchmark with generated large models (`tests/perf`, `playwright.perf.config.ts`); see
  *Performance* in CONTRIBUTING.
- Docs: *Large drawings* in the architecture, the benchmark in the testing table, ROADMAP.

## [2.62.0] — 2026-12-08

### Added
- **Animations** (`ANIMATE`, alias `ANIM`, Insert › Assemblies): a panel to create animations with tracks for the
  angle or offset of a joint, a camera orbit around Z, a path through saved views and an exploded view. Each track has
  keyframes (`t:value`), linear or smooth easing, and once, loop or ping-pong repeat. Play, pause and scrub the
  preview without undo steps; **Stop** puts the parts and camera back and **Keep frame** leaves the frame in the
  drawing as one undo step. A joint that cannot be met in a frame is reported once and the animation goes on.
- **Export video** as **GIF** or **WebM**, at the size of the view, 640×480, 1280×720, 1920×1080 or a custom size,
  drawn frame by frame in the visual style of the view, with progress and Cancel. If the browser cannot record WebM,
  Cota offers GIF.
- `-ANIMATE`: `New`, `Track`, `Edit`, `DElete`, `List`, `Play`, `Time`, `Stop` and `eXport` for scripts and the keyboard.
- Animations are saved in the drawing; `EXPORT` (DXF, DWG, STEP, OBJ) says they are not exported.
- Docs: `ANIMATE` and `-ANIMATE` reference, *Animations and video* in the 3D modeling guide, architecture, ROADMAP
  and README.

## [2.61.0] — 2026-12-08

### Added
- **Joints between the parts of an assembly** (`JOINT`, alias `MATE`, Insert › Assemblies): pick a face, edge or
  point on the part that moves and one on the part it attaches to. Rigid, revolute, slider and cylindrical joints keep
  an angle and an offset; coincident, concentric, distance and angle constraints fix part of the motion. The part
  moves as little as possible when the joint is created. Options `Value`, `Flip`, `Ground`, `Delete`, `Update` and
  `List`.
- The assembly is solved with grounded parts, chains and trees placed in sequence, and loops solved together;
  redundant and conflicting joints are reported.
- **Joints in the `ASSEMBLY` dialog**: a *Joints* row with the state of each joint; the angle (with a slider) and the
  offset move the parts live, one undo step per change; *Flip*, *Suppress*, *Delete*, *Ground* and *Update*.
- Joints are saved in the drawing. `EXPORT` (DXF, DWG, STEP, OBJ) writes the positions of the parts and says that the
  joints are not exported.
- Docs: `JOINT` reference, *Joints between parts* in the 3D modeling guide, architecture, ROADMAP and README.

## [2.60.1] — 2026-12-08

### Fixed
- **Contours of cylindrical parts** in 2D Wireframe, 3D Wireframe and Hidden: on solids imported from DWG, DXF and
  STEP with a coarse mesh (a small cylinder in 12 sides), one side of the contour was missing, broken or crossing the
  part. Imported solids now carry the exact surface normal of each vertex, so shading and contours follow the real
  surface, and the contour is drawn on the surface instead of on the mesh chord (Hidden no longer covers it).
- Solids from a STEP file saved in a drawing and opened again now show their edges in every visual style.
- Orbiting a large model no longer leaves the previous view's contours across the parts: they hide while orbiting
  and are recomputed when you release.

## [2.60.0] — 2026-12-08

### Added
- **IRAM and ISO dimensioning**: a new `ISO-35` dimension style, `ISO-25` with every size multiplied by 1.4 (3.5 mm
  text and arrows, the next text height of ISO 3098). New drawings include it next to `IRAM 4513`, `IRAM 4511`,
  `ISO-25` and `Standard`. A new guide, *Dimensioning to IRAM and ISO*, says which style to use.
- **Load standard styles** in `DIMSTYLE` and `-DIMSTYLE LOad`: add the included styles a drawing is missing, without
  changing the styles it has. One undo step.
- **Standard dimension symbols** (`DIMSYMBOL`, alias `DIMSYM`, in Dimension › Edit): diameter ⌀, spherical `SR`/`S⌀`,
  square □, reference `( )`, count `4×`, chamfer `× 45°`, depth ↧, counterbore ⌴ and countersink ⌵, the set of
  ISO 129-1 and IRAM 4513. In a hole note the count stays first (`4× ⌴⌀20 ↧5`). The symbols go in the dimension text
  around `<>`, so the value still follows the geometry and the text is saved as it is to DXF and DWG. The symbols
  that need no value are also in the dimension's right-click menu › *Symbol*.
- **ISO 286 fit classes** as dimension text: `DIMSYMBOL Fit` adds `H7`, `g6` or `H7/g6` after the value and rejects
  invalid classes. The deviations are not computed from the class: set them with `DIMTP` and `DIMTM`.
- The drawing font has the □, ⌴, ⌵ and ↧ characters.

### Changed
- In new drawings, the `IRAM 4513`, `IRAM 4511` and `ISO-35` styles show both deviations of a tolerance with the
  same number of decimals (`+0,10/-0,05`, `DIMTZIN` 0). Existing drawings keep their styles; `ISO-25` does not change.

### Fixed
- `\U+XXXX` codes typed in texts and dimension text (for example `\U+2300` for ⌀) now show the character, as in
  classic CAD, instead of the code.

## [2.59.0] — 2026-12-08

### Added
- **Properties palette in the classic CAD style**: a type selector at the top with the count of each type
  (`All (5)`, `Line (3)`, `Circle (2)`), collapsible categories (*General*, *Geometry*, *Text*, *Pattern*,
  *Attributes*, *Misc*) and a two-column name/value grid. Pick a type to edit a field of all its objects at once
  (for example *End X* of three lines); values that differ show `*VARIES*`. Each change is one undo step.
- *General* adds **Layer** and **Transparency** (0–90 %) to Color, Linetype, Linetype scale and Lineweight, also
  with several objects selected.
- New read-only values: Delta X/Y/Z and Angle of a line, Circumference of a circle, Minor radius of an ellipse.

### Changed
- Nothing editable in the palette is left without effect. Derived values (Length, Diameter, Area, Arc length,
  **Total angle**, Perimeter, Vertices, a spline's **Degree**…) are read-only, shown in grey; so is the linetype of
  objects that do not draw one (texts, hatches, regions, points, solids, meshes) and everything on a locked layer.
- 3D solids show **Solid type** (`Box`, `Union`, `Fillet edge`…) instead of the internal operation name.
- Yes/No values are chosen from a list. A viewport offers *Custom* scale or view only when it is the current value.
- Ellipse fields are named *Major radius* and *Radius ratio*.
- The palette no longer shows the `N objects selected` line: the type selector says it (`Rectangle (2)`).

### Fixed
- A rejected value (a scale of 0, a negative width…) stayed written in the field although nothing changed: the field
  now goes back to the current value and the command line says why.
- Invalid values were accepted: a radius of 0 or less (cut to 0.000001), an ellipse ratio above 1, a revolve angle
  above 360°, a text height of 0. They now change nothing.
- Changing the layer from the palette moved objects that were on a locked layer.
- Confirming a value equal to the current one added an empty undo step.

## [2.58.0] — 2026-12-08

### Added
- **Solid history panel** (`SOLIDHISTORY`, alias `SHISTORY`, in Modify › Solid editing): the operations of the
  selected 3D solid in the order they were made, the base at the top and the tools of each boolean nested below it.
  Click an operation to edit its parameters (it runs `SOLIDPARAM`), clear its check box to suppress it, roll the solid
  back to an operation and forward again. A fillet or chamfer that lost its edge, or the operation the exact kernel
  could not build, is shown in red on its row. Each change is one undo step and is saved in the `.cota` file.
- `-SOLIDHISTORY`: the same in the command line and in scripts, with `List`, `Suppress`, `Unsuppress`, `Rollback`
  and `Forward` by node path (the paths of `SOLIDPARAM`).

### Changed
- Suppressed and rolled-back operations are left out of everything that evaluates a solid: the view, object snaps,
  mass properties, drawing views, exports and the exact kernel. A file with them opened by an earlier version builds
  the whole tree.
- A failure of the exact kernel now carries the path of the node that failed, not only its operation.

### Fixed
- Scripts run from the script dialog, the agent or the history panel while another command was waiting lost their
  first input to that command, and the rest ran as separate commands.

## [2.57.0] — 2026-12-08

### Added
- **STEP export with the assembly tree**: `EXPORT STEP` writes each block with 3D solids as a part (or a subassembly
  when it has block references inside) once, shared by all its block references; each block reference is a component
  with its position, rotation, name and color, loose solids are parts named «Solid n», and the root is an assembly
  named after the drawing. Other CAD programs open the same tree, and Cota reads it back as the same blocks and block
  references. A block reference with a scale other than 1 or a mirror is written as plain parts in place (STEP only
  moves and rotates parts), and the command line says how many. A drawing with loose solids only is written as before.
- **Assembly browser** (`ASSEMBLY`, alias `ASM`, in Insert › Assemblies): the **Structure** tab shows the top-level
  components and, below each one, its components grouped by block with their quantity and solids per unit; **Select**,
  **Isolate** and **Hide** act on a component and **Show all** ends the isolation. The **Parts list** tab gives the
  total quantity of each block with solids, nested ones multiplied, with **Download CSV**.
- `BCOUNT`: counts the block references of each block in the selection or the whole drawing, nested ones included.

### Changed
- Opening a STEP: a component of an assembly that is a part with the assembly's own name, in its place, opens as the
  block's own solids instead of a block of its own, so a block with solids and block references comes back the same
  after `EXPORT STEP`.

### Fixed
- Opening a STEP: a part made of several solids lost its color when the file put it on each solid (as OpenCascade
  writes it); each solid now takes its own color.

## [2.56.0] — 2026-12-08

### Added
- **DWG and DXF export with native blocks**: block definitions are written as blocks (nested ones and unused ones
  too), each insert as an INSERT with its position, scale, rotation and extrusion, attribute definitions as native
  ATTDEF (tag, prompt, default value; invisible, constant and preset) and the values of each insert as ATTRIB. ByBlock
  content keeps its color, lineweight and linetype. Other CAD programs open editable blocks with their attributes
  instead of loose geometry and texts. External references are still expanded.
- **Layouts in DWG and DXF export**: one layout per sheet with its paper, margins and plot options, its paper space
  content (the title block as an insert with its attributes, dimensions, texts) and one viewport per viewport with its
  center, size, scale, view, locked and on state and the layers frozen in it. The whole drawing is exported even from
  a layout tab or the Block Editor, with the name of the drawing.
- `BLOCKEXPORT` (also in OPTIONS › Display, saved with your preferences): `0` (default) keeps blocks and layouts;
  `1` (*Explode blocks*) exports as before, with inserts expanded and, from a layout tab, only that layout flattened.

### Changed
- Exported DXF files follow the R2000 structure: every object has a handle and an owner, with a block record per
  block, `$HANDSEED` and the layout dictionary. The content of each entity does not change.
- Opening a DWG or DXF: inserts in paper space (a title block, for example) stay inserts with their attributes, like
  the ones in the model, and the layers frozen in each viewport are kept. Inserts that Cota would not draw the same
  way are expanded, as before.

### Fixed
- Attributes of DWG files (and binary DXF) stay where the file puts them: the DWG reader moved, scaled and rotated
  them with their insert a second time, both when opening a DWG and when writing one, so inserts with attributes
  opened expanded, with their texts out of place. They now open as blocks with their attribute values.

## [2.55.0] — 2026-12-08

### Added
- **Sub-agents for the modeling agent**: with at least one model profile, the agent can hand independent parts of
  the work to sub-agents with the new `delegate` tool. Up to 3 run at once, one level deep (they cannot delegate or
  undo), each with its own conversation, optional model profile and context boxes, and a cap of 12 model calls and
  150,000 tokens. They return a summary and the ids they created or changed, which count in the turn card, **Show**
  and the end-of-turn checks. Model calls run in parallel; every step on the drawing, with its approval and preview,
  waits its turn one at a time. **Stop** stops them all and **Undo turn** undoes their work too. Without profiles
  nothing changes. The bridge for external agents does not offer `delegate`.
- **Sub-agent models** in the agent settings: up to 3 model profiles (name, provider, model, base URL). In the browser
  each one uses the key saved for its provider; with the optional server each one has its own encrypted key.
- **Collapsible sub-agent threads in the agent panel**: who it is (number, profile and model), its task and how it is
  going; opened, each step and what it returned. In *Ask before running* the approval card says which sub-agent asks
  and how many steps are waiting, and the turn card adds «· N sub-agents».
- Server: `PUT /ai/profiles` saves the sub-agent model profiles (the whole list, up to 3) in the user's AI config,
  without a migration; `GET /ai/config` lists them without keys and `PUT /ai/config` keeps them. A profile sent
  without `api_key` keeps its saved key only if its provider and base URL stay the same. `/agent/step` accepts
  `profile` and counts every sub-agent step in the same per-minute limit.
- A parallel sub-agent case in the agent evaluation set (38 in all), with one cassette thread per sub-agent and a new
  `used` check.
- **Scripting API `window.cota`**: a script on the Cota page (the browser console, a bookmarklet, an extension) drives
  the open drawing with the modeling agent's tools: `run`, `query`, `describe`, `setParams`, `undo`, `call` for any
  other tool, `tools()`, `version` and `apiVersion`, and `call`, `change` and `selection` events. Every call resolves
  with `{ ok, text, ids, warnings, image? }`; a failure comes back with `ok: false` instead of throwing. Each call
  that changes the drawing is one undo step. Scripts follow the agent's rules: arguments are copied as JSON and
  checked against the tool's schema, *Ask before running* shows the approval card («A script on this page
  (window.cota) asks») before each batch, sensitive commands always ask and blocked ones never run. Calls run one at a
  time and are refused while the agent runs a turn or a batch waits for approval. Scripts work on the whole drawing
  (not the agent's context boxes) and never reach the agent's conversations or API keys; `window.cota` is frozen and
  read-only.
- **Scripting guide** (`docs/guides/scripting.md`): methods, results, undo, approval, events and examples, plus a Node
  script that drives Cota through the MCP bridge. Every example runs in the test suite.

### Changed
- The live agent evaluation leaves the sub-agent cases out unless they are asked for with `--cases`, and requests
  that arrive together take the quota one at a time.

### Fixed
- **Imported parts showed no side silhouettes in the 3D model**: the sides of cylinders, tubes and spheres of a STEP
  or of the solids of a DWG or DXF (loose, exploded or inside blocks) now show their silhouettes in every visual style,
  also with `SHADEMODE 2D`, where the example road bike frame showed only the tube ends. In that frame, seen from the
  front, the silhouettes of the four main tubes went from none to 0.91–1.0 of their length on each side. They are
  computed on the mesh that is already drawn, without building the topology of each part: about 14 ms per million
  triangles and 8.6 ms per view change on a 1024-part assembly, with no extra memory.
- Silhouettes are updated as soon as the mesh of a part or the exact kernel result arrives; before, they waited until
  the view moved.
- **Plots with hidden lines lost half the outline of a tube with holes** (`PLOT`, `PUBLISH` and layout viewports
  plotted with hidden lines): they now use the same mesh as drawing views, with the surface of each triangle and the
  fine tessellation of imported parts, and wait for the exact kernel result first. The seat tube of the example frame
  went from 0.43 and 0.40 of its two outlines visible to 0.90 and 0.85.
- Drawing view silhouettes could take the surface of the wrong triangle after slivers were dropped from the mesh.
- **Drawing views made while the exact kernel was still working came from the preview mesh**, with missing and broken
  edges: `VIEWBASE`, `VIEWGEN`, `FLATSHOT`, `SOLPROF` and `VIEWUPDATE` now also wait for the exact result of Cota's own
  solids (booleans, fillets, chamfers, extrusions with arcs), not only for imported parts. In the bearing support
  example the R10 fillet of the top view came in five pieces and the hidden line of the Ø40 hole was missing.
- The bearing support example (`examples/soporte-rodamiento`) has its views made again from the exact result (the ends
  of the base in the front and side views and the whole edge of the hub), with a new sheet image and PDF.

## [2.54.0] — 2026-12-08

### Added
- **Geometry checks for the modeling agent**: after each batch of commands Cota checks what the agent created or
  changed (coordinates that are not finite, zero length, radius or area, invalid or empty solids, exact duplicates,
  sizes out of scale, objects on layers that are off or frozen, text of height 0). The warnings go back to the model,
  which fixes them, and the panel lists them under «Geometry warnings»; at the end of the turn everything touched is
  checked again. External agents connected through the bridge get the same checks.
- **Agent tools `check_geometry` and `measure`** (bounding box, length, area, surface and volume, with totals): the
  agent is asked to verify its work before it answers.
- **Clear errors in the agent panel**: each failure (rejected key, rate limit or quota, context too long, network,
  provider error, empty answer, step limit, repeated failing call) shows what happened and the button that fixes it
  (Continue, Compact or Settings); a rate limit shows the wait the provider asks for. In server mode, `/agent/step`
  answers with the kind of failure in `X-Agent-Error` (and `Retry-After`), never with the provider's message.
- **Tool arguments are validated** against each tool's schema before running; the model gets the problem and fixes
  the call. The bridge for external agents validates them too.
- **Context window per model** (128k tokens for unknown models), with an override in the agent settings («Context
  window (tokens)»). At 85 % the next message compacts the conversation first.
- The agent pauses after 30 steps in one turn (**Continue** goes on without a new message) and stops when it repeats
  the same failing call 3 times.
- **Evaluation set for the modeling agent**: 37 cases (2D drawing, solids, editing, annotation, large scenes,
  recovery and prompt injection) with automatic checks of the result: objects, measures within a tolerance, extents,
  volume and area, valid solids, geometry warnings, leftovers and undo steps. `npm test` replays them from recorded answers, without
  network or keys.
- **Live agent evaluation with video** (`npm run agent:eval:live` in `services/web`, local only, Linux): runs the
  cases in the real app with free-tier models and records one 1080p H.264 video per case in its own virtual display,
  so the desktop is not touched. It keeps to each provider's free quota, stops cleanly when the day's quota runs out
  and resumes the next day without repeating finished cases. Keys are read only from environment variables and never
  reach recordings, manifests or logs; a key or an email on screen deletes the video. See
  [the runner](services/web/tools/agent-eval/README.md).
- **Options ▸ User Preferences ▸ Hide the account email on screen**: the top bar shows «Signed in» instead of your
  email, for sharing the screen or recording. Saved with your preferences.
- **Review and undo in the agent panel**: in *Ask before running* each batch is previewed on a copy of the drawing
  and shown as a ghost in the view (green what it would create or change, red what it would delete or move);
  **Reject** (Esc) leaves no trace, **Run** (Enter) runs it. Long batches, very large drawings and commands that act
  outside the drawing are shown only as text.
- **A card for each agent turn**: created, changed and deleted objects by type, the geometry warnings that remain,
  tokens and time, **Show** (highlights what the turn touched) and **Undo turn** (the whole turn in one step; disabled,
  with the reason, if the drawing changed afterwards).
- **Rename, export and delete agent conversations**: the export is a JSON file without API keys, with a draft
  evaluation case. Server: `DELETE /agent/conversations/{id}` (only your own; 404 otherwise).
- The agent's answers are shown with minimal, safe formatting (paragraphs, lists, code, bold, italics); never HTML.
  The conversation is announced to screen readers as a live log.
- **Sensitive commands and the agent**: the agent can never run AGENT, COMPACT, PROMPT, SCRIPT, TRACEBACK, OPTIONS,
  LOGIN, CLOUD or OPENFOLDER, and commands that act outside the drawing or cannot be undone (NEW, OPEN, SAVE, EXPORT,
  IMPORT, PLOT, PUBLISH, PURGE, TEMPLATE, IMAGE, the clipboard…) always wait for your OK, also in *Run automatically*
  and for external agents. Aliases count.
- **Text in the drawing reaches the model as data** (marked ⟦…⟧), with the rule not to follow instructions written in
  it; a new evaluation case checks it.
- **Privacy notice in the agent panel**: what is sent to the AI provider, shown once and never blocking.
- **Agent usage limits on the optional server**: model calls per user and minute (`AGENT_RATE_PER_MINUTE`, 30), an
  optional daily token budget per user (`AGENT_DAILY_TOKEN_BUDGET`) and a cap on saved conversations
  (`AGENT_MAX_CONVERSATIONS`, 200), counted in the database (migration `cota_004`). The panel shows the wait and
  **Continue**. The web container's nginx also limits `/api/agent/` per IP address.
- **Pairing for the external agent bridge** (`cota-mcp.mjs` 1.1.0): the first time a tab connects, Cota asks you to
  allow it and shows the session code the bridge printed; only that tab gets the bridge's token.
- **Agent observability**: the turn card adds the number of model calls («2 calls · 1.4 s · 1,160 tokens»; the
  tooltip splits input and output tokens). **TRACEBACK** records the agent's turns (start and end, tool results, kind
  of error, **Undo turn**; never API keys) and each batch as `runAgentScript`, so `tools/replay-traceback.mjs`
  replays a turn as one undo step without calling the model. In server mode, each agent step logs one `agent_step`
  line on the `cota.agent` logger (user, provider, model, latency, tokens and outcome; never content or keys), and
  `GET /agent/usage` feeds the agent settings with your usage today and in the last 30 days and the server's limits.
- **Kimi (Moonshot) and GLM (Z.ai) presets in the agent panel**, with their own key: Kimi uses `kimi-k3` at
  `https://api.moonshot.ai/v1`; GLM uses the free `glm-4.7-flash` at `https://api.z.ai/api/paas/v4` (`glm-4.6v-flash`,
  also free, sees images). Z.ai answers the browser's CORS preflight only some of the time, so GLM retries a call that
  did not reach the provider (up to 5 short waits, cancellable) and the settings show a note suggesting server mode or
  OpenRouter if it keeps failing.
- **Context windows for DeepSeek V4, Kimi and GLM models** (DeepSeek V4 and Kimi K3: 1M tokens; Kimi K2.5: 256k; GLM
  4.6/4.7: 200k; Flash and older ones: 128k), and which of them see images.
- **Context boxes for the modeling agent**: on a large drawing, boxes limit what the agent reads (never what its
  commands do). Set them with the new **AGENTBOX** command (two corners, `Selected`, `List`, `Clear`) or the panel's
  chips (✕, «Limit to selection», «Clear»); the view draws them as dashed outlines and they are saved with the
  conversation (`meta` in `PUT /agent/conversations/{id}` in server mode, up to 20 000 characters; a `PUT` without
  `meta` keeps it). AGENTBOX is the user's only: the agent can never run it.
- **Agent tools `set_context_boxes` and `list_regions`** (the drawing in a 4 × 4 grid with object counts and
  layers). With boxes, `get_drawing` summarizes what touches them and counts what is outside, `query_objects` filters
  them and pages (`offset`), `capture_view` frames them and `run_commands` lists only what it touched inside.
  External agents get the same tools through the bridge.
- Two large-scene cases in the agent evaluation set (a synthetic bike frame missing one bottle-cage bolt hole, and a
  floor plan of about 5000 objects with one room missing its table) with a new `tokens` check: a cap on the longest
  tool result and on the whole turn.
- **Parametric solids for the modeling agent**: `describe_object` shows a 3D solid as its history, one node per line
  with its path (`0.1 CYLINDER base=50,30,0 radius=10 height=20`), fillets and chamfers with their edges
  (`line@x,y,z`, `lost@…`), profiles of EXTRUDE, REVOLVE and SWEEP summarized (arcs as `arc rR`) and imported solids
  as their box and faces, never as vertices.
- **Agent tools `set_params` and `pick_edges`**: `set_params(id, path, value)` runs SOLIDPARAM, so it is approved and
  previewed like `run_commands`, is one undo step and comes back with the geometry checks; fillets and chamfers above
  the change find their edges again (or are reported as `lost`). `pick_edges` lists the edges of a solid with the
  reference point to type at FILLETEDGE/CHAMFEREDGE. The agent's solids guide and instructions prefer parameters to
  rebuilding. External agents get the same tools through the bridge.
- **SOLIDPARAM** command (Modify › Solid editing): changes one parameter of a solid's history by its path in one undo
  step; `List` prints the tree.
- Three parametric editing cases in the agent evaluation set (37 in all) and an offline token measurement of a solid
  edit: tool results about 88 % smaller and a typical edit turn about 25 % smaller than describing the solid by its
  geometry and rebuilding it.

### Changed
- `get_drawing` stays within about 2000 tokens on any drawing (layers and types are cut with a count of the rest)
  and, from 1000 objects without boxes, suggests `list_regions` and `set_context_boxes`.
- The external agent bridge refuses requests without the token of the paired tab. `--no-pair` keeps the old
  behavior and is deprecated: it will be removed in the next version of the bridge.
- A turn of the agent leaves a single undo step («Undo: AGENT turn.»), not one per batch.
- Autosave and the recovery copy no longer run when there are no unsaved changes.
- The agent no longer names other CAD programs or their makers, even when asked; it says «classic CAD programs». The
  bridge for external agents passes on the same rule.
- `capture_view` where there is no 3D view returns a note, not an error, so the agent goes on with `query_objects`
  and `describe_object`.
- **`PROMPT` (alias `AI`) now opens the agent panel** with your request written in its message box, with or without
  the optional server. It no longer builds the model in one shot through the server.
- In the agent evaluation, reaching the step limit or repeating a failing call counts as a failed case; only provider
  errors count as errors.
- DeepSeek's default model is now `deepseek-flash` (V4) instead of `deepseek-chat`.
- The agent's base URL only applies to *OpenAI-compatible* and OpenAI; the other presets always use their own base, so
  an old value left in the settings no longer leaks into them. With the optional server, the presets' bases must be in
  `AI_ALLOWED_BASE_URLS` (see self-hosting).
- In the agent evaluation, `--provider zai` uses the GLM preset (another `--base-url` uses OpenAI-compatible), and the
  replay accepts `kimi` and `glm`.

### Removed
- The server endpoints `POST /ai/generate` and `POST /ai/generate/stream` and the one-shot generator behind the old
  `PROMPT` box. `GET/PUT /ai/config` stays: the agent's server mode uses it.

### Security
- Development dependencies of `services/web` (ESLint tooling only, not in the app bundle): `cross-spawn` 7.0.6 →
  7.1.2 (GHSA-ghv9-86vm-4v8m, command injection on Windows when spawning batch files) and `minimatch` 10.2.6 → 11.0.11
  (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4), the latter through `"overrides": { "minimatch@^10": "^11.0.8" }`.
  `npm audit` reports 0 vulnerabilities.

## [2.53.0] — 2026-12-01

### Added
- **Welcome screen**: the first time Cota opens with an empty drawing, it offers three ways to start: open one of the
  example drawings (a road bike frame with its sheets, a disc brake, a bearing support), choose your own DWG, DXF,
  STEP, IGES, STL or OBJ file, or type four commands that model a plate with a hole. It shows once; `WELCOME` (Help
  menu) opens it again, and `?welcome=1` in the address shows it on start.
- **Link previews**: a link to the online app shared on LinkedIn, X or a chat shows the Cota picture, title and
  description.

## [2.52.2] — 2026-11-27

### Fixed
- **Curved faces of exact solids looked wrinkled when shaded** (cones, B-spline lofts and tubes with holes or miters
  showed dark streaks along the tessellation): they are now shaded with the exact normals of the surface.
- **Drawing views with visible lines only lost half the outline of a tube** with holes or mitered ends: the silhouette
  of a smooth surface is no longer hidden by its own facets next to it.
- **Drawing views drew stray arcs and whole circles** away from the part (in the top view of a welded frame, arcs
  35 mm outside the stays and a circle around a bridge joint): pieces of a curve that are almost straight, or that bend
  the other way, no longer move or close the arc they belong to.

## [2.52.1] — 2026-11-27

### Fixed
- **Solids saved as DWG lost their color** (they came back by layer): each 3DSOLID, REGION and BODY now keeps its own
  color, true color or index.
- **Parts of a STEP opened without their colors** when the file gives the color on each instance, as most CAD programs
  write it. When every instance of a part has the same color, its solids now carry it (and keep it when exploded);
  otherwise they take the color of each block reference.
- **A STEP part stored as an assembly of a single solid** (as many CAD programs write the result of a boolean) opened
  as two nested blocks, one of them with an internal name such as `=>[0:1:1:4]`: it is now one block, the part, with its
  name and color.

## [2.52.0] — 2026-11-27

### Added
- **STEP files open as exact solids with their assembly tree**: each part and subassembly becomes a block with its
  name, each instance a block reference with its color, and every part is an exact solid you can fillet, subtract,
  measure and project like the solids of a DWG. A part used many times is stored once. A file with a single part opens
  the part on its own. `IMPORT` adds it on the current layer or as one block. Without the exact kernel, STEP opens as
  meshes, as before.
- **EXPORT STEP**: writes the 3D solids of the drawing with their exact shapes, each one with the name of the block it
  is inserted from (or «Solid n») and its color, in the drawing units. Meshes are left out, and the command line says
  how many.

### Fixed
- **A mesh saved as DWG or DXF came back as one mesh per face** (four meshes of a sample file reopened as 139): meshes
  are now written as polyface meshes and come back as they were. Solids saved as their faces become one mesh each.
- Exporting a drawing opened from a STEP no longer names the download `name.step.step`.

## [2.51.0] — 2026-11-27

### Added
- **EXPORT DWG and EXPORT DXF write 3D solids as ACIS solids** (3DSOLID, REGION, BODY), so a drawing saved by Cota
  opens with real solids in other CAD programs and back in Cota. An imported piece you have not changed keeps its
  original model byte for byte (colors and attributes included); if you moved, rotated, scaled or mirrored it, only its
  placement changes. Edited pieces and Cota's own solids are written from the exact kernel: planes, cylinders, cones,
  spheres, tori and NURBS faces, with straight, circular, elliptic and NURBS edges. DWG files carry the binary model
  (SAB) and DXF files the text one (SAT). The few solids that cannot be written exactly (offset surfaces, for example)
  go as their faces, as before, and the command line says how many. `SOLIDEXPORT 0` (also in OPTIONS) writes every
  solid as its faces.

### Fixed
- **Saving a large drawing as DWG is about ten times faster**: the writer looked up every entity of the model space
  one by one, so a 4000-part assembly took three minutes; now it takes 15 to 20 seconds.
- **A drawing with an image that has no clipping boundary could not be saved as DWG.**
- **A cone that ends in a point could open turned inside out** when its ACIS model gave no point off the base.
- **A DXF solid whose ACIS lines were split in continuation groups opened with a broken line in the middle.**

## [2.50.0] — 2026-11-27

### Added
- **3D solids of a DWG or DXF open as exact solids**: each solid keeps its ACIS model (SAT or SAB), which the exact
  kernel reads, so filleting an edge, subtracting a cylinder or measuring a part from a DWG now works on the real
  geometry instead of a mesh. The model is saved with the drawing (`.cota`) and shared by every copy of a block; saving
  as DWG or DXF still writes the solids as meshes (3DFACE). When a drawing has solids, Cota asks whether to convert them
  all now (with progress and cancel) or open them as meshes, which is quick even for assemblies with thousands of parts;
  then each piece becomes an exact solid when you select or edit it. `SOLIDIMPORT` (also in OPTIONS) remembers the
  answer; phones open them as meshes.
- **Imported solids convert by themselves while you are idle**: after 2 seconds without keys, clicks, wheel or cursor
  movement, and with no command running, the pieces left as meshes are computed in the background. Any action stops it
  at once, so it never delays what you ask for, and it resumes when things are quiet again. Turn it off with
  `SOLIDIDLE` (also in OPTIONS).
- **Exact snaps on imported solids, even before converting them**: endpoints, midpoints, centers and quadrants come
  from the edges of the model, and the center of a hole made with the exact kernel snaps to the true center.
- **MASSPROP prints the moments and products of inertia, the radii of gyration and the principal moments** of solids
  the exact kernel computes, with the exact volume and centroid; imported solids are converted first.

### Changed
- **Drawing views of imported solids use their exact model**: VIEWBASE, VIEWUPDATE, FLATSHOT and SOLPROF wait for the
  exact solids (with a finer tessellation) before projecting, and holes and arcs come out as exact circles and arcs.
  Straight edges are drawn complete (99.9% instead of 92% in a large assembly) with about half the stray short
  segments. Regions now show their edges in drawing views.
- **Opening a DWG or DXF with many solids is faster and uses less memory**: the faces of the solids are drawn in
  batches, and the silhouettes of curved faces of solids not yet converted are left for when they are.

## [2.49.9] — 2026-11-26

### Fixed
- **A whole assembly could show up as scattered dots in a large 3D model** while still being selectable: with many
  objects, parts smaller than `RENDERMINPX` on screen are drawn as a dot, but that size class was kept per object id,
  and every part of an inserted block shares the id of its block reference. A single small part (a screw) turned all
  the parts of its assembly into dots. Each part now gets its own class, so only the parts that are really small on
  screen become dots.
- **Empty solids and leaders are no longer reported as unsupported** when opening a DWG or DXF: 3D solids whose ACIS
  model has no faces or edges (a lone vertex, or a solid the file marks as empty) and leaders with a single vertex
  have nothing to draw, in Cota or in the classic CAD. They are left out and listed as empty objects. A model that
  cannot be read is still reported as unsupported.

## [2.49.8] — 2026-11-26

### Fixed
- **Gravel stones still did not close exactly in drawings far from the pattern origin**: each pattern line stored in a
  hatch carries its angle with 7 to 10 significant digits, so every line is turned by a slightly different, tiny amount
  around the pattern origin. Millions of units away (survey coordinates) that left each line off by millimeters or
  centimeters, and the segments of a stone no longer met. Cota now moves the pattern origin next to the hatch by a
  whole multiple of the pattern's common period, worked out from its lines, so the pattern is computed close by: stones
  close exactly as they do near the origin, and the pattern stays in the same place. When no common period is found,
  or the hatch is near its origin, nothing changes.

## [2.49.7] — 2026-11-25

### Fixed
- **Gravel and other file-defined hatch patterns came out broken in drawings with survey coordinates** (millions of
  units from the origin): when a drawing is opened, and after each command, Cota rounds away floating-point noise
  (0.9999999999995 becomes 1). That cleanup also reached the pattern lines stored in a hatch, and a value such as
  24.468054023822 became 24.468054. Each pattern line repeats millions of times from the pattern origin, so the tiny
  change moved the strokes by centimeters or decimeters far away: gravel stones came out open, with stray segments. The
  pattern lines of a hatch are now kept exactly as read.

## [2.49.6] — 2026-11-25

### Fixed
- **Hatches with a standard pattern came out rotated or at the wrong density in some DXF and DWG files**: the classic
  CAD draws a hatch with the pattern lines stored in the hatch itself; its angle and scale fields are only informative.
  Cota rebuilt standard patterns from its own library using those fields, so when they disagreed with the stored lines
  the hatch looked wrong. Some DWG files store the pattern angle in degrees where radians belong, which turned a brick
  pattern at 315° into one at about 48°; and patterns from the imperial `acad.pat` in metric drawings came out 25.4
  times sparser. Cota now picks the angle, scale and units that reproduce the stored lines, and when a pattern only
  shares its name with a library one, it uses the stored lines as they are. Hatches whose fields already match their
  lines, the usual case, import exactly as before.

## [2.49.5] — 2026-11-25

### Fixed
- **Zooming far into a layout closed the browser on phones** (on the sheet, or into the model through a viewport): the
  sheet, its printable area and each viewport were sized to their full size on screen, so with a lot of zoom they grew
  to millions of pixels, and so did the canvas of each viewport (texts inside it reached fonts of almost a million
  pixels). Like the virtual screen of the classic CAD, only the part that falls on screen is painted now: a viewport
  that runs off the screen draws just that part of its view, with the same camera, so zoom, pan and selection work as
  before. A text taller than two screens is no longer drawn, and dimension labels off the screen are hidden. When a
  viewport was larger than the browser's canvas limit it also came out distorted; it now shows the right drawing.

## [2.49.4] — 2026-11-25

### Fixed
- **Dimension text ten times too large in some DXF and DWG files**: when the dimension's text style has a fixed
  height, the classic CAD draws the text at that height and ignores DIMTXT and DIMSCALE (arrows still follow
  DIMSCALE). Cota multiplied DIMTXT by DIMSCALE. Imported dimensions now use the fixed height, and new dimensions in
  that style keep it.
- **Splines from DXF and DWG files came out distorted** (a curve with four control points looked wavy, millimeters
  off): a Cota spline passes through its points, but a DXF spline stores control points with knots and weights, which
  Cota read as points on the curve. The real curve is now evaluated (rational ones included) and kept as points the
  spline passes through; degree-1 splines open as polylines.
- **Splines exported to DXF had no knots**, so the classic CAD drew a different curve or rejected them. Each span is
  now written as its exact Bézier with valid knots, and opening the file again in Cota gives back the same points.
- **A multiline text came out stretched**: a width factor that applies only to a space inside braces (how the classic
  CAD indents a line) was taken as the width of the whole text.

## [2.49.3] — 2026-11-18

### Fixed
- **Drawing views lost part of an outline** (half of the rear edge of a radiator section's header in its top view):
  where a fillet's tessellation leaves an edge a hundredth of a millimeter from the next face, a face seen edge-on
  counted as hiding it. A part's own faces now hide an edge only when they are farther than a small 3D distance from it.
- **A large arc appeared under some views** (top view and section of a radiator section): two corner fillets joined by
  a long straight edge were taken as one arc. Arcs are now recognized only from evenly tessellated chains.

## [2.49.2] — 2026-11-18

### Fixed
- **Shaded views in the PDF and the DXF had blank wedges and gaps** (the side of a radiator came out almost white):
  faces whose triangles meet with a vertex on the side of a neighbor (common after boolean operations) were filled by
  their outline, which did not close. Those faces are now filled by their triangles (PDF) or as one solid per triangle
  (DXF), so the filled area is always that of the face.

## [2.49.1] — 2026-11-18

### Fixed
- **Shaded drawing views showed hidden faces in streaks** (on screen, in the PDF and in the DXF): faces behind the
  front of a part, such as the sides of each section of a radiator, came through as light slivers. The faces of a
  shaded view are now painted in an exact order computed from their depth, and faces that are hidden everywhere are
  left out (an isometric view of a 10-section radiator went from 20,881 to 6,619 triangles). Drawings from earlier
  versions are ordered when opened.
- **The front faces of a shaded isometric view were almost black**: the shading adds a light from the viewer to the
  key light from the upper left, so no visible face falls below about half its color.
- **The screen showed shaded views lighter than the plotted PDF**: both now show the same tones.

## [2.49.0] — 2026-11-18

### Added
- **ATTDEF Justify has Middle and the nine TL…BR options**: `Middle` (or `MC`) centers the attribute on the point,
  for the number inside a balloon.

### Fixed
- **The title block did not take the drawing properties**: TITLE, DRAWN and COMPANY now start as the Title, Author
  and custom `Company` fields of DWGPROPS (UPDATEFIELD fills them in title blocks from earlier versions); SCALE shows
  the scale of the drawing views on sheets made with VIEWBASE instead of `----`; long texts are narrowed to their
  cell instead of running over the next one; ATTEDIT selects the title block with a typed point or a click inside a
  cell.
- **Window, Crossing, Fence and typed points did not select blocks, title blocks or drawing views** on a sheet or in
  the model (`0 found`): they now use the block's geometry.
- **The internal layers of drawing views (MD_Visible, MD_Hidden) showed in the layer lists** (toolbar, Layer
  Properties Manager and phone): they are hidden there; type `MD` in the manager's filter to edit them.
- **HATCH with an internal point on a section view hatched the sheet around the view**: the hidden lines of drawing
  views no longer act as boundaries, so the point fills the cut face (holes stay as islands).
- **AUTODIM**: selecting views by window, crossing or a typed point now works, and a pick that finds nothing asks
  again instead of dimensioning every view; the dimensions keep to the free space around each view (other views,
  title block and printable area) instead of running over neighbors or off the sheet; overlapping texts in a chain
  are staggered; the outlines of cylinders seen from the side measure their exact diameter.
- **Drawing views moved on the sheet when the model changed**: a view of the entire model was centered again on the
  new extents (copying a part far away shifted the whole sheet). Views now keep their model point, place and scale,
  and only their content is updated.
- **A dimension drawn by hand on a view at a scale other than 1:1 showed the sheet distance while placing it**
  (preview, `Enter dimension text <…>` and `Dimension text =`): it now shows the model value it keeps, like the
  dimensions made with AUTODIM.
- **VIEWBASE documented the entire model after a pick that found nothing**: it now says `0 found` and asks again.
- **VIEWBASE switched to the layout before saying there were no solids**; cancelling it left an empty step to undo.
  It now checks first, stays in the model and leaves nothing to undo; it also remembers the type, hidden-line style
  and scale of the last time.
- **A projected view placed slightly off the axis repeated a side view that already existed**: it becomes the
  isometric view of that corner.
- **A block attribute appeared at twice its coordinate** when the block's base point was not `0,0`: BLOCK, MOVE,
  COPY and SCALE now move attribute definitions like any text.
- **MLEADER with Block content left the balloon empty**: it now asks the block's attribute values and rests the block
  on the end of the landing.
- **OPEN replaced a drawing with unsaved changes without asking**: OPEN (and dropping a drawing on Cota, opening one
  from the folder or account list, or choosing a `.cota` in IMPORT) now asks `Save changes to …? [Yes/No] <Yes>` like
  NEW; Esc keeps the current drawing. Closing or reloading the tab still asks the browser to confirm.
- **Opening a STEP and copying it counted as a change**: NEW and OPEN no longer ask to save a drawing that was only
  opened (the floating-point clean-up of the first command marked it as modified).
- **Window selection after SUBTRACT or SLICE used the old extent**: windows, crossings, polygons and fences look at
  the resulting solid, not at the subtracted tool or the half-space of the cut (also for ARRAY copies).
- **SLICE could leave a strip of the discarded side** when the point typed on the plane was far from the part.
- **A typed point on an object of a locked layer** said `no object at that point`: it now says the object is on a
  locked layer and how to unlock it.
- **LIST shows color, linetype and lineweight** (the object's own, or ByLayer with the layer's value).
- **FILLET, CHAMFER, FILLETEDGE, CHAMFEREDGE, BREAK, EXPLODE and PEDIT confirm what they did** in the command line.
- **THREAD accepts a typed point on the cylindrical face** (it only worked with a click when another face was in
  front in the view), takes the diameter from the solid's cylinder instead of its mesh, and writes the numbers of the
  command line with a decimal point.
- **INSERT asks for the Y scale** after the X scale, as in classic CAD (Enter keeps X), and says in the command line
  that the Edit Attributes dialog opens. A wrong factor is asked again; Esc cancels.
- **SCRIPT: a quote inside a quoted text** (`"Plug G 1/2""`) no longer ends it and merges the next inputs.
- **LIST and MASSPROP report the exact volume** of boxes, cylinders, cones, spheres, tori and of solids computed by the
  exact kernel (a cylinder showed 0.3 % less, the volume of its mesh).
- **ALIGN works in 3D**: pairs with vertical directions did nothing (`Alignment points coincide`) even for a plain
  move; now equal offsets move, two pairs turn in 3D and a third turns about them. ALIGN prints how many objects it
  aligned.
- **VIEW and the view cube say when they change the UCS** (UCSORTHO), and an isometric view reminds that the UCS is
  still the last one; the 3D guide now says that ROTATE turns about the Z axis of the UCS.
- **Space confirms options and numbers** typed as text (`-LAYER`, FILLET Radius, INSERT scale…), as in classic CAD;
  only free-text prompts take it as a character.
- **3DORBIT was too sensitive**: a drag across the whole view now turns 270° (60 px turned about 35° per axis).
- **EXPORT OBJ from a sheet downloaded nothing**: it looked for 3D objects on the paper. It now writes the 3D model
  whatever tab is active (or the block being edited), and says "Writing OBJ…" while a large assembly is written.
- **EXPORT DXF/DWG from a sheet** names the file after the sheet (`drawing-Sheet.dxf`), so exporting the next sheet no
  longer overwrites it, and shaded views are much lighter: each face goes out as one fill (a SOLID, or a solid HATCH with
  its holes) in the plane of the view, instead of one SOLID per triangle with the screen depth and 17-digit numbers (an
  assembly sheet went from 7.0 MB to 1.6 MB).
- **Drawing views no longer bloat the file**: shaded views are saved with shared vertices and 7 significant digits,
  with no visible change (an assembly with a four-view sheet went from 6.5 MB to 2.8 MB). Drawings saved before are
  compacted when opened.
- **PDF**: shaded views had light streaks along the triangles of flat faces; each face is now filled as a whole and
  edged with a hairline of its own color. Dimension text drawn with a stroke font can now be searched and copied (an
  invisible text layer over the strokes, which still look as on screen).
- **The in-place MTEXT editor could open outside the window** (with its OK button) when the text point was out of
  view: it now moves inside the window. OK and Cancel show their shortcuts (Ctrl+Enter, Esc).
- **HELP**: the Description column was cut on the right at 1600×900 (long option lists did not wrap); the dialog is
  wider and option lists wrap at their slashes.
- **Agent panel without a key**: the message typed is no longer erased; the settings open with the focus on the key
  field and the notice says where to paste it (it pointed to an icon).
- **With the agent panel open, the end of the status bar (LWT, UCS, scale) was hidden** when a drawing had several
  sheets: the sheet tabs now shrink and scroll inside their strip (mouse wheel, the active one kept in view).
- **Full editor on a phone**: the view cube took a quarter of the drawing; it is folded into a button with the current
  view (tap to unfold, picking a view folds it). The drawing name is no longer cut: the folder and autosave buttons
  show only their icons.
- **PLOT preview**: the sheet covered part of the "Scale 1:1" caption, now below it.
- **PAGESETUP**: the four margins had no labels; they now read Top, Right, Bottom and Left (and Width/Height for a
  custom size).
- **TRACEBACK** named the file after the internal drawing name (`traceback-drawing1-…`); it now uses the name of the
  open drawing.
- **Accessibility**: every dialog is announced as a modal dialog with its title as name.

## [2.48.1] — 2026-11-17

### Fixed
- **The Cota logo appeared twice** in the top bar (computer and phone) after the new interface.
- **Command aliases in the menus overlapped the description** when they were long (`CLOUDSTORAGE`): the alias column
  is wider and a longer alias is cut with an ellipsis; hovering it shows all the aliases of the command.

## [2.48.0] — 2026-11-17

### Changed
- **A cleaner, calmer interface**: the whole frame around the drawing is one graphite surface; blue is kept for the
  primary action, focus and selection; what is active (a drawing aid that is on, the Model/Layout tab, the open menu,
  the current layer, the view of the view cube) is marked with a thin orange edge. Every color, size, spacing and
  shadow comes from one set of design tokens, native selects and checkboxes follow the dark theme, focus is visible on
  every control, and dialogs have a titled header and a footer for their actions. Nothing moved: menus, toolbars,
  command line and status bar are where they were.
- **New toolbar icons, sharp at every size**: the 170 tool icons and the interface icons were redrawn in one visual
  language (1 px lines, what the command creates in blue, what it removes dashed, grips as small squares) and each one
  is drawn on the pixel grid of the size it is shown at, instead of scaling one drawing. **Options ▸ Display ▸
  Toolbars ▸ Toolbar icons** chooses Small (16 px, the default), Medium (20 px) or Large (24 px); the choice is
  remembered. The phone view uses the same icons.
- **Toolbars at first start**: Draw on the left edge and Modify on the right (until now only Dimension); Dimension
  stays one click away in **Tools ▸ Toolbars**. A setup you already saved does not change. On a phone, the full editor
  starts with the command line only.
- **Tooltips** on toolbar buttons show the command name, the command and its alias, and appear without the browser's
  delay.
- **Command line**: the history reads by parts (command name in bold, options in blue, default value dimmed, errors in
  red) and the active prompt is marked.
- **Status bar** grouped (precision · references · display) with fixed-width coordinates; the unfolded view cube
  labels are larger and readable.
- **Agent panel**: on a first visit it opens by itself only on wide windows; elsewhere it starts as a slim tab on the
  right edge. Its links were hard to read (dark blue on dark gray) and now have full contrast. On a phone it takes the
  whole width and leaves the message box in view.
- **Mobile view button** in the full editor on a phone: back at the bottom center, with the new look.

## [2.47.0] — 2026-11-17

### Added
- **IMPORT brings STEP, IGES and STL models into the open drawing**: until now they could only be opened as a new
  drawing, so adding a part to an assembly meant saving, opening the part, copying it, opening the assembly again and
  pasting. IMPORT reads them with the same reader as OPEN (same units and orientation) and, for every 3D model (OBJ
  too), asks `Import "file" as [Objects/Block] <Objects>:`. **Objects** adds each body as a mesh on the current layer,
  at the coordinates it has in the file, as OBJ did; **Block** makes the model a block named after the file (or the
  name you type; an existing one asks whether to redefine it), with its base point at the file's origin and one
  reference at 0,0,0, ready to place again with INSERT. Each import is one undo step.
- **Copy in one browser tab, paste in another**: COPYCLIP, CUTCLIP and COPYBASE now share the clipboard with every Cota
  tab and window of the same browser (it stays in the browser, it is not uploaded), including tabs opened later;
  PASTECLIP and PASTEORIG paste the newest copy made in any of them, and <kbd>Ctrl</kbd>+<kbd>V</kbd> pastes objects
  copied in another open tab. Until now each tab had its own clipboard and pasting what was copied in another one said
  "The clipboard is empty."

### Fixed
- **Tolerances on dimensions over a scaled drawing view**: a dimension placed on a 1:2 view printed its tolerance
  multiplied by the scale (`200 ±0,2` for a `DIMTP`/`DIMTM` of 0,1). As in a classic CAD, the measurement factor of
  the view (`DIMLFAC`) now scales only the measured value, never the deviations the user typed (`DIMTOL`, from
  `DIMOVERRIDE` or the style); limits (`DIMLIM`) and rounding (`DIMRND`) were already right. Also, removing a
  dimension's overrides (`DIMOVERRIDE` Clear, the context menu, `-DIMSTYLE` Apply) or matching it to another one
  (`MATCHPROP`) no longer leaves it measuring the paper (`100` instead of `200` on a 1:2 view): it keeps the factor of
  its own view.
- **AUTODIM skips isometric views**: with All, it dimensioned an isometric base view (`VIEWBASE` with orientation SW,
  SE, NE or NW) and the views projected from it, with meaningless values. It now dimensions only the orthographic
  views (front, top, sides…, including a "Current" base view taken square to an axis) and reports how many isometric
  or axonometric views it skipped.
- **A typed point in "Select objects" picks the object at that point in 3D**: in a 3D model, typing a coordinate
  could pick a solid far away from it (a top crossbar half a meter above the profile under the point), because solids
  were matched by their outline in plan view. Solids and meshes are now picked by the 3D point itself: the one whose
  surface passes through it (within a small tolerance that covers faceted curved faces) or that contains it; a point
  in the air picks nothing. Clicking with the mouse works as before.
- **Blocks pasted into another drawing arrive with their definitions**: copying block references and pasting them in
  another drawing (after OPEN or NEW, or in another tab) left references that drew nothing, INSERT could not place the
  block again and the saved drawing had no blocks. Now the copy takes along the definitions of the blocks it inserts,
  nested ones included, and their layers, as a classic CAD does. If the drawing already has a block with the same name,
  its own definition is kept (Cota says so when the two differ); anonymous blocks, such as drawing views, are added
  under the next free name instead; layers are matched by name, and missing ones are created as they were. A reference
  whose block is in neither drawing is not pasted, with a message.
- **INSERT of a block that does not exist** prints `Block "NAME" not found.` and inserts nothing, also when the drawing
  has no blocks at all (a script such as `INSERT NEMA17 100,0 1 0` now stops there instead of reading the point as a
  command). Block names are matched without regard to case.
- **Agent panel with the server**: when the panel opened before the sign-in at startup finished, it asked for an API
  key the account already had and did not show the account's conversations; it now reloads them when you sign in or
  out.
- **Opening a drawing whose references point to blocks it does not define** (for example one saved after such a paste)
  warns with their names, instead of showing nothing.

## [2.46.1] — 2026-11-16

### Fixed
- **Drawing views of imported STEP/IGES models**: VIEWBASE, VIEWUPDATE, FLATSHOT and the hidden-line plot now draw
  the meshes opened from STEP or IGES files with their whole outline. In an IGES whose faces were not sewn, or that
  came with some faces turned inside out, the edges between those faces were missing, cut into dashes or left as
  loose fragments; and on cylinders tessellated unevenly (a motor shaft) stray lines appeared along the surface.
  Solids modeled in Cota are drawn exactly as before.

## [2.46.0] — 2026-11-14

### Added
- **External references (XREF) when opening a DWG or DXF**: before the drawing finishes opening, a window lists each
  referenced drawing that could not be found, with the path it was saved with, and lets you choose its file
  (**Browse…**, `.dwg` or `.dxf`); then the drawing opens with them, or without the ones you leave out (they stay
  empty). Opened from the working folder, the references next to the drawing (or at their saved relative path) load on
  their own. A loaded reference becomes the content of its block, as in a classic CAD: its layers are named
  `REFERENCE|layer` (layer 0 stays 0) and its blocks `REFERENCE|block`. Until now the references were left out and
  their place stayed empty.

## [2.45.2] — 2026-11-13

### Changed
- **Large 3D models respond much faster when picking, clearing the selection and editing**: Cota no longer redoes work
  that did not change. Block references keep the world geometry of their parts between redraws, so triangles, edges and
  snap data are reused; a plain selection click no longer builds the object snap index; picking only tests the parts
  the ray reaches; grips and highlights reuse their shaders instead of compiling them again (orbiting with a part
  selected compiled one on every frame); object snaps on meshes project each vertex once per view; undo and redo swap
  the drawing with the saved copy instead of copying both, and the copy saved before each command is about three times
  faster. Everything looks and behaves as before. Measured on a 3D assembly with 20 000 objects and 1 260 solids
  (shaded style, development build, software rendering):

  | Operation | Before | After |
  |---|---|---|
  | Pick a part with a click | 0.68 s | 0.10 s (next clicks: < 0.05 s) |
  | Window selection | 2.1 s | 0.61 s |
  | Orbit with a part selected (main thread, 30 steps) | 5.1 s | 0.5 s |
  | Object snap while moving the cursor in MOVE | ~0.25 s per move | ~0.02 s per move |
  | Finish MOVE | 4.3 s | 0.58 s |
  | ERASE | 1.7 s | 0.26 s |
  | Undo (after MOVE or ERASE) | 2.0–2.1 s | 0.22–0.24 s |
  | Full redraw (an edit, a layer change, selecting text) | 1.38 s | 0.13 s |

## [2.45.1] — 2026-11-13

### Fixed
- **Locked and unlocked layers at a glance**: the padlock of the layer control and of the Layer Properties dialog is
  now amber and closed for a locked layer and a gray, open outline for an unlocked one (the two were hard to tell
  apart).

## [2.45.0] — 2026-11-13

### Added
- **Layer control with on/off, freeze and lock**: the layer list of the status bar and of the Layers toolbar now has,
  on each row, buttons to turn the layer on or off, freeze or thaw it and lock or unlock it without closing the list,
  as in the layer control of a classic CAD; choosing a name still makes it current (or moves the selected objects to
  it). With many layers the list has a box to filter them by name.

### Fixed
- **Blocks with parts on other layers can be picked again**: a block reference whose own layer is on and unlocked
  could not be picked when any object inside it was on a layer turned off or locked; a click on a visible part went
  through to whatever was behind. Whether a block can be picked now depends on its own layer, as in a classic CAD.

## [2.44.0] — 2026-11-13

### Added
- **Blocks from DWG and DXF stay blocks**: named blocks open as Cota block definitions (relative to their base point,
  with their attribute definitions and nested blocks) and each reference as an insert you select, move, edit with
  `BEDIT` or explode as one object. Attribute values come with each insert (invisible ones too; constant ones are shown
  from the block) and open with a double click. Non-uniform scale, rotation, extrusion and MINSERT arrays (one insert
  per cell) are kept; objects on layer 0 take the layer of the insert and ByBlock ones its color, lineweight and
  linetype. Dimension, table and hatch blocks, dynamic blocks, external references, sheets (paper space) and inserts
  whose attributes were moved by hand are expanded as before. DWG, DXF and PDF exports write the inserts expanded.
  Importing a drawing whose block names already exist renames the imported blocks.

### Changed
- **Models with fillets show their final shape much sooner**: while the exact solid kernel works, each solid is drawn
  at once as a quick sketch (without its new fillets, holes and booleans) instead of computing an approximate fillet
  that was thrown away when the exact one arrived. With many solids pending, several threads share the work, and the
  results are kept in the browser, so reopening or reloading a drawing shows the exact solids right away. Opening the
  example crank–slider went from about 10 s with a frozen screen (15 s to the exact result) to the sketch at once and
  the exact result in about 5 s; a model with 280 filleted plates, from 35 s frozen (46 s to the exact result) to the
  sketch at once and the exact result in 7 to 13 s; reopening either one takes a fraction of a second.

### Fixed
- **3D models with many objects**: in a 3D view, a part could show through another one in front of it, and lines drawn
  late in the file could show through solids (the draw order of large DWG files moved later objects up to a few
  centimeters toward the screen). The draw order now applies only when looking straight at the plan (of the world or
  the UCS) and never to solids and meshes; in 3D views the real depth decides, as in the shaded styles of a classic CAD.
- **Full editor on a phone**: it fits the width of the screen (it was wider than the phone and scrolled sideways).
  The menus go on a second row, the command prompt wraps, the suggestions fit, the Properties palette and the agent
  panel open over the drawing (the agent starts closed on a phone), and the **📱 Mobile view** button sits at the
  bottom right of the drawing, under menus and dialogs.
- An insert on a frozen layer is hidden whole, also when its objects are on other layers.
- Attributes with a vertical alignment (middle, top) open at their height; constant attributes of blocks are shown.

## [2.43.1] — 2026-11-12

### Fixed
- **Back to the phone view**: on a phone, the full editor now shows a "📱 Mobile view" button that always stays on the
  visible part of the screen (even when the full editor is larger than the phone and the browser has scrolled or
  zoomed it); one tap goes back to the phone view.

## [2.43.0] — 2026-11-12

### Added
- **Partial formats in MTEXT**: the in-place text window formats the selected characters (bold, italic, underline,
  color, font and relative size from 0.5× to 2×), so a single word can be bold, red or larger. The formats are saved
  with the text and come back when you double-click it again.

## [2.42.0] — 2026-11-12

### Added
- **MTEXT edited in place**: MTEXT opens a text window on the drawing itself, at the text's place, height and angle,
  with a formatting bar (bold, italic, height, font, justification and the Ø, ° and ± symbols). Double-click any text
  to edit it the same way; the original hides while you edit. Enter starts a new line; Ctrl+Enter, OK or a click away
  accepts; Esc cancels. Scripts and agents still type the lines in the command line.

## [2.41.0] — 2026-11-12

### Added
- **Sticky notes** (`NOTE`, Insert menu): paste a paper note (yellow, violet, pink, green, blue or orange) with a folded
  corner and a close cross on the working UCS, or on the face of a solid with the dynamic UCS. Its text resizes itself to
  fill the note. Double-click to edit the text on the note itself, drag the bottom-right corner to resize it, and drag
  any other corner or midpoint to draw a leader with object snaps. Notes move, copy, rotate, scale and mirror like any
  object (a mirrored note still reads the right way), and are validated when a `.cota` file opens. DWG, DXF and PDF
  leave them out.

## [2.40.0] — 2026-11-12

### Added
- **TRIM and EXTEND by window**: while picking what to trim or extend, a click on empty space opens a crossing window
  and every piece it crosses is trimmed (or extended) at once, as in the classic CAD. Object snap markers stay hidden
  while picking, so they no longer get in the way.

### Fixed
- **Zoom or pan during a window selection** keeps the first corner where it was in the drawing, so you can zoom in to
  pick exactly what the box takes.
- TRIM/EXTEND **Crossing** missed lines whose two ends were outside the window; now every curve that crosses it counts.

## [2.39.0] — 2026-11-11

### Added
- **Exact solid kernel** (`SOLIDKERNEL`, on by default): 3D solids are built with an exact B-rep kernel that runs in
  its own thread and is downloaded once (about 5 MB compressed) the first time a drawing needs it. Fillets and
  chamfers between curved and flat faces come out exact: on a sphere cut by a box they no longer stick out of the
  sphere or leave blocks at mixed corners, with any subset of its edges; the circle where a plane cuts a sphere (the
  ring of a spherical plain bearing) is one edge, so one click rounds all of it. Profiles with arcs extrude into exact
  curved faces, revolutions and smooth sweeps too, and SHELL makes walls of exact thickness. While the kernel works,
  and whenever it cannot build a solid, the mesh is shown as before; a fillet radius or chamfer distance that does not
  fit is reported in the command line. A result is only used if it is a valid, non-empty solid and its fillets and
  chamfers stay within the convex hull of the solid they round (with a small margin, as a concave fillet that ends on
  a sphere follows it). `SOLIDKERNEL MESH` goes back to meshes only. The kernel is a separate,
  replaceable module under the LGPL 2.1, served unmodified with its license texts and source links (see
  `THIRD_PARTY_NOTICES.md`); `services/web/tools/occt-source.sh` builds the source archive attached to each release.

### Fixed
- Tangent edges (where a fillet meets a face) are no longer cut into pieces where the two faces meet almost flat.

## [2.38.0] — 2026-11-11

### Added
- **Session log and `TRACEBACK`** (Help menu): Cota logs every action in the tab: commands and each answer, clicks
  with their point and the object they hit, selections, grips, views, layers, tabs, files, and warnings.
  `TRACEBACK` exports the last n minutes or lines to a `.txt` file, also copied to the clipboard. The file holds the
  drawing as it was when those events started, so a bug can be replayed exactly; the log is lost when the tab
  closes. `services/web/tools/replay-traceback.mjs` replays a file on the development server, for example for an AI
  agent fixing the bug. Passwords and API keys are never logged.

## [2.37.0] — 2026-11-11

### Added
- **Block Editor**: double-click a block (or use `BEDIT`) to edit its definition. The view shows only the block, in
  its own coordinates with the base point at 0,0,0, and every command works there. A bar at the top shows the block
  name with **Save** and **Close**: `BSAVE` saves and keeps editing, `BCLOSE` asks to save or discard and returns to
  the previous view. Saving updates every reference. A block cannot be inserted into itself, undo works inside the
  editor, and blocks with attributes still open their attribute editor on double click.

### Changed
- `SMOOTHANGLE` defaults to 12°, enough to smooth a 32-sided cylinder (11.25° per side) on its own.

## [2.36.0] — 2026-11-11

### Added
- **Auto-smooth shading of solids**: faces that meet at less than `SMOOTHANGLE` degrees (10 by default, 0 to 90, also
  in OPTIONS › Display) are shaded as one smooth surface. Fillets and the walls of booleans no longer show bands, and
  real edges stay crisp. Facets of one curved surface (a cylinder wall, a sphere, a fillet) are smoothed up to 30°,
  so a 32-sided cylinder still looks round; `SMOOTHANGLE 0` shows the plain facets. The setting is remembered.

## [2.35.5] — 2026-11-11

### Documentation
- **New README demo**: a slider-crank mechanism modeled with typed commands (crank, rod end with its spherical
  bearing, connecting rod and the assembly on its base plate), and a new 3D model image.
- **Three new reference models in `examples/`**, each with a screenshot and how it was built:
  - a slider-crank with two ISO 12240-4 rod ends (GE 10 E spherical plain bearings), ISO 4017/4032/7089 fasteners and
    finished edges (chamfers and fillets);
  - a splice of two IPE 100 beams (EN 10365) with end plates and four M10 bolts;
  - a disc brake.

## [2.35.4] — 2026-11-11

### Fixed
- **Models with more than 50 solids no longer recompute everything on each pass.** The caches of solid meshes,
  edges and topology were emptied as soon as they held 50 (or 120–200) entries. With a model of about a hundred
  solids, every pass over all of them (object snaps, outlines, picking) rebuilt meshes and edges from scratch: more
  than a second each time on a furniture model with 96 solids. They now keep what is still in use and drop only what
  has not been used for a while; the same pass takes 1 ms instead of 1.3 s.

## [2.35.3] — 2026-11-10

### Documentation
- **Sponsoring**: a Sponsor link and badge at the top of the README, a "Support the project" section with other ways
  to help, and `SUPPORTERS.md` to thank sponsors.

## [2.35.2] — 2026-11-10

### Fixed
- **Window and crossing selection now take blocks.** A selection box drawn over blocks (and over 3D solids and blocks
  together) left the blocks out, because a block insert had no outline for the box test. Each insert is now tested
  with the geometry of its block, nested blocks included: a window takes it when all of it is inside, a crossing
  when the box touches it.

### Documentation
- **Roadmap**: new items for motion constraints between parts, animations of mechanisms and views, a session log
  with a `TRACEBACK` command to reproduce bugs, auto-smooth shading, editing a block by double-clicking it, and
  robust fillets on any edge selection (evaluating an exact B-rep kernel).

## [2.35.1] — 2026-11-10

### Fixed
- **FILLETEDGE/CHAMFEREDGE between a flat face and a sphere** (a sphere with a box subtracted) now follow the exact
  geometry, as in classic CAD.
  - The profile is the exact rolling ball between the plane and the sphere, taken from the sphere primitive itself
    instead of the tangent plane at the edge. The blend is swept around the circle of the edge with even rings.
  - The tangent line with the sphere is now a clean curve. The ball rolls on the sphere inscribed in its facets, so
    the blend no longer crosses the facets at random points and leaves a jagged line.
  - Where two blends meet at a corner, each one is cut along the bisector of the two walls that stop them: the
    surfaces meet in a single crease with no small flat face, and the separate corner tool is gone.
  - A blend stopped by one wall alone is cut flush with that wall, which no longer shows a faint line.
  - A blend that adds material (a sphere joined to a box) rolls on the outer side of the facets, so its tangent
    line is clean too.
  - Edges between two different surfaces that meet almost tangentially (two blends reaching the sphere) are no
    longer merged into one face, so the crease between them is drawn and stray strokes are gone.
  - Pieces of the same flat face that touch only at a vertex (next to the pole of a sphere) are one face again: the
    edge around a spherical hole in a box was split in two there, and its blend stopped short of the corner.

## [2.35.0] — 2026-11-10

### Added
- **Regions**: flat areas with an outline and holes, the 2D counterpart of solids.
  - `REGION` (`REG`) turns each closed object into a region: closed polylines, circles, ellipses, rectangles and
    closed splines, and chains of lines, arcs and open polylines that close end to end. The source objects are
    deleted, as in classic CAD.
  - `UNION`, `SUBTRACT` and `INTERSECT` combine regions in the same plane. Arcs stay exact: the outline of two
    overlapping circles keeps its centers and quadrants, and areas match the formulas.
  - `EXTRUDE` and `REVOLVE` turn a region into a solid with its holes through it.
  - `MASSPROP` gives the section properties of a region in the current UCS: area, perimeter, centroid, moments and
    product of inertia, radii of gyration and principal moments with their directions.
  - `BOUNDARY` › Object type › Region and `-HATCHEDIT` › recreate Boundary › Region create regions. `HATCH` › Select
    objects hatches a region with its holes, and regions act as boundaries for internal points.
  - Regions show their face in the shaded styles. They give object snaps on their lines and arcs, and work with
    MOVE, COPY, ROTATE, SCALE, MIRROR, ARRAY, blocks, grips, `AREA`, `LIST`, the Properties palette (area and
    perimeter), `EXPLODE` (back to lines and arcs) and `UCS` › Object.
  - DXF and DWG files get each outline of a region as a closed polyline; PDF plots its outline.
- New dependency: polygon-clipping 0.15.7 (MIT).

## [2.34.2] — 2026-11-10

### Fixed
- **FILLETEDGE/CHAMFEREDGE on a sphere with a box subtracted**: the blends along the three arcs no longer bite the
  neighbouring wall next to the corner vertex, and the corner is built the way classic CAD does it: each blend is
  extended along its own curve and the two are trimmed where they cut each other.
  - The end ring of a blend on a faceted curve followed the last segment (half a facet step off), so it cut a
    notch into the wall next to the vertex.
  - When the wall that stops the blend is not at 90° to the arc (box not centred on the sphere), the end ring
    leaned into that wall; the sweep is now extended past the vertex and cut flush with the wall.
  - The corner between two blends is now the intersection of both extended sweeps, limited to the region behind
    both walls, so it leaves no notch, sliver or dark triangles; the extension follows the arc instead of a
    straight line, and the end tangent comes from the circle fitted to the whole arc.

## [2.34.1] — 2026-11-10

### Documentation
- **The user guide is now twelve guides**: command line, points and distances, selection, drawing aids, layers,
  annotation, 3D modeling, layouts and plotting, files, modeling agent, mobile view, and interface and shortcuts,
  each linked to the commands it uses.
- Updated: DWG files open and save in the browser (the guide still said they needed the server); STEP, IGES and STL
  in the list of formats; `.bak` and `.sv$` recovery copies; typed distances along tracking lines.

### Fixed
- A documentation test that failed in 2.34.0.

## [2.34.0] — 2026-11-10

### Added
- **F1 opens the help of the command in progress**: during FILLET, F1 opens the FILLET section of the reference;
  with no command, the documentation home.

## [2.33.8] — 2026-11-10

### Documentation
- **Object snaps and tracking reference**: every snap with what it snaps to, its abbreviation and whether it runs by
  default; the point modifiers M2P and FROM; object, polar and ortho tracking with typed distances; and how snaps
  work on the real edges and faces of 3D solids.

## [2.33.7] — 2026-11-10

### Documentation
- **System variables reference**: all 94 variables grouped by topic (drawing, display and mouse, saving, coordinate
  systems, linetypes, hatches, annotation and the 64 dimension variables), with their values and what they control.
  The command list links each variable to its explanation.

## [2.33.6] — 2026-11-10

### Fixed
- The 2.33.5 build did not pass its type check (a test of the documentation site), so the online version was not
  updated. Same content as 2.33.5.

## [2.33.5] — 2026-11-10

### Documentation
- **The command reference is complete**: every one of the 210 commands now has its own section, with the Format,
  File, Edit, Insert and Help menus and the command-line versions (`-LAYER`, `-LINETYPE`, `-DIMSTYLE`, `-HATCH`…)
  added. A test makes sure every new command gets its section.
- Search shows the full section of a command first, with its aliases.

## [2.33.4] — 2026-11-10

### Documentation
- **View and Tools command references**: zoom, pan, views, orbits, visual styles, viewports and layout viewports;
  measuring and inquiry, groups, isolation, draw order, UCS, object snaps, settings, scripts and the modeling agent.
  Each command with its prompts, options and a working example.

## [2.33.3] — 2026-11-10

### Fixed
- **DIMCONTINUE and DIMBASELINE** on horizontal or vertical linear dimensions: the new dimensions of the chain could
  turn perpendicular and read 0. They now keep the direction of the dimension they continue.

### Documentation
- **Dimension command reference**: all 31 commands of the Dimension menu (smart and quick dimensions, automatic
  dimensioning, linear, aligned, arc length, ordinate, radius, jogged, diameter, angular, baseline and continue,
  spacing and breaks, multileaders and leaders, center marks and lines, threads, inspection, jog lines and the
  dimension editing tools), each with its prompts, options and a working example.

## [2.33.2] — 2026-11-10

### Documentation
- **Modify command reference**: all 31 commands of the Modify menu (move, copy, rotate, scale, mirror, offset,
  array, stretch, lengthen, trim, extend, break, join, fillet, chamfer, align, booleans, slice, edge fillets and
  chamfers, explode, properties, match properties, polyline, hatch and attribute editing), each with its prompts,
  options, a working example and notes.

### Fixed
- Documentation search: commands linked to their reference section are found again as their own result.

## [2.33.1] — 2026-11-09

### Documentation
- **Draw command reference**: every command of the Draw menu explained in full: what it does, its prompts step by
  step as Cota prints them, every option, a working example to type and notes. The command list links each command
  to its section; aliases and menu locations are generated from the program, so they never go stale.

## [2.33.0] — 2026-11-09

### Added
- **Documentation site** at `/docs/` (online at <https://mxchristian17.github.io/cota/docs/>): every guide and the
  full command reference as fast static pages, separate from the app, with side navigation, "On this page",
  search across guides, commands and variables (<kbd>/</kbd> or <kbd>Ctrl</kbd>+<kbd>K</kbd>), light and dark
  themes and a phone layout. It is built from the Markdown in `docs/` (table of contents in `docs/SUMMARY.md`), and
  `npm run dev` serves it too.
- **DOCS** command (Help ▸ Documentation) opens the documentation in a new tab.
- Sponsor button: the project can be sponsored through GitHub Sponsors.

### Fixed
- Opening a file from the device (OPEN, IMPORT, images, templates) sometimes had to be done twice, mostly on
  phones: the browser could discard the file picker while it was open and the chosen file was lost.
- The offline copy of the app is never replaced by a documentation page.

## [2.32.0] — 2026-11-09

### Added
- **Undo one step inside a command**: Ctrl+Z (or typing `U`) in the middle of a command goes back to its previous
  step: the last point of a polyline, the opposite corner of a box, and so on. Commands with their own Undo option
  (PLINE, LINE...) use it; the others are redone with all the input except the last one.
- **Selection in undo**: each change of selection you make (picking, a window, Esc) is an undo step, so Ctrl+Z brings
  back the previous selection.
- **`.bak` and recovery copies** (as classic CAD's ISAVEBAK and SAVETIME): saving to the local folder keeps the
  previous version as `name.bak`, and every `SAVETIME` minutes (10 by default, 0 = off) a recovery copy `name.sv$` is
  written next to the drawing without touching it. Both appear in OPEN and open as an unsaved drawing.
- **Edges in the Shaded visual style**: solids and meshes now show their edges in a darker tone of their own color,
  so parts of the same color are told apart (Shaded with edges keeps black edges).

### Changed
- **Moving in 3D views**: with a base point (MOVE, COPY, the next point of a line...), the cursor runs on the plane
  through that point: objects keep their height while you orbit instead of dropping to the XY plane, and in a view
  close to the side the cursor uses the vertical UCS plane that faces the camera.

## [2.31.0] — 2026-11-09

### Added
- **BOUNDARY** (also `BO`, `BPOLY`): pick a point inside an area and get a closed polyline of its outline (and of the
  islands inside it). Advanced options: boundary set (everything or selected objects), island detection, object type
  and gap tolerance. In the Draw menu, next to Hatch.
- **Gap tolerance (`HPGAPTOL`)**: outlines that almost close (gaps up to this size, between two loose ends or from an
  end to another object) are taken as closed by HATCH and BOUNDARY, as in classic CAD.

### Fixed
- **Fillet and chamfer where two treated edges meet**: on a sphere minus a box, the fillet or chamfer of the cut
  edges left a notch and slivers at each corner where two of them met. Now both surfaces extend until they meet,
  as in classic CAD.

## [2.30.0] — 2026-11-09

### Added
- **Face snaps on 3D solids** (as classic CAD's 3D object snaps): center of face, perpendicular to face and nearest to
  face, in the OSNAP menu (off by default) and as typed overrides `ZCEN`, `ZPER` and `ZNEA`.
- **Typed distance along a tracking path**: while the cursor follows a tracking alignment, an extension (EXT), a
  parallel (PAR) or a polar ray, typing a number gives the point at that distance along it, at any point prompt (the
  start of a polyline, the center of a circle, a corner of a rectangle...), with or without a previous point.

### Fixed
- **ORTHO with rectangles and boxes**: the opposite corner of RECTANG and BOX no longer snaps to the first one's axis
  (the preview collapsed into a line); lines and other commands still follow ORTHO.
- **Tracking in other UCS**: the crossing of an alignment path with an object now works in any UCS and view, not only
  in plan.

## [2.29.0] — 2026-11-09

### Added
- **Object snaps on the real edges of 3D solids**: midpoint, center, quadrant, tangent and perpendicular now work on
  the edges of solids, from any camera and UCS, including solids made with UNION/SUBTRACT/INTERSECT, FILLETEDGE and
  CHAMFEREDGE. Hovering a circular or arc edge snaps to its center (e.g. the hole of a box minus a cylinder, the cut
  of a sphere, a fillet). When two snap points fall on the same pixel, the one closer to the camera wins.
- **Extruded polylines keep their arcs**: a polyline with arc segments extruded into a solid keeps those arcs as true
  arcs: center, quadrants and midpoint snaps on its top and bottom edges, and no fake endpoints along the curve.
- **New object snaps**: Extension (EXT, on by default: pause on the end of a line or arc and follow its extension,
  also to its crossing with other objects or another extension), Parallel (PAR: pause on a line, then draw parallel
  to it from the base point) and Insertion (INS: insertion point of blocks and texts). They are in the OSNAP menu and
  can be typed as one-shot overrides, as can NON (no snap for the next point).
- **Point modifiers**: `M2P` (or `MTP`) gives the midpoint between two points and `FROM` a base point plus an offset
  (`@dx,dy`), at any point prompt.

### Fixed
- **PLINE close with arcs**: typing `C` in arc mode closes the polyline (it used to ask for a center). A polyline that
  ends on its start point (for example with an arc back to the start) is saved as closed, so it can be extruded.
- **Spline snaps**: nearest, intersection and perpendicular now follow the drawn curve instead of the polygon through
  its points; only the ends are endpoints.

## [2.28.4] — 2026-11-06

### Fixed
- **Intersection snap on circles drawn in other views**: on a circle drawn in a side view (e.g. RIGHT), the
  intersection object snap showed all around it, as if the circle crossed itself. Now it only snaps where it really
  crosses another object.

## [2.28.3] — 2026-11-06

### Fixed
- **Move/copy preview of circles in other views**: a circle drawn in a side view (e.g. RIGHT) showed as a line while
  moving or copying it, as if it lay in the XY plane. The preview now keeps its plane; the result was already right.

## [2.28.2] — 2026-11-06

### Fixed
- **Transparent hatches on screen**: a hatch with transparency now blends with what is under it, as on paper and in
  classic CAD: overlapping transparent hatches add up and the patterns below show through (until now each one was
  mixed only with the background and covered what was under it).

## [2.28.1] — 2026-11-06

### Fixed
- **Large pattern hatches**: a pattern hatch over a large area (e.g. a gravel pattern over a whole site, more than
  200,000 strokes) was not drawn at all, on screen or in the PDF. The limit is now 1,000,000 strokes per hatch, like
  classic CAD, so the drawing and its layouts look the same as there.

## [2.28.0] — 2026-11-04

### Added
- **Images in plots**: the pictures of a drawing (IMAGE) plot with their pixels, in their place, clipped to their frame
  and with their fade, in the PDF and in the plot preview (until now only their frame). JPEG pictures go into the PDF
  as they are, without growing it.

### Changed
- **Hatch and linetype dots are 1 pixel on screen**, as in classic CAD (they were 2): dense patterns such as sand or
  concrete look on screen as they plot, instead of covering what is under them.

## [2.27.1] — 2026-11-04

### Fixed
- **Symbols in plotted texts**: characters the PDF font lacks (≈, ≤, ≥, the minus sign, ∅…) plot as their closest
  equivalent (~, <=, >=, -, Ø) instead of "?", and the rest of the Windows character set (‰, Š, Œ…) plots as is.

## [2.27.0] — 2026-11-04

### Changed
- **Draw order as in classic CAD**: what covers what follows the order of the objects (the last one on top), on screen
  and in plots, instead of the order of the layers. Fills and masks cover what was drawn before them. The arrows and
  dragging that ordered layers in the Layer Properties dialog are gone.
- DWG and DXF files open **in their own draw order** (the order of the file and its draw order table); block
  insertions keep their place instead of going on top.
- `Last` in Select objects picks the last object created.

### Added
- **`DRAWORDER`** (`DR`: Above objects / Under objects / Front / Back) and **`TEXTTOFRONT`**, also in Tools ▸ Draw
  Order. A new hatch goes behind its boundary.

## [2.26.0] — 2026-11-04

### Changed
- **Much lighter PDFs**: plots are compressed, a viewport writes only what falls inside it, and the lines and dots of a
  hatch pattern go as one path. A sheet with dense hatches in several viewports went from 170 MB to under 5 MB.
- **Plots paint like the screen**: fills under the lines, masks over them and texts on top, so a fill no longer hides
  lines that show on screen.

### Fixed
- **Transparency in PDFs is real**: what is under a transparent fill shows through it, as on screen (it was mixed with
  the paper and covered what was under it).
- **Bold and italic texts** plot in bold and italic.

## [2.25.0] — 2026-11-04

### Added
- **Lineweights in the model** (**LWT** in the status bar, or `LWDISPLAY`): lines thicker than 0.25 mm show thick,
  in pixels that do not change with the zoom, as in classic CAD. The setting is saved with the drawing, and DWG and
  DXF files that have it on open with it on.

### Fixed
- **Dimensions with their own color** (black on a green layer, for example) showed in the color of their layer; their
  own color, lineweight and transparency are now read from DWG and DXF files and kept when exporting to DXF.

## [2.24.0] — 2026-11-04

### Added
- **Transparency** of objects from DWG and DXF files (hatches at 50 %, for example) is applied: they show lighter,
  mixed with the background (and with the paper in plots), so a transparent fill no longer hides the pattern under it.
  It is kept when exporting to DXF.

### Fixed
- **Hatch patterns from DWG files** (GRAVEL, AR-CONC, AR-SAND, bricks and the rest) came out broken: the angles of the
  pattern and of its lines were written in radians where degrees go, so every line of the pattern lay almost flat and
  gravel, for example, showed as loose dashes instead of stones.

## [2.23.0] — 2026-11-03

### Added
- **SHX fonts** (simplex, romans, txt and the rest) are drawn with Cota's single-stroke font, the one of the
  dimensions, on screen and in plots.
- **Dimension text in its font**: a dimension whose text style uses a TrueType font (Arial, for example) shows its
  text in that font, on screen and in plots.
- **WIPEOUT masks** from DWG and DXF files are applied: a fill of the background color that covers the lines of
  every layer under it, with the texts on top; they are exported back as WIPEOUT.

### Changed
- **Text height is the height of the capitals**, as in classic CAD: texts drawn with a font (Cota's and the
  TrueType ones) were about a quarter smaller than in the drawing they came from. Multiline text from a DWG or DXF
  keeps the line spacing it had (5/3 of the height times its factor).

## [2.22.1] — 2026-11-03

### Fixed
- **Dimension overrides** kept in DWG and DXF files (precision, text height, arrow size and the rest that a dimension
  changes from its style) are applied; they were ignored, so dimensions came in with the style's text size and
  decimals. When a dimension's own picture shows the measurement with other decimals than its style, Cota keeps
  those decimals.
- **Dimension text with formatting** (`{\H20x;90.00}`) shows as plain text at its height instead of tiny.

## [2.22.0] — 2026-11-03

### Added
- **Texts keep their font and width** from DWG and DXF files: the TrueType font of their text style is shown with a
  font of the same measures (Arial with Liberation Sans where Arial is missing), narrow fonts and width factors make
  the letters as narrow or wide as in the drawing, and bold and italic styles are kept. A title block now fits its
  cells as it was drawn. SHX fonts are shown with Cota's font.
- **Formatting inside multiline text** is kept: bold, italic, underline, font, height and color changes within a text
  (a bold label followed by a smaller value in a title block cell, for example).
- Plots and DXF export keep the width factor; DXF export also writes the font as formatting.

## [2.21.2] — 2026-11-03

### Fixed
- **Paragraph indents of multiline text** (`\pi…;`, measured in text heights) are applied to left-aligned text: the
  titles of a title block, indented to sit inside their cell, came out over its left border.

## [2.21.1] — 2026-11-03

### Fixed
- **DWG files with fields in their texts** (a title block that shows a property of the drawing, for example) did not
  open: a nested field without an owner stopped the whole conversion. They open now.
- **Splines defined by the points they pass through**, without control points (as some programs write them and as
  the DWG reader delivers them), came in empty; they are now drawn through those points (e.g. the water line of a
  longitudinal profile).
- **Paragraph codes in multiline text** (`\p…;`, indents and tabs) and control characters written as `^J` / `^I`
  showed up as stray characters in title blocks ("xt0;", "^J"); they now become line breaks and spacing.

## [2.21.0] — 2026-11-03

### Added
- **Files dropped on Cota** are opened (a drawing, together with the pictures dropped with it) or loaded into the open
  drawing (its pictures). Before, the browser opened the file instead and the drawing was lost from the tab.

### Changed
- **Loading the pictures of a drawing** is easier: a DXF opened from the working folder brings the pictures that are
  next to it (or at the folder's root) on its own; the Properties palette shows **Load…** next to a picture that is
  not loaded; `IMAGE` goes straight to choosing the files (`-IMAGE` keeps the *Reload/?* options).

### Fixed
- A **selected picture covered the whole drawing**; it now stays under the lines and its frame is highlighted.

## [2.20.1] — 2026-11-03

### Fixed
- **External agent**: when the browser was told not to let Cota reach this computer (it asks once, as "local network
  access"), the agent panel says so and how to allow it, instead of waiting for the bridge forever.

## [2.20.0] — 2026-11-03

### Added
- **Pictures in drawings**: the raster images a DXF or DWG uses (a georeferenced map behind a survey plan, a logo in a
  title block) are shown in their place, under the lines, with their clip and fade. A drawing stores only the path of
  each picture: choose the picture together with the drawing when opening it, or load it later with the new `IMAGE`
  command (on a phone, Menu ▸ Load images). The pictures are saved inside the `.cota` file and DXF export writes the
  image with its path. Until the file is loaded, its frame and name are shown as before; plots show the frame for now.
- **External agents**: an agent that runs on your computer and speaks MCP (the Model Context Protocol) can work on the
  drawing open in Cota with its own model, through the Cota bridge `cota-mcp.mjs` (a single script with no
  dependencies, served with the app). It gets the same tools as Cota's agent, its steps are listed in the agent panel
  and, with *Ask before running*, each script waits for your OK. Turn it on in the agent panel ⚙ ▸ **External agent**;
  setup in [external agents](docs/external-agents.md).

### Changed
- The agent panel keeps room for the conversation (and the Run button) when its settings are open.

## [2.19.0] — 2026-11-03

### Added
- **DeepSeek in the agent**: a provider of its own, with your DeepSeek key and the `deepseek-chat` model. DeepSeek
  models read text only, so the pictures of the drawing that the agent takes to check its work are replaced by a note
  (also when DeepSeek is used through OpenRouter).

### Fixed
- **Georeferenced drawings** (coordinates in the millions, as in survey and civil plans) are drawn to the millimetre.
  The graphics card keeps 7 digits, so far from the origin lines came out in steps of half a metre: a terrain profile
  looked like a staircase. The drawing is now sent relative to an origin of its own; snaps, previews and grips too.

## [2.18.1] — 2026-11-03

### Fixed
- **3D solids whose placement is written as text in the binary ACIS data** (some DWG writers store the matrix of a
  body that way) are turned and moved where they belong. That matrix was skipped, so those solids came in unrotated:
  in a 3D assembly about half of the parts, bearings among them, appeared turned or out of place.

## [2.18.0] — 2026-11-03

### Added
- **Mobile view: a tap selects a part** (another tap lets it go, a tap on empty space clears the selection) and one
  finger then orbits around the selection, which stays still on screen. A double tap still fits the drawing.
- Orbiting with objects selected turns around their center in the full editor too, as in the classic CAD.

### Fixed
- **Blocks inserted sideways in DWG and DXF files** (with an extrusion direction other than +Z) land where they belong:
  their insertion point and rotation were taken as world values instead of values in the plane of the insertion, so
  parts of a 3D assembly appeared displaced and turned.
- Faces of 3D solids that looked inside out: holes, bores and other inner cylinders and cones, solids whose ACIS
  transform mirrors them, and blocks inserted mirrored (negative scale). Meshes are also drawn on both sides, so a face
  that still came in reversed is shaded correctly.
- Selecting a part in a large drawing (tens of thousands of objects) no longer redraws everything: the selection is
  highlighted on top.

## [2.17.0] — 2026-11-03

### Added
- **Large 3D models on phones**: the faces of 3D solids from DWG and DXF use about half the triangles on a phone. A
  3D assembly with 1260 solids now opens on an emulated phone with about 260 MB in use.

### Changed
- Meshes are drawn smooth inside each face (cylinders and fillets no longer show their facets), with sharp edges kept
  where faces meet at an angle.
- Texts smaller than 3 pixels on screen are not drawn, as in the classic CAD, instead of being enlarged to a legible
  size. Only the texts on screen create their label, so a drawing with tens of thousands of texts stays light.

### Fixed
- **Large 3D drawings no longer run out of memory after a few commands.** Each undo step kept a full copy of the
  drawing, meshes included (hundreds of MB in a 3D assembly); the steps now share the meshes that did not change.
- Opening a large DWG needs about a third less memory at its peak: the drawing is read record by record, the meshes
  travel from the reader to the screen without being copied, and they are drawn from indexed buffers of the exact
  size (half the memory).
- Commands that only look at the drawing (ZOOM, PAN, REDRAW, LIST, ID, DIST, HELP) no longer copy it for undo, and the
  cleanup after each command skips meshes that were already clean.
- Turning on the layers of a drawing with 45 thousand texts takes a third of the time, and the page keeps a few
  hundred elements instead of one per text: their selection boxes go in a single mesh.

## [2.16.0] — 2026-11-03

### Added
- **Proxy entities from DXF files** (the custom objects of the CAD's mechanical, architectural or civil editions) come
  in by the replacement drawing the file keeps for them: lines, polylines, circles, arcs and meshes. In DWG files they
  are still left out: the DWG reader does not deliver them yet.

### Fixed
- 3D solids and regions from DXF R13 and R14 files open with their faces (their older ACIS format was not read).

## [2.15.1] — 2026-11-03

### Fixed
- Invisible block attributes from DWG and DXF files no longer show (a 3D assembly brought about a thousand of them).
- Closed NURBS edges of 3D solids follow the right side of the curve, so more curved faces come in with their true shape.

## [2.15.0] — 2026-11-03

### Added
- **3D solids from DWG and DXF open with their faces**: 3DSOLID, BODY and REGION are read from their ACIS model (text
  or binary) and come in as meshes that can be shaded: planes, cylinders and cones, spheres, tori and NURBS faces.
  They used to come in as edges only, which looked like flat lines, and the ones without stored edges were missing.
  A 3D assembly with 1260 solids opens in about 20 seconds.

### Changed
- Large meshes no longer slow down every view change: their triangles, normals and edges are computed once.
- [DWG and DXF coverage](docs/dwg-coverage.md) updated: solids now open with their faces.

## [2.14.0] — 2026-11-03

### Added
- **`STRETCH` stretches 3D solids**: extrusions and boxes, also inside unions, subtractions and fillets. The vertices
  inside the window move, so a piece of furniture drawn as boards gets longer or shorter in any view. Solids used to be
  left out of the selection.
- Cota's version, small at the bottom right.

### Fixed
- **Deep zoom inside a 3D drawing**: when the camera ended up in front of part of the drawing, that part could not be
  clicked, double-clicked or snapped to, and the cursor stopped following the drawing plane.
- Changing the drawing's name in the name box and saving in a working folder overwrote the old file; it now creates the
  new one, as `SAVE` with another name does.
- `UNDO` after a script or an AI change says so (`Undo: SCRIPT.`, `Undo: AI.`).

## [2.13.0] — 2026-11-02

### Added
- **Layouts from DWG and DXF files**: paper space opens as sheets, with their page size, content and viewports. It used
  to be mixed into the model.
- Construction lines and rays: `XLINE` and `RAY` commands, opened from and exported to DWG and DXF as what they are.
- More entities when opening DWG and DXF files: multilines, multileaders, geometric tolerances, arc dimensions, helixes,
  attribute definitions outside blocks and the frames of external images and OLE objects. A message lists what comes in
  simplified.
- 3D solids, regions and surfaces from DWG and DXF that do not store their edges now show them, read from their ACIS data.
- 3D solids and meshes are exported to DXF and DWG as 3D faces (they used to be left out).
- `Ctrl+S` saves the drawing and `Ctrl+Shift+S` saves it with another name.
- `RECT` as a shortcut of `RECTANGLE`.
- [DWG and DXF coverage](docs/dwg-coverage.md): what happens to each entity type when opening and exporting.

### Changed
- Double-clicking any object opens its properties (polylines and hatches used to start an edit command). A block with
  attributes still opens its attribute editor.
- With objects selected, the layer controls show their layer, with `(+N)` if there are several, and go back to the
  current layer when deselecting.
- `UNDO` and `REDO` say what they undid or redid, such as `Undo: EXTRUDE.`
- Clicks catch a line up to 10 pixels away; the line right under the cursor wins over one that is merely close.

### Fixed
- **Saving with another name** in a working folder overwrote the old file and reported its name. It now creates the new file.
- Holding the click or moving the mouse slightly when starting a selection window no longer closes it at once, and such
  a click on a line selects it.
- `STRETCH` outside the plan view: the window preview came out as a triangle and objects off the XY plane were not
  caught. A window marked with the mouse now covers what it shows on screen in any view; with typed coordinates it
  goes in the XY plane of the current UCS.
- `STRETCH` no longer drops a polyline's plane or a spline's data.
- Fence and polygon selections marked with the mouse, and typed `Window` and `Crossing`, work outside the plan view.
- `ZOOM Window` and `-VIEW Window` frame the window as it shows on screen in 3D views, and show its rectangle.
  `TRIM`'s crossing window shows it too.
- Object snaps no longer miss a part close to the camera in perspective.

## [2.12.0] — 2026-10-29

### Changed
- **Frozen layers behave as in classic CAD**: their objects are hidden (they used to show in grey), give no object
  snaps, cannot be selected and do not plot. A block inserted on a frozen layer is hidden whole when opening DXF/DWG
  files, even the parts that are on other layers.
- The mobile view's layer list marks frozen layers as "frozen in the drawing".

## [2.11.0] — 2026-10-29

### Added
- More entities come in when opening DXF and DWG files: 3D faces (3DFACE) and subdivision meshes (MESH) as 3D meshes,
  2D filled shapes (SOLID, TRACE) as solid hatches, tables (ACAD_TABLE) with their lines and texts, and old-style
  leaders (LEADER) as polylines.
- **Binary DXF** files open (they used to come in empty, with no message).
- The DWG/DXF reader is checked against a standard sample drawing with about 40 entity types, saved in several
  versions (DWG 2000 and 2018, binary DXF, DXF R12), from the MIT-licensed ACadSharp project.

### Changed
- IMPORT of a DXF and opening a DXF from the working folder also read it in the background thread.

## [2.10.5] — 2026-10-29

### Fixed
- 3D DWG files opened almost empty: their solids, regions and bodies (ACIS) were skipped. They now show as wireframe,
  from the edges the DWG stores with each one (also inside blocks), on their layer and color. Their faces are not
  read yet, so hidden and shaded styles show the same edges.
- POLYLINE with vertices (old-style 2D polylines with arcs and widths, 3D polylines, polyface and M×N meshes) were
  skipped when opening DXF and DWG files; the meshes now come in as 3D meshes.
- A drawing saved looking in 3D or from a side opens with that view (the active viewport's direction and center),
  not only plan views.
- In the mobile view one finger orbits drawings with real depth (like the edges of a 3D DWG), not only solids.

## [2.10.4] — 2026-10-29

### Fixed
- Some DWG files failed with "… is not a DXF subclass" on the published site: the build renamed the classes that the
  DWG reader looks up by name. Class names are now kept.
- Opening a DWG on a phone could count seconds forever: converting it took more than 400 MB, and the reader thread ran
  out of memory and stopped without a message. The conversion now writes straight to bytes and the drawing is
  interpreted in the background thread too, so a 3.5 MB DWG needs well under 150 MB and opens faster.
- Large DXF files are also read in the background thread (the phone no longer freezes while opening them), with a
  lighter reader.
- The mobile view's menu shows the version, so you can check that the phone has the latest one.

## [2.10.3] — 2026-10-28

### Fixed
- Opening a DXF or DWG showed an empty screen: the view was fitted before the new drawing was drawn. It now opens on
  the view the drawing was saved with (as in classic CAD), or on the whole drawing if there is none.
- DWG files are read in a background thread: the screen keeps responding, the mobile view counts the seconds, and a
  file that takes more than 3 minutes is stopped with a message instead of "Reading DWG…" forever.
- Rectangles inside blocks inserted rotated or out of plan could not be drawn (they kept the rectangle type after
  becoming a polyline).
- The mobile view shows, together with the result of opening, what could not be imported.

## [2.10.2] — 2026-10-28

### Fixed
- On phones and tablets the file picker let you choose `.dwg` (and `.cota`) files: their pickers only know file
  types, so those extensions appeared greyed out. Now every file can be picked and Cota checks the extension, with a
  clear message for files it cannot open.
- The mobile view shows what happened when opening a drawing ("Reading DWG…", opened, or why it could not be read).

## [2.10.1] — 2026-10-28

### Fixed
- The end-to-end tests of the mobile view tap like a finger (a short pause between touches), so they pass reliably in
  CI.

## [2.10.0] — 2026-10-28

### Added
- **Mobile view for the job site.** On a phone Cota opens a reduced view instead of the editor: open a drawing from
  the device (or from your account with the server), orbit with one finger, pinch to zoom, move with two fingers,
  double tap to see everything, and big buttons for **Fit**, **Views** (top, front, right, isometrics…), **Style**
  (2D wireframe, wireframe, hidden, shaded, shaded with edges), **Layers** (turn them off only on screen, the drawing
  does not change) and **Measure**: drag a ring that sits above your finger onto the points, with object snap, and
  read the distance, ΔX, ΔY, ΔZ and the angle; the measured segment stays drawn. Layouts can be viewed too.
  **Full editor** in its menu, or **MOBILEVIEW** in the editor, switches; the choice is saved with your preferences.
- **Touch in the full editor** (tablets): pinch to zoom and move with two fingers; one finger still works as the mouse.

### Changed
- The agent panel and its tab show a **beta** label.

## [2.9.0] — 2026-10-28

### Changed
- The **agent panel** is a column at the right of the drawing (it no longer covers the view cube) and is open on the
  first visit. Closed, it leaves a narrow **Agents** tab to open it again; **Options ▸ User Preferences** can hide the
  tab. Both are saved with your preferences, in the browser and in your account when signed in.

## [2.8.2] — 2026-10-28

More fixes from testing the modeling agent with real Gemini models.

### Fixed
- When the provider stops in the middle of a turn (quota used up, network), what the agent already did stays in the
  conversation, so "continue" picks up from there, also with another model.
- Switching the model in the middle of a conversation works with Gemini 3 (the previous model's reasoning signatures
  no longer block the next one).

### Changed
- The agent sends each step as one complete script and asks for several guides at once, which saves requests (free
  tiers allow few per day).
- The 3D guide teaches turned parts with chamfers as one REVOLVE of a half-section profile, with no edge picking.

## [2.8.1] — 2026-10-28

Fixes found testing the modeling agent with a real Google Gemini key.

### Fixed
- Gemini 3 models: the agent keeps the reasoning signature of each tool call, which these models require on the next
  turn (it failed after the first tool), also through the optional server.
- Busy or rate-limited providers (HTTP 429/5xx): the agent waits as long as the provider asks and retries, and says
  clearly when a daily quota is used up. The default Gemini model is now `gemini-3.5-flash`, available on the free tier.
- `%%c` (Ø), `%%d` (°) and `%%p` (±) in dimension and leader text are shown as symbols, as in TEXT.
- Dimensions drawn on a sheet over a drawing view measure the part, not the paper (a 1:2 view showed half sizes).

### Changed
- The agent can read the lines, circles and arcs of a drawing view in sheet coordinates to dimension it, gets the
  sheet size, and is told which input and prompt rejected a script.

## [2.8.0] — 2026-10-28

### Added
- **Modeling agent with the optional server (Docker)**: signed in, the AGENT panel uses the server, which calls the
  model with pydantic-ai and your key saved on the server (it never comes back to the browser) and stores the
  conversations in its database; the commands still run in the browser on the open drawing. Anthropic joins OpenAI
  and Gemini as a server provider.

### Fixed
- The agent finds the command lists of the menus whatever the interface language.

## [2.7.0] — 2026-10-28

### Added
- **Modeling agent** (**AGENT**): a panel where an LLM models for you through Cota's own commands, using your own
  API key from the browser (Anthropic, OpenAI, Google Gemini, OpenRouter or any OpenAI-compatible API; Cota ships no
  key). Choose whether each batch of commands is shown for approval or runs automatically; every batch is one undo
  step. The agent can query the drawing (objects in a box with their parameters), select objects, change their
  properties, look at the view and read short guides per topic, so it starts with only what it needs. Conversations
  are kept in the browser, the context bar shows how much is used and **COMPACT** summarizes the conversation. The
  first API key asks once whether to remember it in the browser, explaining the risk.
- A point typed at a prompt that asks for an object (and at "Select objects") picks the object passing through it,
  so scripts can select without clicking.

## [2.6.0] — 2026-10-28

### Added
- **Scripts**: several commands as one operation, written like classic CAD scripts (inputs separated by spaces or new
  lines, `""` for Enter, quotes for text with spaces). Paste them in the command line or run **SCRIPT** to type them,
  load a `.scr` file or copy a link that shares them; a shared link shows the script and runs it only when you
  confirm. The whole script is one undo step, and it stops at the first rejected input, saying which one.

### Changed
- **DIVIDE** and **MEASURE** use the objects already selected (several at once) instead of asking for one again.
- <kbd>Ctrl</kbd>+<kbd>V</kbd> pastes text in the command line when no objects are copied.

## [2.5.1] — 2026-10-28

### Fixed
- A layout now uses its own UCS: after setting a view-based UCS in the model (for example with `-VIEW FRONT`), points
  typed on the sheet went to the wrong place (drawing views and lines landed at y = 0). Going back to the model keeps
  its UCS and its name.
- THREAD finds the axis of a hole in a solid exactly: it was off by a few hundredths of a millimetre when the
  boolean operation had split the faces of the hole unevenly.

## [2.5.0] — 2026-10-28

### Added
- **THREAD**: cosmetic threads drawn as ISO 6410 / IRAM recommend. On a circle, pick the side as with OFFSET:
  inside for a shaft (the circle is the major diameter and a thin 3/4 arc marks the root) or outside for a tapped
  hole (the circle is the drill and the thin arc marks the major diameter), with the open quarter at the upper right.
  On a cylindrical face of a solid the side comes from the face itself (shaft or hole) and the face shows a helical
  thread texture with the real pitch, which follows the solid when it is moved, rotated, mirrored, scaled or arrayed.
  The command lists the nearest size of each series (ISO metric coarse and fine, Whitworth BSW, BSP G and ISO
  trapezoidal; for holes it matches the minor diameter) and can add a leader with the standard designation
  (`M10`, `M10x1,25`, `W 3/8"`, `G 1/2`, `Tr 20x4`), whose text can be overridden in Properties. Running it again
  on a thread adds the leader only if it has none.
- Drawing views show the threads of solids: thin root lines in side views (hidden for holes) and the thin 3/4 arc in
  end views; THREAD on that arc in a layout adds the leader on the sheet.

## [2.4.0] — 2026-10-28

### Added
- **Color and lineweight per object**, ByLayer by default as in classic CAD: set them for the selection in
  Properties or in the Properties toolbar (color list with ByLayer, the named colors and Select Color…; lineweight
  list), and for new objects with **COLOR** (`CECOLOR`: index 1–255, name, `#rrggbb` or `r,g,b`) and **LWEIGHT**
  (`CELWEIGHT`: ByLayer, Default or mm). They are drawn, plotted, copied with the object, matched by MATCHPROP and
  saved in DXF (codes 62/420/370) and DWG.

## [2.3.0] — 2026-10-28

### Added
- **QSELECT** Quick Select dialog: by object type and property (layer, linetype, length, angle, radius, diameter,
  area, closed, text contents and height, dimension measurement and style, block name, hatch pattern), with
  equals / not equal / greater / less / wildcard / select all, include or exclude, and append to the selection.
- **GROUP**, **UNGROUP** and **-GROUP** (list, create, add, remove, explode, rename, selectable): picking an object of
  a group selects the whole group; **PICKSTYLE** (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>A</kbd>) turns it off. Groups are
  saved with the drawing.
- **ISOLATEOBJECTS**, **HIDEOBJECTS** and **UNISOLATEOBJECTS**: temporarily show only, or hide, the selected objects;
  hidden objects give no snaps and cannot be selected. In the right-click menu with Quick Select.
- **PURGE**: removes unused blocks (nested ones too), dimension styles, layers and linetypes, by name or wildcard,
  optionally confirming each one.

## [2.2.0] — 2026-10-28

### Added
- **POLAR** polar tracking (<kbd>F10</kbd> or the POLAR button): near a multiple of `POLARANG` (90° by default) from
  the base point, the cursor runs along that ray, shown dashed, and a typed distance goes that way. ORTHO and POLAR
  turn each other off, as in classic CAD.
- Inquiry commands: **ID** (coordinates of a point in the current UCS), **AREA** (area and perimeter of points or of
  a circle, polyline, rectangle, ellipse, spline, hatch or the surface of a solid, with `Add area`/`Subtract area`
  for a running total), **LIST** (type, layer, points, lengths, angles, areas, volumes of the selected objects) and
  **MASSPROP** (volume, surface area, bounding box and centroid of solids). Under Tools ▸ Inquiry.

## [2.1.0] — 2026-10-28

### Added
- **Views are saved with the drawing**: the view (camera and UCS) of each model viewport, the active viewport, the
  view of each layout sheet and the visual style. Opening the drawing again shows it as it was saved. Drawings saved
  before open in plan view, zoomed to their extents, instead of keeping the view of the previous drawing.

### Changed
- Thinner, rounded scrollbars throughout the interface (command history, panels, dialogs and lists), more visible
  on hover.

## [2.0.0] — 2026-10-28

### Changed (breaking)
- **Typed coordinates are absolute**, as on the classic CAD command line: `10,20` is the point X = 10, Y = 20 at
  any prompt, and `@10,20` is relative to the last point. Until now, `x,y` after the first point was relative
  (like the dynamic input box); that behavior is now **dynamic input**, toggled with <kbd>F12</kbd> or the new
  **DYN** button in the status bar (with it on, `#x,y` is absolute). Scripts and macros that typed relative
  coordinates without `@` need the `@` (or DYN on).
- **TEXT** sits on its baseline: the point you give is the start (or the center or end, with the new `Justify`
  option) of the baseline, instead of the top-left corner. Every <kbd>Enter</kbd> starts the next line below; an
  empty line ends. Texts in existing drawings keep their place.
- **Esc cancels the whole command** and prints `*Cancel*`; before, some commands went back to their options (for
  example a `-LAYER` sub-prompt) or took Esc as Enter.

### Added
- **PLOT dialog with preview**: paper size (ISO A4–A0, ANSI Letter, Legal, Tabloid), orientation, plot area
  (Extents, Display or a Window picked in the drawing), plot scale (fit to paper, showing the resulting scale, or a
  standard 1:n), center the plot, plot style (color, monochrome, grayscale) and lineweights. The preview draws the
  same sheet that is exported. A layout plots at 1:1 with its page setup. `-PLOT` plots right away with the last
  settings (for scripts and macros).
- **Grip modes**: with a hot grip, <kbd>Space</kbd> or <kbd>Enter</kbd> cycles STRETCH → MOVE → ROTATE → SCALE →
  MIRROR, acting on the whole selection, with `Base point`, `Copy` (multiple copies) and `eXit`.
- `%%c`, `%%d`, `%%p` and `%%%` in TEXT, MTEXT and Properties become Ø, °, ± and %; DXF export writes them back as
  control codes.
- NEW asks to save the changes first, and starts in plan view with the world UCS. Closing or reloading the tab with
  unsaved changes asks for confirmation.
- When a window or crossing in a command leaves objects out because their layer is locked, the command line says
  how many ("1 was on a locked layer.").

### Fixed
- Esc at the format prompt of EXPORT exported the drawing; Esc in ARRAY (rotate items), OFFSET (multiple), MLEADER
  and DIMREASSOC continued instead of cancelling.
- With a menu open, Esc closes it and typing closes it and goes to the command line. When a menu, a panel or a
  button that had the focus closes, the keyboard goes back to the command line.
- `@` at a prompt without a base point (the dimension line location of DIMLINEAR, for example) is relative to the
  last point instead of being rejected.
- EXTRUDE with a taper angle showed the solid inside out (and without its top) when the profile was drawn
  clockwise; any LOFT now faces outwards.
- DXF: TEXT keeps its baseline and justification (center/right with the alignment point, vertical justification
  on import); MTEXT keeps its attachment point (middle and bottom rows) and arrives as plain text, without
  formatting codes, with `\U+` characters. MTEXT shows as MTEXT in Properties, with its lines separated by `\P`.
- After NEW, the UCS list said "Front" while the UCS was the world one.
- Properties shows numbers without floating-point noise (a viewport custom scale of 0.832572, not
  0.8325718347040308).
- BLOCK with nothing selected, and `-OPEN` ▸ List without a folder or account, say what happened.
- OPTIONS keeps the same size on every tab; the layer manager fits better in narrow windows.
- Paper and layout template names in English ("IRAM A3 landscape", "Letter / ANSI A").
- Saved PDMODE and PDSIZE were not restored on the next visit.

## [1.11.0] — 2026-10-27

### Added
- **POINT**, **DIVIDE** and **MEASURE**: point objects drawn with the classic point styles (`PDMODE`: dot, plus,
  cross, tick, with a circle and/or a square; `PDSIZE`: a share of the view or drawing units), selectable, with
  grips, NODE object snap and DXF/DWG import and export. DIVIDE places points that split an object into equal
  lengths; MEASURE places them at a given length from the end nearest the pick. Under Draw ▸ Point.

### Fixed
- When DWG export or import fails in the browser, the message gives the real reason (and how to fix it when the
  converter could not be loaded) instead of "Request failed" from the optional server.

## [1.10.0] — 2026-10-27

### Added
- OPTIONS is organized in tabs, like the classic CAD options dialog: **Display** (color scheme, crosshair, UCS
  icon, mouse wheel zoom), **Open and Save** (autosave, layout and drawing templates), **Drafting** (object snaps,
  dynamic UCS and UCS behavior), **Editing** (fillet and chamfer, trim and extend, offset gaps, PEDIT) and **User
  Preferences** (block attributes, drawing units). It opens on the last tab you used.

### Fixed
- OPEN and SAVE in a new browser tab with a remembered working folder: the browser asks again for permission to
  use the folder, instead of OPEN failing with "Request failed" and SAVE downloading the drawing. If permission is
  not given, OPEN explains it and offers to allow access, choose another folder or open a file from the device.

## [1.9.0] — 2026-10-27

### Changed
- Visit statistics for a public deployment use [Umami](https://umami.is) (open source, no cookies): visits, where
  visitors come from (including UTM tags) and how long the visit lasted. No third-party script is loaded; off
  unless the build sets `VITE_ANALYTICS_UMAMI`. The Google Analytics and GoatCounter options added in 1.8.0 are
  removed.

## [1.8.0] — 2026-10-27

### Added
- Optional visit statistics for a public deployment, off unless the build configures them: GoatCounter (one
  request per visit, no cookies and no third-party script) or Google Analytics 4 (nothing from Google loads until
  the visitor accepts). "Do Not Track" is honored, and drawings or commands are never sent. Builds you make yourself
  send nothing. See `docs/self-hosting.md`.

## [1.7.0] — 2026-10-27

### Added
- **Save DWG in the browser**: EXPORT ▸ DWG writes a DWG 2018 file with no server (layers, colors, linetypes and the
  geometry, through acad-ts). The optional server is only a fallback.

### Fixed
- True colors (not from the color index) keep red and blue in the right order in the DWG files Cota writes.

## [1.6.0] — 2026-10-27

### Added
- **DWG files open in the browser, with no server**: OPEN and IMPORT read `.dwg` (2000 to 2018+ formats) with
  [acad-ts](https://github.com/node-projects/acad-ts) (MIT), loaded only when the first DWG is opened. The optional
  server is still used to save DWG, and as a fallback for files the browser cannot read. 3D solids stored as ACIS
  data are not read yet.
- Blocks in DXF and DWG files are imported: every insertion is expanded into its geometry (base point, rotation,
  scale and nested blocks), objects on layer 0 inside a block take the layer of the insertion, and attribute values
  come in as text.

### Performance
- Booleans reuse what was already computed: adding a hole to a part you just joined, or slicing it, no longer
  recomputes the whole part (the bore of a finned cylinder went from 5 s to 1.6 s).
- Edges and snaps of parts with many booleans are about 7 times faster (4.8 s to 0.7 s on a finned cylinder), and
  the clean-up after each boolean only tests the zone where both parts meet.

## [1.5.1] — 2026-10-27

### Fixed
- A union of many parts (a crankshaft with its webs, pin and a flywheel with lightening holes) could silently drop
  one of them: needle-thin triangles in an operand made the boolean fail. They are removed before each operation,
  and the inside/outside test retries without normals when it meets one.

## [1.5.0] — 2026-10-27

### Added
- EXTRUDE, BOX, CYLINDER and CONE show the solid they will create while you pick the height, shaded and
  translucent, and the height follows the side of the cursor: move it below the profile to extrude downwards (into
  another solid to cut a pocket). A typed positive height still grows towards the viewer.
- CYLINDER and CONE ▸ Axis endpoint: the axis goes from the base center to a picked point in any direction (a
  horizontal shaft without changing the UCS).
- VIEWGEN from the model asks for a layout, like VIEWBASE: a new one is created without its initial viewport, so
  the views are not hidden behind it (`Model` keeps the 2D blocks in the model).
- Public roadmap (`ROADMAP.md`): command line for professional use, an AI agent panel and MCP server, mechanisms
  and joints, precision gears, ray-traced rendering, physics and CAM.

### Fixed
- Solids made with booleans showed tiny dark specks on flat faces: the mesh had thousands of T-junctions (a vertex
  in the middle of a neighbour's edge) that left sub-pixel cracks. They are closed now, and nearly coincident
  vertices are welded.
- UNION, SUBTRACT and INTERSECT keep the layer and linetype of the first object picked (the result went to the
  current layer). SUBTRACT ignores an object picked both as the base and as something to subtract.
- `W` or `C` typed at "Select objects" in a 3D view: the window is drawn on the screen, even if its first corner
  falls on an object and whatever its direction (it was measured on the drawing plane and could miss what you see).
  During a Fence or a polygon, clicks are points.
- Lines tangent to circles drawn in a rotated UCS (TAN to TAN) are solved in the plane of the circles; they came out
  of that plane.
- TRIM of a circle whose remaining part passes through its 0° point gives an arc, not a two-arc polyline (JOIN can
  then close the outline).
- Objects on layers that are turned off no longer act as cutting edges in TRIM ▸ select all, and FILLETEDGE,
  CHAMFEREDGE and UCS ▸ Face only pick solids you can see and edit.
- Colors 10–255 of the classic color index (in DXF files and `-LAYER Color`) showed as white; the full table is used.
- VIEWGEN places the isometric view in a free corner next to the other views, so the sheet is not taller than
  needed and the scale is larger.
- The console warning "render loop error" when a view was created (the first frame ran before the view existed).
- A height picked with a 3D object snap is measured along the extrusion axis, not as the straight distance to
  the point.

### Performance
- Booleans where faces touch or are flush (a hole as deep as the plate, a part resting on another) are about 50
  times faster: a plate with four holes went from 6.6 s to 0.13 s.
- The rubber-band, object snap and tracking overlays no longer rebuild their shaders on every mouse move.

## [1.4.1] — 2026-10-27

### Fixed
- CIRCLE: a radius or diameter picked with the cursor is measured in the circle's plane, as the preview shows (with
  the center taken from a 3D snap, the circle came out with another radius).
- OFFSET of an open polyline with arcs at a distance larger than one of its radii returned several pieces and a
  stray loop; it now returns one clean polyline.
- EXTRUDE ▸ Path: each straight run between sharp corners is its own face, so the miter edge shows and the
  shading at the corner is clean.
- Silhouettes are recomputed when the visual style changes (they kept the color of the previous style).

### Performance
- Drawing views (VIEWGEN, VIEWBASE, VIEWUPDATE) are about 13 times faster on parts with fillets: hidden lines are
  resolved with a spatial grid and each solid's topology is reused instead of rebuilt for every view.
- Clicking to select no longer recomputes the bounds of every object in the drawing.

## [1.4.0] — 2026-10-27

### Added
- UNITS: drawing units in millimeters, centimeters, meters, inches or feet (what is drawn keeps its size; scales
  and linetypes follow the unit).
- Drawing templates (TEMPLATE): save the current settings as a `.cotatpl` file — units, layers, linetypes,
  dimension styles, variables and the layouts with their title block, plus your preferences (interface colors,
  object snaps, visual style, palettes and toolbars) — open one to start a new drawing from it, or make the current
  settings the default so every new drawing starts from them (stored in the browser; Clear goes back to the
  built-in settings).

## [1.3.0] — 2026-10-27

### Added
- VIEWGEN: generate the projection views of a part at once. A diagram of the views around the front view lets you
  pick which ones (top, bottom, left, right, back and the four isometrics), the arrangement (ISO-E first angle by
  default, or ISO-A third angle) and hidden lines. In a layout they become associated drawing views aligned with
  the front view, at a scale that fits the sheet; in the model, 2D blocks of the projection.

## [1.2.0] — 2026-10-27

### Added
- Orbit commands: 3DORBIT (also 3DO and ORBIT), 3DFORBIT (free orbit, may roll the view), 3DCORBIT (keeps spinning
  after you release; click to stop), 3DPAN and 3DZOOM. Right-click during any of them switches between Pan, Zoom
  and the three orbits.
- SLICE: cut solids with a plane through two points (perpendicular to the UCS XY plane), three points, the XY / YZ
  / ZX planes, a Z axis or the current view, keeping one side or both.
- Layer lineweights are drawn on screen in layouts (paper space and the model seen through viewports), at their
  real width on the sheet. The model stays with thin lines.
- Curved faces of solids show their silhouette from the current view: the sides of a cylinder, the outline of a
  sphere or of a swept tube are drawn, not only their end circles.

### Fixed
- Object snaps on filleted or curved solids no longer offer an intersection at every facet of the tessellation;
  real corners still snap.

## [1.1.0] — 2026-10-27

### Added
- Frozen layers are shown in grays (from #222 to #CCC, by the brightness of their color): they cannot be
  selected or edited but still give object snaps. Layers turned off disappear completely until turned on.
- A clean click inside a solid selects it, in wireframe styles too.
- Objects taken with a click by FILLET, CHAMFER, OFFSET, BREAK, LENGTHEN, JOIN, MATCHPROP, PEDIT and DIMEDIT stay
  highlighted until the command ends.
- Color 7 behaves as in classic CAD in both directions: white layers display black on a light background and
  black layers display white on a dark one.
- Unexpected errors show a closable message and the app keeps working; if the interface itself fails it is
  remounted instead of leaving a blank screen.
- Solids show their tangent edges (where a flat face meets a fillet), in the model and in drawing views, as in
  classic CAD. Drawing views also include the outline of fully rounded parts.
- While drawing a polyline, the segments already placed give object snaps (endpoint, midpoint, intersection…).
- With ortho on, intersection snaps mark where the segment being drawn will cross nearby objects.
- FILLET and CHAMFER on a solid edge (clicked or typed) work like FILLETEDGE and CHAMFEREDGE.
- After a fillet or chamfer, object snaps use the vertices of the resulting solid: the removed corner no longer
  snaps, the tangent points of a fillet are endpoints and its centers are available with a typed CEN. Their
  coordinates are exact (the tessellation error is removed).
- Context menu on right-click, the Menu key or Shift+F10, as in classic CAD: Enter, Cancel, the prompt options and
  snap overrides during a command; Repeat, Recent Input, clipboard, Erase/Move/Copy/Scale/Rotate/Mirror, Select
  Similar, Deselect All and Properties with a selection; Undo/Redo, Pan, Zoom and Options otherwise. Right-click is
  still Enter at "Select objects".
- Clipboard: COPYCLIP (Ctrl+C), CUTCLIP (Ctrl+X), COPYBASE (Ctrl+Shift+C), PASTECLIP (Ctrl+V) and PASTEORIG; and
  SELECTSIMILAR.
- EXTRUDE options as in classic CAD: Direction (oblique prism), Path (sweep along a line, polyline, arc or spline)
  and Taper angle (circles become frustums; polygons keep every side at the same offset).
- Locked layers are shown faded (as LAYLOCKFADECTL 50): visible and snappable, but not selectable.
- The layer lineweight is chosen from the standard list (Default, 0.05 … 2.11 mm) and is used when plotting.
- OPEN reads 3D models as a new drawing: STL (ASCII and binary), OBJ, STEP and IGES (through OpenCascade, loaded
  only when one of these files is opened). DXF and DWG as before (DWG needs the optional server).
- Default lighting follows the camera (two distant lights), so faces with different orientations never share
  the same shade.

### Changed
- GitHub Actions on their current major versions; Zustand 5.0.16.
- React 19; @eslint/js 10 and current typescript-eslint; GitHub Actions on their current major versions.
- Development toolchain updated: Vite 8, Vitest 5, ESLint 10, Playwright 1.64, @vitejs/plugin-react 6. No known
  vulnerabilities in the development dependencies either (`npm audit`: 0).
- Dependabot opens one grouped pull request per ecosystem and month; three.js and its CSG libraries are upgraded
  by hand, with tests.

### Fixed
- EXTRUDE ▸ Path follows the path exactly (its corners are mitered instead of rounded off), no longer twists along
  S-shaped curves, starts at the end of the path nearest the profile, and reports when the path lies in the
  profile's plane. A height picked with the cursor is measured from the profile.
- Drawing views keep their projection alignment: a view with arcs (a bored or notched part) was shifted sideways
  from its parent. VIEWUPDATE on existing views realigns them.
- VIEWPROJ with solids selected in the model hung the app; any command asking for objects again no longer loops
  on the preselection.
- Coordinates no longer carry floating-point noise (a line drawn to x = 1 stored 0.9999999999995453); ortho keeps
  the locked coordinate exact.
- Object snaps and tracking no longer pick points from layers that are off or frozen.
- STRETCH: ortho no longer flattens the crossing window, and the objects found stay highlighted until the
  command ends (also ZOOM Window, MVIEW, TRIM fence windows and VIEW Window ignore ortho).
- The browser's hand cursor no longer appears over the crosshair when hovering a grip.
- VIEWBASE on a part with every edge rounded reported "No 3D solids to document".
- Clicking empty space starts a selection window and a second click closes it (no need to drag); clicking a
  solid selects it reliably.
- Browser auto-translation is disabled: it rewrote the command prompt ("Domain:") and crashed the interface.
- Two end-to-end tests that could fail on busy CI machines now wait for the command to finish and the canvas to
  settle before clicking.

## [1.0.0] — 2026-10-21

First public release.

### Drafting and editing
- Command-line driven interface with prompts, options, defaults, aliases, command history and completion;
  menus for every command; 240+ commands and system variables.
- Lines, polylines with arcs and widths, arcs, circles, ellipses, splines, polygons, rectangles, single-line and
  multiline text, associative hatches with islands, blocks with attributes.
- Move, copy, rotate, scale, mirror, offset, stretch, lengthen, trim, extend, break, join, fillet, chamfer,
  rectangular and polar arrays, align, explode, match properties, grips.
- Absolute, relative, polar, cylindrical and spherical coordinates; direct distance entry; object snaps,
  ortho, snap grid, object snap tracking; user coordinate systems; undo and redo, including view changes.
- Layers with color, linetype, lineweight, freeze, lock and plot settings; linetype library; layer tools.

### 3D
- Box, cylinder, cone, sphere and torus primitives; extrude and revolve; union, subtract and intersect; fillet
  and chamfer of solid edges; 3D-aware rotate, mirror and array in any view.
- Wireframe, hidden, shaded and shaded-with-edges visual styles; unfolded view cube (faces, edges and corners, first- or third-angle layout, camera dot); perspective; multiple viewports;
  named views.

### Dimensions and drawings
- Linear, aligned, angular, arc length, radius, diameter, jogged, ordinate, baseline and continue dimensions;
  quick and automatic dimensioning (`AUTODIM`); leaders and multileaders; center marks and centerlines;
  dimension styles; annotative scales; associative dimensions.
- Layouts with scaled and clipped viewports, title block with fields and attributes, layout templates.
- Drawing views from the 3D model (`VIEWBASE`, `VIEWPROJ`) with hidden lines and shading, `SOLPROF`,
  `FLATSHOT`.
- Vector PDF plotting with lineweights and plot styles; multi-page `PUBLISH`.

### Interface
- 23 classic toolbars with their own icons (hidden by default except Dimension): Tools ▸ Toolbars, right-click
  list, `TOOLBAR` dialog and `-TOOLBAR`; several per edge, draggable, floating.
- The interface and display setup is remembered in the browser and, when signed in, in the account.
- GRID (status bar, F7, command), FULLSCREEN (status bar, command; remembered).
- Installable as an app (PWA): own window without the address bar, desktop shortcut, works offline.

### Files and server
- Native `.cota` format; DXF and OBJ import and export in the browser; DWG through the optional server.
- Works without a server: save as a download or to a folder on disk, with autosave.
- Optional FastAPI server: accounts, document storage, DWG conversion and natural-language modeling with the
  user's own LLM key.
