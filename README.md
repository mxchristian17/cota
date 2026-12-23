<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/cota-logo-dark.svg">
  <img alt="Cota" src="docs/images/cota-logo-light.svg" width="300">
</picture>

**Draw it, model it, dimension it.**<br>
**A free, open-source 2D + 3D CAD that runs in your browser.**

Command-line driven drafting, real 3D solids and full drawing production —
no install, no account, no license fee.

English · [Español](README.es.md) · [Português](README.pt-BR.md)

[**Try it now**](https://mxchristian17.github.io/cota/) ·
[**Video tutorial**](#video-tutorial) ·
[**Documentation**](https://mxchristian17.github.io/cota/docs/) ·
[Getting started](docs/getting-started.md) ·
[User guide](docs/user-guide.md) ·
[Command reference](docs/commands.md) ·
[Self-hosting](docs/self-hosting.md) ·
[**Sponsor**](https://github.com/sponsors/mxchristian17)

![License](https://img.shields.io/badge/license-Apache--2.0-blue)
![Version](https://img.shields.io/github/v/release/mxchristian17/cota?label=version&color=green)
[![Sponsor](https://img.shields.io/github/sponsors/mxchristian17?label=sponsor&logo=githubsponsors&color=ea4aaa)](https://github.com/sponsors/mxchristian17)
![Commands](https://img.shields.io/badge/commands-240%2B-orange)

[![A road bike frame in Cota: the 3D model with exact solids opened from a STEP file, and its drawing sheet with side and top views, dimensions, parts table, notes and title block](docs/images/hero.png)](examples/README.md#road-bike-frame-size-56--exact-solids-from-a-step-and-two-drawing-sheets)

</div>

## Why Cota

*Cota* is the Spanish word for a dimension on a technical drawing — the number that turns a sketch into a part
you can build.

- **It works the way CAD users already work.** Type `LINE`, `CIRCLE`, `EXTRUDE`, `TRIM`… and follow the
  prompts. Absolute, relative and polar coordinates, object snaps, ortho, tracking, grips and right-click
  as Enter. If you have used a classic desktop CAD, you already know how to use Cota.
- **2D and 3D in the same drawing.** Draft profiles, extrude or revolve them into solids, combine them with
  booleans, fillet and chamfer their edges, rotate, mirror and array them in any view.
- **From model to drawing sheet.** Layouts with scaled viewports, projected views generated from the
  3D model, hidden lines, shaded views, automatic dimensioning, title blocks with fields, and vector PDF output.
- **Runs anywhere.** It is a static web app: open it in a browser and start drawing, or install it as an app with
  its own window that works offline. Your drawings are plain `.cota` files on your own disk. An optional server
  adds accounts, cloud storage and DWG conversion.
- **Free and open.** Apache-2.0. Use it at work, at school or at home, modify it and ship it.

## Who it is for

- **Engineers, designers and students who use CAD.** If you learned on a command-line CAD, you already know Cota.
  [**Open it in your browser**](https://mxchristian17.github.io/cota/) and try it on a part of your own; if a DWG
  or STEP file does not open right, [send it to us](https://github.com/mxchristian17/cota/issues/new?template=file_compatibility.yml).
- **Developers.** A CAD engine in TypeScript: geometry, an exact B-rep kernel in WebAssembly, DWG in the browser,
  and AI agents that draw by typing commands. A ⭐ helps others find it; to contribute, start with
  [CONTRIBUTING.md](CONTRIBUTING.md) and the [`good first issue`](https://github.com/mxchristian17/cota/labels/good%20first%20issue) label.
- **Companies and sponsors.** Cota is free and independent. [Sponsoring it](https://github.com/sponsors/mxchristian17)
  pays for file compatibility, new features and fixes. To talk about it, reach
  [Christian on LinkedIn](https://www.linkedin.com/in/orengiachristian).

## Video tutorial

[![Video tutorial, Cota from scratch: a design desk modeled in 3D, its parts list and its dimensioned drawings, in 12 minutes](docs/images/tutorial-desk.jpg)](https://www.youtube.com/watch?v=-q8ApUwq-T8)

From an empty screen to a finished design desk in 12 minutes: commands and coordinates, layers, solids, blocks and
copies, the parts list, an assembly drawing, part drawings with automatic dimensions, and the PDF. Narrated in
Spanish by a synthetic voice, with Spanish subtitles. Recorded in Cota 2.80.1.

## Made in Cota

| | |
| --- | --- |
| [![A walnut sideboard with a travertine top and brass details, rendered in a photo studio](docs/images/render-sideboard.jpg)](examples/README.md#sideboard--photorealistic-render) | [![A modern house with a pool and a garden, rendered in sunlight with a cloudy sky](docs/images/render-house.jpg)](examples/README.md#house--photorealistic-render) |
| Sideboard: photorealistic render in studio light | House: photorealistic render with sun, sky and clouds |

| | | |
| --- | --- | --- |
| [![A vented, cross-drilled disc brake with its hub, studs and four-piston caliper](examples/freno-disco.png)](examples/README.md#disc-brake--3d-assembly) | [![Two IPE 100 beams spliced with end plates and four bolts](examples/empalme-ipe100.png)](examples/README.md#bolted-splice-of-two-ipe-100-beams--3d-assembly) | [![A bearing support drawing sheet with projected views, dimensions and a title block](examples/soporte-rodamiento-lamina.png)](examples/README.md#bearing-support--3d-part-and-drawing-sheet) |
| Disc brake: 23 solids built with typed commands | Bolted splice of two IPE 100 beams | Bearing support: 3D part to dimensioned sheet |

Every example comes with its `.cota` file and how it was made: see [examples](examples/).

## Features

| Area | What you get |
| --- | --- |
| **Drafting** | Line, polyline (with arcs and widths), arc, circle, ellipse, spline, polygon, rectangle, text and multiline text, hatch (patterns, solid fill, islands, associative), blocks with attributes |
| **Rendering** | [Photorealistic images](docs/guides/rendering.md) of the model, calculated on your own computer: a material library with every parameter editable and your own libraries, cameras and lights placed on the model, HDRI environments, animation to video, PNG and EXR; the agent can prepare the scene too |
| **Editing** | Move, copy, rotate, scale, mirror, offset, stretch, lengthen, trim, extend, break, join, fillet, chamfer, array (rectangular and polar), align, explode, match properties, grips |
| **Precision** | Snap, ortho, object snaps (endpoint, midpoint, center, geometric center, node, quadrant, intersection, perpendicular, tangent, nearest), object snap tracking, user coordinate systems, measuring |
| **3D modeling** | Box, cylinder, cone, sphere, torus, extrude, revolve, union / subtract / intersect, fillet and chamfer edges, solid history (edit parameters, suppress, roll back), 3D-aware rotate, mirror and array in any view, visual styles (wireframe, hidden, shaded, shaded with edges), unfolded view cube (first or third angle), perspective, multiple viewports, named views |
| **Dimensioning** | Linear, aligned, angular, arc length, radius, diameter, jogged, ordinate, baseline, continue, quick and **automatic** dimensioning, leaders and multileaders, center marks, IRAM and ISO dimension styles, standard symbols (⌀, SR, □, ⌴, ⌵, ↧) and ISO 286 fit classes, annotative scales, associative dimensions |
| **Drawing production** | Layouts and paper space, scaled viewports, base and projected views from the 3D model, profiles and flat shots, shaded views, title blocks with fields and attributes, page setup, plot and multi-page publish to vector PDF with lineweights |
| **Interface** | 23 classic toolbars with icons (dockable on any edge or floating), menus for every command, command line with history and completion, clean screen, full screen; your setup is remembered |
| **Organization** | Layers (color, linetype, lineweight, freeze, lock, plot), linetype library, layer tools, drawing properties |
| **Files** | Native `.cota` (JSON), DWG open and save in the browser (no server), DXF import and export, OBJ import and export, STL, STEP open, import and export as exact solids, IGES open and import, PDF |
| **App** | Installable (PWA): own window without the address bar, desktop shortcut, works offline |
| **Optional server** | Accounts, documents stored in a database, DWG ↔ DXF conversion, natural-language modeling with your own LLM key |

See the full list of **240+ commands** in the [command reference](docs/commands.md).

## What Cota does not do yet

Cota is young, and it is better to know this before you rely on it:

- **No sketch constraints** yet: profiles are edited by redrawing them. The
  [solid history](docs/guides/3d-modeling.md#solid-history) edits parameters, suppresses and rolls back operations,
  but does not reorder them (constraints are on the [roadmap](ROADMAP.md) as an idea).
- **Motion is kinematic only**: [joints](docs/reference/insert.md#joint) and
  [animations](docs/reference/insert.md#animate) move the parts, but there are no collision checks, physics or
  joint limits yet.
- **The AI agent panel is in beta.** Check the geometry it proposes.

If one of these blocks you, say so in [Discussions](https://github.com/mxchristian17/cota/discussions): it helps
decide what comes next.

## Quick start

### Use it online

Open **<https://mxchristian17.github.io/cota/>**. Everything runs in your browser; nothing is uploaded.
Save with `SAVE` (it downloads a `.cota` file) or pick a folder on your disk with `OPENFOLDER`. In Chrome or
Edge, click **Install app** to get it in its own window, with a desktop shortcut and offline use.

### Run it locally

You need [Node.js](https://nodejs.org/) 20 or newer.

```bash
git clone https://github.com/mxchristian17/cota.git
cd cota/services/web
npm install
npm run dev
```

Open <http://localhost:5173>. To run it with the optional server (accounts, cloud storage, DWG), use Docker:

```bash
docker compose -f docker-compose.dev.yml up --build
```

More options in [self-hosting](docs/self-hosting.md).

## Your first drawing in one minute

Type these in the command line at the bottom (press <kbd>Enter</kbd> after each line):

```text
RECTANGLE 0,0 @100,60
EXTRUDE            click the rectangle, Enter, 10
CYLINDER 30,30 10 30
VIEW SWISO
SUBTRACT           click the plate, Enter, click the cylinder, Enter
VSCURRENT SHADEDEDGES
```

You now have a plate with a hole. Continue with the [getting started guide](docs/getting-started.md).

## Documentation

The full documentation is online at **<https://mxchristian17.github.io/cota/docs/>** (type `DOCS` inside Cota),
with search across every guide, command and variable. The same pages are in this repository:

- [Getting started](docs/getting-started.md) — install, first drawing, saving and opening
- [User guide](docs/user-guide.md) — command line, coordinates, selection, precision, layers, 3D,
  dimensions, layouts and plotting, keyboard and mouse
- [Command reference](docs/commands.md) — every command, alias and system variable
- [Examples](examples/) — sample drawings you can open
- [Self-hosting](docs/self-hosting.md) — static hosting, Docker, the optional server and its settings
- [External agents](docs/external-agents.md) — let OpenCode, Claude Code or Codex work on the open drawing
- [Architecture](docs/architecture.md) — how Cota is built, for contributors
- [Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md)

## Built with

TypeScript, React, Vite, [Three.js](https://threejs.org/), three-bvh-csg and Zustand in the browser;
Python, FastAPI, SQLModel and Alembic for the optional server; DWG files are read and written in the browser
with [acad-ts](https://github.com/node-projects/acad-ts) (MIT, a TypeScript port of ACadSharp); the server can use
[GNU LibreDWG](https://www.gnu.org/software/libredwg/) as a fallback when it is installed. See
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Contributing

Bug reports, feature requests and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md) first. If Cota is useful to you, a ⭐ on GitHub helps others find it.

## Support the project

Cota is free and has no paid edition. If you or your company use it, you can
[sponsor its development on GitHub](https://github.com/sponsors/mxchristian17): sponsorship pays for the time that
goes into new features, file compatibility and fixes, and keeps the project independent. Sponsors are thanked in
[SUPPORTERS.md](SUPPORTERS.md). Companies and investors who want to talk about supporting Cota can reach
[Christian on LinkedIn](https://www.linkedin.com/in/orengiachristian).

Other ways to help, just as valuable: a ⭐ on GitHub, a bug report with the steps to reproduce it, a pull request, or
telling someone who draws for a living that Cota exists.

## Privacy

The online demo has no accounts, cookies or third-party scripts. It counts visits anonymously with
[Umami](https://umami.is) (open source): the page, the site you came from, the screen size, the language and how
long the visit lasted. Umami groups a visit with an identifier that changes every day and cannot be linked to a
person, and "Do Not Track" is honored. Your drawings, commands and settings are never sent: they stay in your
browser (or in the folder you choose). Builds you make yourself send no statistics at all. The site is hosted by GitHub Pages, which keeps its own server logs under
the [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).
If you run the optional server, you are responsible for the data it stores; the AI feature sends your prompts
to the provider whose API key you configure.

## No warranty

Cota is provided "as is", without warranty of any kind (sections 7 and 8 of the license). Check dimensions and
drawings before you manufacture or build from them. Geometry proposed by the AI feature can be wrong, and DWG
conversion can lose data (see [DWG and DXF coverage](docs/dwg-coverage.md)).

## License and credits

Cota is created and maintained by **[Christian Orengia](https://github.com/mxchristian17)**.

Licensed under the [Apache License 2.0](LICENSE). Redistributions must retain the attribution notices in the
[NOTICE](NOTICE) file, which credit the original author. The name and logo are covered by the
[trademark policy](TRADEMARKS.md). If you use Cota in academic work, please cite it
([CITATION.cff](CITATION.cff)).

Cota is an independent project. It is not affiliated with, endorsed by or sponsored by any CAD vendor.
DWG and DXF are trademarks of Autodesk, Inc.; they are used here only to name file formats. All other product
names and trademarks belong to their respective owners.
