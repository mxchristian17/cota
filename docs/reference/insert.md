# Insert commands

Commands of the **Insert** menu: blocks, assemblies, external references, drawing views of the 3D model, layouts, fields and images.

## INSERT

Places a reference to a block defined in the drawing.

**Aliases** `I`, `DDINSERT` · **Menu** Insert

**Steps**

1. `Block name [BOLT, NUT…] <BOLT>:` the blocks of the drawing are listed.
2. `Specify insertion point:`
3. `Enter X scale factor <1>:` (also used for Z).
4. `Enter Y scale factor <use X scale factor>:` <kbd>Enter</kbd> keeps the X factor.
5. `Specify rotation angle <0>:`
6. If the block has attributes: with `ATTDIA` = 1 (the default) the command line says so and the **Edit
   Attributes** dialog opens; with `ATTDIA` = 0, `Enter attribute values` and one prompt per attribute.

Cota prints `Inserted "NAME".`

**Example**

```text
RECTANGLE 0,0 @10,10
BLOCK L "" SQUARE 0,0
INSERT SQUARE 50,50 2 "" 45
```

**Notes**

- Define blocks with [BLOCK](draw.md#block). Blocks from DWG and DXF files come with them; blocks copied in another
  drawing or tab come with [PASTECLIP](edit.md#pasteclip), and [IMPORT](file.md#import) turns a STEP, IGES, STL or
  OBJ model into a block.
- Block names are not case-sensitive: `INSERT nema17` places `NEMA17`.
- A name the drawing does not define prints `Block "NAME" not found.` and nothing is inserted (a reference without
  its definition would draw nothing). The name is asked even when the drawing has no blocks, so a script such as
  `INSERT NEMA17 100,0 1 "" 0` stops there instead of reading the point as a command.
- Opening a drawing whose references point to blocks it does not define prints a warning with their names.

## BEDIT

Opens a block definition in the **Block Editor**: the drawing shows only the block, in its own coordinates, with
its base point at 0,0,0. Every command works there as usual (draw, edit, object snaps, 3D, dimensions). A bar at the
top of the view shows the block name with **Save** and **Close**.

**Aliases** `BE` · **Menu** Insert

Double-clicking a block without attributes opens it here.

**Steps**

1. With a block selected (or after a double click) it opens that block. Otherwise:
   `Block to edit [BOLT, NUT…] <BOLT>:`

Cota prints `Block Editor: "NAME" (base point at 0,0,0). BSAVE saves it, BCLOSE closes the editor.`

**Example**

```text
BEDIT SQUARE
CIRCLE 5,5 2
BCLOSE Save
```

**Notes**

- While the editor is open the layout tabs stay on Model, and a block cannot be inserted into itself (directly or
  through another block).
- Undo works inside the editor. A block with attributes opens its attribute editor on double click; use `BEDIT` to
  change its geometry.

## BSAVE

Saves the block open in the Block Editor without closing it: every reference to it shows the change, and it becomes
the state that `BCLOSE` › `Discard` returns to.

**Aliases** none · **Menu** Insert

Cota prints `Block "NAME" saved; all its references are updated.`

## BCLOSE

Closes the Block Editor and returns to the model with the view it had before.

**Aliases** none · **Menu** Insert

**Steps**

1. If there are unsaved changes: `Save changes to block "NAME"? [Save/Discard] <Save>:`. **Discard** puts the block
   back as it was when it was opened or last saved.

## PARTS

Opens the **Standard parts** panel: bolts, screws, nuts and washers with the sizes of their standard, ready to place in the
drawing.

**Aliases** `PARTSLIB`, `HARDWARE` · **Menu** Insert › Assemblies

| Part | Standard | Sizes |
| --- | --- | --- |
| Hexagon head bolt, partly threaded | ISO 4014 | M3 to M36 |
| Hexagon head screw, fully threaded | ISO 4017 | M3 to M36 |
| Hexagon socket head cap screw | ISO 4762 | M3 to M36 |
| Hexagon socket countersunk head screw | ISO 10642 | M3 to M20 |
| Hexagon socket button head screw | ISO 7380-1 | M3 to M16 |
| Set screw with flat, cone or cup point | ISO 4026, ISO 4027, ISO 4029 | M3 to M24 |
| Threaded rod | DIN 976-1 | M3 to M36 |
| Hexagon nut | ISO 4032 | M3 to M36 |
| Hexagon thin nut | ISO 4035 | M3 to M36 |
| Lock nut with nylon insert | ISO 7040 | M3 to M36 |
| Plain washer | ISO 7089 | M3 to M36 |
| Large washer | ISO 7093-1 | M3 to M36 |
| Spring lock washer | DIN 127 B | M3 to M36 |

**Steps**

1. Find the part. Everything can go in one line: `allen m8 30`, `4017 m10`, `nut m12`.
2. Choose the **Size** and the **Length**: the lists have the ones that the standard has.
3. **Place**, and click in the drawing. On a **hole**, the part is centered on it and rests on the face. On a **shaft**, a
   nut or a washer goes on until it meets what is already there. On a **face**, the part stands on it. In a hole with a
   counterbore, the part goes to the bottom; a countersunk screw sits flush.
4. Keep placing the same part, and press <kbd>Enter</kbd> to end.

**Notes**

- With **Take the size from the hole or shaft** on, the size is the one of the thread, or the largest one that goes through
  the hole with a normal clearance. The length leaves room for the nut; in a tapped hole, the screw goes in one and a half
  times its diameter without touching the bottom.
- **Add the washers and the nut** brings what a screw needs in one click: the washer under the head and, when the hole goes
  through, the washer and the nut on the other side. The length counts them.
- **On a face with no hole** makes the hole: a clearance hole, with its counterbore or countersink when the head needs one,
  or a tapped hole. It is one more operation in the history of the solid, with its dimensions. For a solid inside a block,
  open the block with [BEDIT](#bedit) first.
- Each part is a block named with its designation, such as `ISO 4017 - M8 x 40`. In **Properties**, **Standard part**
  changes the standard, the size or the length and the part stays in place. **Select all … like this** picks the equal ones.
- Editing the block with [BEDIT](#bedit) turns it into a common block.
- [ASSEMBLY](#assembly) counts them in the parts list.
- **Download** saves the part on its own as a drawing, STEP or DXF.
- The star keeps a part at hand. The panel also remembers the last ones used.
- Threads are cosmetic in the model and in the drawings. The final image of [RENDER](#render) shows them with their profile.
- The dimensions are nominal, without tolerances. **Check them against the standard or the supplier's catalog before you
  manufacture or buy.**

## ASSEMBLY

Opens the **Assembly** dialog: the structure of the assembly in the drawing and its parts list. An assembly is made of
blocks with 3D solids and their block references (like the ones a STEP file opens with): each block reference is a
component, and a block with block references inside is a subassembly.

**Aliases** `ASM` · **Menu** Insert › Assemblies

**Steps**

1. **Structure** tab: one row per top-level component (block reference with 3D content) and one for the loose solids.
   The arrow opens a component: its own components, grouped by block with their quantity (`×4`), down to the last
   level, with the solids per unit.
2. Pick a row and choose **Select** (selects it), **Isolate** (leaves only it in view), **Hide** (hides it) or **Show
   all** (ends the isolation, as `UNISOLATEOBJECTS`). The dialog closes and the command line says how many objects
   changed.
3. **Parts list** tab: each block with solids, with its total quantity (nested references multiplied by those of
   their parent), its type (part or assembly) and its solids per unit, plus the loose solids. **Download CSV** saves
   it as `NAME-parts.csv` with the columns `Item,Name,Type,Quantity,Solids per unit`. With [standard parts](#parts) in the
   drawing, each one has its description, and the CSV also has `Standard,Size,Length (mm),Description`.

**Notes**

- A nested component acts on the top-level block reference that contains it: isolating a bolt inside a subassembly
  isolates that whole subassembly.
- Blocks with no 3D content (2D symbols, the title block) and drawing views are left out of the structure and the
  parts list; `BCOUNT` counts them.
- In the Block Editor, the dialog shows the block being edited.
- `EXPORT STEP` writes this same structure: see [EXPORT](file.md#export).
- With [joints](#joint), the **Structure** tab has a **Joints** row with each joint (type, parts and state). Pick a
  joint to edit its **Angle (°)** (number or slider) and its **Offset** or **Distance**: the parts move as you type
  or drag, and each change is one undo step. **Flip**, **Suppress** and **Delete** act on the joint. With a
  component picked, **Ground** or **Unground** fixes it in place; **Update** solves the assembly again.

## JOINT

Joins two components of an assembly (block references with 3D solids, like the ones a STEP file opens with) by a
face, edge or point on each one. The component that moves is placed on the other one, and the joint stays in the
drawing: changing its angle or offset moves the parts.

**Aliases** `MATE` · **Menu** Insert › Assemblies

**Steps**

1. Choose the type at `Joint type [RIgid/Revolute/Slider/Cylindrical/cOincident/coNcentric/DIstance/Angle] or
   [Value/Flip/Ground/DElete/Update/List] <Revolute>:`.
2. Pick a face, edge or point **on the component that moves**, then one **on the component it attaches to**. Click
   it, or type `x,y,z` on its surface.
3. For `DIstance` and `Angle`, type the value. The other types measure the current position, so the part moves as
   little as possible.

| Picked | Gives |
| --- | --- |
| Planar face | A plane |
| Cylindrical face | Its axis, with the origin at the center of its nearest end |
| Straight edge | An axis |
| Circular edge | Its center and normal |
| Near the end of an edge | A point |

| Type | What it does |
| --- | --- |
| `RIgid` | Locks the two parts together, face to face. |
| `Revolute` | A hinge: the parts face each other and turn about the normal through the picked points. Keeps an **angle**. |
| `Slider` | The parts slide along the axis without turning. Keeps an **offset**. |
| `Cylindrical` | Turns and slides on the axis. Keeps an angle and an offset. |
| `cOincident` | Plane on plane (facing each other), point on plane, point on point, axis on axis or point on axis. |
| `coNcentric` | Two axes on the same line. |
| `DIstance` | Two planes or points at a given distance. |
| `Angle` | Two planes or axes at a given angle. |

**Options**

| Option | What it does |
| --- | --- |
| `Value` | Changes the angle or offset of a joint, by name. |
| `Flip` | Reverses the direction of a joint. |
| `Ground` | Fixes or frees components: a grounded component never moves when the assembly is solved. |
| `DElete` | Deletes a joint, by name. |
| `Update` | Finds the joint faces again (after a part changed) and solves the assembly. |
| `List` | Lists each joint with its state: `ok`, `redundant` (it adds nothing to the others) or `conflict` (it cannot be met together with the others). |

**Notes**

- Without a grounded component, the component that the first joint of each group attaches to stays still.
- Chains and trees of joints are placed one after the other; loops and several constraints on one part are solved
  together.
- A component with uniform scale or a mirror keeps its shape. A block reference with non-uniform scale cannot be
  joined.
- Moving a component with `MOVE` does not solve the assembly again: `JOINT` › `Update` does.
- Each `JOINT` is one undo step. Joints are saved in the `.cota` drawing. `EXPORT` (DXF, DWG, STEP, OBJ) writes the
  positions of the parts, not the joints, and says so.

## XATTACH

Attaches a part or a subassembly that lives in its own file (a `.cota` drawing, DWG, DXF or a STEP part) as an
**external reference**: a block whose content is read from that file. The drawing keeps the link (the path) and a
copy of the content, so it still opens when the file is not there. The layers of the part show up as `PART|layer`
and its blocks as `PART|block`.

**Aliases** `XA` · **Menu** Insert › External references

**Steps**

1. **File**: pick a drawing from the working folder (`.cota`, `.dwg`, `.dxf`, `.step`/`.stp`) or **Browse…** for one on
   your computer.
2. **Name**: the file name by default. If the file is already attached, its definition is reused.
3. **Reference type**: **Attachment** (also shown when this drawing is attached to another one) or **Overlay** (shown
   only in this drawing).
4. **Path type**: **Relative path** (from the folder of the drawing, `.\parts\shaft.cota`; the default), **Full path**
   (from the root of the working folder, `\plant\parts\shaft.cota`) or **No path** (only the name; a file from your
   computer always goes this way).
5. **Insertion point** (on screen or X/Y/Z), **Scale** and **Rotation (°)**, then **OK**. A part drawn in other units
   proposes the scale that converts it. The reference lies on the XY plane of the UCS.

**Notes**

- Each `XATTACH` is one undo step.
- Nested references (a part that attaches another one) are read from the copy saved in the part when they are
  **Attachment**; nested **Overlay** references are not shown.
- `XREF` lists what is attached and reloads, unloads, detaches or binds it.

## -XATTACH

The same as `XATTACH`, from the command line, for scripts (`SCRIPT`).

**Aliases** `-XA` · **Command line only**

**Steps**

1. `Path to file to attach (~ to browse):` a path from the folder of the drawing, one starting with `\` from the root
   of the working folder, or `~` to pick a file from your computer.
2. `Reference type [Attachment/Overlay] <Attachment>:`
3. `Path type [Full/Relative/None] <Relative>:`
4. Insertion point, scale and rotation.

## XREF

Opens the **External References** manager: one row per external reference with its **Status**, type, number of block
references, where the file was found and the saved path.

**Aliases** `XR`, `EXTERNALREFERENCES`, `ER` · **Menu** Insert › External references

| Status | Meaning |
| --- | --- |
| **Loaded** | Read from its file. |
| **Not found** | The file is not there: the saved copy is shown. |
| **Unloaded** | Hidden, with an empty definition; its block references stay. |
| **Needs reloading** | Its file changed since it was read. |
| **Could not be read** | The file is there but could not be opened. |

**Actions** (with a reference picked)

| Action | What it does |
| --- | --- |
| **Reload** | Reads the file again. Block references keep their id, point, scale and rotation; color and visibility changes on the `PART\|layer` layers are kept, and [joints](#joint) find their faces again and are solved, as `JOINT` › `Update`. |
| **Unload** | Hides it and empties the definition; its block references stay. |
| **Detach** | Removes it with its block references and the `PART\|…` layers nothing else uses. |
| **Bind** | Turns it into an ordinary block, with layers named `PART$0$layer`. |
| **Insert** | Turns it into an ordinary block with the layers of the part, without a prefix. |
| **Open** | Opens its file in this tab. |
| **Path type** | Changes between relative, full and no path. |
| **File** | Points it to another file, from the working folder or **Browse…**. |

**Attach…** runs `XATTACH`; **Reload all** reloads every reference. Each action is one undo step.

**Change notice**

While there are references loaded from the working folder, Cota checks the date and size of their files every 5
seconds (only while the tab is visible) and when you come back to the window. When one changes, the reference turns
**Needs reloading** and **An external reference has changed: PART** › **Reload** shows at the bottom. It does not block
your work. Without references there is no timer.

When you open a `.cota` drawing from the working folder, files that did not change are not read again and files that
changed are reloaded as part of opening (the drawing is not left unsaved). Missing files leave the saved copy and a
notice. Drawings opened from your computer or the cloud do not look for their references.

**Example: an assembly with a linked part**

1. `OPENFOLDER`, then save the part as `parts/shaft.cota`. Open (or save) the assembly in the working folder.
2. `XATTACH` › **File** `parts/shaft.cota` › **OK** › click where it goes. `XREF` shows `shaft` as **Loaded**.
3. Open `parts/shaft.cota` in another tab, change it and save it. The assembly shows the notice › **Reload**: the
   part updates in place and the joints are solved again. Ctrl+Z undoes the reload.
4. To hand over a single file: `XREF` › pick `shaft` › **Bind**.

## -XREF

External references from the command line, for scripts.

**Aliases** `-XR` · **Command line only**

`Enter an option [?/Bind/Detach/Path/Unload/Reload/Overlay/Attach] <Attach>:`

| Option | What it does |
| --- | --- |
| `?` | Lists references. Accepts `*` and `?` wildcards and several names separated by commas. |
| `Bind`, `Detach`, `Unload`, `Reload` | Ask for the names (wildcards too). `Bind` uses `PART$0$layer` layers; the **Insert** kind is in the `XREF` manager. |
| `Path` | Asks for the reference and the new path, finds the file and reloads it. |
| `Overlay`, `Attach` | Continue as `-XATTACH`. |

## ANIMATE

Opens the **Animation** panel: animations of the assembly joints, the camera and an exploded view, to play in the
drawing and export as a video. The panel stays open while you work.

**Aliases** `ANIM` · **Menu** Insert › Assemblies

**Steps**

1. **New** creates an animation (4 s at 24 frames per second). Rename it, delete it, or change **Duration (s)** and
   **FPS**.
2. **Add track** adds what moves:

   | Track | What it animates |
   | --- | --- |
   | Joint angle or offset | The value of a [joint](#joint), from its current value to +90° (or +10 units) by default. |
   | Camera orbit | The camera turns around the world Z axis, one full turn by default. |
   | Saved views | The camera goes through the views saved with `-VIEW Save`, in order. |
   | Camera path | The camera goes through the cameras of the [render](#render) scene, with their lens, focus and exposure. |
   | Sun | The direction and height of the sun of the render, for example from morning to evening. |
   | Exploded view | 0 = assembled, 1 = each top-level component moved away from the assembly center by its own distance to it. |

   Each track has keys `t:value` (seconds and degrees or units, for example `0:0, 1:120, 2:90`), **Linear** or
   **Smooth** easing, and **Once**, **Loop** or **Ping-pong** repeat.
3. **Play** and **Pause** play the animation; the slider and the time field show an instant. This preview moves the
   parts and the camera without undo steps.
4. **Stop** puts the parts and the camera back where they were. **Keep frame** leaves the frame shown in the drawing
   (joint values and part positions) as one undo step.
5. **Export video**: choose **GIF** or **WebM** and the size (the view, 640×480, 1280×720, 1920×1080 or custom). The
   frames are drawn one by one in the visual style of the view and the file downloads as `<drawing>-<animation>.gif`
   or `.webm`. The panel shows the progress; **Cancel** stops it.

**Notes**

- Every frame is solved from the starting positions, so going to a time and exporting always give the same result.
- A joint that cannot be met in some frame is reported once and the animation goes on.
- Any command that changes the drawing, `U`, or saving also ends the preview and puts the parts back.
- The video shows the model without the grid or the selection. Texts and dimensions are not drawn in it.
- In WebM, a frame that takes longer than 1/fps to draw stays on screen longer, and the message at the end says so.
  GIF timing is always exact. If the browser cannot record WebM, the panel says so and offers GIF.
- To export it with the quality of the render, use **Render animation** in the [render view](../guides/rendering.md#animation).
- Animations are saved in the `.cota` drawing. `EXPORT` (DXF, DWG, STEP, OBJ) does not write them and says so.

## -ANIMATE

Animations in the command line, for scripts and the keyboard.

**Aliases** `-ANIM` · **Command line only**

**Steps**

1. `Animation option [New/Track/Edit/DElete/List/Play/Time/Stop/eXport] <List>:`

**Options**

| Option | What it does |
| --- | --- |
| `New` | Name, duration and frames per second of a new animation. |
| `Track` | Adds a track to an animation: `Track type [Joint/Orbit/Views/Explode/Camera/Sun]`. For a joint: its name, `Value [Angle/Offset]`, start and end values (or `Keys` with `0:0, 2:90, 4:0`), `Easing [Linear/Smooth]` and `Repeat [None/Loop/Pingpong]`. `Views` asks for the view names in order (<kbd>Enter</kbd> = all). `Orbit` and `Explode` ask for the start and end (360° and 1 by default). `Camera` asks for the cameras of the render scene in order (<kbd>Enter</kbd> = all), and `Sun` for its moments as `seconds:azimuth/elevation` (`0:90/5, 4:180/60`). |
| `Edit` | `[Name/Duration/Fps]` of an animation. |
| `DElete` | `[Animation/Track]`. |
| `List` | Each animation with its tracks and keys. |
| `Play` / `Time` | Open the panel and play, or show one instant, without an undo step. |
| `Stop` | `[Restore/Keep]`: `Keep` leaves the last frame shown in the drawing. |
| `eXport` | `Video format [Gif/Webm]` and `Size in pixels as width x height or [View]`. The export starts when the command ends and the panel shows the progress. |

Each change to an animation is one undo step.

**Example**: open a hinge joint named `Revolute1` from 0° to 90° in 2 seconds and export it as a GIF.

```text
-ANIMATE New Hinge 2 24
-ANIMATE Track Hinge Joint Revolute1 Angle 0 90 Smooth None
-ANIMATE eXport Hinge Gif 1280x720
```

## RENDER

Opens the render view: arrange materials, cameras, lights and the environment on the model, and turn it into a
photorealistic image or animation. It is calculated on your own computer.

**Aliases** `RR` · **Menu** Insert › Render

**Notes**

- Also the **Render** button of the top bar and the **Render** tab next to **Model**.
- The [rendering guide](../guides/rendering.md) explains the view, the materials, the light, the final image and the animation.

## MATERIALS

Shows or hides the **Materials** panel over the drawing: the library and the editor of the render view, for the
selected objects.

**Aliases** `MAT`, `RMAT` · **Menu** Insert › Render

**Notes**

- A click on a material applies it to the selection. Values that differ show `*VARIES*`.
- The drawing keeps showing the layer colors; the materials are seen in the render view.

## MATASSIGN

Assigns a render material by name, without the panel. Useful in scripts.

**Aliases** none · **Menu** Insert › Render

**Steps**

1. `Select objects:` solids, meshes, regions and blocks.
2. `Material name or [?/ByLayer]:` a material of the drawing or of the library. `?` lists them; `ByLayer` removes the
   material of the objects, which go back to the one of their layer.

## BCOUNT

Counts the block references of each block in the selection or the whole drawing, nested ones included: each nested
reference counts once per reference of its parent.

**Aliases** none · **Menu** Insert › Render

**Steps**

1. `Select objects or [All] <All>:` Select the objects and press <kbd>Enter</kbd>, or press <kbd>Enter</kbd> (or
   `All`) for the whole current space.

Cota prints a `Block` / `Count` table and the total, for example:

```text
Block    Count
-------  -----
Support  2
Box      5
Shaft    2
3 block(s), 9 reference(s) in all.
```

## NOTE

Pastes a sticky note on the drawing: a paper note (yellow, violet, pink, green, blue or orange) with a folded corner,
a close cross and text that resizes itself to fill the note. It lies on the working UCS like a rectangle, or on the
face of a solid when the dynamic UCS is on.

**Aliases** `STICKY` · **Menu** Insert

**Steps**

1. `Specify first corner or [Color] <yellow>:` (`Color` picks the paper color for this and the next notes).
2. `Specify opposite corner:`
3. `Note text (double-click the note later to edit it):`

**Example**

```text
NOTE 0,0 40,25 Check the chamfer before machining
```

**Notes**

- Double-click a note to edit its text on the note itself (<kbd>Ctrl</kbd>+<kbd>Enter</kbd> or clicking away accepts,
  <kbd>Esc</kbd> cancels). The cross closes it (undo brings it back).
- Select it to see its grips: the bottom-right corner resizes it and the text adjusts; dragging any other corner or
  midpoint draws a leader from there to the point you pick, with object snaps.
- Notes are kept in `.cota` files only: DWG, DXF and PDF leave them out.

## VIEWBASE

Creates a base view of the 3D model on a layout, and then the views projected from it (front, top, side,
isometric). The views stay linked to the model: when the model changes, `VIEWUPDATE` brings them up to date.

**Aliases** none · **Menu** Insert › Drawing views

**Steps**

1. Only from the model tab: `Select objects or [Entire model] <Entire model>:` the solids to document;
   <kbd>Enter</kbd> or `Entire` documents the whole model. A pick that finds nothing (`0 found`) does not fall back
   to the whole model: Cota asks again. Run from a layout, VIEWBASE skips this step and always documents the entire
   model; to document some objects, start it from the model tab.
2. From the model tab: `Enter new or existing layout name to make current` (where the views go). If there is nothing
   3D to document, Cota says `No 3D solids to document.` and stays in the model.
3. `Specify location of base view or [Type/Orientation/Hidden lines/Scale] <Type>:` click on the sheet.
4. With `Type` = Base and Projected, move the cursor around the base view and click to place each projected view;
   <kbd>Enter</kbd> ends. To the sides or above/below it is an orthographic view; on a diagonal, an isometric one.
   A direction that already has a view is not repeated: a point off the axis on that side gives the isometric view
   of that corner.

**Options**

| Option | What it does |
| --- | --- |
| `Type` | `Select type [Base only/Base and Projected] <Base and Projected>:` |
| `Orientation` | `Select orientation [...]`: which side of the model the base view shows (front, top, left…). |
| `Hidden lines` | `Select style [Visible lines/visible and Hidden lines/Shaded with visible lines/Shaded with visible and hidden lines (SHidden)]`. |
| `Scale` | `Enter scale <1:1>:` for example `1:2`, `2:1` or `0.5`. |

**Notes**

- Projection is first-angle (ISO-E) or third-angle (ISO-A), as set with [VIEWSTD](#viewstd).
- Dimension the views with [AUTODIM](dimension.md#autodim) or by hand; dimensions attach to the view geometry and
  measure in model units, whatever the scale of the view.
- VIEWBASE remembers the type, the hidden-line style and a typed scale for the next time in the session.
- Cancelling VIEWBASE before placing the base view leaves the drawing as it was (nothing to undo).
- When the model changes, each view keeps its place and scale on the sheet and only its content is updated: the
  model point at the center of the view stays put, so balloons and dimensions keep pointing at the same features.

## VIEWPROJ

Creates more projected views from an existing drawing view.

**Aliases** none · **Menu** Insert › Drawing views

**Steps**

1. Select the parent view, then click where each projected view goes; <kbd>Enter</kbd> ends.

## VIEWEDIT

Changes a drawing view: its hidden lines and its scale.

**Aliases** none · **Menu** Insert › Drawing views

**Steps**

1. `Select view:`
2. `Select option [Hidden lines/Scale/eXit] <eXit>:`

## VIEWUPDATE

Updates the drawing views that are out of date with the model.

**Aliases** none · **Menu** Insert › Drawing views

**Steps**

1. `Select views to update or [All] <All>:`

## VIEWSTD

Sets the projection standard of drawing views.

**Aliases** `-VIEWSTD` · **Menu** Insert › Drawing views

**Steps**

1. `Projection type [First angle/Third angle] <First>:` first angle (ISO-E, used in Europe and South America) or
   third angle (ISO-A, used in North America).

## VIEWGEN

Generates all the standard views of a part at once: choose them on a diagram of the unfolded box (front, top,
bottom, left, right, back and isometric), in ISO-E or ISO-A.

**Aliases** none · **Menu** Insert › Drawing views

**Steps**

1. `Select objects or [Entire model] <Entire model>:`
2. A dialog shows the diagram: tick the views you want and the standard.
3. On a layout, `Specify center of the views:` places the set. From the model, the views go to a layout (as with
   VIEWBASE), or stay in the model as 2D blocks.

## LAYOUT

Creates, copies, deletes, renames, lists and activates layouts (the sheets you plot).

**Aliases** `LO` · **Menu** Insert › Layout

**Steps**

1. `Enter layout option [Copy/Delete/New/Template/Rename/SAveas/Set/?] <set>:`

**Options**

| Option | What it does |
| --- | --- |
| `New` | `Enter name of new layout <Layout2>:` |
| `Copy` | Copies a layout with its viewports and page setup (`Enter layout name for copy`). |
| `Delete` | Deletes a layout. |
| `Rename` | `Enter name of layout to rename`, then `Enter new layout name:`. |
| `Template` | Creates a layout from a template file (`Enter template file name`). |
| `SAveas` | Saves a layout as a template. |
| `Set` | `Enter layout to make current:` |
| `?` | Lists the layouts. |

**Notes**

- A double click on a layout tab renames it.

## FIELD

Inserts a field into a text: a value that updates on its own, such as the file name, the date, a drawing property,
the layout name, the sheet number or the scale of a viewport. Title blocks use them.

**Aliases** none · **Menu** Insert › Fields

**Steps**

1. `Field name [Filename/SaveDate/CreateDate/PlotDate/Author/Title/Subject/Keywords/LayoutName/SheetNumber/SheetCount/ViewportScale/CustomDP] <Filename>:`
2. Options of the field: `Show extension? [Yes/No] <Yes>:` for the file name, `Date format <dd/MM/yyyy>:` for
   dates, `Custom property name:` for custom drawing properties.
3. `Specify start point of text or [Object]:` a new text with the field, or `Object` and
   `Select text to add the field to:`.

**Notes**

- Drawing properties (title, author…) are set in [DWGPROPS](file.md#dwgprops). Custom property names are not
  case-sensitive (`Company` = `company`).
- `ViewportScale` is the scale of the first viewport of the layout; on a sheet made with VIEWBASE (no viewport) it is
  the scale of its base drawing view.
- Fields show `----` when they have no value yet and `####` when they cannot be evaluated.

## UPDATEFIELD

Updates the fields of the selected objects now.

**Aliases** none · **Menu** Insert › Fields

**Steps**

1. `Select objects:` Cota prints how many fields it found and updated.

**Notes**

- An empty attribute whose default value is a field takes that field: this fills TITLE, DRAWN and COMPANY in title
  blocks made with an earlier version of Cota.

## IMAGE

Loads the picture files a drawing uses. A DXF or DWG stores only the path of its images; this command asks for the
files so they show in the drawing.

**Aliases** `IM` · **Menu** Insert

**Notes**

- If the drawing has no images, Cota says so. You can also choose the pictures together with the drawing when you
  open it.
