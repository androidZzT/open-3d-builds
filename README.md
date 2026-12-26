<div align="center">
  <img src="docs/hero.png" width="720" alt="open-3d-builds studio preview" style="border-radius:16px">
  <h1>open-3d-builds</h1>
  <strong>A local 3D Builds Studio — chat with your local agy or codex account to generate 3D models, simulate CoreXY printing, and test assemblies</strong>
  <p><em>Works as a single static HTML file for STL drag &amp; drop, or pair with the zero-dependency local bridge to build models directly via Antigravity (agy) and Codex (codex).</em></p>

  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square" alt="License: MIT"></a>
    <a href="https://androidzzt.github.io/open-3d-builds/"><img src="https://img.shields.io/badge/Demo-GitHub%20Pages-3fb950?style=flat-square" alt="Live Demo"></a>
    <img src="https://img.shields.io/badge/Dependencies-Zero-58a6ff?style=flat-square" alt="Zero Dependencies">
    <img src="https://img.shields.io/badge/Runtime-WebGL%20%2F%20Three.js-e6b85c?style=flat-square" alt="WebGL / Three.js">
  </p>

  <p>
    <a href="#why">Why</a> &bull;
    <a href="#ai-3d-builder">AI Builder</a> &bull;
    <a href="#what-it-does">Views</a> &bull;
    <a href="#quick-start">Quick Start</a> &bull;
    <a href="#parametric-cad-example">Parametric CAD</a> &bull;
    <a href="README_CN.md">中文</a>
  </p>
</div>

---

## Why

You finish a parametric 3D part in Python or OpenSCAD and export a folder of `.stl` files. Before paying a print farm or burning four hours of filament, you want to answer three practical questions:

- Do the meshes sit cleanly on a build plate, and how will the overhangs grow layer by layer?
- Do the parts actually drop together without glue or hardware?
- If it is a moving mechanism, does it bind anywhere across a full 360-degree turn?

Most browser 3D viewers stop at spinning a static grey mesh, and hosted 3D build tools lock the preview behind proprietary accounts or servers. `open-3d-builds` packs the whole workflow into a single static `index.html` you can open on GitHub Pages or host locally. Drop any binary or ASCII `.stl` file onto the window to slice-preview it on a simulated CoreXY gantry, or inspect the built-in 5-part Geneva Drive desk toy from print bed to live kinematics.

---

## AI 3D Builder (agy + codex)

<div align="center">
  <img src="docs/ai-builder.png" width="100%" alt="AI 3D Builder chatting with local agy and codex accounts">
</div>

Run `npm run studio` locally to connect your already-authenticated **`agy`** (Antigravity CLI) and **`codex`** (OpenAI Codex CLI) accounts directly to the Studio drawer:

- **Model-only CAD chat**: describe what you want to print in plain English or Chinese. The bridge invokes your local `agy` or `codex` CLI in non-interactive text mode (no arbitrary shell execution), compiles the generated pure-Python `cad_kit.py` script in an isolated build folder, verifies closed-shell watertightness (`open_edges = 0`), and auto-repairs syntax errors once if needed.
- **Instant CoreXY print & assembly**: every generated multi-part model lands directly onto the heated build plate for layer-by-layer printing (`Build it · Step 1`), animates into its assembled pose (`Build it · Step 2`), and opens for exploded / X-Ray inspection (`Try it`) with one-click per-part `.stl` downloads.
- **Multi-turn iteration & provider switching**: refine an existing model in follow-up turns ("thicken the base by 3 mm, add a rear cable slot") — even switching between `agy` and `codex` mid-session while keeping the active CAD script in context.

---

## What it does

<table>
  <tr>
    <td align="center"><strong>Build it — CoreXY Layer Print</strong></td>
    <td align="center"><strong>Build it — Snap-Fit Assembly</strong></td>
  </tr>
  <tr>
    <td><img src="docs/build-print.png" width="100%" alt="CoreXY layer-by-layer 3D print simulation"></td>
    <td><img src="docs/build-assemble.png" width="100%" alt="Animated snap-fit assembly on workbench"></td>
  </tr>
  <tr>
    <td align="center"><strong>Try it — Live Geneva Kinematics</strong></td>
    <td align="center"><strong>Try it — Exploded &amp; X-Ray Lock</strong></td>
  </tr>
  <tr>
    <td><img src="docs/try-drive.png" width="100%" alt="Live 4-slot Geneva drive kinematics"></td>
    <td><img src="docs/try-xray.png" width="100%" alt="Translucent X-ray lock arc inspection"></td>
  </tr>
</table>

- **Drag & drop any `.stl`** (binary or ASCII, single or multi-part): parses in-browser via Three.js `STLLoader`, auto-centers the mesh on the CoreXY heated bed, computes bounding dimensions and triangle count, and lets you scrub the layer-by-layer print progress bar.
- **Built-in 3-mode showcase (`Editor` / `Build it` / `Try it`)**: ships with a ready-to-print 4-slot Geneva Drive assembly embedded directly inside `index.html`, with an instant `EN / 中文` UI switch.
- **Interactive mechanism check**: step +90 degrees, reverse direction, toggle synthesized Web Audio mechanical clicks, explode the 5 parts coaxially, or switch to translucent X-Ray to inspect the 270-degree crescent locking arc.

