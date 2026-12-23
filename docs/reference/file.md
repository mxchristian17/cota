# File commands

Commands of the **File** menu: new drawings, opening and saving, importing and exporting, plotting and drawing
settings.

Cota saves drawings as `.cota` files. Where they go depends on how you work:

- **In the browser** (the default): `SAVE` downloads a `.cota` file; `OPEN` picks one from your device.
- **In a folder of your disk**: after `OPENFOLDER`, `OPEN` lists the drawings of that folder and `SAVE` writes there
  directly, with a `.bak` copy of the previous version and automatic `.sv$` recovery saves. This needs a browser
  that can open folders (Chrome, Edge, Brave, Opera).
- **In your account**: with the optional server, `LOGIN` and the drawings are stored on the server.

See [files](../guides/files.md) for the formats Cota reads and writes.

## NEW

Starts a new empty drawing. If the current one has unsaved changes, Cota asks first.

**Aliases** none · **Menu** File

**Steps**

1. With unsaved changes: `Save changes to drawing1? [Yes/No] <Yes>:`

**Notes**

- New drawings start from the default template (see [TEMPLATE](#template)).

## OPEN

Opens a drawing: `.cota`, DWG, DXF, STEP, IGES, STL or OBJ. With a working folder or an account, a dialog lists
your drawings and has an **Open from device** button; otherwise the file picker of the system opens directly.

**Aliases** none · **Menu** File

**Steps**

1. Choose the drawing (in the list or in the file picker).
2. If the current drawing has unsaved changes: `Save changes to drawing1? [Yes/No] <Yes>:`. **Yes** saves it first
   (as `SAVE`), **No** discards the changes, and Esc keeps the current drawing open.

**Notes**

- The same question comes up when you drop a drawing on Cota or choose a `.cota` file in `IMPORT`; closing or
  reloading the browser tab with unsaved changes asks the browser to confirm. In the job-site phone view, which has
  no command line, the browser asks whether to discard the changes.

- You can choose a DXF or DWG together with the pictures it uses: they are loaded with it.
- A STEP opens with its assembly tree and exact solids: a block with its name for each part and subassembly, a block
  reference for each instance. A file with a single part opens the part on its own. A part made of several solids
  keeps the color of each solid, and a part with the same name as its assembly, placed where the assembly is, opens
  as the assembly's own content (that is how `EXPORT STEP` writes a block with solids and block references). See
  [ASSEMBLY](insert.md#assembly) to browse the structure.
- `-OPEN` works from the command line: `Open drawing from [Device/List] <List>:`.
- `.bak` and `.sv$` copies open as an unsaved drawing; `SAVE` writes it as a normal `.cota` file.
- DWG and DXF files are read in the browser; nothing is uploaded. See [DWG and DXF coverage](../dwg-coverage.md).

## OPENRECENT

Opens one of the last drawings you opened or saved, newest first. **File › Open recent** shows the same list as a
submenu, with the folder and when you last worked on each drawing.

**Aliases** none · **Menu** File

**Steps**

1. The numbered list is printed: `Number of the drawing to open or [Clear] <1>:`. Type the number, or **Clear** to
   empty the list.
2. If the current drawing has unsaved changes, the same question as `OPEN` comes up.

**Notes**

- A drawing enters the list when you save it or open it from the working folder or your account. `.bak` and `.sv$`
  copies, and a file opened from the device, enter once you save them.
- A drawing from another folder asks for the browser permission and that folder becomes the working folder.
- A file that is no longer in its folder is reported and removed from the list. A drawing from your account needs
  you to be signed in.
- The list keeps the last 12 drawings, in this browser.

## SAVE

Saves the drawing: to the working folder, to your account, or as a downloaded `.cota` file. It also writes DXF and DWG
copies.

**Aliases** `QSAVE`, `SAVEAS` · **Menu** File

**Steps**

1. `Save drawing as <drawing1>:` the name. With no working folder and no account, **Save Drawing As** opens instead: name
   and file type (drawing, DXF or DWG).
2. A name ending in `.dxf` or `.dwg` writes a copy in that format. If the file is already in the folder, Cota asks before
   replacing it.

**Notes**

- The DXF or DWG is a **copy**: you keep working in the `.cota` file, which is the one that holds everything (solid
  history, assemblies, animations, notes). Renaming a `.cota` file to `.dxf` does not convert it.
- <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> always opens **Save Drawing As**.
- In a working folder, `ISAVEBAK` (on by default) keeps the previous version as `name.bak`, and every `SAVETIME`
  minutes (10 by default) Cota writes a recovery copy `name.sv$` if the drawing changed.

## VERSIONS

Lists the versions kept on each save (see [VERSIONING](#versioning)), newest first, and opens one.

**Aliases** none · **Menu** File

**Steps**

1. The versions are printed with when they were saved: `Version to open <3>:`. Type the number.
2. If the current drawing has unsaved changes, the same question as `OPEN` comes up.

**Notes**

- The version opens as an unsaved drawing with the drawing's own name: `SAVE` makes it the current drawing again and
  keeps it as a new version. Nothing is overwritten.
- In a working folder the versions are files in a hidden folder next to the drawing:
  `.versions/<name>/<name> v003.cota`. `OPEN` does not list them; your file manager shows them.
- In your account the server keeps up to 200 versions per drawing (the oldest goes first). They do not count toward
  the number of drawings and are deleted with the drawing.

## VERSIONING

Keeps a version of the drawing on every save, besides the drawing itself, which is always the latest.

**Aliases** `AUTOVERSION` · **Menu** File

**Steps**

1. `Keep a version on every save? [On/Off] <Off>:`

**Notes**

- The first time you save a new drawing, a bar at the top asks *Keep a version of … on every save?* without blocking
  the command line. **Yes** keeps what you just saved as version 1; **No** keeps none and does not ask again.
- The choice is saved with the drawing. `SAVE` shows the number: `<Saved "part.cota" · version 3>`.
- Autosave does not keep versions.

## OPENFOLDER

Chooses a folder of your disk to open and save drawings as files, like a desktop program.

**Aliases** `FOLDER`, `WORKSPACE` · **Menu** File

**Notes**

- The browser asks for permission to use the folder. Cota remembers it and asks again only to confirm access in a
  new session.

## CLOUD

Goes back to storing drawings in your account, detaching the working folder.

**Aliases** `CLOUDSTORAGE` · **Menu** File

## LOGIN

Signs in to the optional server to save and load drawings in your account.

**Aliases** none · **Menu** File › Drawing

## IMPORT

Adds the geometry of a DXF, DWG or 3D model file (STEP, IGES, STL or OBJ) to the current drawing (OPEN would open it
as a new drawing).

**Aliases** `IMP` · **Menu** File › Import / export

**Steps**

1. Choose the file. A DXF or DWG is added right away.
2. For a 3D model: `Import "NAME.step" as [Objects/Block] <Objects>:`
   - **Objects** (<kbd>Enter</kbd>): each body becomes a mesh on the current layer, at the coordinates it has in the
     file, as OPEN reads it (same units and orientation). A STEP brings exact solids instead, with its assembly tree:
     each part and subassembly is a block with its name, and its instances go on the current layer.
   - **Block**: `Block name <NAME>:` (the file name). The model becomes a block whose base point is the origin of the
     file, with one reference at 0,0,0; place more with [INSERT](insert.md#insert). If a block with that name exists,
     `Redefine it? [Yes/No] <No>:` (Yes updates all its references; No asks another name).

**Example**

```text
IMPORT
B
NEMA17
INSERT NEMA17 100,0,0 1 "" 0
INSERT NEMA17 200,0,0 1 "" 0
```

**Notes**

- Choosing a `.cota` file opens it as a drawing instead.
- STEP and IGES are read with OpenCascade, which loads the first time you open or import one of these files. A STEP
  comes as exact solids (they can be filleted, subtracted, measured and projected like any solid), scaled to the
  drawing units; without the exact kernel (`SOLIDKERNEL`), as meshes.
- An import is one step of `UNDO`.

## EXPORT

Exports the drawing to another format.

**Aliases** `EXP` · **Menu** File › Import / export

**Steps**

1. `Format [OBJ/DXF/DWG/STEP] <OBJ>:` OBJ is a 3D mesh of the solids; DXF and DWG carry the drawing, with 3D solids as
   ACIS solids (see `SOLIDEXPORT`) and meshes as polyface meshes; STEP carries the 3D solids with their exact shapes
   and the assembly tree, in the drawing units. Meshes are left out of a STEP, and the command line says how many.

**Notes**

- DXF and DWG keep the structure of the drawing: blocks go as native blocks with their inserts and attribute values,
  and every layout goes with its paper, margins, title block and viewports, so another CAD program opens editable
  blocks and the same sheets. The whole drawing is exported even from a layout tab or the Block Editor, with the name
  of the drawing. `BLOCKEXPORT 1` (*Explode blocks* in OPTIONS) exports as before: inserts expanded and, from a layout
  tab, only that layout, flattened.
- An [external reference](insert.md#xattach) to a DWG or DXF file is written as an external reference, with its path
  and type and without its content, so the other program reads the part from its own file. One to a `.cota` drawing
  or a STEP part is written as an ordinary block with its content.
- STEP keeps the assembly: each block with 3D solids is a part (or a subassembly when it has block references
  inside), written once and shared by all its block references; each block reference is a component with its
  position and rotation, its name (`BLOCK:n`) and its color; loose solids are parts named «Solid n». The root is an
  assembly named after the drawing. Another CAD program opens the same tree, and Cota reads it back as the same blocks
  and block references. A drawing with loose solids only is written as before, one part per solid.
- STEP only places parts by moving and rotating them: a block reference with a scale other than 1 or a mirror is
  written as plain parts where it is, and the command line says how many. Colors go per solid; colors per face are
  not written.
- The same structure is in [ASSEMBLY](insert.md#assembly), with a parts list.

## PAGESETUP

Page setup of the current layout: paper size, orientation, margins and plot style. Run it on a layout tab.

**Aliases** none · **Menu** File › Print

## PLOT

Prints the drawing, or saves it as a vector PDF, from a dialog with a preview: paper, orientation, area (Extents, Display
or Window), scale and plot style. A layout plots at 1:1 with its page setup.

**Aliases** `PRINT` · **Menu** File › Print

**Notes**

- **Print…** opens the print dialog of your system with the sheet alone, at its real size. Choose the same paper and
  "Actual size" (100%) there: "Fit to page" changes the scale. If your browser ignores the paper size, use **Save PDF** and
  print the file.
- <kbd>Ctrl</kbd>+<kbd>P</kbd> (<kbd>Cmd</kbd>+<kbd>P</kbd>) opens it, and so does *Plot…* in the right-click menu of the
  Model tab and of each layout. Printing from the browser menu prints the current tab with the last PLOT settings.
- Lineweights are plotted; frozen layers and layers set to not plot are left out.
- `-PLOT` plots right away with the last PLOT settings, without the dialog.

## PUBLISH

Plots several layouts to one multi-page PDF.

**Aliases** none · **Menu** File › Print

**Steps**

1. `Enter layouts to publish [All/Current] or names separated by commas <All>:`

**Example**

```text
PUBLISH All
```

## DWGPROPS

Edits the properties of the drawing: title, subject, author, keywords and custom properties. Fields in title
blocks show them (see [FIELD](insert.md#field)).

**Aliases** none · **Menu** File › Drawing

## UNITS

Sets the units of the drawing.

**Aliases** `UN` · **Menu** File › Drawing

**Steps**

1. `Drawing units [Millimeters/Centimeters/Meters/Inches/Feet] <Millimeters>:`

**Notes**

- Objects keep their size in units; dimension scales and linetypes follow the new unit.

## TEMPLATE

Manages drawing templates: the layers, styles, units and settings a new drawing starts with.

**Aliases** none · **Menu** File › Drawing

**Steps**

1. `Enter an option [Save/Open/Default/Clear] <Save>:`

**Options**

| Option | What it does |
| --- | --- |
| `Save` | Saves the settings of the current drawing as a template file. |
| `Open` | Starts a new drawing from a template file. |
| `Default` | Makes the current settings the default for every new drawing. |
| `Clear` | Goes back to the built-in defaults. |

## PURGE

Removes unused named objects: block definitions with no references, dimension styles, layers and linetypes nothing
uses.

**Aliases** `PU`, `-PURGE`, `-PU` · **Menu** File › Drawing

**Steps**

1. `Enter type of unused objects to purge [Blocks/Dimstyles/LAyers/LTypes/All] <All>:`
2. `Enter name(s) to purge <*>:` `*` means all of them; wildcards are allowed.
3. `Verify each name to be purged? [Yes/No] <No>:` Yes asks `Purge layer "NAME"? [Yes/No] <No>:` for each one.

**Example**

```text
PURGE A * N
```

**Notes**

- Layer 0, `DEFPOINTS`, the current layer and the current dimension style are never purged.
