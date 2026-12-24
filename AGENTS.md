# Workspace Rules — Eldeston's Portal

## Styling & Sass Workflow
- Never run CLI `sass` or manually edit `public/styles/style.css` or `public/styles/style.css.map`; an editor Sass extension manages compilation. Edit `public/styles/style.scss` and `public/styles/_common.scss` only, and note when `style.scss` needs saving in the editor to recompile.
- Follow the `style.scss` conventions: 4-space indentation, `/* ---------------- SECTION ---------------- */` banners, selector order (`Semantic -> Primitives -> IDs -> Classes -> Reduced Motion`), rule order (`Layout -> Styling -> Responsive`), and reuse tokens/mixins from `_common.scss` (`@keyframes` stay in `_common.scss`).
- Keep base layout modifiers (e.g. `.youtubeCard`, `.toolsWindow`, `.footerIconsBox`) positioned or scoped so they are not shadowed by `.consoleWindow` (`margin: 0`).
- Keep runtime design tokens (spacing, colors, surfaces/borders, radii, layout widths like `--paddingMedium`, `--colorSurface`, `--radiusCard`, `--layoutMaxWidth`) as CSS custom properties in `:root` inside `public/styles/_common.scss`; reserve SCSS `$variables` for compile-time flags and `@media` breakpoints only.
- Place generalized building blocks in `/* ---------------- PRIMITIVES ---------------- */` ahead of element/section-specific `IDS` and `CLASSES`. For new dynamic windows, layer `.window` / `.windowGrid` (`data-cols="tight|compact|wide"`, `data-span`, `data-variant`, `data-node`, `data-state`, `--accent`, `--progress`) with composable classes (`.surfaceCard`, `.liftOnHover`, `.stack`, `.cluster`) and `public/scripts/windows.js` (`PortalWindows`) instead of adding new per-window SCSS classes or IDs. Keep `[data-span="2"]` scoped to `>= 720px` so narrow viewports never overflow.

## HTML & Content Conventions
- Use 4-space indentation across HTML files, including `<head>` and `<body>` inside `<html>`, with a blank line after `<!DOCTYPE html>` and `<!-- Section -->` comments.
- Preserve user-edited portfolio copy verbatim during layout or styling changes.
- Keep `"Project made for Responsive Web"` in the `<footer>` only.
- Attribute AI-assisted projects honestly and transparently without claiming AI-generated tooling as hand-built from scratch.

## Responsive & Visual Invariants
- **Hero:** Centered text/badges below `720px`, left-aligned at `720px+`, with `min-height: 50vh` on desktop (`>= 720px`).
- **Navbar (`header`):** Keep full-size desktop logo (`.iconMedium`) and `1rem` nav links from `>= 540px` / `>= 720px` upward; only compact padding/sizing for narrow mobile viewports (`< 540px`). Keep `header` padding/gap spacing aligned with bento cards.
- **Footer:** Preserve left/right `.footerTop` and `.footerBottom` split; keep the typed `📞 Contacts_` heading left-aligned directly above `.footerIconsBox`.
- **Overflow Guards:** Always wrap `auto-fit` grid tracks as `minmax(min(<px>, 100%), 1fr)` and set `min-width: 0` on `.consoleWindow` and card tiles so narrow (`320px–360px`) screens never overflow horizontally.

## Backend, Verification & Security
- Keep frontend API calls on ad-blocker-safe internal routes (such as `/api/channel-stats`) backed by `withResilientCache` and MongoDB cache fallback.
- Use `pnpm` (`pnpm-lock.yaml`) as the package manager (not `npm`). Run `pnpm dev` (watches `webapp.js` and `.env` automatically), `pnpm check` (`node --check webapp.js`), and `pnpm dev:vercel` (`pnpm dlx vercel dev`) when testing Vercel locally. When probing `localhost` with `curl.exe` on Windows, pass `--noproxy "*"` to avoid proxy `400`/`403` errors.
- Keep `/admin` unlinked from public portfolio navigation and served with `X-Robots-Tag: noindex, nofollow` and `Cache-Control: no-store`.
- Never read or print `.env` / `.env.local` values, and avoid adding dependencies when Node built-in modules suffice (keep `package.json` limited to runtime imports — no CLI-only `vercel`/`sass` or redundant SDKs like `discord.js`, `octokit`, or `@vercel/speed-insights`).

## Future Factory Overhaul Guardrails
- Follow `docs/factory-mode.md` when implementing Game Mode (replaces Zen Mode), Open-World Mode, and the grid-based ASCII factory simulation (`-` + `|` → `+` style recipes, belts/trains/loaders/splitters).
- Keep core portfolio content, headings, and JSON-LD in static HTML for SEO; mark `#mainCanvas` as `aria-hidden="true"` and defer simulation startup until after paint / idle (`requestIdleCallback`).
