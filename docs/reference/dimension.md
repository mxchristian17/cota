# Dimension commands

Commands of the **Dimension** menu: linear, aligned, angular, radial, arc length and ordinate dimensions,
chains and baselines, automatic dimensioning, leaders, center marks, threads, geometric tolerances and datum
symbols, and the tools that edit dimensions.

Dimensions are drawn in the plane you are looking at, with the current dimension style (`DIMSTYLE`). They are
**associative**: when a dimension is attached to geometry and the geometry changes, the dimension updates. After
each dimension Cota prints the value it measured, for example `Dimension text = 100`.

**Options common to most dimensions** (at the prompt that places the dimension line):

| Option | What it does |
| --- | --- |
| `Mtext` / `Text` | `Enter dimension text <100>:` replaces the measured value. Type `<>` inside your text to keep the measurement, for example `<> H7` or `4× <>`. |
| `Angle` | `Specify angle of dimension text:` rotates the text. |

## DIM

Smart dimension: one command for most dimensions. Pick an object and Cota proposes the right kind from where
the cursor is; or give points as in DIMLINEAR. It keeps creating dimensions until <kbd>Enter</kbd>.

**Aliases** none · **Menu** Dimension

**Steps**

1. `Select objects or specify first extension line origin or [Angular/Baseline/Continue/Ordinate/aLign/LAyer/Undo]:`
   - Click a line or polyline segment: moving the cursor beside it gives an aligned dimension, beyond its ends a
     horizontal or vertical one.
   - Click an arc for a radius, a circle for a diameter.
   - Click a point to start a linear dimension between two points.
2. Place the dimension line. The prompt comes back for the next dimension.

**Options**

