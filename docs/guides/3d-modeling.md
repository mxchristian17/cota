# 3D modeling

Solids from primitives and profiles, their history, regions, booleans, edge fillets, moving in 3D and looking at
the model.

## Creating solids

- **Primitives:** `BOX`, `CYLINDER`, `CONE` (also truncated), `SPHERE`, `TORUS`.
- **From profiles:** `EXTRUDE` a closed profile (polyline, circle, rectangle, ellipse, closed spline…) to a
  height; `REVOLVE` it around an axis.
- **Booleans:** `UNION`, `SUBTRACT` (select the solids to keep, <kbd>Enter</kbd>, then the ones to remove),
  `INTERSECT`.
- **Edges:** `FILLETEDGE` and `CHAMFEREDGE` round or bevel the edges of a solid; corners where two treated edges
  meet are blended.
- **Cutting:** `SLICE` cuts solids with a plane, keeping one side or both.
- **Threads:** `THREAD` adds a cosmetic ISO/IRAM thread to a cylindrical face; it also shows in the drawing views.

Solids stay parametric: select one and change any of its operations in Properties (see [Solid history](#solid-history)).

Object snaps work on the real edges of solids: endpoints at the corners, midpoints of the edges, and the center
and quadrants of round edges, also after booleans and fillets. Profiles with arcs keep them when extruded.

## Solid history

Every solid keeps the operations it was made with: the base primitive or profile, then each union, subtraction,
intersection, shell, fillet and chamfer. Select a solid and open Properties to see that list under *History*, the base
at the top and the last operation at the bottom; the solids subtracted or added by each boolean are nested below it.
`SOLIDHISTORY` (alias `SHISTORY`, Modify › Solid editing) shows the same list in a panel over the drawing.

- **Edit a parameter:** click an operation, type the new value (a radius, a size, a position, or a calculation such as
  `80/2`) and press <kbd>Enter</kbd>. Fillets and chamfers above it find their edges again. It works in drawings you
  already had.
- **Edit the sketch:** **Edit sketch** puts the profile back in the drawing as 2D objects. Change it with any command
  and press **Finish** in the bar at the top.
- **Edit the tool of a boolean:** **Edit this tool** takes it out as a loose solid, to move it or replace it.
- **Choose the edges again:** **Pick edges** on a fillet or a chamfer.
- **Name, move or delete** an operation, and turn a union into a subtraction or an intersection.
- **Suppress:** clear the check box of an operation and the solid is rebuilt without it; check it again to bring it
  back exactly as it was. The base cannot be suppressed.
- **Roll back:** **Roll back to here** shows the solid as it was at that operation; **Roll forward** builds the rest
  again. A new operation on a rolled-back solid goes in at that point.
- **Errors:** a fillet or chamfer whose edge is gone (for example, the edge of a suppressed hole) or an operation
  the exact kernel cannot build is shown in red on its row.

Each change is one undo step and is saved in the `.cota` file. Two limits today: an imported solid (STEP, DWG) has no
steps before the import, and a calculation keeps its result, so dimensions do not depend on one another.
`-SOLIDHISTORY` does the same in the command line and in scripts. See
[SOLIDHISTORY](../reference/modify.md#solidhistory), [EDITFEATURE](../reference/modify.md#editfeature) and
[-SOLIDHISTORY](../reference/modify.md#-solidhistory).

## Regions

A region is a flat area with an outline and holes. It is the 2D counterpart of a solid:

1. `REGION` turns closed objects into regions: each closed polyline, circle or rectangle, and each chain of lines
   and arcs that closes. `BOUNDARY` can also create regions (Advanced options › Object type › Region).
2. `UNION`, `SUBTRACT` and `INTERSECT` combine regions in the same plane, with exact arcs: a plate minus its holes
   is one region.
3. `EXTRUDE` or `REVOLVE` the region: the solid comes out with the holes through it.

`MASSPROP` gives the section properties of a region (area, centroid, moments of inertia, principal moments), the
numbers used to check a profile's stiffness. `AREA` › Object and `LIST` give its area and perimeter, `EXPLODE`
turns it back into lines and arcs, and `HATCH` › Select objects hatches it with its holes.

```text
RECTANG 0,0 100,50
CIRCLE 25,25 8
CIRCLE 75,25 8
REGION ALL ""
SUBTRACT 0,0 "" 33,25 83,25 ""
MASSPROP L ""
EXTRUDE L "" 10
```

## Moving in 3D

With a base point, the cursor moves in the plane through that point, so a part moved in an isometric view keeps
its height unless you snap to something else or type a `z`. `MOVE`, `COPY`, `ROTATE`, `MIRROR`, `SCALE`, `ARRAY` and `ALIGN` work on solids in any view. `ROTATE`
rotates about the Z axis of the current UCS, not of the view. With `UCSORTHO` = 1 (the default) the Top, Front,
Right… views also set their UCS, so in Front the part turns about the axis that points at you; the command line says
`UCS: Front …` when that happens. That UCS stays when you go to an isometric view, and typed coordinates are then
relative to it: `UCS W` (or the Top view) goes back to World. With `UCSORTHO` = 0 the views never change the UCS
and ROTATE always turns about the vertical axis of World.

## Standard parts

![Bolts, socket head screws, nuts and washers rendered in Cota](../images/render-parts.jpg)

[`PARTS`](../reference/insert.md#parts) has bolts, screws, nuts and washers with the sizes of their standard. To bolt a plate:

1. Type `4017` in the search box and choose **Place**.
2. Move the cursor over a hole: the bolt is centered on it and takes the size and the length that it needs. Click.
3. Turn the view around, look for `nut` and click the end of the bolt.

With **Add the washers and the nut** on, one click brings the whole set. If the plate has no hole yet, **On a face with no
hole** makes it, with the counterbore or the countersink that the head needs.

Each part is a block, so [joints](#joints-between-parts), drawing views, STEP and the parts list of `ASSEMBLY` work with it.
Its size is changed later in **Properties**, for one part or for all the equal ones.

## Joints between parts

Parts of an assembly are blocks with solids and their block references (a STEP file opens that way; with your own
parts, `BLOCK` and `INSERT`). [`JOINT`](../reference/insert.md#joint) joins two of them. A hinge, step by step:

1. `JOINT` › `Revolute`. Click the bottom face of the lid (the part that moves), then the top face of the base. The lid
   sits on the base without turning: its current angle is kept.
2. `ASSEMBLY` › **Joints** › `Revolute1`: type another angle (Enter) or drag the slider. The lid turns about the normal
   through the picked points. Ctrl+Z (or `U`) undoes the change in one step.
3. To keep the base still when the assembly is solved, pick it in the tree and choose **Ground** (or `JOINT` ›
   `Ground`).
4. A `redundant` joint adds nothing to the others; a `conflict` cannot be met together with them: delete it or change
   its value. After moving a part with `MOVE`, `JOINT` › `Update` places it again.

## Animations and video

[`ANIMATE`](../reference/insert.md#animate) plays an assembly through its motion and exports it as a video. With the
hinge above:

1. `ANIMATE` › **New**: `Animation1`, 4 s at 24 frames per second. Change **Duration (s)** to `2`.
2. **Add track** › `Revolute1 angle`: the track goes from the current angle to +90°. Edit its **keys** (seconds and
   degrees, for example `0:0, 1:120, 2:90`) or the easing if needed.
3. Optional: **Add track** › `Camera orbit` (one turn around Z) or `Exploded view`.
4. **Play**: the lid opens; the slider shows any instant. **Stop** puts the lid and the camera back; **Keep frame**
   leaves the lid open (Ctrl+Z closes it).
5. **Video** `GIF`, **Size** `1280×720` › **Export video**: the frames are drawn one by one and
   `drawing1-Animation1.gif` downloads. `WebM` gives a smaller file when the browser can record it.

## Looking at the model

- **Views:** the **unfolded view cube** (top-right corner) or `VIEW` with `TOP`, `BOTTOM`, `FRONT`, `BACK`, `LEFT`,
  `RIGHT`, `SWISO`, `SEISO`, `NEISO`, `NWISO`. The cube is laid out flat like the views of a drawing: click a
  **face** for that view, an **edge** for the 45° view between its two faces (TOP·FRONT…) or a **corner** for the
  isometric. A **yellow dot** shows where the camera is and moves as you orbit. The **ISO-E / ISO-A** button
  switches the layout between first-angle projection (the default: the top view goes below the front view) and
  third-angle projection (top view above), and is remembered. `VIEW` also saves and restores **named views**. `PLAN` looks at
  the XY plane of the UCS.
- **Projection:** `PERSPECTIVE` and `ORTHOGRAPHIC`.
- **Visual styles** (`VSCURRENT`): `2Dwireframe`, `3Dwireframe`, `Hidden`,
  `Shaded`, `shadedEdges`.
- **Viewports:** `VPORTS` splits the screen into several viewports, each with its own view. Click a viewport
  (or <kbd>Ctrl</kbd>+<kbd>R</kbd>) to make it current.
- **Undo** also undoes view changes, so you can go back to the previous view with `UNDO` or `ZOOM Previous`.

## 2D from 3D

- `FLATSHOT` creates a flat 2D drawing of the solids as seen in the current view (visible and hidden lines).
- `SOLPROF` creates profile lines of the solids inside a layout viewport, on layers for visible and hidden
  lines.

**See also:** [Draw commands › modeling](../reference/draw.md#extrude) · [Modify commands › solid editing](../reference/modify.md#union)
