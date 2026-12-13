# Contributing to Game Box Maker

Thank you for your interest in contributing to **Game Box Maker**!

## Design Principles

1. **Zero Runtime Dependencies**: Keep the studio UI, local server, PDF 1.6 writer, and CLI free of external npm dependencies so anyone with Node.js 18+ can run `npm start` immediately.
2. **True 100%-Scale Printable PDFs Only**: Output must always remain a physically accurate, print-ready `.pdf` with `/ViewerPreferences << /PrintScaling /None >>` and exact millimeter `/MediaBox` / `/TrimBox` coordinates.
3. **Web Studio & CLI Parity**: Layout changes, new platforms, or new back-cover options should be reflected in `src/specs.js`, `src/canvas-renderer.js`, and `src/cli-pdf-composer.js` so saved `.json` projects render consistently in both modes.

## Local Development

```bash
# Optional: copy .env.example to .env for SteamGridDB / AI testing
cp .env.example .env

# Start the local studio server (http://127.0.0.1:4173)
npm start

# Run automated verification & PDF dimension tests
npm test
```

## Submitting a Pull Request

1. Fork the repository and create a feature branch (`git checkout -b feat/your-feature`).
2. Make your changes and verify `npm test` passes with zero errors.
3. Never commit `.env` files, personal API keys, or copyrighted third-party game artwork.
4. Open a pull request describing what changed and why.

By submitting a contribution, you agree that your work will be licensed under the [Apache License 2.0](./LICENSE).
