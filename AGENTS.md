# Workspace Rules — Eldeston's Portal

## Styling & Sass Workflow
- Never run CLI `sass` or manually edit `public/styles/style.css` or `public/styles/style.css.map`; an editor Sass extension manages compilation. Edit `public/styles/style.scss` and `public/styles/_common.scss` only, and note when `style.scss` needs saving in the editor to recompile.
- Follow the `style.scss` conventions: 4-space indentation, `/* ---------------- SECTION ---------------- */` banners, selector order (`Semantic -> IDs -> Classes`), rule order (`Layout -> Styling -> Responsive`), and reuse tokens/mixins from `_common.scss`.
- Keep base layout modifiers (e.g. `.youtubeCard`, `.toolsWindow`, `.footerIconsBox`) positioned or scoped so they are not shadowed by `.consoleWindow` (`margin: 0`).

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
- Verify backend/route edits directly against the running `http://localhost:3000` dev server (`node --watch webapp.js`), and restart the dev process whenever `.env` changes so updated secrets take effect.
- Keep `/admin` unlinked from public portfolio navigation and served with `X-Robots-Tag: noindex, nofollow` and `Cache-Control: no-store`.
- Never read or print `.env` / `.env.local` values, and avoid adding new npm dependencies when Node built-in modules suffice.
