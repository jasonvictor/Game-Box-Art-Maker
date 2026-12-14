/**
 * Pure Node.js Vector + Native Raster PDF 1.6 Cover Composer.
 * Produces 100%-scale printable PDFs from JSON project configs or CLI flags
 * with zero external npm dependencies.
 *
 * Supports:
 * - Local .jpg / .jpeg files (lossless raw /DCTDecode embedding)
 * - Local .png files (8-bit RGB, RGBA with /SMask alpha, Grayscale, Palette)
 * - Base64 data:image/jpeg and data:image/png URLs exported from the Web Studio
 * - Crisp vector platform trade dress, ESRB badges, barcodes, crop marks & 50mm ruler
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const Specs = require('./specs.js');
const Pdf = require('./pdf-writer.js');

const {
  mmToPt,
  PLATFORMS,
  ESRB_RATINGS,
  ART_THEMES,
  encodeUpcBars
} = Specs;

const {
  fmt,
  pdfEscapeString,
  hexToRgb01,
  PdfBinaryBuilder,
  computeSheetPlacement,
  buildExteriorPrintGuidesOps
} = Pdf;

const KAPPA = 0.552284749831;

/**
 * Parses JPEG SOF marker to read exact pixel width, height, and color components.
 */
function parseJpegInfo(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    throw new Error('Invalid JPEG header');
  }
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset++;
      continue;
    }
    let marker = buf[offset + 1];
    while (marker === 0xff && offset + 2 < buf.length) {
      offset++;
      marker = buf[offset + 1];
    }
    if (marker === 0xd9 || marker === 0xda) break;
    const segLen = buf.readUInt16BE(offset + 2);
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      const components = buf[offset + 9];
      return {
        width,
        height,
        colorSpace: components === 1 ? 'DeviceGray' : components === 4 ? 'DeviceCMYK' : 'DeviceRGB'
      };
    }
    offset += 2 + segLen;
  }
  throw new Error('Could not find SOF dimensions in JPEG');
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decodes 8-bit PNG (Grayscale, RGB, Palette, Grayscale+Alpha, RGBA) into
 * deflated RGB + optional deflated Alpha buffers ready for PDF /FlateDecode XObjects.
 */
function decodePngForPdf(buf) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < 8; i++) {
    if (buf[i] !== sig[i]) throw new Error('Invalid PNG signature');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 2;
  let palette = null;
  let trns = null;
  const idatChunks = [];

  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + len);

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      const interlace = data[12];
      if (bitDepth !== 8) {
        throw new Error(`Unsupported PNG bit depth ${bitDepth} (use 8-bit PNG or JPEG)`);
      }
      if (interlace !== 0) {
        throw new Error('Interlaced PNG is not supported (re-save non-interlaced or use JPEG)');
      }
    } else if (type === 'PLTE') {
      palette = data;
    } else if (type === 'tRNS') {
      trns = data;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }

  const channels =
    colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : 4;
  const bpp = channels;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));

  const recon = new Uint8Array(height * stride);
  for (let row = 0; row < height; row++) {
    const filterType = raw[row * (stride + 1)];
    const srcRowOffset = row * (stride + 1) + 1;
    const dstRowOffset = row * stride;
    const prevRowOffset = (row - 1) * stride;

    for (let i = 0; i < stride; i++) {
      const x = raw[srcRowOffset + i];
      const a = i >= bpp ? recon[dstRowOffset + i - bpp] : 0;
      const b = row > 0 ? recon[prevRowOffset + i] : 0;
      const c = row > 0 && i >= bpp ? recon[prevRowOffset + i - bpp] : 0;

      let val = x;
      if (filterType === 1) val = (x + a) & 0xff;
      else if (filterType === 2) val = (x + b) & 0xff;
      else if (filterType === 3) val = (x + ((a + b) >> 1)) & 0xff;
      else if (filterType === 4) val = (x + paethPredictor(a, b, c)) & 0xff;

      recon[dstRowOffset + i] = val;
    }
  }

  const pixelCount = width * height;
  const rgb = new Uint8Array(pixelCount * 3);
  const hasAlpha = colorType === 4 || colorType === 6 || (colorType === 3 && trns);
  const alpha = hasAlpha ? new Uint8Array(pixelCount) : null;

  for (let p = 0; p < pixelCount; p++) {
    if (colorType === 2) {
      rgb[p * 3] = recon[p * 3];
      rgb[p * 3 + 1] = recon[p * 3 + 1];
      rgb[p * 3 + 2] = recon[p * 3 + 2];
    } else if (colorType === 6) {
      rgb[p * 3] = recon[p * 4];
      rgb[p * 3 + 1] = recon[p * 4 + 1];
      rgb[p * 3 + 2] = recon[p * 4 + 2];
      alpha[p] = recon[p * 4 + 3];
    } else if (colorType === 0) {
      const g = recon[p];
      rgb[p * 3] = g;
      rgb[p * 3 + 1] = g;
      rgb[p * 3 + 2] = g;
    } else if (colorType === 4) {
      const g = recon[p * 2];
      rgb[p * 3] = g;
      rgb[p * 3 + 1] = g;
      rgb[p * 3 + 2] = g;
      alpha[p] = recon[p * 2 + 1];
    } else if (colorType === 3 && palette) {
      const idx = recon[p];
      rgb[p * 3] = palette[idx * 3] || 0;
      rgb[p * 3 + 1] = palette[idx * 3 + 1] || 0;
      rgb[p * 3 + 2] = palette[idx * 3 + 2] || 0;
      if (alpha) {
        alpha[p] = trns && idx < trns.length ? trns[idx] : 255;
      }
    }
  }

  return {
    width,
    height,
    deflatedRgb: new Uint8Array(zlib.deflateSync(rgb)),
    deflatedAlpha: alpha ? new Uint8Array(zlib.deflateSync(alpha)) : null
  };
}

/**
 * Loads an image reference (file path OR base64 data URL) into the PDF builder.
 */
