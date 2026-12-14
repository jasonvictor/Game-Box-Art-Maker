#!/usr/bin/env node
/**
 * Game Box Maker — Repeatable CLI 100%-Scale Printable PDF Generator
 *
 * Usage examples:
 *   node bin/game-box-pdf.mjs presets/switch2-astral-riders.json -o output/switch2-astral-riders.pdf
 *   node bin/game-box-pdf.mjs --platform xbox --title "HALO: FRONTIER" --esrb T --sheet a4 -o output/halo-xbox.pdf
 *   node bin/game-box-pdf.mjs --verify output/switch2-astral-riders.pdf
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Specs = require('../src/specs.js');
const Pdf = require('../src/pdf-writer.js');
const { generateCoverPdfBuffer } = require('../src/cli-pdf-composer.js');

function printHelp() {
  console.log(`
Game Box Cover Art — 100%-Scale Printable PDF Generator

USAGE
  node bin/game-box-pdf.mjs [config.json] [options] -o <output.pdf>
  node bin/game-box-pdf.mjs --verify <file.pdf>

PLATFORMS (--platform)
  switch2   Nintendo Switch 2     206 x 159 mm (8.13 x 6.25 in), 10.5 mm spine
  xbox      Xbox (One / Series X) 272 x 183 mm (10.71 x 7.20 in), 13.5 mm spine
  ps5       PlayStation 5         272 x 183 mm (10.71 x 7.20 in), 13.5 mm spine
  steam     Steam (PC)            272 x 183 mm (10.71 x 7.20 in), 13.5 mm spine

SHEET MODES (--sheet)
  trim      Exact 1:1 Insert Trim Size (MediaBox equals physical insert mm)
  letter    US Letter Landscape (11 x 8.5 in) + crop marks & 50 mm scale ruler
  a4        A4 Landscape (297 x 210 mm) + crop marks & 50 mm scale ruler
  legal     US Legal Landscape (14 x 8.5 in) + crop marks & 50 mm scale ruler
  tabloid   Tabloid Landscape (17 x 11 in) + crop marks & 50 mm scale ruler

OPTIONS
  -o, --output <path.pdf>   Output PDF path (MUST end in .pdf; image extensions rejected)
  --platform <id>           switch2 | xbox | ps5 | steam
  --sheet <id>              trim | letter | a4 | legal | tabloid
  --title <text>            Game title (front + spine)
  --subtitle <text>         Optional subtitle
  --edition <text>          Front edition pill (e.g. "DIGITAL GIFT EDITION")
  --callout <text>          Header callout badge (e.g. "FULL GAME DOWNLOAD")
  --publisher <text>        Publisher name
  --esrb <code>             E | E10+ | T | M | RP
  --descriptors <csv>       ESRB descriptors (comma-separated)
  --headline <text>         Back cover headline
  --blurb <text>            Back cover description paragraph
  --feature <text>          Add a back feature bullet (repeatable up to 3)
  --theme <id>              crimson-nebula | emerald-horizon | cyber-citadel | golden-myth | pastel-valley
  --spine-style <id>        Platform spine color variant (red | dark | green | white)
  --front-art <file>        Path to front key art (.jpg or .png)
  --back-art <file>         Path to full-panel back key art (.jpg or .png)
  --title-logo <file>       Path to transparent game logo (.png)
  --screen1 <file>          Back screenshot 1 (.jpg or .png)
  --screen2 <file>          Back screenshot 2 (.jpg or .png)
  --screen3 <file>          Back screenshot 3 (.jpg or .png)
  --gift-mode <mode>        gift (code/to/from box) | barcode (UPC-A retail barcode)
  --gift-code <code>        Digital redemption code to print on back gift pass
  --gift-to <name>          Recipient name
  --gift-from <name>        Sender name
  --verify <file.pdf>       Inspect & verify physical PDF dimensions and PrintScaling flag
  -h, --help                Show this help message
`);
}

function parseArgs(argv) {
  const opts = { features: [] };
  let positionalConfig = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[++i];
    };

    if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg === '--verify') opts.verify = next();
    else if (arg === '-o' || arg === '--output') opts.output = next();
    else if (arg === '--platform') opts.platform = next();
    else if (arg === '--sheet') opts.sheetSize = next();
    else if (arg === '--title') opts.title = next();
    else if (arg === '--subtitle') opts.subtitle = next();
    else if (arg === '--edition') opts.editionBadge = next();
    else if (arg === '--callout') opts.frontCallout = next();
    else if (arg === '--publisher') opts.publisher = next();
    else if (arg === '--esrb') opts.esrb = next();
    else if (arg === '--descriptors') opts.esrbDescriptors = next();
    else if (arg === '--headline') opts.backHeadline = next();
    else if (arg === '--blurb') opts.backBlurb = next();
    else if (arg === '--feature') opts.features.push(next());
    else if (arg === '--theme') opts.artTheme = next();
    else if (arg === '--spine-style') opts.spineStyle = next();
    else if (arg === '--front-art') opts.frontArt = next();
    else if (arg === '--back-art') opts.backArt = next();
    else if (arg === '--title-logo') opts.titleLogo = next();
    else if (arg === '--screen1') opts.screen1 = next();
    else if (arg === '--screen2') opts.screen2 = next();
    else if (arg === '--screen3') opts.screen3 = next();
    else if (arg === '--gift-mode') opts.giftMode = next();
    else if (arg === '--gift-code') opts.giftCode = next();
    else if (arg === '--gift-to') opts.giftTo = next();
    else if (arg === '--gift-from') opts.giftFrom = next();
    else if (!arg.startsWith('-') && !positionalConfig) positionalConfig = arg;
    else throw new Error(`Unknown argument: ${arg}`);
  }

  opts.configPath = positionalConfig;
  return opts;
}

function assertPdfOutputPath(outPath) {
  const ext = path.extname(outPath).toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'].includes(ext)) {
    throw new Error(
      `HARD OUTPUT REQUIREMENT VIOLATION: Refusing image output "${outPath}". Output MUST be a 100%-scale printable .pdf file.`
    );
  }
  if (ext !== '.pdf') {
    throw new Error(`Output path must end with ".pdf" (received "${outPath}").`);
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || (process.argv.length <= 2)) {
    printHelp();
    process.exit(0);
  }

  if (args.verify) {
    const target = path.resolve(process.cwd(), args.verify);
    const bytes = new Uint8Array(fs.readFileSync(target));
    const report = Pdf.verifyPdfBytes(bytes);
    console.log(JSON.stringify(report, null, 2));
    if (!report.validPdf || !report.printScalingNone) {
      process.exit(1);
    }
    return;
  }

  let baseDir = process.cwd();
  let state = {};

  if (args.configPath) {
    const fullCfg = path.resolve(process.cwd(), args.configPath);
    baseDir = path.dirname(fullCfg);
    const parsed = JSON.parse(fs.readFileSync(fullCfg, 'utf8'));
    state = parsed.state ? parsed.state : parsed;
  }

  // Apply CLI overrides
  const directKeys = [
    'platform',
    'sheetSize',
    'title',
    'subtitle',
    'editionBadge',
    'frontCallout',
    'publisher',
    'esrb',
    'esrbDescriptors',
    'backHeadline',
    'backBlurb',
    'artTheme',
    'spineStyle',
    'giftMode',
    'giftCode',
    'giftTo',
    'giftFrom'
  ];
  for (const k of directKeys) {
    if (args[k] !== undefined) state[k] = args[k];
  }
  if (args.features.length > 0) {
    state.features = args.features;
  }

  state.images = { ...(state.images || {}) };
  if (args.frontArt) state.images.frontArt = path.resolve(process.cwd(), args.frontArt);
  if (args.backArt) state.images.backArt = path.resolve(process.cwd(), args.backArt);
  if (args.titleLogo) state.images.titleLogo = path.resolve(process.cwd(), args.titleLogo);
  if (args.screen1) state.images.screen1 = path.resolve(process.cwd(), args.screen1);
  if (args.screen2) state.images.screen2 = path.resolve(process.cwd(), args.screen2);
  if (args.screen3) state.images.screen3 = path.resolve(process.cwd(), args.screen3);

  const platform = Specs.PLATFORMS[state.platform || 'switch2'];
  if (!platform) {
    throw new Error(`Invalid platform "${state.platform}". Expected: switch2, xbox, or steam.`);
  }

  const slug = String(state.title || 'game-cover')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const outPath = path.resolve(
    process.cwd(),
    args.output || `output/${slug}-${platform.id}.pdf`
  );
  assertPdfOutputPath(outPath);

  const sheetId = state.sheetSize || platform.recommendedSheet;
  const fitCheck = Specs.checkSheetFit(platform.id, sheetId);
  if (!fitCheck.fits) {
    throw new Error(fitCheck.message);
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const pdfBytes = generateCoverPdfBuffer(state, { baseDir, sheetSize: sheetId });
  fs.writeFileSync(outPath, pdfBytes);

  const verification = Pdf.verifyPdfBytes(pdfBytes);

  console.log(`✓ Generated 100%-Scale Printable PDF: ${outPath}`);
  console.log(`  Platform     : ${platform.name}`);
  console.log(`  Insert Trim  : ${verification.trimWidthMm} × ${verification.trimHeightMm} mm (target ${platform.widthMm} × ${platform.heightMm} mm, spine ${platform.spineMm} mm)`);
  console.log(`  PDF MediaBox : ${verification.mediaWidthMm} × ${verification.mediaHeightMm} mm (${Specs.SHEETS[sheetId].shortName})`);
  console.log(`  PrintScaling : ${verification.printScalingNone ? '/None (100% Actual Size Locked)' : 'Default'}`);
  if (fitCheck.level === 'tight') {
    console.log(`  ! Note       : ${fitCheck.message}`);
  }
}

try {
  main();
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
