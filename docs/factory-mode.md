# Future Overhaul Notes — Dynamic Windows & ASCII Factory Mode

Design reference for the upcoming interactive overhaul of Eldeston's Portal. Nothing in this document changes current live behavior; it records the target architecture and the opt-in foundations already in place.

## Goals

1. **Dynamic, zero-boilerplate windows** — Create new windows from data configs instead of writing separate SCSS classes or IDs for each card.
2. **Game Mode (replaces Zen Mode)** — An interactive, Factorio-inspired factory simulation running on `#mainCanvas` behind and around the UI windows.
3. **Open-World Mode** — A separate full-canvas mode that expands beyond the portfolio layout into an open factory map.
4. **Windows as factory nodes** — Portfolio windows act as machines with input/output ports pushing and pulling materials across the simulation.

## Core Logistics & ASCII Sprite/Recipe System

- **Logistics entities:**
  - Belts
  - Trains (long-distance routing across the viewport / open-world map)
  - Loaders / inserters
  - Splitters
- **ASCII sprites:** Monospace glyphs rendered directly on `#mainCanvas` (matching `JetBrains Mono`), removing the need for hand-drawn sprite sheets.
- **Composable ASCII recipes:** Basic glyphs combine into higher-order glyphs as both crafting ingredients and visuals — for example:
  - `-` + `|` → `+`

## Grid-Based Pipeline

- The simulation world operates on a **discrete grid** aligned to monospace cell metrics (cell width/height matching the ASCII font grid).
- Window bounding boxes snap to grid cells when registered, letting ports, belts, rails, loaders, and splitters occupy clean integer coordinates `(gx, gy)`.
- Integer grid storage (e.g. flat `Uint8Array` / `Int32Array` chunks) keeps belt lookups, splitter routing, collision checks, and orthogonal pathfinding fast and allocation-free.
- Only dirty/changed cells need re-routing when a window resizes, moves, or opens.

## Performance & SEO Guardrails

- **SEO-safe content:** Keep core portfolio headings, bio copy, project descriptions, and JSON-LD structured data in static HTML (not inside `#mainCanvas` or gated on JS simulation startup).
- **Non-blocking startup:** Defer simulation initialization until after initial paint / idle (`requestIdleCallback` fallback) so it does not hurt FCP, LCP, or INP.
- **Decorative canvas:** Treat `#mainCanvas` as `aria-hidden="true"` so screen readers and crawlers ignore the simulation layer.
- **Fast rendering:** Pre-render ASCII glyphs into an offscreen glyph atlas (avoid repeated `fillText` calls per frame in large open-world grids), cap work per tick with a fixed timestep, pause when `document.hidden` is true, and respect `prefers-reduced-motion`.
- **Lean CSS compositing:** Keep `backdrop-filter: blur(...)` conservative over animated canvas regions to avoid GPU bottlenecks on laptops and mobile devices.

## Separation of Layers

| Layer | Responsibility |
| --- | --- |
| **SCSS** (`_common.scss`, `style.scss`) | Compiled once; defines `.window`, `.windowGrid`, `data-*` state/role variants (`data-node`, `data-state`, `data-span`, `data-variant`), and CSS custom property hooks (`--accent`, `--progress`, `--colSpan`). |
| **Window Registry** (`public/scripts/windows.js`) | Opt-in `PortalWindows.createWindow(config)` factory and `createWindowRegistry()` bridge using `ResizeObserver` to measure window rects only on resize/scroll/mutation. |
| **Simulation Loop** (future) | Fixed-timestep tick loop running independently of `requestAnimationFrame`, pausing when `document.hidden` is true, and respecting `prefers-reduced-motion`. |
| **Renderer** (`#mainCanvas`) | Draws belts, trains, loaders, splitters, ASCII items, and optional lighting/glow. |
