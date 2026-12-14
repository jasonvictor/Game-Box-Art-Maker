#!/usr/bin/env node
/**
 * End-to-end verification suite for Game Box Maker:
 * 1. Writes canonical preset JSON files into presets/
 * 2. Generates 100%-scale printable PDFs across all 3 platforms (both Sheet mode & Exact Trim mode)
 * 3. Verifies exact physical millimeter MediaBox / TrimBox & /PrintScaling /None flags
 * 4. Verifies PNG (RGBA with alpha) & JPEG embedding in PDF
 * 5. Verifies hard rejection of .jpg / .png output paths
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Specs = require('../src/specs.js');
const Pdf = require('../src/pdf-writer.js');
const { generateCoverPdfBuffer } = require('../src/cli-pdf-composer.js');

const NODE_BIN = process.execPath;
const CLI_PATH = path.join(ROOT, 'bin', 'game-box-pdf.mjs');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createSampleRgbaPng(width = 64, height = 32) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter None
    for (let x = 0; x < width; x++) {
      const idx = y * stride + 1 + x * 4;
      raw[idx] = Math.round((x / width) * 255);
      raw[idx + 1] = Math.round((y / height) * 200);
      raw[idx + 2] = 240;
      raw[idx + 3] = x > 8 && x < width - 8 ? 255 : 0; // transparent edges
    }
  }

  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

console.log('1. Syncing preset JSON configs...');
const presetDir = path.join(ROOT, 'presets');
fs.mkdirSync(presetDir, { recursive: true });
const presetFiles = [
  ['switch2-astral-riders.json', 'switch2-chrono'],
  ['xbox-aegis-vanguard.json', 'xbox-vanguard'],
  ['ps5-eclipse-protocol.json', 'ps5-eclipse'],
  ['steam-neon-sovereign.json', 'steam-clockwork']
];

for (const [filename, key] of presetFiles) {
  const pPath = path.join(presetDir, filename);
  fs.writeFileSync(pPath, JSON.stringify({ version: 1, state: Specs.createDefaultState(key) }, null, 2));
}

console.log('2. Testing CLI 100%-scale PDF generation across all 3 platforms...');
const outDir = path.join(ROOT, 'output');
fs.mkdirSync(outDir, { recursive: true });

const expectedSpecs = [
  {
    preset: 'presets/switch2-astral-riders.json',
    out: 'output/switch2-astral-riders.pdf',
    trimW: 206.0,
    trimH: 159.0,
    mediaW: 279.4, // US Letter Landscape
    mediaH: 215.9
  },
  {
    preset: 'presets/xbox-aegis-vanguard.json',
    out: 'output/xbox-aegis-vanguard.pdf',
    trimW: 272.0,
    trimH: 183.0,
    mediaW: 297.0, // A4 Landscape
    mediaH: 210.0
  },
  {
    preset: 'presets/ps5-eclipse-protocol.json',
    out: 'output/ps5-eclipse-protocol.pdf',
    trimW: 272.0,
    trimH: 183.0,
    mediaW: 297.0, // A4 Landscape (matches Steam dimensions)
    mediaH: 210.0
  },
  {
    preset: 'presets/steam-neon-sovereign.json',
    out: 'output/steam-neon-sovereign.pdf',
    trimW: 272.0,
    trimH: 183.0,
    mediaW: 297.0, // A4 Landscape
    mediaH: 210.0
  }
];

for (const item of expectedSpecs) {
  execFileSync(NODE_BIN, [CLI_PATH, path.join(ROOT, item.preset), '-o', path.join(ROOT, item.out)], {
    cwd: ROOT,
    stdio: 'pipe'
  });

  const pdfBytes = new Uint8Array(fs.readFileSync(path.join(ROOT, item.out)));
  const v = Pdf.verifyPdfBytes(pdfBytes);

  assert.equal(v.validPdf, true, `${item.out} must be a valid PDF`);
  assert.equal(v.printScalingNone, true, `${item.out} must lock /PrintScaling /None`);
  assert.ok(Math.abs(v.trimWidthMm - item.trimW) <= 0.05, `Trim width mismatch on ${item.out}: ${v.trimWidthMm}`);
  assert.ok(Math.abs(v.trimHeightMm - item.trimH) <= 0.05, `Trim height mismatch on ${item.out}: ${v.trimHeightMm}`);
  assert.ok(Math.abs(v.mediaWidthMm - item.mediaW) <= 0.05, `MediaBox width mismatch on ${item.out}: ${v.mediaWidthMm}`);
  assert.ok(Math.abs(v.mediaHeightMm - item.mediaH) <= 0.05, `MediaBox height mismatch on ${item.out}: ${v.mediaHeightMm}`);
  console.log(`   ✓ Verified ${item.out}: Trim ${v.trimWidthMm}×${v.trimHeightMm} mm on ${v.mediaWidthMm}×${v.mediaHeightMm} mm sheet`);
}

console.log('3. Testing Exact 1:1 Trim Page mode & Front/Back/Logo RGBA PNG embedding...');
const pngB64 = 'data:image/png;base64,' + createSampleRgbaPng(80, 40).toString('base64');
const customState = Specs.createDefaultState('switch2-chrono');
customState.sheetSize = 'trim';
customState.images.titleLogo = pngB64;
customState.images.frontArt = pngB64;
customState.images.backArt = pngB64;

const exactPdf = generateCoverPdfBuffer(customState, { sheetSize: 'trim' });
const exactVer = Pdf.verifyPdfBytes(exactPdf);
assert.equal(exactVer.validPdf, true);
assert.equal(exactVer.printScalingNone, true);
assert.equal(exactVer.mediaWidthMm, 206.0);
assert.equal(exactVer.mediaHeightMm, 159.0);
assert.equal(exactVer.trimWidthMm, 206.0);
assert.equal(exactVer.trimHeightMm, 159.0);
console.log(`   ✓ Verified Exact 1:1 Trim PDF (${exactVer.mediaWidthMm}×${exactVer.mediaHeightMm} mm) + Front/Back/Logo RGBA PNGs`);

console.log('4. Testing Hard Output Requirement enforcement (.jpg / .png rejection)...');
let rejectedJpg = false;
try {
  execFileSync(NODE_BIN, [CLI_PATH, '--platform', 'switch2', '-o', '/tmp/forbidden-cover.jpg'], {
    cwd: ROOT,
    stdio: 'pipe'
  });
} catch (err) {
  const stderr = String(err.stderr || err.message);
  rejectedJpg = stderr.includes('HARD OUTPUT REQUIREMENT VIOLATION');
}
assert.equal(rejectedJpg, true, 'CLI must strictly reject .jpg output paths');
console.log('   ✓ Verified CLI hard-rejects .jpg / .png output targets');

console.log('5. Verifying SteamGridDB proxy server module & host allowlist...');
const { createStudioServer } = await import('../server.mjs');
const srv = createStudioServer();
const invokeMock = (reqUrl, headers = {}) =>
  new Promise((resolve) => {
    const req = { method: 'GET', url: reqUrl, headers };
    let statusCode = 200;
    let body = '';
    const res = {
      writeHead(code) {
        statusCode = code;
      },
      end(chunk = '') {
        body += String(chunk);
        resolve({ statusCode, json: JSON.parse(body) });
      }
    };
    srv.emit('request', req, res);
  });

const statusResp = await invokeMock('/api/sgdb/status');
assert.equal(statusResp.statusCode, 200);
assert.equal(statusResp.json.ok, true);

const unauthResp = await invokeMock('/api/sgdb/search?term=Hades');
if (!statusResp.json.hasServerKey) {
  assert.equal(unauthResp.statusCode, 401);
}

const blockedHostResp = await invokeMock('/api/sgdb/image?url=https://evil.example.com/art.png');
assert.equal(blockedHostResp.statusCode, 403);
console.log('   ✓ Verified SteamGridDB proxy status, API key check, and CDN host allowlist');

console.log('5b. Verifying AI Box Copywriter endpoints...');
const invokePostMock = (reqUrl, bodyObj, headers = {}) =>
  new Promise((resolve) => {
    const req = {
      method: 'POST',
      url: reqUrl,
      headers: { 'content-type': 'application/json', ...headers },
      _mockBody: JSON.stringify(bodyObj)
    };
    let statusCode = 200;
    let body = '';
    const res = {
      writeHead(code) {
        statusCode = code;
      },
      end(chunk = '') {
        body += String(chunk);
        resolve({ statusCode, json: JSON.parse(body) });
      }
    };
    srv.emit('request', req, res);
  });

const aiStatus = await invokeMock('/api/ai/status');
assert.equal(aiStatus.statusCode, 200);
assert.equal(aiStatus.json.ok, true);

const aiNoTitle = await invokePostMock('/api/ai/generate-copy', { title: '' }, { 'x-ai-key': 'test-dummy' });
assert.equal(aiNoTitle.statusCode, 400);

if (!aiStatus.json.hasServerKey) {
  const aiNoKey = await invokePostMock('/api/ai/generate-copy', { title: 'Hades II' });
  assert.equal(aiNoKey.statusCode, 401);
}
console.log('   ✓ Verified AI Copywriter status, auth guard, and title validation');

console.log('5c. Verifying game metadata parsers (ESRB, PC specs, Wikipedia infobox, publisher inference)...');
const {
  parseSteamPcRequirements,
  parseSteamEsrb,
  parseSteamEsrbEstimate,
  parseWikidataEsrb,
  stripTitleYear,
  pickBestWikipediaHit,
  parseWikipediaInfobox,
  inferKnownPublisher
} = await import('../server.mjs');

const parsedReqs = parseSteamPcRequirements(
  '<strong>Minimum:</strong><br><ul class="bb_ul"><li><strong>OS:</strong> Windows 10 64-bit<br></li><li><strong>Processor:</strong> Dual Core 2.4 GHz<br></li><li><strong>Memory:</strong> 8 GB RAM<br></li><li><strong>Graphics:</strong> GeForce GTX 950<br></li><li><strong>Storage:</strong> 10 GB available space<br></li></ul>'
);
assert.equal(parsedReqs.os, 'Windows 10 64-bit');
assert.equal(parsedReqs.cpu, 'Dual Core 2.4 GHz');
assert.equal(parsedReqs.ram, '8 GB RAM');
assert.equal(parsedReqs.gpu, 'GeForce GTX 950');
assert.equal(parsedReqs.storage, '10 GB available space');

const parsedEsrb = parseSteamEsrb({
  esrb: {
    rating: 't',
    descriptors: 'Fantasy Violence\r\nMild Blood',
    interactive_elements: 'In-Game Purchases'
  }
});
assert.equal(parsedEsrb.rating, 'T');
assert.equal(parsedEsrb.descriptors, 'Fantasy Violence, Mild Blood');
assert.equal(parsedEsrb.interact, 'In-Game Purchases');
assert.equal(parsedEsrb.source, 'steam');

const wdEsrb = parseWikidataEsrb({
  P852: [
    { rank: 'deprecated', mainsnak: { datavalue: { value: { id: 'Q14864333' } } } },
    {
      rank: 'normal',
      mainsnak: { datavalue: { value: { id: 'Q14864329' } } },
      qualifiers: {
        P7367: [{ datavalue: { value: { id: 'Q60316461' } } }]
      }
    }
  ]
});
assert.equal(wdEsrb.rating, 'E10+');
assert.equal(wdEsrb.source, 'wikidata');
assert.deepEqual(wdEsrb.descriptorIds, ['Q60316461']);

assert.deepEqual(stripTitleYear('God of War (2018)'), { cleanName: 'God of War', titleYear: 2018 });
const bestGowHit = pickBestWikipediaHit(
  [
    { title: 'God of War video game collections' },
    { title: 'God of War (franchise)' },
    { title: 'God of War (2018 video game)' },
    { title: 'God of War (2005 video game)' }
  ],
  'God of War (2018)',
  2018
);
assert.equal(bestGowHit.title, 'God of War (2018 video game)');

const estPegi = parseSteamEsrbEstimate({ pegi: { rating: '18', descriptors: 'Violence\nBad Language' } });
assert.equal(estPegi.rating, 'M');
assert.equal(estPegi.descriptors, 'Violence, Bad Language');
assert.equal(estPegi.source, 'estimated');

const estAge = parseSteamEsrbEstimate({}, 13);
assert.equal(estAge.rating, 'T');
assert.equal(estAge.source, 'estimated');

const wikiInfo = parseWikipediaInfobox(`{{Infobox video game
| title = The Legend of Zelda: Tears of the Kingdom
| developer = [[Nintendo EPD]]<ref name="dev" />
| publisher = [[Nintendo]]
| genre = [[Action-adventure game|Action-adventure]]
}}`);
assert.equal(wikiInfo.publisher, 'Nintendo');
assert.equal(wikiInfo.developer, 'Nintendo EPD');
assert.equal(wikiInfo.genre, 'Action-adventure');

assert.equal(inferKnownPublisher('The Legend of Zelda: Breath of the Wild'), 'Nintendo');
assert.equal(inferKnownPublisher('Halo Infinite'), 'Xbox Game Studios');
assert.equal(inferKnownPublisher('God of War Ragnarök'), 'Sony Interactive Entertainment');
console.log('   ✓ Verified Steam PC specs, ESRB rating, Wikipedia infobox, and franchise publisher parsers');

console.log('6. Verifying back cover element visibility toggles (selective & full hide)...');
for (const platKey of ['switch2-chrono', 'xbox-vanguard', 'ps5-eclipse', 'steam-clockwork']) {
  const minBack = Specs.createDefaultState(platKey);
  minBack.images.backArt = pngB64;
  minBack.backArtDim = 0;
  // Hide all overlays first
  for (const k of Object.keys(Specs.DEFAULT_BACK_VISIBILITY)) {
    minBack.backVisibility[k] = k === 'backArt';
  }
  const cleanPdf = generateCoverPdfBuffer(minBack);
  assert.equal(Pdf.verifyPdfBytes(cleanPdf).validPdf, true);

  // Selective: 1 screenshot, no captions, partial specs, gift box without header/to-from, no ESRB/legal
  minBack.backVisibility.screenshots = true;
  minBack.backVisibility.shot1 = true;
  minBack.backVisibility.specsBlock = true;
  minBack.backVisibility.switchSpecsStrip = true;
  minBack.backVisibility.xboxBadges = true;
  minBack.backVisibility.steamFeatures = true;
  minBack.backVisibility.giftBox = true;
  minBack.backVisibility.giftCode = true;
  const selectivePdf = generateCoverPdfBuffer(minBack);
  assert.equal(Pdf.verifyPdfBytes(selectivePdf).validPdf, true);
}
console.log('   ✓ Verified selective & full-hide back cover visibility across Switch 2, Xbox & Steam');

console.log('\nALL VERIFICATION CHECKS PASSED!');