---

## Quick start

### Option 1: Open the live demo

Visit **[androidzzt.github.io/open-3d-builds](https://androidzzt.github.io/open-3d-builds/)** and drag any `.stl` file straight onto the page. Your files stay in local browser memory and are never uploaded.

### Option 2: Run locally with AI Builder (`agy` + `codex`)

```bash
git clone https://github.com/androidZzT/open-3d-builds.git
cd open-3d-builds
npm run studio
```

Then open `http://127.0.0.1:8799/`.

> `npm run studio` starts [server/bridge.mjs](server/bridge.mjs) on `127.0.0.1:8799` with zero npm dependencies. It auto-detects local `agy` and `codex` logins via documented CLI commands (`agy models`, `codex login status`). If neither CLI is installed, the static STL viewer and Geneva Drive showcase still run normally.

---

## Parametric CAD example

The bundled showcase is not a hand-sculpted mesh. It is generated from scratch by [examples/geneva-drive/build_geneva_cad.py](examples/geneva-drive/build_geneva_cad.py) using only the Python 3 standard library — no `numpy`, no `trimesh`, no `cadquery`.

```bash
# Regenerate all 5 watertight STLs + 2-plate Bambu 3MF files and run manifold/clearance checks
npm run cad

# Re-embed the updated STLs into the standalone root index.html
npm run build
```

Real output from `npm run cad`:

```text
=== WATERTIGHT MANIFOLD CHECK ===
  [PASS] 00_tolerance_gauge.stl           |  86.0x 22.0x 4.5mm |   768 tris | open=0 nm=0 | ~ 3.5g
  [PASS] 01_base_chassis_BLACK.stl        | 126.0x 82.0x23.0mm |  1188 tris | open=0 nm=0 | ~45.8g
  [PASS] 02_shaft_cap_BLACK_x1.stl        |  15.2x 15.2x 7.2mm |   500 tris | open=0 nm=0 | ~ 0.3g
  [PASS] 03_drive_crank_wheel_GOLD.stl    |  72.0x 72.0x12.4mm |  1964 tris | open=0 nm=0 | ~14.0g
  [PASS] 04_geneva_cross_wheel_GOLD.stl   |  63.6x 63.6x 6.0mm |  1328 tris | open=0 nm=0 | ~ 6.3g

Total assembled kit (5 printed pieces): 5,480 tris | ~66.6g PLA (no supports)

=== 360-DEGREE KINEMATIC CLEARANCE CHECK ===
  {'angles_checked': 360, 'collisions': 0, 'min_pin_clearance_mm': 0.345, 'min_lock_clearance_mm': 0.436}
```

Ready-to-slice two-plate 3MF files (`plate1_matte_black.3mf` + `plate2_silk_gold.3mf`) are included under [examples/geneva-drive/3mf](examples/geneva-drive/3mf) so dual-color prints need zero AMS filament purges.

---

## How it works

1. **Real clipping-plane print growth**: instead of faking a scale-up animation, the `Build it` stage moves a Three.js `Plane` across the true Z height of every part while driving the CoreXY gantry and nozzle along the active cross-section.
2. **Embedded static bundle**: [scripts/build_studio.mjs](scripts/build_studio.mjs) reads the generated `.stl` files, base64-encodes them into the single root [index.html](index.html) (`~378 KB`), and wires up Three.js via ES module import maps. No bundler, no `node_modules`, no backend.
3. **Pure-Python watertight extrusion**: [examples/geneva-drive/build_geneva_cad.py](examples/geneva-drive/build_geneva_cad.py) uses ear-clipping polygon triangulation, quantized vertex welding, and directed half-edge counting (`open=0`, `non-manifold=0`) plus a 360-degree analytical clearance sweep before exporting STL and 3MF archives.

---

## What this is not

- **Not a G-code slicer.** The CoreXY animation visualizes layer growth and nozzle travel for review and presentation; use Bambu Studio, PrusaSlicer, or OrcaSlicer to generate printer G-code.
- **Not a general physics engine.** Custom dropped `.stl` files support full mesh inspection and CoreXY layer print simulation. Automatic assembly choreography and kinematic coupling are written specifically for the parametric Geneva Drive example (fork [scripts/build_studio.mjs](scripts/build_studio.mjs) to add your own assembly script).

---

## Project layout

```text
open-3d-builds/
├── index.html                           # Compiled standalone Studio (GitHub Pages entry)
├── package.json                         # studio / cad / build scripts (zero npm deps)
├── server/
│   ├── bridge.mjs                       # Localhost Studio server + agy / codex AI CAD bridge
│   └── cad_kit.py                       # Zero-dependency pure-Python watertight CAD helper
├── scripts/
│   └── build_studio.mjs                 # Generates index.html with embedded demo STLs
├── examples/
│   └── geneva-drive/
│       ├── build_geneva_cad.py          # Pure-Python parametric CAD + manifold & clearance checks
│       ├── stl/                         # 5 watertight STLs (incl. tolerance gauge)
│       └── 3mf/                         # Split-plate 3MFs + assembled preview
├── docs/                                # README hero, AI Builder & viewport captures
├── README.md
├── README_CN.md
└── LICENSE
```

---

## License

[MIT](LICENSE)
