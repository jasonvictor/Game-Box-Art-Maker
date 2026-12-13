# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Gift-givers and gamers at home who buy digital video games (Nintendo Switch 2, Xbox, Steam PC) and want to wrap and gift them in physical replacement cases with retail-quality cover inserts.

## Product Purpose

Game Box Maker turns a digital game purchase into a shelf-authentic, full-wrap physical case insert (Back + Spine + Front) delivered exclusively as a 100%-scale, 300 DPI printable PDF. Success means a user can search a game, choose front and back artwork, customize or generate retail back-of-box copy and gift redemption details, export a true-scale PDF with crop marks and a 50 mm verification bar, print it at home without scaling errors, and slide it cleanly into a replacement case.

## Positioning

Unlike generic image editors or raw cover-art downloaders that output uncalibrated JPG/PNG files prone to printer scaling errors, Game Box Maker enforces exact physical millimeter dimensions (`206 × 159 mm` for Nintendo Switch 2; `272 × 183 mm` for Xbox and Steam PC DVD cases), embeds `/ViewerPreferences << /PrintScaling /None >>` in binary PDF 1.6 output, includes exterior trim/fold marks and a physical 50 mm scale check ruler, and combines SteamGridDB artwork lookup and AI back-cover copywriting in a zero-dependency local web studio.

## Operating Context

- Primary workflow: local web studio served via `npm start` (`node server.mjs`, `http://127.0.0.1:4173`) in a desktop browser, using built-in local proxy endpoints for SteamGridDB API v2 artwork search and Gemini/OpenAI back-cover copy generation.
- Secondary workflow: repeatable Node.js CLI (`bin/game-box-pdf.mjs`) and portable JSON project files (`Save JSON` / `Load JSON`) sharing the same physical specifications and PDF engine.
- Physical output workflow: printing at 100% / Actual Size on US Letter, A4, US Legal, Tabloid, or Exact 1:1 Trim sheets using home or office printers, verifying the 50 mm calibration bar with a ruler, trimming along exterior crop marks, scoring spine fold ticks, and inserting into replacement cases.

## Capabilities and Constraints

- **Hard output constraint:** Always produce a 100%-scale printable `.pdf` (`300 DPI`, `/PrintScaling /None`); never export `.jpg` or `.png` as the final print deliverable.
- **Zero runtime dependencies:** Must run directly on plain Node.js 18+ with no `npm install` or build step required.
- **Exact physical dimensions:**
  - Nintendo Switch 2: `206 × 159 mm` (`8.13 × 6.25 in`), `10.5 mm` spine, `2438 × 1875 px` at 300 DPI.
  - Xbox (One / Series X): `272 × 183 mm` (`10.71 × 7.20 in`), `13.5 mm` spine, `3212 × 2161 px` at 300 DPI.
  - Steam (PC): `272 × 183 mm` (`10.71 × 7.20 in`), `13.5 mm` spine, `3212 × 2161 px` at 300 DPI.
- **Core studio capabilities:** Live 300 DPI full-wrap preview with panel camera views (Full Wrap, Front, Spine, Back), non-printing fold/safe-zone preview guides, SteamGridDB search & artwork assignment (front grids, back heroes, transparent logos, Steam screenshots), AI Box Copywriter (Gemini 3.5 Flash Lite / OpenAI) with tone selection and one-click undo, per-element visibility toggles across all back-cover sections, Digital Gift Code Pass or UPC-A barcode mode, and JSON preset save/load.
- **Open-source license:** Apache License 2.0 (`LICENSE`, `NOTICE`). API keys stay local in `.env` or browser `localStorage` and are never committed.

## Brand Commitments

- Name: **Game Box Maker**.
- Non-commercial personal-gifting utility (`NOT FOR RESALE`); not affiliated with or endorsed by Nintendo, Microsoft/Xbox, Valve/Steam, ESRB, or SteamGridDB.

## Evidence on Hand

- Live studio application: `index.html`, `styles.css`, `src/app.js`, `server.mjs`.
- Shared layout, rendering, and PDF 1.6 modules: `src/specs.js`, `src/canvas-renderer.js`, `src/pdf-writer.js`, `src/cli-pdf-composer.js`.
- Verified sample 100%-scale PDFs: `output/switch2-astral-riders.pdf`, `output/xbox-aegis-vanguard.pdf`, `output/steam-neon-sovereign.pdf`.
- Studio screenshot: `assets/screen-shot.png`.
- Automated verification suite: `test/verify-all.mjs` (`npm test`).

## Product Principles

1. **Print accuracy is non-negotiable:** Every millimeter, spine width, trim mark, and `/PrintScaling /None` flag must hold true from preview to paper.
2. **Zero-friction local setup:** Anyone with Node.js 18+ can run the studio immediately without installing packages or configuring build tools.
3. **Fast path from game title to wrapped gift:** Finding a game on SteamGridDB, picking front/back art, generating back copy, and downloading a print-ready PDF should take minutes.
4. **Full user control over clutter:** Every back-cover overlay can be individually toggled on or off so clean full-bleed artwork or detailed retail layouts both work effortlessly.