| Option | What it does |
| --- | --- |
| `Angular` | An angular dimension, as in [DIMANGULAR](#dimangular). |
| `Baseline` / `Continue` | Dimensions that start from the first extension line of the last dimension, or continue from its second one, as in [DIMBASELINE](#dimbaseline) and [DIMCONTINUE](#dimcontinue). |
| `Ordinate` | `Specify feature location:` an ordinate dimension, as in [DIMORDINATE](#dimordinate). |
| `aLign` | `Select dimensions to align:` moves the dimension lines of other dimensions onto the line of a base dimension. |
| `LAyer` | `Enter layer name or select an object for DIMLAYER`: the layer that new dimensions go on (`DIMLAYER`; `.` = current layer). |
| `Undo` | Removes the last dimension created in this command. |

**Example**: dimension the bottom edge of a plate and the diameter of its hole.

```text
RECTANGLE 0,0 @100,60
CIRCLE 50,30 10
DIM 50,0 50,-12 50,40 70,50 ""
```

## QDIM

Quick dimension: dimensions a whole selection at once, as a chain, staggered, baseline, ordinate, radius or
diameter set.

**Aliases** none · **Menu** Dimension

**Steps**

1. `Select geometry to dimension:` the objects (for example all the holes and edges of a view). <kbd>Enter</kbd>.
2. `Specify dimension line position, or [Continuous/Staggered/Baseline/Ordinate/Radius/Diameter] <Continuous>:`
   click where the dimension line goes, or change the type first. Cota remembers the last type.

**Types**

| Type | Result |
| --- | --- |
| `Continuous` | A chain of dimensions between consecutive points. |
| `Staggered` | Dimensions nested symmetrically, the outer ones farther from the geometry. |
| `Baseline` | Every dimension from the first point, spaced by `DIMDLI`. |
| `Ordinate` | Ordinate dimensions from the UCS origin. |
| `Radius` / `Diameter` | A radius or diameter dimension for each arc or circle. |

**Example**

```text
LINE 0,0 30,0 30,20 70,20 70,0 100,0 ""
QDIM ALL "" 50,-15
```

## AUTODIM

Dimensions a part automatically: overall sizes, the positions of steps, the positions of holes, diameters and
radii, laid out so that they do not overlap. On a layout it dimensions the drawing views generated from the 3D
model; only the orthographic ones (front, top, sides…): isometric and other axonometric views are skipped, because
their lengths are not true size, and Cota reports how many it skipped.

**Aliases** `ADIM` · **Menu** Dimension

**Steps**

1. In the model: `Select objects to dimension:` the 2D geometry of the part, seen in plan.
   On a layout: `Select drawing views to dimension or [All] <All>:` pick a line of a view, a point on it or a window
   or crossing around the views; <kbd>Enter</kbd> or `All` takes every view. A pick that finds nothing asks again.
2. `Type [Baseline/Chain] <Baseline>:` baseline dimensions from one edge, or chains.
3. `Features [All/Overall] <All>:` every feature, or only the overall sizes.

Cota prints how many dimensions it created.

**Example**

```text
RECTANGLE 0,0 @100,60
CIRCLE 25,30 5
CIRCLE 75,30 5
AUTODIM ALL "" B A
```

**Notes**

- It works on lines, circles and arcs in plan view. Check the result and adjust it with the editing commands
  below; delete the dimensions you do not want.
- On a layout the dimensions stay in the free space around each view, up to the next view, the title block or the
  printable area: if the rows do not fit below (or to the left) they go above (or to the right); if they still do
  not fit, Cota uses a chain and, as a last resort, only the overall size, and says how many positions it left out.
  In a chain, texts that would overlap are staggered.
- The outlines of cylinders seen from the side take their exact radius (a Ø42 measures 42, not 41.99).

## DIMLINEAR

A horizontal, vertical or rotated dimension between two points.

**Aliases** `DLI`, `DIMLIN` · **Menu** Dimension › Linear

**Steps**

1. `Specify first extension line origin or <select object>:` the first point, or <kbd>Enter</kbd> and then
   `Select object to dimension:` to take the two ends of a line, an arc or a polyline segment (on a circle, the
   two quadrants in the direction you drag).
2. `Specify second extension line origin:`
3. `Specify dimension line location or [Mtext/Text/Angle/Horizontal/Vertical/Rotated]:` dragging up or down gives
   a horizontal dimension, left or right a vertical one.

**Options**

| Option | What it does |
| --- | --- |
| `Horizontal` / `Vertical` | Forces the direction, wherever you place the line. |
| `Rotated` | `Specify angle of dimension line <0>:` measures along that angle. |
| `Mtext`, `Text`, `Angle` | See the common options at the top of this page. |

**Example**

```text
DIMLINEAR 0,0 100,0 50,-10
```

## DIMALIGNED

A dimension parallel to the line between its two points: the true length of a sloping edge.

**Aliases** `DAL`, `DIMALI` · **Menu** Dimension › Linear

**Steps**

1. `Specify first extension line origin or <select object>:`
2. `Specify second extension line origin:`
3. `Specify dimension line location or [Mtext/Text/Angle]:`

**Example**

```text
DIMALIGNED 0,0 30,40 10,30
```

## DIMARC

The length of an arc, measured along it, with the arc symbol.

**Aliases** `DAR` · **Menu** Dimension › Linear

**Steps**

1. `Select arc or polyline arc segment:`
2. `Specify dimension line location or [Mtext/Text/Angle/Partial]:`

**Options**

| Option | What it does |
| --- | --- |
| `Partial` | `Specify first point for arc length dimension:` and `Specify second point for arc length dimension:` measure only part of the arc. |

**Example**

```text
ARC C 0,0 20,0 A 90
DIMARC 14.142,14.142 25,25
```

## DIMORDINATE

The X or Y distance of a point from the origin of the UCS, written at the end of a leader: the usual way to
dimension hole positions for machining.

**Aliases** `DOR` · **Menu** Dimension › Linear

**Steps**

1. `Specify feature location:` the point to dimension.
2. `Specify leader endpoint or [Xdatum/Ydatum/Mtext/Text/Angle]:` a leader that goes mostly up or down gives the
   X value; mostly sideways gives the Y value.

**Options**

| Option | What it does |
| --- | --- |
| `Xdatum` / `Ydatum` | Forces the X or the Y value. |

**Example**: the X position of a hole, with the UCS origin at the corner of the part.

```text
DIMORDINATE 25,30 25,75
```

**Notes**

- Move the origin with `UCS` (`UCS 0,0` then a corner of the part) before dimensioning.

## DIMRADIUS

The radius of an arc or circle.

**Aliases** `DRA`, `DIMRAD` · **Menu** Dimension › Radial and angular

**Steps**

1. `Select arc or circle:`
2. Cota prints the value (`Dimension text = R15`), then `Specify dimension line location or [Mtext/Text/Angle]:`.

**Example**

```text
CIRCLE 0,0 15
DIMRADIUS 15,0 25,10
```

## DIMJOGGED

A radius dimension for large arcs whose center is far away or off the sheet: the dimension line starts from a
point you choose and has a jog.

**Aliases** `DJO`, `JOG` · **Menu** Dimension › Radial and angular

**Steps**

1. `Select arc or circle:`
2. `Specify center location override:` where the dimension line starts, in place of the real center.
3. `Specify dimension line location or [Mtext/Text/Angle]:` the jog is placed between the override point and the
   arc.

**Example**

```text
CIRCLE 0,0 100
DIMJOGGED 100,0 50,50 80,30
```

## DIMDIAMETER

The diameter of a circle or arc, with the Ø symbol.

**Aliases** `DDI`, `DIMDIA` · **Menu** Dimension › Radial and angular

**Steps**

1. `Select arc or circle:`
2. Cota prints the value (`Dimension text = ⌀20`), then `Specify dimension line location or [Mtext/Text/Angle]:`.

**Example**

```text
CIRCLE 0,0 10
DIMDIAMETER 10,0 20,15
```

## DIMANGULAR

The angle between two lines, the angle of an arc, an angle on a circle, or the angle at a vertex between two
points.

**Aliases** `DAN` · **Menu** Dimension › Radial and angular

**Steps**

1. `Select arc, circle, line, or <specify vertex>:`
   - A line: `Select second line:` the angle between them.
   - An arc: its included angle.
   - A circle: the point you clicked and `Specify second angle endpoint:`.
   - <kbd>Enter</kbd>: `Specify angle vertex:`, `Specify first angle endpoint:` and `Specify second angle endpoint:`.
2. `Specify dimension arc line location or [Mtext/Text/Angle]:` the side you drag to chooses which of the angles
   is dimensioned.

**Example**

```text
LINE 0,0 50,0 ""
LINE 0,0 40,30 ""
DIMANGULAR 25,0 20,15 30,10
```

## DIMBASELINE

Dimensions that all start from the same base line, stacked at the spacing `DIMDLI`.

**Aliases** `DBA`, `DIMBASE` · **Menu** Dimension › Baseline and continue

**Steps**

1. The base is the last linear, aligned, angular or ordinate dimension created. If there is none, or you choose
   `Select`, `Select base dimension:` click it near the extension line to use as the base.
2. `Specify a second extension line origin or [Select/Undo] <Select>:` each point adds a dimension from the base.
   (For ordinate dimensions: `Specify feature location or [Select/Undo] <Select>:`.)
3. <kbd>Enter</kbd> ends. Before the first new dimension, <kbd>Enter</kbd> means `Select`.

**Example**

```text
DIMLINEAR 0,0 30,0 15,-10
DIMBASELINE 60,0 100,0 ""
```

## DIMCONTINUE

A chain of dimensions, each starting where the previous one ended.

**Aliases** `DCO`, `DIMCONT` · **Menu** Dimension › Baseline and continue

**Steps**: as in [DIMBASELINE](#dimbaseline), with `Select continued dimension:` to choose another start.

**Example**

```text
DIMLINEAR 0,0 30,0 15,-10
DIMCONTINUE 60,0 100,0 ""
```

## DIMSPACE

Spaces parallel linear or angular dimensions evenly from a base dimension, or lines them up.

**Aliases** none · **Menu** Dimension › Baseline and continue

**Steps**

1. `Select base dimension:`
2. `Select dimensions to space:`
3. `Enter value or [Auto] <Auto>:` the distance between dimension lines; `Auto` uses twice the text height; `0`
   lines them all up with the base.

## DIMBREAK

Breaks the dimension and extension lines where other objects cross them, for a cleaner drawing.

**Aliases** none · **Menu** Dimension › Baseline and continue

**Steps**

1. `Select dimension to add/remove break or [Multiple]:`
2. `Select object to break dimension or [Auto/Manual/Remove] <Auto>:` click the object that crosses it, or:
   `Auto` breaks it wherever objects cross it; `Manual` asks `Specify first break point:` and
   `Specify second break point:` (linear and aligned dimensions); `Remove` takes its breaks away.
   With `Multiple`: `Select dimensions:`, then `Enter an option [Break/Remove] <Break>:`.

## MLEADER

A multileader: an arrow, a leader line and a landing with text, a block or nothing. Use it for notes, part
numbers and callouts.

**Aliases** `MLD` · **Menu** Dimension › Leaders and marks

**Steps**

1. `Specify leader arrowhead location or [leader Landing first/Content first/Options] <Options>:` where the arrow
   points.
2. `Specify leader landing location:` where the text goes.
3. Type the text (fields are allowed). An empty line ends it.

**Options**

| Option | What it does |
| --- | --- |
| `leader Landing first` | Asks for the landing first, then the arrowhead. |
| `Content first` | Asks for the text first. |
| `Options` | `Enter an option [Content type/Maxpoints/eXit options]`: `Content type` chooses `[Block/Mtext/None]` (a block asks `Enter block name`; after the landing it asks the block's attribute values, as INSERT does, and the block rests on the end of the landing, centered on it: a balloon with a `MC` number attribute); `Maxpoints` sets the points of the leader line, so `Specify next leader point or <landing>:` lets you bend it. |

The look (arrow, landing, text style) comes from the multileader style (`MLEADERSTYLE`).

## QLEADER

A quick leader: points, then text. It creates a multileader.

**Aliases** `LE` · **Menu** Dimension › Leaders and marks

**Steps**

1. `Specify first leader point, or [Settings]:` the arrow. `Settings` asks `Enter annotation type
   [Mtext/Tolerance/None]`, remembered for the session.
2. `Specify next point:` the bends; <kbd>Enter</kbd> to stop.
3. With `Mtext`, the text lines; an empty line ends. With `Tolerance`, the frame as in [-TOLERANCE](#-tolerance): it
   sits at the end of the leader, or to the left of the last point when the leader ends leftward.

## LEADER

A leader line with an annotation: arrow, segments and text.

**Aliases** `LEAD` · **Menu** Dimension › Leaders and marks

**Steps**

1. `Specify leader start point:` the arrow.
2. `Specify next point:` repeats; <kbd>Enter</kbd> ends the line.
3. `Enter first line of annotation text or <options>:` and the following lines; an empty line ends. <kbd>Enter</kbd>
   at the first line asks `Enter an annotation option [Tolerance/None] <None>:`. `Tolerance` puts a
   [geometric tolerance frame](#tolerance) at the end of the leader.

**Notes**

- For new drawings prefer [MLEADER](#mleader), which has styles, alignment and leaders that can be added later.

## MLEADEREDIT

Adds leaders to a multileader or removes them, so one note can point at several places.

**Aliases** `MLE` · **Menu** Dimension › Leaders and marks

**Steps**

1. `Select a multileader:`
2. `Specify leader arrowhead location or [Remove leaders] <Add leader>:` each point adds a leader. With
   `Remove leaders`, `Specify leaders to remove:`.

## MLEADERALIGN

Lines up several multileaders along a direction, at the current spacing.

**Aliases** `MLA` · **Menu** Dimension › Leaders and marks

**Steps**

1. `Select multileaders:` the ones to align.
2. `Select multileader to align to:` the reference.
3. `Specify direction:` the line along which they are lined up.

## DIMCENTER

A center mark (a small cross) on an arc or circle; with a negative `DIMCEN`, also center lines that extend past it.

**Aliases** `DCE`, `CENTERMARK`, `CM` · **Menu** Dimension › Leaders and marks

**Steps**

1. `Select arc or circle:`

**Example**

```text
CIRCLE 0,0 10
DIMCENTER 10,0 ""
```

**Notes**

- The size of the mark is `DIMCEN` in the dimension style: positive draws a cross of that size, negative draws the
  cross and center lines, 0 draws nothing.

## CENTERLINE

An associative center line midway between two lines, for the axis of a shaft or a symmetric part in a side view.

**Aliases** none · **Menu** Dimension › Leaders and marks

**Steps**

1. `Select first line:`
2. `Select second line:`

**Example**

```text
LINE 0,0 100,0 ""
LINE 0,20 100,20 ""
CENTERLINE 50,0 50,20
```

## THREAD

Draws a cosmetic thread following ISO metric and IRAM standards: on a circle in 2D, the three-quarter arc of the
thread; on a cylindrical face of a solid, a thread texture that also shows in the drawing views. The nearest
standard size is proposed.

**Aliases** `COSMETICTHREAD` · **Menu** Dimension › Leaders and marks

**Steps**

1. `Select circle, thread or cylindrical face:`
2. For a circle: `Specify point on side to thread (inside = shaft, outside = hole) or [Inside/Outside]:` a shaft
   gets the root circle inside, a tapped hole the major diameter outside.
3. `Select thread [M10 / M10x1.25 / …]:` the closest standard sizes are listed.
4. `Add dimension? [Yes/No] <Yes>:` a leader with the designation (for example `M10`), then
   `Specify leader landing location:`.

**Notes**

- Selecting an existing thread without a dimension offers to add it.
- The face can be clicked or typed as a point on it (`x,y,z`). Its diameter comes from the solid's cylinder, not from
  the mesh, and the command line shows numbers with a decimal point (the comma separates coordinates there); the
  designation and the dimension text use the comma of the IRAM dimension styles.
- Add a tolerance by editing the text of the dimension in **Properties**, for example `M20-6g`.

## DIMINSPECT

Turns dimensions into inspection dimensions: a frame around the value, with an optional label and inspection rate.

**Aliases** none · **Menu** Dimension › Leaders and marks

**Steps**

1. `Enter option [Add/Remove] <Add>:`
2. Select the dimensions.
3. For Add: `Enter shape [Round/Angular/None]`, `Enter label (Enter = none)` and `Enter inspection rate (Enter = none)`.

## DIMJOGLINE

Adds a jog (a zigzag) to the dimension line of a linear or aligned dimension, to show that the value is not drawn
to scale.

**Aliases** `DJL` · **Menu** Dimension › Leaders and marks

**Steps**

1. `Select dimension to add jog or [Remove]:`
2. `Specify jog location (or press ENTER):` <kbd>Enter</kbd> puts it in the middle.

## TOLERANCE

Places a geometric tolerance: a feature control frame (ISO 1101) with its symbol, tolerance values, material
conditions and datums.

**Aliases** `TOL` · **Menu** Dimension › Geometric tolerances

**Steps**

1. In the **Geometric Tolerance** dialog, fill one or two rows:
   - **Sym**: click to choose one of the 14 characteristics (position, concentricity, symmetry, parallelism,
     perpendicularity, angularity, cylindricity, flatness, circularity, straightness, profile of a surface, profile of
     a line, circular runout, total runout).
   - **Tolerance 1** and **Tolerance 2**: the ⌀ button for a circular zone, the value, and the material condition
     (Ⓜ, Ⓛ or Ⓢ).
   - **Datum 1**, **Datum 2** and **Datum 3**: the letter and its material condition.
2. Below: **Height** and **Projected tolerance zone** (Ⓟ, in a box under the frame), and **Datum identifier**. The
   preview follows what you type.
3. **OK**, then `Enter tolerance location:` the middle of the left side of the first row.

**Notes**

- Double-click a frame to open the dialog again and edit it.
- Frames use the current dimension style: each row is 2 × `DIMTXT` high (ISO 7083). They move, copy, rotate, scale
  and mirror like dimensions; a mirrored frame stays readable.
- The Properties palette shows the content as **Frame** and the raw text.
- In scripts and for AI agents, `TOLERANCE` asks on the command line as [-TOLERANCE](#-tolerance) does.
- A frame at the end of a leader: [LEADER](#leader) or [QLEADER](#qleader) with the `Tolerance` annotation.

## -TOLERANCE

The same as `TOLERANCE`, from the command line.

**Aliases** none · **Command line only**

**Steps**

1. `Enter first row (…):` the cells separated by `|`:
   - the symbol: `POS`, `CONC`, `SYM`, `PAR`, `PERP`, `ANG`, `CYL`, `FLAT`, `CIRC`, `STR`, `PSURF`, `PLINE`, `RUN`,
     `TRUN`, or its character;
   - the tolerances: `D0.1(M)` is ⌀0.1 Ⓜ; `Ø0.1`, `%%c0.1` and `0.1L` work too;
   - the datums: `A`, `B(M)`, `A-B`.

   For example `POS|D0.1(M)|A|B`.
2. `Enter second row <none>:`
3. `Enter projected tolerance zone height <none>:` `10`, or `10P` for the height with Ⓟ.
4. `Enter datum identifier <none>:`
5. `Enter tolerance location:`

The raw DXF text of a frame (`{\Fgdt;j}%%v…`) is accepted too and kept as typed.

## DATUM

Places a datum feature symbol (ISO 5459): a box with the letter joined to a triangle on the feature.

**Aliases** `DATUMSYMBOL` · **Menu** Dimension › Geometric tolerances

**Steps**

1. `Enter datum letter <B>:` the next free letter is proposed.
2. `Specify point on the datum feature or [Triangle]:` `Triangle` chooses `Filled` or `Open` (remembered for the
   session).
3. `Specify datum frame location:` where the box goes.

**Notes**

- The triangle is `DIMASZ` high and the letter uses the current dimension style.
- `DIMSYMBOL` and the **Symbol** submenu leave frames and datum symbols alone.

## SURFTEXTURE

Places a surface texture symbol (ISO 21920-1): the process, the roughness requirements, the manufacturing method, the
lay and the machining allowance.

**Aliases** `ROUGHNESS` · **Menu** Dimension › Surface, weld and edge symbols

**Steps**

1. In the **Surface Texture** dialog, choose the process: **Any process allowed**, **Material removal required** or
   **Material removal not allowed**.
2. Type up to four requirement lines (`Ra 3,2`, `U Rz 12,5`), and optionally the manufacturing method, the lay
   (`=`, `⊥`, `X`, `M`, `C`, `R`, `P`), the machining allowance and **All around the outline**. The preview follows
   what you type.
3. **OK**, then `Specify symbol location or [Leader]:` the vertex of the symbol, and `Specify rotation angle <0>:` to
   set it on a sloped face. With `Leader`: `Specify arrow point:` and `Specify symbol location:`.

**Notes**

- Double-click a symbol to open the dialog again and edit it.
- Symbols use the current dimension style: the text height is `DIMTXT`, and a leader ends in the `DIMLDRBLK` arrow
  of size `DIMASZ`. They move, copy, rotate, scale and mirror like dimensions, with grips at the arrow tip and at the
  symbol.
- The Properties palette shows the content as **Symbol** and the raw text. `DIMSYMBOL` leaves symbols alone.
- In scripts and for AI agents, `SURFTEXTURE` asks on the command line as [-SURFTEXTURE](#-surftexture) does.
- In DXF and DWG files a symbol is a block reference with its lines, arcs, fills and texts, so other programs show it
  and can move it. Cota stores the content with it and opens it again as an editable symbol, even after another
  program moved or rotated it.

## -SURFTEXTURE

The same as `SURFTEXTURE`, from the command line.

**Aliases** none · **Command line only**

**Steps**

1. `Enter material removal [Any/Required/Prohibited] <Required>:` You can also type the whole symbol here, as the
   Properties palette shows it, for example `MRR|Ra 3,2|U Rz 12,5|METHOD=Ground|LAY=M|ALLOW=0,5|AROUND`, and go
   straight to the location.
2. `Enter surface texture requirement (e.g. Ra 3,2) <none>:` then `Enter next requirement <done>:` until you press
   Enter on an empty line.
3. `Enter manufacturing method <none>:`, `Enter lay symbol (=, PERP, X, M, C, R, P) <none>:`,
   `Enter machining allowance <none>:` and `All around the outline? [Yes/No] <No>:`
4. The location, as in `SURFTEXTURE`.

## WELDSYMBOL

Places a welding symbol (ISO 2553, system A): the arrow line, the reference line with its dashed identification
line, the weld symbols with their sizes and lengths, and the tail.

**Aliases** `WELD` · **Menu** Dimension › Surface, weld and edge symbols

**Steps**

1. In the **Welding Symbol** dialog, fill **Arrow side** and **Other side**: the weld symbol (fillet, square butt,
   single-V, single-bevel, single-U, single-J, broad-root V and bevel, plug or slot, spot, seam, backing run,
   surfacing, edge weld), the size (`a5`), the length (`100`, or `3×50 (100)` for intermittent welds), the surface
   shape (flush, convex, concave) and **Toes blended smoothly**.
2. Optionally: identification line above, weld all around, field weld, backing strip (`M` or `MR`) and the tail with
   the welding process (ISO 4063, for example `111`).
3. **OK**, then `Specify arrow point:` and `Specify reference line start:`. The reference line stays horizontal and
   runs away from the arrow; the dashed line is left out when both sides are the same.

**Notes**

- Double-click, style, editing, the Properties palette, scripts and DXF/DWG work as in [SURFTEXTURE](#surftexture).

## -WELDSYMBOL

The same as `WELDSYMBOL`, from the command line.

**Aliases** none · **Command line only**

**Steps**

1. `Enter arrow side weld (size SYMBOL length, e.g. a5 FILLET 100) <none>:` The symbol is one of `FILLET`, `SQUARE`,
   `V`, `BEVEL`, `U`, `J`, `Y`, `HY`, `PLUG`, `SPOT`, `SEAM`, `BACKRUN`, `SURFACING` or `EDGE`; add `FLUSH`, `CONVEX`
   or `CONCAVE` for the surface shape and `TOES` for toes blended smoothly. You can also type the whole symbol, for example
   `ARROW=a5 FILLET 100|OTHER=a5 FILLET|TAIL=111|FIELD`.
2. `Enter other side weld <none>:`
3. `Enter tail (welding process, e.g. 111) <none>:`
4. `Enter supplementary symbols (FIELD, AROUND, M, MR, DASHABOVE) <none>:`
5. `Specify arrow point:` and `Specify reference line start:`

## EDGESYMBOL

Places an edge symbol (ISO 13715): the size of a burr or an undercut with its direction, or the general note for the
title block.

**Aliases** `EDGESYM` · **Menu** Dimension › Surface, weld and edge symbols

**Steps**

1. In the **Edge Symbol** dialog, type the size with its sign: `+0,3` allows a burr, `-0,3` asks for an undercut,
   `±0,05` allows either; two values are the limits. Choose where the size goes (A1, A2 horizontal, A3 vertical).
2. For the note in the title block, check **General note for the title block** and add the exceptions (`(+0,3)`).
3. **OK**, then `Specify point on the edge or [General]:` and `Specify symbol location:`. The general note asks only
   for its location.

**Notes**

- Double-click, style, editing, the Properties palette, scripts and DXF/DWG work as in [SURFTEXTURE](#surftexture).

## -EDGESYMBOL

The same as `EDGESYMBOL`, from the command line.

**Aliases** none · **Command line only**

**Steps**

1. `Enter edge size (e.g. +0,3, -0,3, ±0,05; two values = limits):` You can also type the whole symbol, for example
   `-0,3|A2` or `-0,3|GENERAL|(+0,3)`.
2. `Enter size position [A1/A2/A3] <A1>:`
3. `Specify point on the edge or [General]:` then `Specify symbol location:`. With `General`:
   `Enter exceptions (e.g. +0,3 -0,1) <none>:` then `Specify note location:`.

## DIMEDIT

Edits the text and extension lines of dimensions.

**Aliases** `DED`, `DIMED` · **Menu** Dimension › Edit

**Steps**

1. `Enter type of dimension editing [Home/New/Rotate/Oblique] <Home>:`
2. Select the dimensions.

**Options**

| Option | What it does |
| --- | --- |
| `Home` | Puts moved text back in its default place. |
| `New` | `Enter new dimension text (<> = measurement, Enter = measurement only):` |
| `Rotate` | `Specify angle for dimension text:` |
| `Oblique` | `Enter obliquing angle (press ENTER for none):` slants the extension lines, as in isometric drawings. |

## DIMTEDIT

Moves or rotates the text of a dimension.

**Aliases** `DIMTED` · **Menu** Dimension › Edit

**Steps**

1. `Select dimension:`
2. `Specify new location for dimension text or [Left/Right/Center/Home/Angle]:` drag the text, or align it to
   one end, the center, back home, or rotate it (`Specify angle for dimension text:`).

## DIMOVERRIDE

Changes dimension variables on selected dimensions only, without changing their style; or clears those overrides.

**Aliases** `DOV`, `DIMOVER` · **Menu** Dimension › Edit

**Steps**

1. `Enter dimension variable name to override or [Clear overrides]:` for example `DIMTXT`, then its new value.
   Repeat for more variables; <kbd>Enter</kbd> continues.
2. Select the dimensions.

**Example**: larger text on one dimension.

```text
DIMLINEAR 0,0 100,0 50,-10
DIMOVERRIDE DIMTXT 5 "" L ""
```

## DIMSYMBOL

Adds a standard dimensioning symbol (the set of ISO 129-1 and IRAM 4513) or an ISO 286 tolerance class to the text of
selected dimensions.

**Aliases** `DIMSYM` · **Menu** Dimension › Edit

**Steps**

1. `Select dimensions:` leaders are skipped.
2. `Enter symbol [Diameter/Spherical/sQuare/Reference/Count/CHamfer/DEpth/CBore/CSink/Fit/None] <Diameter>:`
3. Count, Depth and Fit ask for their value.

**Options**

| Option | What it does |
| --- | --- |
| `Diameter` | Puts ⌀ before the value. Diameter and radius dimensions already have their own ⌀ or R. |
| `Spherical` | Puts S before R or ⌀ (`SR10`, `S⌀20`); on a linear dimension it adds `S⌀`. |
| `sQuare` | Puts □ before the value (a square section). |
| `Reference` | Puts the text in parentheses: an auxiliary (reference) dimension. |
| `Count` | `Enter number of features <2>:` puts `4×` at the start, for repeated features. |
| `CHamfer` | Adds `× 45°` after the value. |
| `DEpth` | `Enter depth:` adds `↧` and the depth after the value. |
| `CBore` / `CSink` | Puts the counterbore ⌴ or countersink ⌵ symbol before the value. |
| `Fit` | `Enter ISO 286 tolerance class (H7, g6, H7/g6):` adds the class after the value; an invalid class is rejected. |
| `None` | Removes the manual text: the dimension shows only its measurement again. |

**Example**: a note for four holes with an H7 fit.

```text
DIMLINEAR 0,0 40,0 20,10
DIMSYMBOL L "" Count 4
DIMSYMBOL L "" Diameter
DIMSYMBOL L "" Fit H7
```

The dimension reads `4× ⌀40 H7`.

**Notes**

- The symbols go into the manual dimension text around `<>` (the measurement), so the dimension stays associative
  and the text travels to DXF and DWG as it is. You can also type them in the text, or use `\U+XXXX` codes
  (`\U+2334` is ⌴).
- The count always stays first and the other prefixes go after it (`4× ⌴⌀20 ↧5`), whatever order you add them in.
  A new depth or fit class replaces the previous one.
- The ISO 286 class is text only: Cota does not compute the deviations from it. To show them, set the tolerance in
  the dimension style or with `DIMOVERRIDE` (`DIMTOL`, `DIMTP`, `DIMTM`).
- Right-click a dimension › **Symbol** applies the symbols that need no value; **More (count, depth, ISO 286
  class)…** runs DIMSYMBOL.

## DIMREASSOCIATE

Attaches the points of dimensions to geometry, so they follow it when it changes.

**Aliases** `DRE` · **Menu** Dimension › Edit

**Steps**

1. `Select dimensions to reassociate:`
2. For each definition point: `Specify point 1 of 2 on an object <next>:` snap to the object point;
   <kbd>Enter</kbd> leaves that point as it is.

## DIMDISASSOCIATE

Detaches dimensions from the geometry: they stop following it.

**Aliases** `DDA` · **Menu** Dimension › Edit

**Steps**

1. `Select dimensions to disassociate:` Cota prints how many were detached.

## DIMREGEN

Updates every associative dimension to the current position of its geometry.

**Aliases** none · **Menu** Dimension › Edit

**Notes**

- Cota normally updates dimensions on its own; use DIMREGEN after opening a drawing edited elsewhere.
