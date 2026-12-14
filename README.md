# Game Box Maker

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/Dependencies-Zero-brightgreen.svg)](#how-to-use)

Create professional, print-ready full-wrap video game box cover inserts (**Back + Spine + Front**) delivered **exclusively as 100%-scale printable PDFs** (`300 DPI`, `/PrintScaling /None`) sized to exact physical replacement case dimensions — ideal for wrapping and gifting digital game purchases in physical cases.

![Game Box Maker Studio — live 300 DPI full-wrap cover editor showing back, spine, and front layout controls](./assets/screen-shot.png)

## How to Use

No `npm install` or external packages are required — only **Node.js 18+**.

1. **Configure API Keys *(one-time, optional)*:**
   Copy `.env.example` to `.env` and add your free keys (or paste them directly in the web UI):
   - **SteamGridDB** (`STEAMGRIDDB_API_KEY`) from [SteamGridDB API Preferences](https://www.steamgriddb.com/profile/preferences/api) for game search & artwork
   - **AI Box Copywriter** (`GEMINI_API_KEY` from [Google AI Studio](https://aistudio.google.com/apikey) or `OPENAI_API_KEY`) to auto-write the back splash headline, summary blurb, 3 feature highlights, and screenshot captions
   ```bash
   cp .env.example .env
   # Edit .env and set STEAMGRIDDB_API_KEY and/or GEMINI_API_KEY
   ```

2. **Start the Web Studio Server:**
   ```bash
   npm start
   ```
   *(Or run `node server.mjs` directly. To use a custom port: `PORT=8080 npm start`.)*

3. **Open the Studio in Your Browser:**
   Visit **http://127.0.0.1:4173**

4. **Build & Export Your Printable Cover (4-Step Guided Flow):**
   - **Step 1 — Platform:** Pick `Nintendo Switch 2`, `Xbox (One / Series X)`, `PlayStation 5`, or `Steam (PC)`. Physical dimensions, spine width, and recommended paper sheet update automatically.
   - **Step 2 — Find Game:** Search **SteamGridDB** directly inside the sidebar to automatically populate title, publisher, legal text, ESRB rating, back blurb, platform specs, and top-ranked cover artwork.
   - **Step 3 — Pick Artwork:** Swap **Front Box Art**, **Back Key Art / Heroes**, **Clear Title Logos**, and **Screenshots** in one click, drag directly on the live preview to reposition front or back art, or drop in your own local images.
   - **Step 4 — Details & Print:** Fine-tune copy, specs, **UPC-A Barcode** (default) or **Digital Gift Code Pass**, and paper sheet settings, then click **Download 100%-Scale PDF** and print at **100% / Actual Size** (verify the printed `50 mm` scale check bar before trimming).

---

## Supported Physical Case Specifications (300 DPI)

| Platform | Insert Size (W × H) | Spine Width | 300 DPI Canvas | Panel Split (Back \| Spine \| Front) |
| --- | --- | --- | --- | --- |
| **Nintendo Switch 2** | `206 × 159 mm` (`8.13 × 6.25 in`) | `10.5 mm` (`124 px`) | `2438 × 1875 px` | `97.75 \| 10.50 \| 97.75 mm` |
| **Xbox (One / Series X)** | `272 × 183 mm` (`10.71 × 7.20 in`) | `13.5 mm` (`160 px`) | `3212 × 2161 px` | `129.25 \| 13.50 \| 129.25 mm` |
| **PlayStation 5** | `272 × 183 mm` (`10.71 × 7.20 in`) | `13.5 mm` (`160 px`) | `3212 × 2161 px` | `129.25 \| 13.50 \| 129.25 mm` |
| **Steam (PC)** | `272 × 183 mm` (`10.71 × 7.20 in`) | `13.5 mm` (`160 px`) | `3212 × 2161 px` | `129.25 \| 13.50 \| 129.25 mm` |

---

## Option 1: Interactive HTML Cover Studio + SteamGridDB

Start the zero-dependency local server (which also runs the built-in **SteamGridDB API v2 & Image Proxy** so artwork imports at full resolution without browser CORS or `<canvas>` tainting):

```bash
npm start
# Opens http://127.0.0.1:4173
```

### SteamGridDB Integration
1. In **Step 2 (Game)**, paste your free SteamGridDB API key from `https://www.steamgriddb.com/profile/preferences/api` (saved locally in `localStorage`, or set `STEAMGRIDDB_API_KEY=...` in `.env`).
2. Search any game title and click a match to automatically default the **Title & Subtitle**, **Publisher**, **Legal Fine Print**, **ESRB Rating**, **Back Copy**, **Platform Specs**, and top-ranked artwork.
3. In **Step 3 (Artwork)**, browse and one-click swap:
   - **Front Box Art** (`Grids — Vertical` e.g. `600×900`) → `Front Key Art`
   - **Back Key Art & Heroes** (`Heroes` `1920×620` / `3840×1240` + wide capsules) → `Back Key Art (Full Backdrop)` (with live drag-to-pan, zoom, and **Back Scrim** sliders)
   - **Clear Title Logos** (`Transparent PNG`) → `Title Logo PNG`
   - **16:9 Screenshots** → Official Steam Store screenshots (`Shot 1–3`) when available.

### Studio Features
- **Live 300 DPI Full-Wrap Canvas** with instant switching between **Full Wrap Spread**, **Front Cover**, **Spine**, and **Back Cover** zoom views, plus a non-printing **Fold & 5 mm Safe-Zone Overlay**.
- **Authentic Platform Trade Dress**:
  - **Switch 2**: Nintendo Red (`#E60012`) top front banner with Joy-Con 2 lockup, solid red spine with vertical title & Nintendo pill, front ESRB badge, back screenshots, TV/Tabletop/Handheld Play Modes grid, and Gift Pass / UPC-A barcode.
  - **Xbox (One / Series X)**: Xbox Green (`#107C10`) + Series X|S angled header, charcoal or green spine, capability pills (`4K Ultra HD`, `HDR10`, `120 FPS`, `Smart Delivery`), player/storage matrix, and ESRB box.
  - **PlayStation 5**: Crisp retail white top header with PlayStation Blue (`#00439C`) bottom trim & `PS5` lockup, white/blue/black spine styles with blue PS5 cap, capability pills (`4K Ultra HD`, `HDR`, `DualSense Haptics`, `3D Audio`), and Players/Network/Storage/DualSense specs grid.
  - **Steam (PC)**: Steam Charcoal/Midnight (`#171A21`) header with Steam piston mark, dark or white spine, feature chips, 2-column PC/Mac Minimum & Recommended System Requirements table, and `"NOT FOR RESALE — DIGITAL STEAM GIFT"` pass.
- **Custom Artwork + Procedural Fallbacks**: Drag and drop Front Key Art and Back Key Art (both with live drag-to-pan, zoom, and contrast/scrim sliders), an optional transparent Title Logo PNG, and up to 3 gameplay screenshots — or prototype immediately with 5 built-in procedural backdrop themes.
- **UPC-A Barcode or Digital Gift Pass**: Defaults to a deterministic 95-module UPC-A retail barcode, or switch to a dedicated Redemption Code + `To / From` digital gift box on the back cover.
- **Save & Load Project JSON**: Save repeatable `.json` project files from the UI that also work directly in the CLI generator.
- **Strict 100%-Scale PDF Export**: Embeds `/ViewerPreferences << /PrintScaling /None >>`, exact PDF `/MediaBox` & `/TrimBox` in physical points (`1 mm = 72 / 25.4 pt`), exterior corner trim marks, spine fold score ticks, and a **50.0 mm / 2.00 in physical calibration ruler**.

---

## Option 2: Repeatable CLI PDF Generator

Generate and verify 100%-scale PDFs directly from JSON presets or command-line flags (zero npm packages required):

```bash
# Generate from a saved JSON config
node bin/game-box-pdf.mjs presets/switch2-astral-riders.json -o output/switch2-astral-riders.pdf

# Generate directly via CLI flags with custom artwork
node bin/game-box-pdf.mjs \
  --platform switch2 \
  --sheet letter \
  --title "METROID PRIME 4" \
  --subtitle "BEYOND" \
  --edition "DIGITAL GIFT EDITION" \
  --esrb T \
  --descriptors "Animated Blood, Fantasy Violence" \
  --publisher "NINTENDO" \
  --gift-to "Alex" \
  --gift-from "Jason" \
  --front-art ./my-art.jpg \
  -o output/metroid-switch2.pdf

# Verify physical MediaBox, TrimBox, and /PrintScaling /None on any generated PDF
node bin/game-box-pdf.mjs --verify output/switch2-astral-riders.pdf

# Run automated verification suite
npm test
```

## Printing & Trimming Tips

1. **Print at 100% / Actual Size**: All generated PDFs set `/PrintScaling /None` so macOS Preview and Adobe Acrobat automatically disable "Fit to Page".
2. **Check the 50 mm Calibration Bar**: Measure the ruler printed in the bottom margin before cutting — it must read **50.0 mm** (`2.00 in` at the red tick = `50.8 mm`).
3. **Sheet Selection**:
   - **Switch 2 (`206 × 159 mm`)**: Fits **US Letter Landscape** and **A4 Landscape** with wide margins.
   - **Xbox, PlayStation 5 & Steam (`272 × 183 mm`)**: Use **A4 Landscape**, **US Legal Landscape**, or **Borderless US Letter** (US Letter is `279.4 mm` wide, leaving `3.7 mm` side margins).
4. **Paper Stock**: `135–170 gsm` semi-gloss or glossy brochure paper gives a genuine retail finish and slides cleanly inside standard replacement cases.

---

## Contributing & Security

- Contributions are welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
- For API key handling and vulnerability reporting, see [SECURITY.md](./SECURITY.md).

## Trademark & Artwork Disclaimer

Game Box Maker is an independent, non-commercial personal-gifting utility and is **not affiliated with, endorsed by, or sponsored by** Nintendo, Microsoft / Xbox, Sony Interactive Entertainment / PlayStation, Valve / Steam, ESRB, or SteamGridDB. All trademarks, logos, and game artwork remain the property of their respective owners and are intended strictly for personal gift-wrapping use (`NOT FOR RESALE`).

## License

Licensed under the **Apache License, Version 2.0** — see [LICENSE](./LICENSE) and [NOTICE](./NOTICE) for details.
