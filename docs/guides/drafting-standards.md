# Dimensioning to IRAM and ISO

How to dimension mechanical drawings to the Argentine IRAM standards and to ISO: which dimension style to use, how
to add the standard symbols and fit classes, how tolerances look, and what Cota does not do yet.

## Which style to use

Every new drawing includes these dimension styles; `IRAM 4513` is current.

| Style | Use it for |
| --- | --- |
| `IRAM 4513` | Mechanical parts to IRAM: slender closed filled arrows, 2.5 mm text above the dimension line and aligned with it, decimal comma. |
| `IRAM 4511` | Building drawings: oblique ticks instead of arrows. |
| `ISO-25` | ISO drawings with 2.5 mm text, the same as the usual ISO template, for drawings exchanged with other CAD programs. |
| `ISO-35` | ISO drawings with 3.5 mm text and arrows (the next text height of ISO 3098), for larger sheets. |

Sizes are millimeters on the printed sheet; annotative dimensions keep their paper size at any annotation scale
(`CANNOSCALE`). A drawing made with an older version may lack `ISO-35`: open `DIMSTYLE` and click **Load standard
styles**, or type `-DIMSTYLE LOad`. Styles the drawing already has are not changed.

## Symbols

The symbols of ISO 129-1 and IRAM 4513 go in front of or after the value. Select the dimensions and run `DIMSYMBOL`,
or right-click a dimension › **Symbol**.

| Symbol | Meaning | Example |
| --- | --- | --- |
| ⌀ | Diameter | `⌀40` |
| R | Radius (radius dimensions add it on their own) | `R10` |
| SR, S⌀ | Spherical radius or diameter | `SR10`, `S⌀20` |
| □ | Square section | `□16` |
| ( ) | Auxiliary (reference) dimension | `(40)` |
| 4× | Number of equal features | `4× ⌀8` |
| × 45° | 45° chamfer | `2 × 45°` |
| ⌴ | Counterbore | `⌴⌀11` |
| ⌵ | Countersink | `⌵⌀12` |
| ↧ | Depth | `⌀6 ↧10` |

The symbols are part of the dimension text around `<>`, the measurement, so the value still updates when the
geometry changes, and the text is saved as it is to DXF and DWG. You can also type them in the dimension text, in
**Properties** or with `DIMEDIT New`, using `\U+XXXX` codes if your keyboard lacks them (`\U+2300` ⌀, `\U+25A1` □,
`\U+2334` ⌴, `\U+2335` ⌵, `\U+21A7` ↧).

## Tolerances and fits

- **ISO 286 fit classes:** `DIMSYMBOL Fit` adds a class after the value: a hole in capitals (`H7`), a shaft in
  lowercase (`g6`) or a fit (`H7/g6`). Cota checks that the class is valid but does not compute its deviations.
- **Deviations:** set `DIMTOL` with `DIMTP` (upper) and `DIMTM` (lower), in the style or with `DIMOVERRIDE` on a few
  dimensions. In `IRAM 4513`, `IRAM 4511` and `ISO-35` both deviations show the same number of decimals, set by
  `DIMTDEC`: `40 +0,10/-0,05`. A zero deviation shows as `0`, without a sign.
- **Limits:** `DIMLIM` shows the upper and lower sizes stacked, the upper one on top.
- **Basic dimensions:** a negative `DIMGAP` draws the value in a box.

## Geometric tolerances and datums

- [TOLERANCE](../reference/dimension.md#tolerance) places a feature control frame (ISO 1101 / IRAM 4515) with the 14
  characteristics, ⌀, material conditions (Ⓜ, Ⓛ, Ⓢ), up to three datums, a projected tolerance zone (Ⓟ) and a
  datum identifier. Each row is 2 × `DIMTXT` high (ISO 7083).
- [DATUM](../reference/dimension.md#datum) places a datum feature symbol (ISO 5459) with a filled or open triangle.
- [LEADER](../reference/dimension.md#leader) and [QLEADER](../reference/dimension.md#qleader) can end in a frame.
- Frames are saved to DXF and DWG as native `TOLERANCE` entities, so another CAD program opens them as frames.

## Not covered yet

- Surface texture, welding and edge symbols.
- Computing the deviations of an ISO 286 class: type them with `DIMTP` and `DIMTM`.
- Out-of-scale dimensions (underlined value).
- The slender IRAM arrowhead is saved to DXF and DWG as a closed filled arrow.

**See also:** [Dimensions](annotation.md#dimensions) · [DIMSYMBOL](../reference/dimension.md#dimsymbol) ·
[DIMSTYLE](../reference/format.md#dimstyle) · [Dimension variables](../reference/variables.md#dimension-variables)
