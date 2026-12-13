/**
 * Zero-dependency PDF 1.6 binary writer & physical dimension verifier.
 * Works identically in modern browsers and Node.js.
 *
 * Guarantees:
 * - Exact physical MediaBox & TrimBox dimensions (1 mm = 72 / 25.4 pt)
 * - /ViewerPreferences << /PrintScaling /None >> so PDF viewers default to 100% Actual Size
 * - Crisp vector corner crop marks, spine fold score ticks, and 50 mm / 2 in calibration ruler
 */
(function (root, factory) {
  const specs =
    typeof module === 'object' && module.exports
      ? require('./specs.js')
      : root.GameBoxSpecs;
  const api = factory(specs);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.GameBoxPdf = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Specs) {
  'use strict';

  const { mmToPt, ptToMm, PLATFORMS, SHEETS } = Specs;

  function fmt(n) {
    const v = Math.abs(n) < 1e-7 ? 0 : n;
    return Number(v.toFixed(4)).toString();
  }

  /**
   * Escapes a string for PDF literal string (...) syntax, converting to WinAnsi-safe bytes.
   */
  function pdfEscapeString(str) {
    const s = String(str ?? '')
      .replace(/\u2022/g, '\x95') // bullet • in WinAnsiEncoding
      .replace(/\u2013/g, '\x96') // en-dash –
      .replace(/\u2014/g, '\x97') // em-dash —
      .replace(/\u2018|\u2019/g, "'")
      .replace(/\u201C|\u201D/g, '"')
      .replace(/\u00D7/g, '\xD7') // ×
      .replace(/\u00A9/g, '\xA9') // ©
      .replace(/\u00AE/g, '\xAE') // ®
      .replace(/\u2122/g, '\x99'); // ™

    let out = '(';
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      if (code === 0x28 || code === 0x29 || code === 0x5c) {
        out += '\\' + String.fromCharCode(code);
      } else if (code === 0x0a) {
        out += '\\n';
      } else if (code === 0x0d) {
        out += '\\r';
      } else if (code >= 32 && code <= 126) {
        out += String.fromCharCode(code);
      } else if (code <= 255) {
        out += '\\' + code.toString(8).padStart(3, '0');
      } else {
        out += '?';
      }
    }
    out += ')';
    return out;
  }

  function hexToRgb01(hex) {
    const clean = String(hex || '#000000').replace('#', '').trim();
    const full =
      clean.length === 3
        ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
        : clean.padEnd(6, '0').slice(0, 6);
    const num = parseInt(full, 16) || 0;
    return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
  }

  function encodeLatin1(str) {
    const arr = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
      arr[i] = str.charCodeAt(i) & 0xff;
    }
    return arr;
  }

  function concatUint8Arrays(chunks) {
    let total = 0;
    for (const c of chunks) total += c.byteLength;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  }

  function dataUrlToUint8Array(dataUrl) {
    const commaIdx = dataUrl.indexOf(',');
    const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  /**
   * Low-level PDF 1.6 file builder supporting binary image streams, fonts, and ExtGStates.
   */
  class PdfBinaryBuilder {
    constructor() {
      this.objects = []; // index 0 => obj 1
      this.fonts = new Map();
      this.alphaStates = new Map();
      this.images = [];
    }

    addObject(dictOrContent, streamBytes = null) {
      const id = this.objects.length + 1;
      this.objects.push({ id, dictOrContent, streamBytes });
      return id;
    }

    updateObject(id, dictOrContent, streamBytes = null) {
      this.objects[id - 1] = { id, dictOrContent, streamBytes };
    }

    ensureFont(baseFont) {
      if (this.fonts.has(baseFont)) return this.fonts.get(baseFont);
      const tag = `F${this.fonts.size + 1}`;
      const objId = this.addObject(
        `<< /Type /Font /Subtype /Type1 /BaseFont /${baseFont} /Encoding /WinAnsiEncoding >>`
      );
      const entry = { tag, objId, baseFont };
      this.fonts.set(baseFont, entry);
      return entry;
    }

    ensureAlpha(fillAlpha = 1, strokeAlpha = 1) {
      const key = `${fmt(fillAlpha)}_${fmt(strokeAlpha)}`;
      if (this.alphaStates.has(key)) return this.alphaStates.get(key);
      const tag = `GS${this.alphaStates.size + 1}`;
      const objId = this.addObject(
        `<< /Type /ExtGState /ca ${fmt(fillAlpha)} /CA ${fmt(strokeAlpha)} >>`
      );
      const entry = { tag, objId };
      this.alphaStates.set(key, entry);
      return entry;
    }

    addJpegImage(jpegBytes, widthPx, heightPx, colorSpace = 'DeviceRGB') {
      const tag = `Im${this.images.length + 1}`;
      const objId = this.addObject(
        `<< /Type /XObject /Subtype /Image /Width ${Math.round(widthPx)} /Height ${Math.round(
          heightPx
        )} /ColorSpace /${colorSpace} /BitsPerComponent 8 /Filter /DCTDecode /Interpolate true /Length ${
          jpegBytes.byteLength
        } >>`,
        jpegBytes
      );
      const entry = { tag, objId, widthPx, heightPx };
      this.images.push(entry);
      return entry;
    }

    addFlateRgbImage(deflatedRgbBytes, widthPx, heightPx, deflatedAlphaBytes = null) {
      let smaskClause = '';
      if (deflatedAlphaBytes) {
        const maskId = this.addObject(
          `<< /Type /XObject /Subtype /Image /Width ${Math.round(widthPx)} /Height ${Math.round(
            heightPx
          )} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Interpolate true /Length ${
            deflatedAlphaBytes.byteLength
          } >>`,
          deflatedAlphaBytes
        );
        smaskClause = ` /SMask ${maskId} 0 R`;
      }
      const tag = `Im${this.images.length + 1}`;
      const objId = this.addObject(
        `<< /Type /XObject /Subtype /Image /Width ${Math.round(widthPx)} /Height ${Math.round(
          heightPx
        )} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Interpolate true${smaskClause} /Length ${
          deflatedRgbBytes.byteLength
        } >>`,
        deflatedRgbBytes
      );
      const entry = { tag, objId, widthPx, heightPx };
      this.images.push(entry);
      return entry;
    }

    finalize({
      pageWidthPt,
      pageHeightPt,
      trimBoxPt,
      contentStreamString,
      title = 'Game Box Cover Insert',
      subject = '100%-Scale 300 DPI Printable Game Box Cover Insert'
    }) {
      const contentBytes = encodeLatin1(contentStreamString);
      const contentId = this.addObject(
        `<< /Length ${contentBytes.byteLength} >>`,
        contentBytes
      );

      const fontEntries = Array.from(this.fonts.values())
        .map((f) => `/${f.tag} ${f.objId} 0 R`)
        .join(' ');
      const gsEntries = Array.from(this.alphaStates.values())
        .map((g) => `/${g.tag} ${g.objId} 0 R`)
        .join(' ');
      const imgEntries = this.images.map((im) => `/${im.tag} ${im.objId} 0 R`).join(' ');

      const resourcesParts = [];
      if (fontEntries) resourcesParts.push(`/Font << ${fontEntries} >>`);
      if (gsEntries) resourcesParts.push(`/ExtGState << ${gsEntries} >>`);
      if (imgEntries) resourcesParts.push(`/XObject << ${imgEntries} >>`);

      const pagesId = this.addObject('<< >>'); // placeholder
      const mediaBoxStr = `[0 0 ${fmt(pageWidthPt)} ${fmt(pageHeightPt)}]`;
      const trimBoxStr = trimBoxPt
        ? `[${fmt(trimBoxPt[0])} ${fmt(trimBoxPt[1])} ${fmt(trimBoxPt[2])} ${fmt(trimBoxPt[3])}]`
        : mediaBoxStr;

      const pageId = this.addObject(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox ${mediaBoxStr} /TrimBox ${trimBoxStr} /CropBox ${mediaBoxStr} /Resources << ${resourcesParts.join(
          ' '
        )} >> /Contents ${contentId} 0 R >>`
      );

      this.updateObject(
        pagesId,
        `<< /Type /Pages /Kids [${pageId} 0 R] /Count 1 >>`
      );

      const infoId = this.addObject(
        `<< /Title ${pdfEscapeString(title)} /Subject ${pdfEscapeString(
          subject
        )} /Creator (Game Box Maker - 300 DPI 100% Scale PDF Engine) /Producer (Game Box Maker PDF 1.6) >>`
      );

      // /ViewerPreferences << /PrintScaling /None >> instructs Acrobat/Preview/viewers
      // to default to 100% Actual Size (no page shrink/fit scaling).
      const catalogId = this.addObject(
        `<< /Type /Catalog /Pages ${pagesId} 0 R /ViewerPreferences << /PrintScaling /None >> >>`
      );

      const chunks = [];
      let byteOffset = 0;
      const pushStr = (s) => {
        const b = encodeLatin1(s);
        chunks.push(b);
        byteOffset += b.byteLength;
      };
      const pushBytes = (b) => {
        chunks.push(b);
        byteOffset += b.byteLength;
      };

      // PDF 1.6 header + 4 high-bit bytes to signal binary content
      pushStr('%PDF-1.6\n%\xE2\xE3\xCF\xD3\n');

      const offsets = [0];
      for (const obj of this.objects) {
        offsets.push(byteOffset);
        pushStr(`${obj.id} 0 obj\n${obj.dictOrContent}\n`);
        if (obj.streamBytes) {
          pushStr('stream\n');
          pushBytes(obj.streamBytes);
          pushStr('\nendstream\n');
        }
        pushStr('endobj\n');
      }

      const xrefOffset = byteOffset;
      const totalObjs = this.objects.length + 1;
      pushStr(`xref\n0 ${totalObjs}\n`);
      pushStr('0000000000 65535 f \n');
      for (let i = 1; i < totalObjs; i++) {
        pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
      }

      pushStr(
        `trailer\n<< /Size ${totalObjs} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
      );

      return concatUint8Arrays(chunks);
    }
  }

  /**
   * Computes exact page & insert placement coordinates in millimeters and PDF points.
   */
  function computeSheetPlacement(platformId, sheetId) {
    const platform = PLATFORMS[platformId] || PLATFORMS.switch2;
    const sheet = SHEETS[sheetId] || SHEETS.trim;

    const insertWidthMm = platform.widthMm;
    const insertHeightMm = platform.heightMm;

    const pageWidthMm = sheet.isExactTrim ? insertWidthMm : sheet.widthMm;
    const pageHeightMm = sheet.isExactTrim ? insertHeightMm : sheet.heightMm;

    const insertLeftMm = (pageWidthMm - insertWidthMm) / 2;
    // In PDF coordinates, y=0 is bottom. Center vertically; if bottom margin >= 14mm,
    // shift insert up slightly by 2mm so the bottom scale verification ruler has extra room.
    const rawMarginYMm = (pageHeightMm - insertHeightMm) / 2;
    const bottomMm =
      !sheet.isExactTrim && rawMarginYMm >= 11 ? rawMarginYMm + 1.5 : rawMarginYMm;

    return {
      platform,
      sheet,
      pageWidthMm,
      pageHeightMm,
      insertWidthMm,
      insertHeightMm,
      insertLeftMm,
      insertBottomMm: bottomMm,
      insertTopFromBottomMm: bottomMm + insertHeightMm,
      pageWidthPt: mmToPt(pageWidthMm),
      pageHeightPt: mmToPt(pageHeightMm),
      insertWidthPt: mmToPt(insertWidthMm),
      insertHeightPt: mmToPt(insertHeightMm),
      insertLeftPt: mmToPt(insertLeftMm),
      insertBottomPt: mmToPt(bottomMm),
      trimBoxPt: [
        mmToPt(insertLeftMm),
        mmToPt(bottomMm),
        mmToPt(insertLeftMm + insertWidthMm),
        mmToPt(bottomMm + insertHeightMm)
      ]
    };
  }

  /**
   * Generates crisp exterior PDF vector guides (crop marks, spine fold score ticks,
   * and 50 mm / 2 in scale verification bar) strictly OUTSIDE the cover artwork area.
   */
  function buildExteriorPrintGuidesOps(builder, placement, options = {}) {
    if (placement.sheet.isExactTrim) {
      return '';
    }

    const {
      includeCropMarks = true,
      includeFoldGuides = true,
      includeScaleRuler = true
    } = options;

    const fReg = builder.ensureFont('Helvetica');
    const fBold = builder.ensureFont('Helvetica-Bold');

    const x0 = placement.insertLeftPt;
    const y0 = placement.insertBottomPt;
    const x1 = x0 + placement.insertWidthPt;
    const y1 = y0 + placement.insertHeightPt;
    const pageW = placement.pageWidthPt;
    const pageH = placement.pageHeightPt;

    const spineX1 = x0 + mmToPt(placement.platform.panelMm);
    const spineX2 = spineX1 + mmToPt(placement.platform.spineMm);

    const gap = mmToPt(1.5);
    const markLen = mmToPt(6.5);

    const ops = ['q'];

    // 1. Exterior corner trim marks
    if (includeCropMarks) {
      ops.push('0.18 0.20 0.24 RG');
      ops.push('0.45 w');
      ops.push('[] 0 d');

      // Bottom-left
      if (x0 - gap > 1) {
        ops.push(`${fmt(Math.max(1, x0 - gap - markLen))} ${fmt(y0)} m ${fmt(x0 - gap)} ${fmt(y0)} l S`);
      }
      if (y0 - gap > 1) {
        ops.push(`${fmt(x0)} ${fmt(Math.max(1, y0 - gap - markLen))} m ${fmt(x0)} ${fmt(y0 - gap)} l S`);
      }

      // Bottom-right
      if (x1 + gap < pageW - 1) {
        ops.push(`${fmt(x1 + gap)} ${fmt(y0)} m ${fmt(Math.min(pageW - 1, x1 + gap + markLen))} ${fmt(y0)} l S`);
      }
      if (y0 - gap > 1) {
        ops.push(`${fmt(x1)} ${fmt(Math.max(1, y0 - gap - markLen))} m ${fmt(x1)} ${fmt(y0 - gap)} l S`);
      }

      // Top-left
      if (x0 - gap > 1) {
        ops.push(`${fmt(Math.max(1, x0 - gap - markLen))} ${fmt(y1)} m ${fmt(x0 - gap)} ${fmt(y1)} l S`);
      }
      if (y1 + gap < pageH - 1) {
        ops.push(`${fmt(x0)} ${fmt(y1 + gap)} m ${fmt(x0)} ${fmt(Math.min(pageH - 1, y1 + gap + markLen))} l S`);
      }

      // Top-right
      if (x1 + gap < pageW - 1) {
        ops.push(`${fmt(x1 + gap)} ${fmt(y1)} m ${fmt(Math.min(pageW - 1, x1 + gap + markLen))} ${fmt(y1)} l S`);
      }
      if (y1 + gap < pageH - 1) {
        ops.push(`${fmt(x1)} ${fmt(y1 + gap)} m ${fmt(x1)} ${fmt(Math.min(pageH - 1, y1 + gap + markLen))} l S`);
      }
    }

    // 2. Spine fold score ticks (top & bottom margins)
    if (includeFoldGuides) {
      ops.push('0.35 0.38 0.44 RG');
      ops.push('0.45 w');
      ops.push('[1.8 1.4] 0 d');

      if (y1 + gap < pageH - 2) {
        const topEnd = Math.min(pageH - 2, y1 + gap + mmToPt(3.4));
        ops.push(`${fmt(spineX1)} ${fmt(y1 + gap)} m ${fmt(spineX1)} ${fmt(topEnd)} l S`);
        ops.push(`${fmt(spineX2)} ${fmt(y1 + gap)} m ${fmt(spineX2)} ${fmt(topEnd)} l S`);
      }
      if (y0 - gap > 2) {
        const botEnd = Math.max(2, y0 - gap - mmToPt(3.2));
        ops.push(`${fmt(spineX1)} ${fmt(botEnd)} m ${fmt(spineX1)} ${fmt(y0 - gap)} l S`);
        ops.push(`${fmt(spineX2)} ${fmt(botEnd)} m ${fmt(spineX2)} ${fmt(y0 - gap)} l S`);
      }
      ops.push('[] 0 d');

      // Top margin metadata header if room >= 7.5 mm
      const topMarginMm = placement.pageHeightMm - placement.insertTopFromBottomMm;
      if (topMarginMm >= 7.5) {
        const labelY = y1 + mmToPt(5.6);
        ops.push('0.28 0.31 0.36 rg');
        ops.push(
          `BT /${fBold.tag} 6.0 Tf ${fmt(x0)} ${fmt(labelY)} Td ${pdfEscapeString(
            `${placement.platform.name.toUpperCase()}  —  ${placement.platform.widthMm} x ${placement.platform.heightMm} mm (${placement.platform.displayInches})  |  SPINE: ${placement.platform.spineMm} mm`
          )} Tj ET`
        );
        const foldCenterX = (spineX1 + spineX2) / 2 - mmToPt(5.8);
        ops.push(
          `BT /${fBold.tag} 5.2 Tf ${fmt(foldCenterX)} ${fmt(labelY)} Td (SPINE FOLD) Tj ET`
        );
      }
    }

    // 3. Physical 50 mm + 2 inch calibration ruler in bottom margin (if bottom margin >= 8 mm)
    if (includeScaleRuler && placement.insertBottomMm >= 8.0) {
      const rulerX = x0;
      const rulerY = Math.max(mmToPt(3.8), y0 - mmToPt(8.4));
      const bar50Pt = mmToPt(50);
      const bar2InPt = mmToPt(50.8); // 2.00 inches = 50.8 mm

      ops.push('0.18 0.20 0.24 RG 0.18 0.20 0.24 rg 0.55 w [] 0 d');
      // Base horizontal line from 0 to 50.8 mm
      ops.push(`${fmt(rulerX)} ${fmt(rulerY)} m ${fmt(rulerX + bar2InPt)} ${fmt(rulerY)} l S`);

      // Every 10 mm major tick, every 5 mm medium tick
      for (let mm = 0; mm <= 50; mm += 5) {
        const tx = rulerX + mmToPt(mm);
        const th = mm % 10 === 0 ? mmToPt(2.2) : mmToPt(1.2);
        ops.push(`${fmt(tx)} ${fmt(rulerY)} m ${fmt(tx)} ${fmt(rulerY + th)} l S`);
      }

      // 2.0 inch tick at 50.8 mm
      ops.push('0.80 0.12 0.16 RG');
      ops.push(
        `${fmt(rulerX + bar2InPt)} ${fmt(rulerY - mmToPt(0.8))} m ${fmt(
          rulerX + bar2InPt
        )} ${fmt(rulerY + mmToPt(2.4))} l S`
      );

      ops.push('0.22 0.25 0.30 rg');
      ops.push(
        `BT /${fBold.tag} 5.6 Tf ${fmt(rulerX)} ${fmt(rulerY - mmToPt(2.5))} Td (0 mm) Tj ET`
      );
      ops.push(
        `BT /${fBold.tag} 5.6 Tf ${fmt(rulerX + bar50Pt - mmToPt(6.5))} ${fmt(
          rulerY - mmToPt(2.5)
        )} Td (50 mm) Tj ET`
      );
      ops.push(
        `BT /${fReg.tag} 5.6 Tf ${fmt(rulerX + bar2InPt + mmToPt(3.0))} ${fmt(
          rulerY + mmToPt(0.2)
        )} Td ${pdfEscapeString(
          'SCALE CHECK: Bar MUST measure 50.0 mm (red tick = 2.00 in / 50.8 mm). Print at 100% / Actual Size (Do NOT Fit to Page).'
        )} Tj ET`
      );
    }

    ops.push('Q');
    return ops.join('\n');
  }

  /**
   * Builds a complete 100%-scale printable PDF from a 300 DPI rendered Canvas JPEG byte array.
   */
  function buildPdfFromCanvasJpeg({
    jpegBytes,
    pixelWidth,
    pixelHeight,
    platformId = 'switch2',
    sheetId = 'letter',
    includeCropMarks = true,
    includeFoldGuides = true,
    includeScaleRuler = true,
    gameTitle = 'Game Cover'
  }) {
    const placement = computeSheetPlacement(platformId, sheetId);
    const builder = new PdfBinaryBuilder();

    const coverImg = builder.addJpegImage(jpegBytes, pixelWidth, pixelHeight, 'DeviceRGB');

    const streamParts = [];

    // White sheet background when printing on a larger sheet
    if (!placement.sheet.isExactTrim) {
      streamParts.push(
        `q 1 1 1 rg 0 0 ${fmt(placement.pageWidthPt)} ${fmt(placement.pageHeightPt)} re f Q`
      );
    }

    // Place 300 DPI cover image at exact 1:1 physical millimeters (in PDF points)
    streamParts.push(
      `q ${fmt(placement.insertWidthPt)} 0 0 ${fmt(placement.insertHeightPt)} ${fmt(
        placement.insertLeftPt
      )} ${fmt(placement.insertBottomPt)} cm /${coverImg.tag} Do Q`
    );

    // Exterior crop marks, spine fold guides, and physical 50 mm scale check ruler
    const guides = buildExteriorPrintGuidesOps(builder, placement, {
      includeCropMarks,
      includeFoldGuides,
      includeScaleRuler
    });
    if (guides) streamParts.push(guides);

    return builder.finalize({
      pageWidthPt: placement.pageWidthPt,
      pageHeightPt: placement.pageHeightPt,
      trimBoxPt: placement.trimBoxPt,
      contentStreamString: streamParts.join('\n'),
      title: `${gameTitle} — ${placement.platform.name} Box Cover (100% Scale)`,
      subject: `${placement.platform.name} ${placement.platform.widthMm}x${placement.platform.heightMm}mm 300 DPI Printable Cover`
    });
  }

  /**
   * Parses a generated PDF byte buffer to verify exact physical MediaBox, TrimBox,
   * PrintScaling /None flag, and embedded image pixel resolution.
   */
  function verifyPdfBytes(pdfBytes) {
    let headerText = '';
    // Scan only ASCII-safe structure segments (headers/dicts); objects are short except streams
    const maxScan = pdfBytes.byteLength;
    const chars = new Array(Math.min(maxScan, 8192));
    for (let i = 0; i < chars.length; i++) chars[i] = String.fromCharCode(pdfBytes[i]);
    headerText = chars.join('');

    // Extract tail + object headers by scanning for << ... >> blocks
    let tailStart = Math.max(0, pdfBytes.byteLength - 16384);
    let tailText = '';
    for (let i = tailStart; i < pdfBytes.byteLength; i++) {
      tailText += String.fromCharCode(pdfBytes[i]);
    }
    const combined = headerText + '\n' + tailText;

    const isPdf = headerText.startsWith('%PDF-1.');
    const hasNoPrintScaling = /\/PrintScaling\s*\/None/.test(combined);
    const mediaMatch = combined.match(
      /\/MediaBox\s*\[\s*([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s*\]/
    );
    const trimMatch = combined.match(
      /\/TrimBox\s*\[\s*([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)\s*\]/
    );
    const imgMatch = headerText.match(/\/Subtype\s*\/Image[^>]*?\/Width\s+(\d+)\s+\/Height\s+(\d+)/);

    const mediaWidthMm = mediaMatch ? ptToMm( parseFloat(mediaMatch[3]) - parseFloat(mediaMatch[1]) ) : null;
    const mediaHeightMm = mediaMatch ? ptToMm( parseFloat(mediaMatch[4]) - parseFloat(mediaMatch[2]) ) : null;
    const trimWidthMm = trimMatch ? ptToMm( parseFloat(trimMatch[3]) - parseFloat(trimMatch[1]) ) : null;
    const trimHeightMm = trimMatch ? ptToMm( parseFloat(trimMatch[4]) - parseFloat(trimMatch[2]) ) : null;

    return {
      validPdf: isPdf && tailText.includes('%%EOF'),
      byteLength: pdfBytes.byteLength,
      printScalingNone: hasNoPrintScaling,
      mediaWidthMm: mediaWidthMm !== null ? Number(mediaWidthMm.toFixed(2)) : null,
      mediaHeightMm: mediaHeightMm !== null ? Number(mediaHeightMm.toFixed(2)) : null,
      trimWidthMm: trimWidthMm !== null ? Number(trimWidthMm.toFixed(2)) : null,
      trimHeightMm: trimHeightMm !== null ? Number(trimHeightMm.toFixed(2)) : null,
      embeddedImagePx: imgMatch
        ? { width: Number(imgMatch[1]), height: Number(imgMatch[2]) }
        : null
    };
  }

  return {
    fmt,
    pdfEscapeString,
    hexToRgb01,
    encodeLatin1,
    dataUrlToUint8Array,
    PdfBinaryBuilder,
    computeSheetPlacement,
    buildExteriorPrintGuidesOps,
    buildPdfFromCanvasJpeg,
    verifyPdfBytes
  };
});