function embedImageSource(builder, srcValue, baseDir = process.cwd()) {
  if (!srcValue || typeof srcValue !== 'string') return null;

  let buf = null;
  let mimeHint = '';

  if (srcValue.startsWith('data:image/')) {
    const match = srcValue.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) return null;
    mimeHint = match[1].toLowerCase();
    buf = Buffer.from(match[2], 'base64');
  } else {
    const fullPath = path.isAbsolute(srcValue) ? srcValue : path.resolve(baseDir, srcValue);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Image file not found: ${fullPath}`);
    }
    buf = fs.readFileSync(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    mimeHint = ext === '.png' ? 'image/png' : 'image/jpeg';
  }

  if (buf[0] === 0xff && buf[1] === 0xd8) {
    const info = parseJpegInfo(buf);
    return builder.addJpegImage(new Uint8Array(buf), info.width, info.height, info.colorSpace);
  }
  if (buf[0] === 0x89 && buf[1] === 0x50) {
    const png = decodePngForPdf(buf);
    return builder.addFlateRgbImage(png.deflatedRgb, png.width, png.height, png.deflatedAlpha);
  }
  throw new Error(`Unsupported image format (${mimeHint || 'unknown'}); provide PNG or JPEG.`);
}

/**
 * Approximate Helvetica character width ratio for clean layout & wrapping in pure PDF.
 */
function measureHelveticaWidthPt(text, fontSizePt, bold = false) {
  const s = String(text || '');
  let units = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if ('iIl1|.,:;!\' '.includes(ch)) units += 0.30;
    else if ('MW@#%&QGO0D'.includes(ch)) units += 0.74;
    else if (ch >= 'A' && ch <= 'Z') units += 0.64;
    else units += 0.53;
  }
  return units * fontSizePt * (bold ? 1.05 : 1.0);
}

function fitPdfFontPt(text, startPt, minPt, maxWidthPt, bold = true) {
  let pt = startPt;
  while (pt > minPt && measureHelveticaWidthPt(text, pt, bold) > maxWidthPt) {
    pt -= 0.35;
  }
  return Math.max(minPt, pt);
}

function wrapPdfText(text, fontSizePt, maxWidthPt, bold = false) {
  const paragraphs = String(text || '').split(/\n+/);
  const lines = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    let cur = words[0];
    for (let i = 1; i < words.length; i++) {
      const next = cur + ' ' + words[i];
      if (measureHelveticaWidthPt(next, fontSizePt, bold) <= maxWidthPt) {
        cur = next;
      } else {
        lines.push(cur);
        cur = words[i];
      }
    }
    lines.push(cur);
  }
  return lines;
}

/**
 * High-level millimeter-based PDF drawing context anchored to the Insert's top-left corner.
 * Top-down coordinates (xMm rightwards, yMm downwards from top of insert) for 1:1 parity with Canvas!
 */
class InsertPdfCanvas {
  constructor(builder, placement) {
    this.builder = builder;
    this.placement = placement;
    this.ops = [];
    this.fReg = builder.ensureFont('Helvetica');
    this.fBold = builder.ensureFont('Helvetica-Bold');
    this.fMono = builder.ensureFont('Courier-Bold');
  }

  x(xMm) {
    return this.placement.insertLeftPt + mmToPt(xMm);
  }

  // Converts top-down yMm to bottom-up PDF points
  y(yMm) {
    return this.placement.insertBottomPt + mmToPt(this.placement.insertHeightMm - yMm);
  }

  push(str) {
    this.ops.push(str);
  }

  save() {
    this.ops.push('q');
  }

  restore() {
    this.ops.push('Q');
  }

  setAlpha(fillA = 1, strokeA = 1) {
    const gs = this.builder.ensureAlpha(fillA, strokeA);
    this.ops.push(`/${gs.tag} gs`);
  }

  setFillHex(hex) {
    const [r, g, b] = hexToRgb01(hex);
    this.ops.push(`${fmt(r)} ${fmt(g)} ${fmt(b)} rg`);
  }

  setStrokeHex(hex, widthMm = 0.25) {
    const [r, g, b] = hexToRgb01(hex);
    this.ops.push(`${fmt(r)} ${fmt(g)} ${fmt(b)} RG ${fmt(mmToPt(widthMm))} w`);
  }

  rectPath(xMm, yMm, wMm, hMm) {
    const x0 = this.x(xMm);
    const y0 = this.y(yMm + hMm);
    this.ops.push(`${fmt(x0)} ${fmt(y0)} ${fmt(mmToPt(wMm))} ${fmt(mmToPt(hMm))} re`);
  }

  fillRect(xMm, yMm, wMm, hMm, hex) {
    if (hex) this.setFillHex(hex);
    this.rectPath(xMm, yMm, wMm, hMm);
    this.ops.push('f');
  }

  strokeRect(xMm, yMm, wMm, hMm, hex, lineMm = 0.25) {
    if (hex) this.setStrokeHex(hex, lineMm);
    this.rectPath(xMm, yMm, wMm, hMm);
    this.ops.push('S');
  }

  clipRect(xMm, yMm, wMm, hMm) {
    this.rectPath(xMm, yMm, wMm, hMm);
    this.ops.push('W n');
  }

  roundRectPath(xMm, yMm, wMm, hMm, rMm) {
    const r = Math.min(rMm, wMm / 2, hMm / 2);
    const x0 = this.x(xMm);
    const yTop = this.y(yMm);
    const x1 = this.x(xMm + wMm);
    const yBot = this.y(yMm + hMm);
    const rp = mmToPt(r);
    const k = rp * KAPPA;

    this.ops.push(`${fmt(x0 + rp)} ${fmt(yTop)} m`);
    this.ops.push(`${fmt(x1 - rp)} ${fmt(yTop)} l`);
    this.ops.push(`${fmt(x1 - rp + k)} ${fmt(yTop)} ${fmt(x1)} ${fmt(yTop - rp + k)} ${fmt(x1)} ${fmt(yTop - rp)} c`);
    this.ops.push(`${fmt(x1)} ${fmt(yBot + rp)} l`);
    this.ops.push(`${fmt(x1)} ${fmt(yBot + rp - k)} ${fmt(x1 - rp + k)} ${fmt(yBot)} ${fmt(x1 - rp)} ${fmt(yBot)} c`);
    this.ops.push(`${fmt(x0 + rp)} ${fmt(yBot)} l`);
    this.ops.push(`${fmt(x0 + rp - k)} ${fmt(yBot)} ${fmt(x0)} ${fmt(yBot + rp - k)} ${fmt(x0)} ${fmt(yBot + rp)} c`);
    this.ops.push(`${fmt(x0)} ${fmt(yTop - rp)} l`);
    this.ops.push(`${fmt(x0)} ${fmt(yTop - rp + k)} ${fmt(x0 + rp - k)} ${fmt(yTop)} ${fmt(x0 + rp)} ${fmt(yTop)} c`);
    this.ops.push('h');
  }

  circlePath(cxMm, cyMm, rMm) {
    const cx = this.x(cxMm);
    const cy = this.y(cyMm);
    const r = mmToPt(rMm);
    const k = r * KAPPA;
    this.ops.push(`${fmt(cx)} ${fmt(cy + r)} m`);
    this.ops.push(`${fmt(cx + k)} ${fmt(cy + r)} ${fmt(cx + r)} ${fmt(cy + k)} ${fmt(cx + r)} ${fmt(cy)} c`);
    this.ops.push(`${fmt(cx + r)} ${fmt(cy - k)} ${fmt(cx + k)} ${fmt(cy - r)} ${fmt(cx)} ${fmt(cy - r)} c`);
    this.ops.push(`${fmt(cx - k)} ${fmt(cy - r)} ${fmt(cx - r)} ${fmt(cy - k)} ${fmt(cx - r)} ${fmt(cy)} c`);
    this.ops.push(`${fmt(cx - r)} ${fmt(cy + k)} ${fmt(cx - k)} ${fmt(cy + r)} ${fmt(cx)} ${fmt(cy + r)} c`);
    this.ops.push('h');
  }

  fillCircle(cxMm, cyMm, rMm, hex) {
    if (hex) this.setFillHex(hex);
    this.circlePath(cxMm, cyMm, rMm);
    this.ops.push('f');
  }

  drawXboxSphere(cxMm, cyMm, rMm, sphereHex = '#FFFFFF', xHex = '#107C10') {
    this.save();
    this.fillCircle(cxMm, cyMm, rMm, sphereHex);
    this.circlePath(cxMm, cyMm, rMm);
    this.ops.push('W n');
    this.setStrokeHex(xHex, rMm * 0.34);
    this.ops.push('1 J'); // round cap
    this.ops.push(
      `${fmt(this.x(cxMm - rMm * 0.68))} ${fmt(this.y(cyMm - rMm * 0.65))} m ${fmt(
        this.x(cxMm + rMm * 0.08)
      )} ${fmt(this.y(cyMm - rMm * 0.05))} ${fmt(this.x(cxMm + rMm * 0.42))} ${fmt(
        this.y(cyMm + rMm * 0.35)
      )} ${fmt(this.x(cxMm + rMm * 0.72))} ${fmt(this.y(cyMm + rMm * 0.76))} c S`
    );
    this.ops.push(
      `${fmt(this.x(cxMm + rMm * 0.68))} ${fmt(this.y(cyMm - rMm * 0.65))} m ${fmt(
        this.x(cxMm - rMm * 0.08)
      )} ${fmt(this.y(cyMm - rMm * 0.05))} ${fmt(this.x(cxMm - rMm * 0.42))} ${fmt(
        this.y(cyMm + rMm * 0.35)
      )} ${fmt(this.x(cxMm - rMm * 0.72))} ${fmt(this.y(cyMm + rMm * 0.76))} c S`
    );
    this.restore();
  }

  drawSteamMark(cxMm, cyMm, rMm, bgHex = '#FFFFFF', fgHex = '#171A21') {
    this.save();
    this.fillCircle(cxMm, cyMm, rMm, bgHex);
    this.circlePath(cxMm, cyMm, rMm);
    this.ops.push('W n');
    const ux = cxMm + rMm * 0.24;
    const uy = cyMm - rMm * 0.22;
    const lx = cxMm - rMm * 0.34;
    const ly = cyMm + rMm * 0.34;
    this.setStrokeHex(fgHex, rMm * 0.26);
    this.ops.push('1 J 1 j');
    this.ops.push(
      `${fmt(this.x(cxMm - rMm * 0.95))} ${fmt(this.y(cyMm + rMm * 0.14))} m ${fmt(
        this.x(lx)
      )} ${fmt(this.y(ly))} l ${fmt(this.x(ux))} ${fmt(this.y(uy))} l S`
    );
    this.fillCircle(ux, uy, rMm * 0.34, fgHex);
    this.fillCircle(ux, uy, rMm * 0.18, bgHex);
    this.fillCircle(ux, uy, rMm * 0.10, fgHex);
    this.fillCircle(lx, ly, rMm * 0.22, fgHex);
    this.fillCircle(lx, ly, rMm * 0.10, bgHex);
    this.restore();
  }

  drawText(text, xMm, baselineYMm, fontSizePt, { bold = false, mono = false, color = '#FFFFFF', align = 'left' } = {}) {
    if (!text) return;
    const font = mono ? this.fMono : bold ? this.fBold : this.fReg;
    const wPt = measureHelveticaWidthPt(text, fontSizePt, bold);
    let xp = this.x(xMm);
    if (align === 'center') xp -= wPt / 2;
    else if (align === 'right') xp -= wPt;
    const yp = this.y(baselineYMm);
    this.setFillHex(color);
    this.ops.push(`BT /${font.tag} ${fmt(fontSizePt)} Tf ${fmt(xp)} ${fmt(yp)} Td ${pdfEscapeString(text)} Tj ET`);
  }

  drawRotatedText(text, cxMm, cyMm, angleRad, fontSizePt, { bold = true, color = '#FFFFFF' } = {}) {
    if (!text) return;
    const font = bold ? this.fBold : this.fReg;
    const wPt = measureHelveticaWidthPt(text, fontSizePt, bold);
    const cx = this.x(cxMm);
    const cy = this.y(cyMm);
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);
    // Center along rotated baseline and vertically offset by ~0.33em
    const dx = -wPt / 2;
    const dy = -fontSizePt * 0.34;
    const tx = cx + dx * cos - dy * sin;
    const ty = cy + dx * sin + dy * cos;

    this.setFillHex(color);
    this.ops.push(
      `BT /${font.tag} ${fmt(fontSizePt)} Tf ${fmt(cos)} ${fmt(sin)} ${fmt(-sin)} ${fmt(cos)} ${fmt(
        tx
      )} ${fmt(ty)} Tm ${pdfEscapeString(text)} Tj ET`
    );
  }

  drawImageCover(imgEntry, xMm, yMm, wMm, hMm, transform = {}) {
    const zoom = Math.max(0.5, Number(transform.zoom) || 1.0);
    const offX = Number(transform.offsetX) || 0;
    const offY = Number(transform.offsetY) || 0;

    const boxWPt = mmToPt(wMm);
    const boxHPt = mmToPt(hMm);
    const scale = Math.max(boxWPt / imgEntry.widthPx, boxHPt / imgEntry.heightPx) * zoom;
    const dw = imgEntry.widthPx * scale;
    const dh = imgEntry.heightPx * scale;

    const maxPanX = Math.max(boxWPt * 0.45, (dw - boxWPt) / 2);
    const maxPanY = Math.max(boxHPt * 0.45, (dh - boxHPt) / 2);
    const leftPt = this.x(xMm) + (boxWPt - dw) / 2 + (offX / 100) * maxPanX;
    const botPt = this.y(yMm + hMm) + (boxHPt - dh) / 2 - (offY / 100) * maxPanY;

    this.save();
    this.clipRect(xMm, yMm, wMm, hMm);
    this.ops.push(`${fmt(dw)} 0 0 ${fmt(dh)} ${fmt(leftPt)} ${fmt(botPt)} cm /${imgEntry.tag} Do`);
    this.restore();
  }

  drawImageContain(imgEntry, xMm, yMm, wMm, hMm) {
    const boxWPt = mmToPt(wMm);
    const boxHPt = mmToPt(hMm);
    const scale = Math.min(boxWPt / imgEntry.widthPx, boxHPt / imgEntry.heightPx);
    const dw = imgEntry.widthPx * scale;
    const dh = imgEntry.heightPx * scale;
    const leftPt = this.x(xMm) + (boxWPt - dw) / 2;
    const botPt = this.y(yMm + hMm) + (boxHPt - dh) / 2;
    this.save();
    this.ops.push(`${fmt(dw)} 0 0 ${fmt(dh)} ${fmt(leftPt)} ${fmt(botPt)} cm /${imgEntry.tag} Do`);
    this.restore();
  }

  /**
   * Procedural stylized vector scene when no image file is provided.
   */
  drawProceduralScene(xMm, yMm, wMm, hMm, themeKey, seed = 0, accentOverride = null) {
    const theme = ART_THEMES[themeKey] || ART_THEMES['crimson-nebula'];
    const accent = accentOverride || theme.accent;

    this.save();
    this.clipRect(xMm, yMm, wMm, hMm);

    // Banded smooth sky steps (24 bands for silky vector gradient without shading dict complexity)
    const steps = 24;
    const cTop = hexToRgb01(theme.skyTop);
    const cMid = hexToRgb01(theme.skyMid);
    const cBot = hexToRgb01(theme.skyBottom);

    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const rgb =
        t < 0.55
          ? cTop.map((v, k) => v + (cMid[k] - v) * (t / 0.55))
          : cMid.map((v, k) => v + (cBot[k] - v) * ((t - 0.55) / 0.45));
      this.ops.push(`${fmt(rgb[0])} ${fmt(rgb[1])} ${fmt(rgb[2])} rg`);
      const bandY = yMm + (hMm * i) / steps;
      this.rectPath(xMm, bandY, wMm, hMm / steps + 0.25);
      this.ops.push('f');
    }

    // Celestial glow & planet disc
    const sunX = xMm + wMm * (seed === 0 ? 0.52 : 0.30 + (seed % 3) * 0.22);
    const sunY = yMm + hMm * 0.40;
    const r = Math.min(wMm, hMm) * (seed === 0 ? 0.21 : 0.17);

    this.save();
    this.setAlpha(0.18, 0.18);
    this.fillCircle(sunX, sunY, r * 1.9, theme.glow);
    this.setAlpha(0.32, 0.32);
    this.fillCircle(sunX, sunY, r * 1.35, theme.glow);
    this.restore();

    this.fillCircle(sunX, sunY, r, theme.glow);

    if (theme.motif === 'ringworld' || seed === 2) {
      this.save();
      this.setStrokeHex(accent, 0.55);
      this.ops.push(
        `${fmt(this.x(sunX - r * 1.8))} ${fmt(this.y(sunY + r * 0.55))} m ${fmt(
          this.x(sunX + r * 1.8)
        )} ${fmt(this.y(sunY - r * 0.55))} l S`
      );
      this.restore();
    }

    // Layered silhouette mountain ridges
    const drawRidge = (baseRatio, pts, hex, alpha = 1) => {
      this.save();
      if (alpha < 1) this.setAlpha(alpha, alpha);
      this.setFillHex(hex);
      this.ops.push(`${fmt(this.x(xMm))} ${fmt(this.y(yMm + hMm))} m`);
      pts.forEach(([rx, ry]) => {
        this.ops.push(`${fmt(this.x(xMm + wMm * rx))} ${fmt(this.y(yMm + hMm * (baseRatio + ry)))} l`);
      });
      this.ops.push(`${fmt(this.x(xMm + wMm))} ${fmt(this.y(yMm + hMm))} l h f`);
      this.restore();
    };

    drawRidge(
      0.68,
      [
        [0, 0.03],
        [0.18, -0.06],
        [0.36, 0.02],
        [0.54, -0.08],
        [0.74, -0.01],
        [0.90, -0.05],
        [1, 0.02]
      ],
      theme.skyMid,
      0.85
    );
    drawRidge(
      0.79,
      [
        [0, 0.02],
        [0.15, -0.04],
        [0.32, -0.07],
        [0.50, 0.01],
        [0.68, -0.06],
        [0.85, -0.02],
        [1, 0.01]
      ],
      '#121622',
      0.95
    );
    drawRidge(
      0.87,
      [
        [0, 0],
        [0.24, -0.03],
        [0.48, -0.06],
        [0.52, -0.06],
        [0.76, -0.02],
        [1, 0.01]
      ],
      theme.horizon,
      1
    );

    if (seed === 0) {
      this.fillCircle(xMm + wMm * 0.5, yMm + hMm * 0.79, 0.85, accent);
    }

    this.restore();
  }

  drawEsrb(xMm, yMm, wMm, hMm, ratingCode, descriptorsStr = '', interactStr = '', fullBox = false) {
    const rating = ESRB_RATINGS[ratingCode] || ESRB_RATINGS.T;
    this.fillRect(xMm, yMm, wMm, hMm, '#FFFFFF');
    this.strokeRect(xMm, yMm, wMm, hMm, '#000000', 0.35);

    const pad = 0.7;
    const symW = fullBox ? Math.min(wMm * 0.31, hMm * 0.70) : wMm - pad * 2;
    const innerH = hMm - pad * 2;
    const sx = xMm + pad;
    const sy = yMm + pad;
    const topH = innerH * 0.19;
    const botH = innerH * 0.19;
    const midH = innerH - topH - botH;

    this.fillRect(sx, sy, symW, topH, '#000000');
    this.fillRect(sx, sy + topH + midH, symW, botH, '#000000');
    this.strokeRect(sx, sy, symW, innerH, '#000000', 0.25);

    const topPt = fitPdfFontPt(rating.label, mmToPt(topH * 0.62), 3.0, mmToPt(symW * 0.88), true);
    this.drawText(rating.label, sx + symW / 2, sy + topH * 0.74, topPt, {
      bold: true,
      color: '#FFFFFF',
      align: 'center'
    });

    const symScale = rating.shortSymbol.length > 2 ? 0.54 : rating.shortSymbol.length === 2 ? 0.64 : 0.78;
    const symPt = fitPdfFontPt(
      rating.shortSymbol,
      mmToPt(midH * symScale),
      5.0,
      mmToPt(symW * 0.82),
      true
    );
    this.drawRotatedText(
      rating.shortSymbol,
      sx + symW / 2,
      sy + topH + midH * 0.52,
      0.13,
      symPt,
      { bold: true, color: '#000000' }
    );

    const botPt = fitPdfFontPt('ESRB', mmToPt(botH * 0.66), 3.5, mmToPt(symW * 0.86), true);
    this.drawText('ESRB', sx + symW / 2, sy + topH + midH + botH * 0.76, botPt, {
      bold: true,
      color: '#FFFFFF',
      align: 'center'
    });

    if (fullBox) {
      const divX = sx + symW + 0.9;
      this.setStrokeHex('#000000', 0.22);
      this.ops.push(`${fmt(this.x(divX))} ${fmt(this.y(sy))} m ${fmt(this.x(divX))} ${fmt(this.y(sy + innerH))} l S`);

      const descX = divX + 1.1;
      const descW = xMm + wMm - pad - descX;
      const items = String(descriptorsStr || rating.defaultDescriptors.join(', '))
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const descPt = 6.2;
      const lineStepMm = 2.55;
      const maxY = sy + innerH - (interactStr ? 4.2 : 0.5);
      let cy = sy + 2.3;
      for (const it of items) {
        const lines = wrapPdfText(it, descPt, mmToPt(descW), true);
        for (const ln of lines) {
          if (cy > maxY) break;
          this.drawText(ln, descX, cy, descPt, { bold: true, color: '#000000' });
          cy += lineStepMm;
        }
      }

      if (interactStr) {
        const sepY = sy + innerH - 3.6;
        this.ops.push(
          `${fmt(this.x(descX))} ${fmt(this.y(sepY))} m ${fmt(this.x(xMm + wMm - pad))} ${fmt(this.y(sepY))} l S`
        );
        const intPt = fitPdfFontPt(interactStr, 5.4, 4.2, mmToPt(descW), false);
        this.drawText(interactStr, descX, sepY + 2.5, intPt, { bold: false, color: '#111111' });
      }
    }
  }
}

/**
 * Generates a complete, verified 100%-scale printable PDF directly in Node.js.
 */
function generateCoverPdfBuffer(rawState, options = {}) {
  const baseDir = options.baseDir || process.cwd();
  const platform = PLATFORMS[rawState.platform] || PLATFORMS.switch2;
  const defaultBase = Specs.createDefaultState(
    platform.id === 'xbox'
      ? 'xbox-vanguard'
      : platform.id === 'steam'
      ? 'steam-clockwork'
      : platform.id === 'ps5'
      ? 'ps5-eclipse'
      : 'switch2-chrono'
  );
  const state = {
    ...defaultBase,
    ...rawState,
    platform: platform.id,
    images: { ...defaultBase.images, ...(rawState.images || {}) },
    frontArtTransform: { ...defaultBase.frontArtTransform, ...(rawState.frontArtTransform || {}) },
    backArtTransform: { ...defaultBase.backArtTransform, ...(rawState.backArtTransform || {}) },
    backVisibility: { ...(defaultBase.backVisibility || {}), ...(rawState.backVisibility || {}) },
    switchPlayers: { ...defaultBase.switchPlayers, ...(rawState.switchPlayers || {}) },
    xboxSpecs: { ...defaultBase.xboxSpecs, ...(rawState.xboxSpecs || {}) },
    ps5Specs: { ...defaultBase.ps5Specs, ...(rawState.ps5Specs || {}) },
    sysReqMin: { ...defaultBase.sysReqMin, ...(rawState.sysReqMin || {}) },
    sysReqRec: { ...defaultBase.sysReqRec, ...(rawState.sysReqRec || {}) }
  };

  const sheetId = options.sheetSize || state.sheetSize || platform.recommendedSheet;
  const placement = computeSheetPlacement(platform.id, sheetId);
  const builder = new PdfBinaryBuilder();
  const c = new InsertPdfCanvas(builder, placement);

  // Embed any user-supplied raster images
  const embedded = {
    frontArt: embedImageSource(builder, state.images?.frontArt, baseDir),
    backArt: embedImageSource(builder, state.images?.backArt, baseDir),
    titleLogo: embedImageSource(builder, state.images?.titleLogo, baseDir),
    screen1: embedImageSource(builder, state.images?.screen1, baseDir),
    screen2: embedImageSource(builder, state.images?.screen2, baseDir),
    screen3: embedImageSource(builder, state.images?.screen3, baseDir)
  };

  // White paper background if printing on a larger sheet
  if (!placement.sheet.isExactTrim) {
    c.ops.push(`q 1 1 1 rg 0 0 ${fmt(placement.pageWidthPt)} ${fmt(placement.pageHeightPt)} re f Q`);
  }

  const W = platform.widthMm;
  const H = platform.heightMm;
  const panelW = platform.panelMm;
  const spineW = platform.spineMm;
  const spineX = panelW;
  const frontX = panelW + spineW;
  const accent = state.accentColor || '#FFD166';

  // Clip entire insert bounds cleanly
  c.save();
  c.clipRect(0, 0, W, H);

  /* ==================== 1. BACK PANEL (0 .. panelW) ==================== */
  const vis = state.backVisibility || {};
  c.fillRect(0, 0, panelW, H, platform.backBgDefault);
  if (vis.backArt !== false && embedded.backArt) {
    c.drawImageCover(embedded.backArt, 0, 0, panelW, H, state.backArtTransform);
    const backDim = Math.max(0, Math.min(0.96, Number(state.backArtDim ?? 0.72)));
    if (backDim > 0.005) {
      c.save();
      c.setAlpha(backDim, 1);
      c.fillRect(0, 0, panelW, H, '#090C12');
      c.restore();
    }
  }
  const topStripColor =
    platform.id === 'switch2'
      ? '#E60012'
      : platform.id === 'xbox'
      ? '#107C10'
      : platform.id === 'ps5'
      ? '#00439C'
      : '#66C0F4';
  const hasTopBar = vis.topAccentBar !== false;
  if (hasTopBar) {
    c.fillRect(0, 0, panelW, 4.0, topStripColor);
  }

  const padX = 6.0;
  const innerW = panelW - padX * 2;
  let curY = (hasTopBar ? 4.0 : 0) + 5.5;

  if (vis.headline !== false && state.backHeadline) {
    const headPt = fitPdfFontPt(state.backHeadline.toUpperCase(), 11.5, 7.5, mmToPt(innerW), true);
    c.drawText(state.backHeadline.toUpperCase(), padX, curY, headPt, {
      bold: true,
      color: accent
    });
    curY += 5.0;
  }

  if (vis.blurb !== false && state.backBlurb) {
    const blurbPt = platform.id === 'switch2' ? 7.0 : 7.5;
    const lines = wrapPdfText(state.backBlurb, blurbPt, mmToPt(innerW), false).slice(
      0,
      platform.id === 'steam' ? 5 : 4
    );
    for (const ln of lines) {
      c.drawText(ln, padX, curY, blurbPt, { color: '#E2E8F0' });
      curY += 3.1;
    }
    curY += 1.5;
  }

  // Screenshots (3, 2, 1, or 0 visible shots)
  if (vis.screenshots !== false) {
    const showCaps = vis.screenshotCaptions !== false;
    const captions = state.screenshotCaptions || [];
    const activeShots = [
      { idx: 0, on: vis.shot1 !== false, img: embedded.screen1, cap: captions[0] },
      { idx: 1, on: vis.shot2 !== false, img: embedded.screen2, cap: captions[1] },
      { idx: 2, on: vis.shot3 !== false, img: embedded.screen3, cap: captions[2] }
    ].filter((s) => s.on);

    const drawShotItem = (sx, sy, sw, sh, item) => {
      if (item.img) {
        c.drawImageCover(item.img, sx, sy, sw, sh);
      } else {
        c.drawProceduralScene(sx, sy, sw, sh, state.artTheme, item.idx + 1, accent);
      }
      if (showCaps && item.cap) {
        c.save();
        c.setAlpha(0.75, 0.75);
        c.fillRect(sx, sy + sh - 4.5, sw, 4.5, '#090D16');
        c.restore();
        const capPt = fitPdfFontPt(item.cap, 5.8, 4.5, mmToPt(sw - 3), true);
        c.drawText(item.cap, sx + 1.5, sy + sh - 1.3, capPt, { bold: true, color: '#F8FAFC' });
      }
      c.strokeRect(sx, sy, sw, sh, '#64748B', 0.25);
    };

    if (activeShots.length === 3 && platform.id === 'switch2') {
      const heroH = 24.0;
      drawShotItem(padX, curY, innerW, heroH, activeShots[0]);
      curY += heroH + 2.4;
      const gap = 2.6;
      const smW = (innerW - gap) / 2;
      const smH = (smW * 9) / 16;
      drawShotItem(padX, curY, smW, smH, activeShots[1]);
      drawShotItem(padX + smW + gap, curY, smW, smH, activeShots[2]);
      curY += smH + 4.2;
    } else if (activeShots.length >= 2) {
      const count = activeShots.length;
      const gap = 2.8;
      const sw = (innerW - gap * (count - 1)) / count;
      const sh = Math.min(
        platform.id === 'steam' ? 32 : 26,
        (sw * 9) / 16 + (platform.id === 'steam' && count === 3 ? 3.5 : 0)
      );
      activeShots.forEach((s, i) => {
        drawShotItem(padX + i * (sw + gap), curY, sw, sh, s);
      });
      curY += sh + 4.8;
    } else if (activeShots.length === 1) {
      const heroH = platform.id === 'steam' ? 38.0 : 31.0;
      drawShotItem(padX, curY, innerW, heroH, activeShots[0]);
      curY += heroH + 4.2;
    }
  }

  // Feature bullets
  if (vis.features !== false) {
    const featFlags = [vis.feat1 !== false, vis.feat2 !== false, vis.feat3 !== false];
    const feats = (state.features || []).filter((v, i) => i < 3 && featFlags[i] && Boolean(v && v.trim()));
    for (const ft of feats) {
      c.fillRect(padX, curY - 2.1, 1.5, 1.5, accent);
      const fPt = fitPdfFontPt(ft, 7.0, 5.4, mmToPt(innerW - 3.2), true);
      c.drawText(ft, padX + 3.0, curY, fPt, { bold: true, color: '#F8FAFC' });
      curY += 3.9;
    }
  }

  const legalContent = state.legalText || platform.legalDefault;
  const showLegal = vis.legal !== false && Boolean(legalContent && legalContent.trim());
  const showBackEsrb = vis.backEsrb !== false;
  const showGiftBox = vis.giftBox !== false;
  const hasFooterBoxes = showBackEsrb || showGiftBox;

  const legalH = showLegal ? 6.0 : 0;
  const footerBoxH = hasFooterBoxes ? (platform.id === 'steam' ? 22.0 : 20.0) : 0;
  const footerY = H - 4.5 - legalH - footerBoxH;

  // Platform-specific spec block above footer
  if (vis.specsBlock !== false) {
    const specBottom = hasFooterBoxes ? footerY - 2.8 : showLegal ? footerY - 2.2 : H - 5.5;
    if (platform.id === 'switch2') {
      const showModes = vis.switchPlayModes !== false;
      const showStrip = vis.switchSpecsStrip !== false && Boolean(state.switchSpecs);
      if (showModes || showStrip) {
        const gh = showModes && showStrip ? 24.0 : showModes ? 19.5 : 6.5;
        const gy = specBottom - gh;
        c.fillRect(padX, gy, innerW, gh, '#1B202C');
        c.strokeRect(padX, gy, innerW, gh, '#475569', 0.25);
        if (showModes) {
          c.fillRect(padX, gy, innerW, 5.5, '#E60012');
          c.drawText('PLAY MODES  •  NINTENDO SWITCH 2', padX + innerW / 2, gy + 3.9, 6.8, {
            bold: true,
            color: '#FFFFFF',
            align: 'center'
          });
          const modes = [
            ['TV MODE', state.switchPlayers?.tv || '1-4'],
            ['TABLETOP', state.switchPlayers?.tabletop || '1-4'],
            ['HANDHELD', state.switchPlayers?.handheld || '1']
          ];
          const cw = innerW / 3;
          modes.forEach(([lbl, val], idx) => {
            const cx = padX + cw * idx + cw / 2;
            c.drawText(lbl, cx, gy + 11.2, 5.8, { bold: true, color: '#CBD5E1', align: 'center' });
            c.drawText(val, cx, gy + 16.8, 8.6, { bold: true, color: '#FFFFFF', align: 'center' });
          });
        }
        if (showStrip) {
          const spPt = fitPdfFontPt(state.switchSpecs, 5.6, 4.4, mmToPt(innerW - 4), false);
          c.drawText(
            state.switchSpecs,
            padX + innerW / 2,
            showModes ? gy + gh - 1.6 : gy + gh / 2 + 1.2,
            spPt,
            { color: '#E2E8F0', align: 'center' }
          );
        }
      }
    } else if (platform.id === 'xbox') {
      const showBadges = vis.xboxBadges !== false;
      const showGrid = vis.xboxSpecsGrid !== false;
      if (showBadges || showGrid) {
        const gh = showBadges && showGrid ? 22.5 : showBadges ? 10.5 : 13.0;
        const gy = specBottom - gh;
        c.fillRect(padX, gy, innerW, gh, '#161D22');
        c.strokeRect(padX, gy, innerW, gh, '#107C10', 0.32);

        if (showBadges) {
          const badges = (state.xboxBadges || ['4K ULTRA HD', 'HDR10', '60 FPS+', 'SMART DELIVERY']).slice(0, 5);
          const gap = 1.8;
          const pw = (innerW - 6 - gap * (badges.length - 1)) / badges.length;
          const py = showGrid ? gy + 2.4 : gy + 2.0;
          badges.forEach((b, idx) => {
            const bx0 = padX + 3 + idx * (pw + gap);
            c.fillRect(bx0, py, pw, 6.5, '#107C10');
            const bPt = fitPdfFontPt(b.toUpperCase(), 6.0, 4.4, mmToPt(pw - 1.5), true);
            c.drawText(b.toUpperCase(), bx0 + pw / 2, py + 4.3, bPt, {
              bold: true,
              color: '#FFFFFF',
              align: 'center'
            });
          });
        }

        if (showGrid) {
          const cells = [
            ['LOCAL', state.xboxSpecs?.players || '1-2 Players'],
            ['NETWORK', state.xboxSpecs?.online || 'Online Co-op'],
            ['STORAGE', state.xboxSpecs?.storage || '60 GB SSD'],
            ['AUDIO', state.xboxSpecs?.audio || 'Dolby Atmos']
          ];
          const cw = (innerW - 6) / 4;
          const baseRowY = showBadges ? gy + 14.5 : gy + 5.0;
          cells.forEach(([k, v], idx) => {
            const cx = padX + 3 + cw * idx + cw / 2;
            c.drawText(k, cx, baseRowY, 5.5, { bold: true, color: '#86EFAC', align: 'center' });
            const vPt = fitPdfFontPt(v, 6.2, 4.5, mmToPt(cw - 2), false);
            c.drawText(v, cx, baseRowY + 4.8, vPt, { color: '#FFFFFF', align: 'center' });
          });
        }
      }
    } else if (platform.id === 'ps5') {
      const showBadges = vis.ps5Badges !== false;
      const showGrid = vis.ps5SpecsGrid !== false;
      if (showBadges || showGrid) {
        const gh = showBadges && showGrid ? 22.5 : showBadges ? 10.5 : 13.0;
        const gy = specBottom - gh;
        c.fillRect(padX, gy, innerW, gh, '#111A2B');
        c.strokeRect(padX, gy, innerW, gh, '#0070D1', 0.32);

        if (showBadges) {
          const badges = (state.ps5Badges || ['4K ULTRA HD', 'HDR', 'DUALSENSE HAPTICS', '3D AUDIO']).slice(0, 5);
          const gap = 1.8;
          const pw = (innerW - 6 - gap * (badges.length - 1)) / badges.length;
          const py = showGrid ? gy + 2.4 : gy + 2.0;
          badges.forEach((b, idx) => {
            const bx0 = padX + 3 + idx * (pw + gap);
            c.fillRect(bx0, py, pw, 6.5, '#00439C');
            const bPt = fitPdfFontPt(b.toUpperCase(), 6.0, 4.4, mmToPt(pw - 1.5), true);
            c.drawText(b.toUpperCase(), bx0 + pw / 2, py + 4.3, bPt, {
              bold: true,
              color: '#FFFFFF',
              align: 'center'
            });
          });
        }

        if (showGrid) {
          const cells = [
            ['PLAYERS', state.ps5Specs?.players || '1 Player'],
            ['NETWORK', state.ps5Specs?.online || 'Online Play Optional'],
            ['STORAGE', state.ps5Specs?.storage || '60 GB Minimum SSD'],
            ['DUALSENSE', state.ps5Specs?.haptics || 'Vibration & Trigger Effect']
          ];
          const cw = (innerW - 6) / 4;
          const baseRowY = showBadges ? gy + 14.5 : gy + 5.0;
          cells.forEach(([k, v], idx) => {
            const cx = padX + 3 + cw * idx + cw / 2;
            c.drawText(k, cx, baseRowY, 5.5, { bold: true, color: '#7DD3FC', align: 'center' });
            const vPt = fitPdfFontPt(v, 6.2, 4.5, mmToPt(cw - 2), false);
            c.drawText(v, cx, baseRowY + 4.8, vPt, { color: '#FFFFFF', align: 'center' });
          });
        }
      }
    } else {
      const showChips = vis.steamFeatures !== false;
      const showSysReq = vis.steamSysReq !== false;
      if (showChips || showSysReq) {
        const gh = showChips && showSysReq ? 36.0 : showChips ? 5.6 : 28.8;
        const gy = specBottom - gh;

        if (showChips) {
          const chips = (state.steamFeatures || ['Single-player', 'Steam Achievements', 'Controller Support', 'Steam Cloud']).slice(0, 6);
          const cGap = 1.4;
          const cw = (innerW - cGap * (chips.length - 1)) / chips.length;
          chips.forEach((ch, idx) => {
            const cx0 = padX + idx * (cw + cGap);
            const isDeck = /deck/i.test(ch);
            c.fillRect(cx0, gy, cw, 5.6, isDeck ? '#1E3A2A' : '#182C3F');
            c.strokeRect(cx0, gy, cw, 5.6, isDeck ? '#59BF40' : '#66C0F4', 0.22);
            const chPt = fitPdfFontPt(ch, 5.4, 4.0, mmToPt(cw - 1.2), true);
            c.drawText(ch, cx0 + cw / 2, gy + 3.8, chPt, {
              bold: true,
              color: isDeck ? '#A7F3D0' : '#E0F2FE',
              align: 'center'
            });
          });
        }

        if (showSysReq) {
          const ty = showChips ? gy + 7.2 : gy;
          const th = showChips ? gh - 7.2 : gh;
          c.fillRect(padX, ty, innerW, th, '#0E1621');
          c.fillRect(padX, ty, innerW, 5.2, '#1A2D42');
          c.strokeRect(padX, ty, innerW, th, '#3B6E8C', 0.25);

          const colW = (innerW - 6) / 2;
          c.drawText('MINIMUM SYSTEM REQUIREMENTS', padX + 2.5, ty + 3.6, 5.8, { bold: true, color: '#66C0F4' });
          c.drawText('RECOMMENDED SPECIFICATIONS', padX + 3.5 + colW, ty + 3.6, 5.8, { bold: true, color: '#66C0F4' });

          const rows = [
            ['OS:', state.sysReqMin?.os, state.sysReqRec?.os],
            ['CPU:', state.sysReqMin?.cpu, state.sysReqRec?.cpu],
            ['MEM:', state.sysReqMin?.ram, state.sysReqRec?.ram],
            ['GPU:', state.sysReqMin?.gpu, state.sysReqRec?.gpu],
            ['DISK:', state.sysReqMin?.storage, state.sysReqRec?.storage]
          ];
          rows.forEach(([lbl, vMin, vRec], rIdx) => {
            const ry = ty + 9.2 + rIdx * 4.3;
            c.drawText(lbl, padX + 2.5, ry, 5.4, { bold: true, color: '#94A3B8' });
            c.drawText(lbl, padX + 3.5 + colW, ry, 5.4, { bold: true, color: '#94A3B8' });

            const minPt = fitPdfFontPt(vMin || '-', 5.4, 4.1, mmToPt(colW - 10), false);
            c.drawText(vMin || '-', padX + 11.0, ry, minPt, { color: '#F1F5F9' });

            const recPt = fitPdfFontPt(vRec || '-', 5.4, 4.1, mmToPt(colW - 10), false);
            c.drawText(vRec || '-', padX + 12.0 + colW, ry, recPt, { color: '#F1F5F9' });
          });
        }
      }
    }
  }

  // Footer: ESRB Full Box + Gift / Barcode Box
  if (hasFooterBoxes) {
    const fGap = 2.8;
    const esrbFullW = showBackEsrb && showGiftBox ? innerW * 0.47 : innerW * 0.52;
    const giftW = showBackEsrb && showGiftBox ? innerW - esrbFullW - fGap : innerW * 0.56;

    if (showBackEsrb) {
      c.drawEsrb(padX, footerY, esrbFullW, footerBoxH, state.esrb, state.esrbDescriptors, state.esrbInteract, true);
    }

    if (showGiftBox) {
      const gx = showBackEsrb ? padX + esrbFullW + fGap : padX + innerW - giftW;
      const showHeader = vis.giftHeader !== false;
      const showCode = vis.giftCode !== false;
      const showToFrom = vis.giftToFrom !== false;

      c.fillRect(gx, footerY, giftW, footerBoxH, '#FFFFFF');
      c.strokeRect(gx, footerY, giftW, footerBoxH, '#1E293B', 0.3);
      if (showHeader) {
        c.fillRect(gx, footerY, giftW, 4.8, '#141821');
        const gbTitle = state.giftBadgeText || 'DIGITAL GAME GIFT — NOT FOR RESALE';
        const gbPt = fitPdfFontPt(gbTitle, 5.6, 4.2, mmToPt(giftW - 3), true);
        c.drawText(gbTitle, gx + giftW / 2, footerY + 3.3, gbPt, {
          bold: true,
          color: '#FFFFFF',
          align: 'center'
        });
      }

      if (state.giftMode === 'barcode') {
        const { digits, bits } = encodeUpcBars(state.barcodeDigits);
        const barW = giftW * 0.80;
        const barX = gx + giftW * 0.10;
        const modW = barW / bits.length;
        const topOff = showHeader ? 6.2 : 2.2;
        const barH = footerBoxH - topOff - 4.0;
        for (let i = 0; i < bits.length; i++) {
          if (bits[i] === '1') {
            c.fillRect(barX + i * modW, footerY + topOff, modW * 1.04, barH, '#000000');
          }
        }
        c.drawText(
          `${digits[0]}  ${digits.slice(1, 6)}  ${digits.slice(6, 11)}  ${digits[11]}`,
          gx + giftW / 2,
          footerY + footerBoxH - 1.2,
          6.2,
          { mono: true, color: '#000000', align: 'center' }
        );
      } else {
        const bodyTop = footerY + (showHeader ? 4.8 : 0.8);
        const bodyH = footerBoxH - (showHeader ? 4.8 : 0.8);
        if (showCode) {
          const cbH = showToFrom ? 6.8 : 9.2;
          const cbY = showToFrom ? bodyTop + 1.8 : bodyTop + (bodyH - cbH) / 2;
          c.fillRect(gx + 2.4, cbY, giftW - 4.8, cbH, '#F1F5F9');
          c.strokeRect(gx + 2.4, cbY, giftW - 4.8, cbH, '#CBD5E1', 0.22);
          const codeTxt = (state.giftCode || '').trim() || 'WRITE OR PASTE GIFT CODE';
          const cPt = fitPdfFontPt(codeTxt, 6.8, 4.8, mmToPt(giftW - 7), true);
          c.drawText(codeTxt, gx + giftW / 2, cbY + cbH * 0.65, cPt, {
            mono: true,
            color: '#0F172A',
            align: 'center'
          });
        }
        if (showToFrom) {
          const toY = showCode ? footerY + footerBoxH - 2.6 : bodyTop + bodyH * 0.56;
          c.drawText('TO:', gx + 2.6, toY, 5.2, { bold: true, color: '#334155' });
          if (state.giftTo) {
            c.drawText(state.giftTo, gx + 7.2, toY, 5.4, { bold: true, color: '#0F172A' });
          } else {
            c.setStrokeHex('#94A3B8', 0.22);
            c.ops.push(`${fmt(c.x(gx + 7.0))} ${fmt(c.y(toY + 0.3))} m ${fmt(c.x(gx + giftW * 0.48))} ${fmt(c.y(toY + 0.3))} l S`);
          }

          c.drawText('FROM:', gx + giftW * 0.52, toY, 5.2, { bold: true, color: '#334155' });
          if (state.giftFrom) {
            c.drawText(state.giftFrom, gx + giftW * 0.52 + 8.0, toY, 5.4, { bold: true, color: '#0F172A' });
          } else {
            c.setStrokeHex('#94A3B8', 0.22);
            c.ops.push(`${fmt(c.x(gx + giftW * 0.52 + 7.8))} ${fmt(c.y(toY + 0.3))} m ${fmt(c.x(gx + giftW - 2.6))} ${fmt(c.y(toY + 0.3))} l S`);
          }
        }
      }
    }
  }

  // Legal line
  if (showLegal) {
    const legalBaseY = footerY + (hasFooterBoxes ? footerBoxH + 2.8 : 2.8);
    const legalLines = wrapPdfText(legalContent, 4.8, mmToPt(innerW), false).slice(0, 2);
    legalLines.forEach((ln, idx) => {
      c.drawText(ln, padX, legalBaseY + idx * 2.2, 4.8, { color: '#94A3B8' });
    });
  }

  /* ==================== 2. SPINE PANEL (spineX .. frontX) ==================== */
  const spineStyle =
    platform.spineStyles.find((s) => s.id === state.spineStyle) || platform.spineStyles[0];
  c.fillRect(spineX, 0, spineW, H, spineStyle.bg);

  if (platform.id === 'switch2') {
    const jcW = 2.6;
    const jcGap = 0.6;
    const totalW = jcW * 2 + jcGap;
    const leftX = spineX + (spineW - totalW) / 2;
    c.strokeRect(leftX, 4.8, jcW, 5.6, spineStyle.fg, 0.45);
    c.fillRect(leftX + jcW + jcGap, 4.8, jcW, 5.6, spineStyle.fg);
    c.drawText('2', spineX + spineW / 2, 15.2, 10.0, { bold: true, color: spineStyle.fg, align: 'center' });
  } else if (platform.id === 'xbox') {
    if (spineStyle.id === 'dark') {
      c.fillRect(spineX, 0, spineW, platform.frontBannerMm, '#107C10');
    }
    c.drawXboxSphere(spineX + spineW / 2, platform.frontBannerMm / 2, 3.8, '#FFFFFF', '#107C10');
  } else if (platform.id === 'ps5') {
    c.fillRect(spineX, 0, spineW, platform.frontBannerMm, '#00439C');
    c.drawText('PS5', spineX + spineW / 2, platform.frontBannerMm / 2 + 2.2, 11.0, {
      bold: true,
      color: '#FFFFFF',
      align: 'center'
    });
  } else {
    c.drawSteamMark(spineX + spineW / 2, platform.frontBannerMm / 2, 3.8, spineStyle.fg, spineStyle.bg);
  }

  const spineFullTitle = (state.subtitle ? `${state.title} — ${state.subtitle}` : state.title || 'GAME TITLE').toUpperCase();
  const maxSpinePt = mmToPt(H - 48);
  const spineFontPt = fitPdfFontPt(spineFullTitle, mmToPt(spineW * 0.42), 6.5, maxSpinePt, true);
  const rotRad = state.spineOrientation === 'bottom-up' ? Math.PI / 2 : -Math.PI / 2;
  c.drawRotatedText(spineFullTitle, spineX + spineW / 2, H / 2, rotRad, spineFontPt, {
    bold: true,
    color: spineStyle.fg
  });

  const botSpineText =
    platform.id === 'switch2'
      ? 'Nintendo'
      : platform.id === 'xbox'
      ? 'SERIES X|S'
      : platform.id === 'ps5'
      ? 'PS5'
      : 'STEAM PC';
  c.drawRotatedText(botSpineText, spineX + spineW / 2, H - 11.5, -Math.PI / 2, 6.8, {
    bold: true,
    color: spineStyle.fg
  });

  /* ==================== 3. FRONT PANEL (frontX .. W) ==================== */
  const bannerMm = platform.frontBannerMm;
  const artY = bannerMm;
  const artH = H - bannerMm;

  if (embedded.frontArt) {
    c.drawImageCover(embedded.frontArt, frontX, artY, panelW, artH, state.frontArtTransform);
  } else {
    c.drawProceduralScene(frontX, artY, panelW, artH, state.artTheme, 0, accent);
  }

  // Subtle bottom readability band
  const dim = Math.max(0, Math.min(0.85, Number(state.frontArtTransform?.dim ?? 0.22)));
  if (dim > 0) {
    c.save();
    c.setAlpha(Math.min(0.65, dim * 1.6), 1);
    c.fillRect(frontX, H - artH * 0.38, panelW, artH * 0.38, '#070A12');
    c.restore();
  }

  // Top Platform Front Banner
  if (platform.id === 'switch2') {
    c.fillRect(frontX, 0, panelW, bannerMm, '#E60012');
    c.strokeRect(frontX + 5.5, 4.0, 4.0, 9.2, '#FFFFFF', 0.65);
    c.fillRect(frontX + 10.3, 4.0, 4.0, 9.2, '#FFFFFF');
    c.fillCircle(frontX + 7.5, 7.2, 0.85, '#FFFFFF');
    c.fillCircle(frontX + 12.3, 9.8, 0.85, '#E60012');
    c.drawText('2', frontX + 16.2, 12.6, 22, { bold: true, color: '#FFFFFF' });
    c.drawText('NINTENDO', frontX + 23.2, 7.8, 8.5, { bold: true, color: '#FFFFFF' });
    c.drawText('SWITCH 2', frontX + 23.2, 13.0, 12.2, { bold: true, color: '#FFFFFF' });

    if (state.frontCallout) {
      const pillW = Math.min(40, measureHelveticaWidthPt(state.frontCallout.toUpperCase(), 6.5, true) / mmToPt(1) + 5);
      c.save();
      c.roundRectPath(frontX + panelW - 5.5 - pillW, 5.2, pillW, 7.0, 3.5);
      c.setFillHex('#FFFFFF');
      c.push('f');
      c.restore();
      c.drawText(state.frontCallout.toUpperCase(), frontX + panelW - 5.5 - pillW / 2, 9.8, 6.4, {
        bold: true,
        color: '#E60012',
        align: 'center'
      });
    }
  } else if (platform.id === 'xbox') {
    c.fillRect(frontX, 0, panelW, bannerMm, '#107C10');
    // Angled Series X|S dark right-side tab
    const tabLeft = frontX + panelW * 0.50;
    c.setFillHex('#14171A');
    c.ops.push(
      `${fmt(c.x(tabLeft))} ${fmt(c.y(0))} m ${fmt(c.x(frontX + panelW))} ${fmt(c.y(0))} l ${fmt(
        c.x(frontX + panelW)
      )} ${fmt(c.y(bannerMm))} l ${fmt(c.x(tabLeft + 5.5))} ${fmt(c.y(bannerMm))} l h f`
    );
    c.drawXboxSphere(frontX + 10.8, bannerMm / 2, 4.6, '#FFFFFF', '#107C10');
    c.drawText('XBOX', frontX + 17.6, bannerMm / 2 + 2.5, 17.5, { bold: true, color: '#FFFFFF' });
    c.drawText('XBOX SERIES X|S  •  XBOX ONE', frontX + panelW - 5.5, bannerMm / 2 + 1.4, 7.6, {
      bold: true,
      color: '#FFFFFF',
      align: 'right'
    });
  } else if (platform.id === 'ps5') {
    c.fillRect(frontX, 0, panelW, bannerMm, '#FFFFFF');
    c.fillRect(frontX, bannerMm - 1.55, panelW, 1.55, '#00439C');
    c.fillRect(frontX + 6.0, 3.3, 11.2, 9.4, '#00439C');
    c.drawText('PS', frontX + 11.6, 9.6, 9.5, { bold: true, color: '#FFFFFF', align: 'center' });
    c.drawText('PS5', frontX + 20.5, 10.6, 18.0, { bold: true, color: '#0B1324' });
    c.drawText('PLAYSTATION 5', frontX + 37.5, 10.1, 7.0, { bold: true, color: '#475569' });

    if (state.frontCallout) {
      const pillW = Math.min(40, measureHelveticaWidthPt(state.frontCallout.toUpperCase(), 6.5, true) / mmToPt(1) + 5);
      c.save();
      c.roundRectPath(frontX + panelW - 5.5 - pillW, 4.8, pillW, 6.8, 3.4);
      c.setFillHex('#00439C');
      c.push('f');
      c.restore();
      c.drawText(state.frontCallout.toUpperCase(), frontX + panelW - 5.5 - pillW / 2, 9.4, 6.2, {
        bold: true,
        color: '#FFFFFF',
        align: 'center'
      });
    }
  } else {
    c.fillRect(frontX, 0, panelW, bannerMm, '#171A21');
    c.fillRect(frontX, bannerMm - 0.7, panelW, 0.7, '#66C0F4');
    c.drawSteamMark(frontX + 10.8, bannerMm * 0.48, 4.7, '#FFFFFF', '#171A21');
    c.drawText('STEAM', frontX + 17.6, 9.6, 16.5, { bold: true, color: '#FFFFFF' });
    c.drawText('PC / MAC DIGITAL EDITION', frontX + 17.8, 13.8, 6.8, { bold: true, color: '#94A3B8' });

    if (state.frontCallout) {
      const cw = 38;
      c.fillRect(frontX + panelW - 5.5 - cw, 4.8, cw, 7.4, '#1E293B');
      c.strokeRect(frontX + panelW - 5.5 - cw, 4.8, cw, 7.4, '#66C0F4', 0.28);
      c.fillCircle(frontX + panelW - 5.5 - cw + 3.4, 8.5, 1.3, '#59BF40');
      const fcPt = fitPdfFontPt(state.frontCallout.toUpperCase(), 6.2, 4.6, mmToPt(cw - 7), true);
      c.drawText(state.frontCallout.toUpperCase(), frontX + panelW - 5.5 - cw + 6.2, 9.7, fcPt, {
        bold: true,
        color: '#FFFFFF'
      });
    }
  }

  // Front Title Logo or Typography
  const tScale = Math.max(0.55, Math.min(1.5, Number(state.titleScale) || 1.0));
  const titleCY =
    state.titlePosition === 'top'
      ? artY + artH * 0.25
      : state.titlePosition === 'center'
      ? artY + artH * 0.48
      : artY + artH * 0.69;

  if (embedded.titleLogo) {
    const lw = panelW * 0.80 * tScale;
    const lh = artH * 0.26 * tScale;
    c.drawImageContain(embedded.titleLogo, frontX + (panelW - lw) / 2, titleCY - lh / 2, lw, lh);
  } else if (state.showFrontTitle !== false && state.title) {
    if (state.editionBadge) {
      const eb = state.editionBadge.toUpperCase();
      const ebW = Math.min(panelW - 16, measureHelveticaWidthPt(eb, 6.8, true) / mmToPt(1) + 6);
      c.fillRect(frontX + (panelW - ebW) / 2, titleCY - 14.5, ebW, 4.6, '#0F172A');
      c.strokeRect(frontX + (panelW - ebW) / 2, titleCY - 14.5, ebW, 4.6, accent, 0.28);
      c.drawText(eb, frontX + panelW / 2, titleCY - 11.2, 6.5, {
        bold: true,
        color: accent,
        align: 'center'
      });
    }

    const tPt = fitPdfFontPt(
      state.title.toUpperCase(),
      (panelW > 110 ? 28 : 23) * tScale,
      12,
      mmToPt(panelW - 12),
      true
    );
    // Subtle dark drop shadow offset
    c.drawText(state.title.toUpperCase(), frontX + panelW / 2 + 0.45, titleCY + 0.55, tPt, {
      bold: true,
      color: '#05070C',
      align: 'center'
    });
    c.drawText(state.title.toUpperCase(), frontX + panelW / 2, titleCY, tPt, {
      bold: true,
      color: '#FFFFFF',
      align: 'center'
    });

    if (state.subtitle) {
      c.fillRect(frontX + panelW * 0.24, titleCY + 3.0, panelW * 0.52, 0.65, accent);
      const subPt = fitPdfFontPt(state.subtitle.toUpperCase(), 8.8 * tScale, 6.0, mmToPt(panelW - 14), true);
      c.drawText(state.subtitle.toUpperCase(), frontX + panelW / 2, titleCY + 7.5, subPt, {
        bold: true,
        color: '#F1F5F9',
        align: 'center'
      });
    }
  }

  // Front Bottom-Left ESRB Badge
  c.drawEsrb(frontX + 5.5, H - 5.5 - 16.0, 11.5, 16.0, state.esrb, '', '', false);

  // Front Bottom-Right Publisher Pill
  if (state.publisher) {
    const pub = state.publisher.toUpperCase();
    const pubPt = fitPdfFontPt(pub, 7.2, 5.2, mmToPt(panelW * 0.48), true);
    const pw = measureHelveticaWidthPt(pub, pubPt, true) / mmToPt(1) + 5.0;
    c.fillRect(frontX + panelW - 5.5 - pw, H - 5.5 - 5.8, pw, 5.8, '#0F141E');
    c.strokeRect(frontX + panelW - 5.5 - pw, H - 5.5 - 5.8, pw, 5.8, '#64748B', 0.25);
    c.drawText(pub, frontX + panelW - 5.5 - pw / 2, H - 5.5 - 1.9, pubPt, {
      bold: true,
      color: '#FFFFFF',
      align: 'center'
    });
  }

  c.restore(); // end insert clip

  // Exterior crop marks, spine fold guides, and physical 50 mm scale check ruler
  const guides = buildExteriorPrintGuidesOps(builder, placement, {
    includeCropMarks: state.includeCropMarks !== false,
    includeFoldGuides: state.includeFoldGuides !== false,
    includeScaleRuler: state.includeScaleRuler !== false
  });
  if (guides) c.ops.push(guides);

  return builder.finalize({
    pageWidthPt: placement.pageWidthPt,
    pageHeightPt: placement.pageHeightPt,
    trimBoxPt: placement.trimBoxPt,
    contentStreamString: c.ops.join('\n'),
    title: `${state.title || 'Game Cover'} — ${platform.name} Box Cover (100% Scale)`,
    subject: `${platform.name} ${platform.widthMm}x${platform.heightMm}mm 100%-Scale Printable Cover`
  });
}

module.exports = {
  generateCoverPdfBuffer
};
