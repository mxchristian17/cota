# Layouts, drawing views and plotting

Drawing sheets, viewports, views generated from the 3D model, title blocks and PDF output.

A **layout** is a drawing sheet. Click the **Layout1** tab (or **+** to add one; `LAYOUT` manages them).

- **Page setup:** `PAGESETUP` — paper size, orientation, margins, plot style (color or monochrome).
- **Viewports:** `MVIEW` opens windows onto the model at a scale; `MSPACE` / `PSPACE` (or double-click
  inside / outside a viewport) switch between working in the model and on the sheet. `VPMAX` / `VPMIN`,
  `VPCLIP` and `VPLAYER` (per-viewport layer visibility) complete the set.
- **Title block:** each new layout comes with a frame and a title block whose fields (file name, sheet
  `n OF m`, date, scale, drawing properties) fill themselves: TITLE takes the drawing's Title, DRAWN its Author and
  COMPANY the custom property `Company` of [DWGPROPS](../reference/file.md#dwgprops); replace any of them with
  `ATTEDIT` (a point inside its cell selects the title block). SCALE is the viewport's scale, or that of the base
  drawing view on a sheet made with VIEWBASE. A long text is narrowed to fit its cell. Save and reuse sheets as `.cotat` templates.
- **Drawing views from the 3D model:** `VIEWBASE` places a base view and its projected views (orthographic
  and isometric), with hidden lines and optional shading; choose first- or third-angle projection with
  `VIEWSTD`. `VIEWPROJ` adds more projected views, `VIEWEDIT` changes a view (scale, hidden lines) and
  `VIEWUPDATE` regenerates views after the model changes.
  Views are projected from the exact result of each solid: if the kernel is still computing it (a drawing just
  opened or a solid just made), the command waits for it, with a progress message if it takes a while.
- **Plot:** `PLOT` opens the plot dialog (also <kbd>Ctrl</kbd>+<kbd>P</kbd>) with a **preview** of the sheet, and **prints** it or saves a **vector PDF** with
  lineweights, linetypes, hatches and shading. For the model choose paper size, orientation, plot area (Extents,
  Display or a Window you pick), scale (fit to paper or 1:n), centering, plot style (color, monochrome, grayscale)
  and lineweights; a layout plots at 1:1 with its page setup. `-PLOT` plots right away with the last settings, and
  `PUBLISH` exports several layouts to one multi-page PDF.
  Viewports plotted with hidden lines (a hidden visual style or shade plot) use the same exact geometry as drawing
  views, so Cota waits for the exact result of the solids before it writes the PDF.

**See also:** [Insert commands › drawing views](../reference/insert.md#viewbase) · [View commands › layout viewports](../reference/view.md#mview) · [PLOT](../reference/file.md#plot)
