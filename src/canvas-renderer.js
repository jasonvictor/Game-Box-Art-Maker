/**
 * High-precision 300 DPI Full-Wrap Game Box Cover Renderer (HTML5 Canvas 2D).
 * Renders [ Back Panel | Spine | Front Panel ] at exact target pixel dimensions:
 *   - Nintendo Switch 2 : 2438 × 1875 px (206 × 159 mm, 10.5 mm spine)
 *   - Xbox Series X|S   : 3212 × 2161 px (272 × 183 mm, 13.5 mm spine)
 *   - Steam (PC)        : 3212 × 2161 px (272 × 183 mm, 13.5 mm spine)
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
  root.GameBoxCanvasRenderer = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Specs) {
  'use strict';

  const {
    PLATFORMS,
    ESRB_RATINGS,
    ART_THEMES,
    getLayoutGeometry,
    encodeUpcBars
  } = Specs;

  const FONT_DISPLAY = '"Avenir Next Condensed", "Impact", "Arial Black", system-ui, sans-serif';
  const FONT_SANS = '"Inter", "SF Pro Display", "Segoe UI", "Helvetica Neue", Arial, sans-serif';
  const FONT_MONO = '"SF Mono", "JetBrains Mono", "Menlo", monospace';

  function roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  /**
   * Deterministic pseudo-random generator for consistent starfields & procedural scenery.
   */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashString(str) {
    let h = 2166136261;
    const s = String(str || 'game');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /**
   * Draws an uploaded HTMLImageElement / ImageBitmap with aspect-fill (object-fit: cover)
   * plus optional zoom and pan offsets.
   */
  function drawImageCover(ctx, img, x, y, w, h, transform = {}) {
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const zoom = Math.max(0.5, Number(transform.zoom) || 1.0);
    const offX = Number(transform.offsetX) || 0; // -100..100 (% of half-overflow/width)
    const offY = Number(transform.offsetY) || 0;

    const baseScale = Math.max(w / iw, h / ih) * zoom;
    const dw = iw * baseScale;
    const dh = ih * baseScale;

    const maxPanX = Math.max(w * 0.45, (dw - w) / 2);
    const maxPanY = Math.max(h * 0.45, (dh - h) / 2);
    const dx = x + (w - dw) / 2 + (offX / 100) * maxPanX;
    const dy = y + (h - dh) / 2 + (offY / 100) * maxPanY;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  }

  function drawImageContain(ctx, img, x, y, w, h) {
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const scale = Math.min(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }

  /**
   * Paints rich, atmospheric key-art or gameplay screenshot scenes when no custom image is loaded.
   */
  function drawProceduralScene(ctx, x, y, w, h, themeKey, variantSeed = 0, accentOverride = null) {
    const theme = ART_THEMES[themeKey] || ART_THEMES['crimson-nebula'];
    const accent = accentOverride || theme.accent;
    const rng = mulberry32(hashString(theme.id) + variantSeed * 7919);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    // 1. Multi-stop sky gradient
    const sky = ctx.createLinearGradient(x, y, x, y + h);
    sky.addColorStop(0, theme.skyTop);
    sky.addColorStop(0.52, theme.skyMid);
    sky.addColorStop(0.86, theme.skyBottom);
    sky.addColorStop(1, theme.horizon);
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, w, h);

    // 2. Atmospheric radial glow
    const sunX = x + w * (variantSeed === 0 ? 0.52 : 0.3 + (variantSeed % 3) * 0.22);
    const sunY = y + h * (variantSeed === 0 ? 0.42 : 0.38);
    const glowR = Math.max(w, h) * 0.55;
    const radial = ctx.createRadialGradient(sunX, sunY, glowR * 0.04, sunX, sunY, glowR);
    radial.addColorStop(0, theme.glow + 'EE');
    radial.addColorStop(0.28, theme.glow + '55');
    radial.addColorStop(0.68, accent + '18');
    radial.addColorStop(1, '#00000000');
    ctx.fillStyle = radial;
    ctx.fillRect(x, y, w, h);

    // 3. Crisp starfield / atmospheric embers
    const starCount = variantSeed === 0 ? 110 : 45;
    for (let i = 0; i < starCount; i++) {
      const sx = x + rng() * w;
      const sy = y + rng() * h * 0.72;
      const sr = (0.6 + rng() * 1.9) * (w / 900);
      ctx.globalAlpha = 0.25 + rng() * 0.7;
      ctx.fillStyle = i % 6 === 0 ? accent : '#FFFFFF';
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 4. Focal celestial / architectural motif
    const planetR = Math.min(w, h) * (variantSeed === 0 ? 0.22 : 0.17);
    if (theme.motif === 'ringworld' || variantSeed === 2) {
      // Halo-like orbital ring arc + planet
      ctx.save();
      ctx.translate(sunX, sunY);
      ctx.rotate(-0.34);
      ctx.strokeStyle = accent + 'BB';
      ctx.lineWidth = Math.max(2, w * 0.008);
      ctx.beginPath();
      ctx.ellipse(0, 0, planetR * 2.15, planetR * 0.44, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Planet / Sun disc
    const discGrad = ctx.createLinearGradient(
      sunX - planetR,
      sunY - planetR,
      sunX + planetR,
      sunY + planetR
    );
    discGrad.addColorStop(0, theme.glow);
    discGrad.addColorStop(0.65, theme.skyBottom);
    discGrad.addColorStop(1, theme.skyTop);
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(sunX, sunY, planetR, 0, Math.PI * 2);
    ctx.fill();

    // Diagonal light shafts
    ctx.save();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = theme.glow;
    for (let b = 0; b < 3; b++) {
      const bx = x + w * (0.18 + b * 0.28);
      ctx.beginPath();
      ctx.moveTo(bx, y);
      ctx.lineTo(bx + w * 0.14, y);
      ctx.lineTo(bx - w * 0.12, y + h);
      ctx.lineTo(bx - w * 0.24, y + h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 5. Layered parallax mountain ridges / citadel spires
    const layers = [
      { baseY: 0.66, amp: 0.11, color: theme.skyMid + 'CC', steps: 9 },
      { baseY: 0.75, amp: 0.09, color: '#141824EE', steps: 11 },
      { baseY: 0.84, amp: 0.07, color: theme.horizon, steps: 13 }
    ];

    layers.forEach((layer, idx) => {
      ctx.fillStyle = layer.color;
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      for (let s = 0; s <= layer.steps; s++) {
        const px = x + (w * s) / layer.steps;
        const ridge =
          theme.motif === 'monolith' && idx === 1 && s % 2 === 1
            ? -h * layer.amp * (0.7 + rng() * 0.6)
            : (rng() - 0.45) * h * layer.amp;
        const py = y + h * layer.baseY + ridge;
        ctx.lineTo(px, py);
      }
      ctx.lineTo(x + w, y + h);
      ctx.closePath();
      ctx.fill();
    });

    // 6. Hero silhouette / cyber horizon grid on foreground
    if (theme.motif === 'monolith') {
      ctx.strokeStyle = accent + '44';
      ctx.lineWidth = Math.max(1, w * 0.0022);
      const horizonY = y + h * 0.82;
      for (let g = -6; g <= 6; g++) {
        ctx.beginPath();
        ctx.moveTo(sunX + g * w * 0.03, horizonY);
        ctx.lineTo(sunX + g * w * 0.22, y + h);
        ctx.stroke();
      }
    }

    // Hero lone figure / craft silhouette for epic scale on front art
    if (variantSeed === 0) {
      const figX = x + w * 0.5;
      const figY = y + h * 0.76;
      const sc = w * 0.09;
      ctx.fillStyle = theme.horizon;
      ctx.beginPath();
      ctx.moveTo(figX - sc * 1.3, y + h);
      ctx.lineTo(figX - sc * 0.45, figY + sc * 0.35);
      ctx.lineTo(figX + sc * 0.55, figY + sc * 0.25);
      ctx.lineTo(figX + sc * 1.45, y + h);
      ctx.closePath();
      ctx.fill();

      // Glowing visor / thruster core
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(figX + sc * 0.05, figY - sc * 0.12, Math.max(2, sc * 0.1), 0, Math.PI * 2);
      ctx.fill();
    } else {
      // HUD reticle accent on procedural gameplay screenshots so they look like real HUD captures
      ctx.strokeStyle = accent + 'AA';
      ctx.lineWidth = Math.max(1.5, w * 0.004);
      const cx = x + w * 0.5;
      const cy = y + h * 0.48;
      const cr = Math.min(w, h) * 0.07;
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  /**
   * Draws crisp vector Nintendo Switch 2 Joy-Con pair + bold "2" emblem.
   * When `stacked` is true (for the narrow spine), `x` is the horizontal center
   * and the "2" sits cleanly centered underneath the Joy-Con pair.
   */
  function drawSwitch2Mark(ctx, x, y, size, color = '#FFFFFF', cutoutColor = '#E60012', stacked = false) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.strokeStyle = color;

    const iconW = stacked ? size : size * 0.92;
    const iconH = stacked ? size : size * 0.92;
    const halfW = iconW * 0.44;
    const gap = iconW - halfW * 2;
    const r = halfW * 0.46;
    const startX = stacked ? x - iconW / 2 : x;

    // Left Joy-Con (outlined rounded capsule)
    ctx.lineWidth = Math.max(2, size * 0.085);
    ctx.beginPath();
    ctx.moveTo(startX + halfW, y + ctx.lineWidth / 2);
    ctx.lineTo(startX + r, y + ctx.lineWidth / 2);
    ctx.quadraticCurveTo(startX + ctx.lineWidth / 2, y + ctx.lineWidth / 2, startX + ctx.lineWidth / 2, y + r);
    ctx.lineTo(startX + ctx.lineWidth / 2, y + iconH - r);
    ctx.quadraticCurveTo(
      startX + ctx.lineWidth / 2,
      y + iconH - ctx.lineWidth / 2,
      startX + r,
      y + iconH - ctx.lineWidth / 2
    );
    ctx.lineTo(startX + halfW, y + iconH - ctx.lineWidth / 2);
    ctx.closePath();
    ctx.stroke();

    // Left stick dot
    ctx.beginPath();
    ctx.arc(startX + halfW * 0.54, y + iconH * 0.34, size * 0.085, 0, Math.PI * 2);
    ctx.fill();

    // Right Joy-Con (solid filled capsule)
    const rx = startX + halfW + gap;
    ctx.beginPath();
    ctx.moveTo(rx, y);
    ctx.lineTo(rx + halfW - r, y);
    ctx.quadraticCurveTo(rx + halfW, y, rx + halfW, y + r);
    ctx.lineTo(rx + halfW, y + iconH - r);
    ctx.quadraticCurveTo(rx + halfW, y + iconH, rx + halfW - r, y + iconH);
    ctx.lineTo(rx, y + iconH);
    ctx.closePath();
    ctx.fill();

    // Right stick cutout
    ctx.fillStyle = cutoutColor;
    ctx.beginPath();
    ctx.arc(rx + halfW * 0.48, y + iconH * 0.62, size * 0.09, 0, Math.PI * 2);
    ctx.fill();

    // Bold "2" numeral (underneath when stacked on spine, beside when horizontal on front)
    ctx.fillStyle = color;
    if (stacked) {
      ctx.font = `900 ${Math.round(size * 0.82)}px ${FONT_SANS}`;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'center';
      ctx.fillText('2', x, y + iconH + size * 0.14);
    } else {
      ctx.font = `900 ${Math.round(size * 0.98)}px ${FONT_SANS}`;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillText('2', startX + iconW + size * 0.14, y - size * 0.03);
    }

    ctx.restore();
    return stacked ? iconW : iconW + size * 0.78;
  }

  /**
   * Draws crisp vector Xbox Sphere emblem.
   */
  function drawXboxSphere(ctx, cx, cy, radius, sphereColor = '#FFFFFF', xCutColor = '#107C10') {
    ctx.save();
    ctx.fillStyle = sphereColor;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    ctx.strokeStyle = xCutColor;
    ctx.lineWidth = radius * 0.34;
    ctx.lineCap = 'round';

    // Crossing curved X strokes across sphere
    ctx.beginPath();
    ctx.moveTo(cx - radius * 0.68, cy - radius * 0.65);
    ctx.quadraticCurveTo(cx + radius * 0.08, cy - radius * 0.05, cx + radius * 0.72, cy + radius * 0.76);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx + radius * 0.68, cy - radius * 0.65);
    ctx.quadraticCurveTo(cx - radius * 0.08, cy - radius * 0.05, cx - radius * 0.72, cy + radius * 0.76);
    ctx.stroke();

    ctx.restore();
  }

  /**
   * Draws crisp vector Steam Piston & Crank emblem.
   */
  function drawSteamMark(ctx, cx, cy, radius, bgColor = '#FFFFFF', fgColor = '#171A21') {
    ctx.save();
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    ctx.strokeStyle = fgColor;
    ctx.fillStyle = fgColor;

    const upperX = cx + radius * 0.24;
    const upperY = cy - radius * 0.22;
    const lowerX = cx - radius * 0.34;
    const lowerY = cy + radius * 0.34;

    // Connecting piston rod
    ctx.lineWidth = radius * 0.26;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - radius * 0.95, cy + radius * 0.14);
    ctx.lineTo(lowerX, lowerY);
    ctx.lineTo(upperX, upperY);
    ctx.stroke();

    // Upper crank wheel
    ctx.beginPath();
    ctx.arc(upperX, upperY, radius * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.arc(upperX, upperY, radius * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = fgColor;
    ctx.beginPath();
    ctx.arc(upperX, upperY, radius * 0.1, 0, Math.PI * 2);
    ctx.fill();

    // Lower pivot joint
    ctx.beginPath();
    ctx.arc(lowerX, lowerY, radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.arc(lowerX, lowerY, radius * 0.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  /**
   * Draws authentic ESRB Rating Badge (Front compact badge or Back full descriptor box).
   */
  function drawEsrbBadge(ctx, x, y, w, h, ratingCode, descriptorsStr = '', interactStr = '', fullBox = false) {
    const rating = ESRB_RATINGS[ratingCode] || ESRB_RATINGS.T;

    ctx.save();
    // Outer white card with black hairline border
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(2, h * 0.028);
    ctx.strokeRect(x, y, w, h);

    const pad = Math.max(2, h * 0.04);
    const symbolW = fullBox ? Math.min(w * 0.32, h * 0.72) : w - pad * 2;
    const innerH = h - pad * 2;
    const sx = x + pad;
    const sy = y + pad;

    // Top black header strip ("MATURE 17+", "TEEN", etc.)
    const topBarH = innerH * 0.18;
    const botBarH = innerH * 0.18;
    const midH = innerH - topBarH - botBarH;

    ctx.fillStyle = '#000000';
    ctx.fillRect(sx, sy, symbolW, topBarH);
    ctx.fillRect(sx, sy + topBarH + midH, symbolW, botBarH);
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(1.5, h * 0.02);
    ctx.strokeRect(sx, sy, symbolW, innerH);

    // Rating label in top bar (strictly fitted to symbolW)
    ctx.fillStyle = '#FFFFFF';
    let topFontPx = Math.max(6, Math.round(topBarH * 0.64));
    ctx.font = `800 ${topFontPx}px ${FONT_SANS}`;
    const maxTopW = symbolW * 0.88;
    const topMeasuredW = ctx.measureText(rating.label).width;
    if (topMeasuredW > maxTopW && topMeasuredW > 0) {
      topFontPx = Math.max(5.5, topFontPx * (maxTopW / topMeasuredW));
      ctx.font = `800 ${topFontPx.toFixed(1)}px ${FONT_SANS}`;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(rating.label, sx + symbolW / 2, sy + topBarH / 2);

    // Bold tilted ESRB symbol in center white box (strictly fitted to both symbolW & midH)
    ctx.save();
    ctx.beginPath();
    ctx.rect(sx + 1, sy + topBarH + 1, Math.max(1, symbolW - 2), Math.max(1, midH - 2));
    ctx.clip();
    ctx.translate(sx + symbolW / 2, sy + topBarH + midH / 2);
    ctx.rotate(-0.14);
    ctx.fillStyle = '#000000';
    const symScale = rating.shortSymbol.length > 2 ? 0.56 : rating.shortSymbol.length === 2 ? 0.68 : 0.84;
    let symFontPx = Math.max(8, Math.round(midH * symScale));
    ctx.font = `900 ${symFontPx}px ${FONT_SANS}`;
    const maxSymW = symbolW * 0.82;
    const symMeasuredW = ctx.measureText(rating.shortSymbol).width;
    if (symMeasuredW > maxSymW && symMeasuredW > 0) {
      symFontPx = Math.max(8, Math.floor(symFontPx * (maxSymW / symMeasuredW)));
      ctx.font = `900 ${symFontPx}px ${FONT_SANS}`;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(rating.shortSymbol, 0, midH * 0.03);
    ctx.restore();

    // Bottom "ESRB" bar (strictly fitted to symbolW)
    ctx.fillStyle = '#FFFFFF';
    let botFontPx = Math.max(6, Math.round(botBarH * 0.72));
    ctx.font = `900 ${botFontPx}px ${FONT_SANS}`;
    const botMeasuredW = ctx.measureText('ESRB').width;
    if (botMeasuredW > symbolW * 0.86 && botMeasuredW > 0) {
      botFontPx = Math.max(5.5, botFontPx * ((symbolW * 0.86) / botMeasuredW));
      ctx.font = `900 ${botFontPx.toFixed(1)}px ${FONT_SANS}`;
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ESRB', sx + symbolW / 2, sy + topBarH + midH + botBarH / 2);

    // Full Back-of-Box Descriptors panel
    if (fullBox) {
      const descX = sx + symbolW + pad * 1.4;
      const descW = x + w - pad - descX;

      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(1.2, h * 0.018);
      ctx.beginPath();
      ctx.moveTo(sx + symbolW + pad * 0.65, sy);
      ctx.lineTo(sx + symbolW + pad * 0.65, sy + innerH);
      ctx.stroke();

      const rawList = String(descriptorsStr || rating.defaultDescriptors.join(', '))
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      ctx.fillStyle = '#000000';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const lineFont = Math.max(9, Math.round(innerH * 0.145));
      ctx.font = `600 ${lineFont}px ${FONT_SANS}`;

      const interactRoom = interactStr ? innerH * 0.24 : 0;
      const maxDescY = sy + innerH - interactRoom - 2;
      let curY = sy + pad * 0.4;

      for (const item of rawList) {
        const lines = wrapTextLines(ctx, item, descW);
        for (const line of lines) {
          if (curY + lineFont > maxDescY) break;
          ctx.fillText(line, descX, curY);
          curY += lineFont * 1.18;
        }
      }

      if (interactStr) {
        const sepY = sy + innerH - interactRoom;
        ctx.beginPath();
        ctx.moveTo(descX, sepY);
        ctx.lineTo(x + w - pad, sepY);
        ctx.stroke();

        ctx.font = `500 ${Math.max(8, Math.round(innerH * 0.12))}px ${FONT_SANS}`;
        const intLines = wrapTextLines(ctx, interactStr, descW);
        ctx.fillText(intLines[0] || '', descX, sepY + pad * 0.5);
      }
    }

    ctx.restore();
  }

  /**
   * Word-wraps text to fit maxWidthPx on current ctx.font.
   */
  function wrapTextLines(ctx, text, maxWidthPx) {
    const paragraphs = String(text || '').split(/\n+/);
    const lines = [];
    for (const para of paragraphs) {
      const words = para.trim().split(/\s+/).filter(Boolean);
      if (!words.length) continue;
      let current = words[0];
      for (let i = 1; i < words.length; i++) {
        const candidate = current + ' ' + words[i];
        if (ctx.measureText(candidate).width <= maxWidthPx) {
          current = candidate;
        } else {
          lines.push(current);
          current = words[i];
        }
      }
      lines.push(current);
    }
    return lines;
  }

  /**
   * Fits single-line font size down until text fits within maxWidthPx.
   */
  function fitFontSize(ctx, text, weight, family, startPx, minPx, maxWidthPx) {
    let size = startPx;
    while (size > minPx) {
      ctx.font = `${weight} ${Math.round(size)}px ${family}`;
      if (ctx.measureText(text).width <= maxWidthPx) break;
      size -= Math.max(1, size * 0.05);
    }
    ctx.font = `${weight} ${Math.round(Math.max(minPx, size))}px ${family}`;
    return Math.max(minPx, size);
  }

  /**
   * Draws either a Digital Gift Redemption Pass card OR an authentic UPC-A retail barcode box.
   */
  function drawGiftOrBarcodeBox(ctx, x, y, w, h, state, accentColor) {
    const vis = state.backVisibility || {};
    const showHeader = vis.giftHeader !== false;
    const showCode = vis.giftCode !== false;
    const showToFrom = vis.giftToFrom !== false;

    ctx.save();
    roundRectPath(ctx, x, y, w, h, h * 0.06);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, h * 0.025);
    ctx.strokeStyle = '#1E2430';
    ctx.stroke();

    const pad = w * 0.055;

    if (state.giftMode === 'barcode') {
      const topH = showHeader ? h * 0.22 : 0;
      if (showHeader) {
        ctx.save();
        roundRectPath(ctx, x, y, w, h, h * 0.06);
        ctx.clip();
        ctx.fillStyle = '#141820';
        ctx.fillRect(x, y, w, topH);
        ctx.restore();

        ctx.fillStyle = '#FFFFFF';
        fitFontSize(
          ctx,
          state.giftBadgeText || 'NOT FOR RESALE — GIFT EDITION',
          '800',
          FONT_SANS,
          topH * 0.56,
          7,
          w - pad * 2
        );
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          state.giftBadgeText || 'NOT FOR RESALE — GIFT EDITION',
          x + w / 2,
          y + topH / 2
        );
      }

      const { digits, bits } = encodeUpcBars(state.barcodeDigits);
      const barAreaX = x + w * 0.1;
      const barAreaW = w * 0.8;
      const barAreaY = y + topH + h * (showHeader ? 0.08 : 0.12);
      const barAreaH = h * (showHeader ? 0.5 : 0.64);
      const modW = barAreaW / bits.length;

      ctx.fillStyle = '#000000';
      for (let i = 0; i < bits.length; i++) {
        if (bits[i] === '1') {
          const isGuard = i < 3 || (i >= 45 && i < 50) || i >= 92;
          const bh = isGuard ? barAreaH * 1.08 : barAreaH;
          ctx.fillRect(barAreaX + i * modW, barAreaY, Math.ceil(modW), bh);
        }
      }

      ctx.font = `700 ${Math.max(8, Math.round(h * 0.13))}px ${FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const formatted = `${digits[0]}  ${digits.slice(1, 6)}  ${digits.slice(6, 11)}  ${digits[11]}`;
      ctx.fillText(formatted, x + w / 2, y + h - h * 0.04);
    } else {
      // Digital Gift Pass (Header + Code + To/From — each individually toggleable)
      const headerH = showHeader ? h * 0.24 : 0;
      if (showHeader) {
        ctx.save();
        roundRectPath(ctx, x, y, w, h, h * 0.06);
        ctx.clip();
        ctx.fillStyle = '#141821';
        ctx.fillRect(x, y, w, headerH);
        ctx.fillStyle = accentColor || '#E60012';
        ctx.fillRect(x, y + headerH - Math.max(2, h * 0.03), w, Math.max(2, h * 0.03));
        ctx.restore();

        ctx.fillStyle = '#FFFFFF';
        fitFontSize(
          ctx,
          state.giftBadgeText || 'DIGITAL GAME GIFT — NOT FOR RESALE',
          '800',
          FONT_SANS,
          headerH * 0.52,
          7,
          w - pad * 2
        );
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          state.giftBadgeText || 'DIGITAL GAME GIFT — NOT FOR RESALE',
          x + w / 2,
          y + headerH * 0.48
        );
      }

      const bodyY = y + headerH;
      const bodyH = h - headerH;

      if (showCode) {
        const codeBoxH = showToFrom ? bodyH * 0.48 : bodyH * 0.66;
        const codeBoxY = showToFrom
          ? bodyY + bodyH * 0.12
          : bodyY + (bodyH - codeBoxH) / 2;

        roundRectPath(ctx, x + pad, codeBoxY, w - pad * 2, codeBoxH, codeBoxH * 0.18);
        ctx.fillStyle = '#F3F6FA';
        ctx.fill();
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = Math.max(1, h * 0.018);
        ctx.stroke();

        const codeLabel = (state.giftCode || '').trim();
        ctx.fillStyle = codeLabel && !/^X[-\sX]+$/i.test(codeLabel) ? '#0F172A' : '#64748B';
        fitFontSize(
          ctx,
          codeLabel || 'WRITE OR PASTE GIFT CODE HERE',
          '700',
          FONT_MONO,
          codeBoxH * 0.5,
          8,
          w - pad * 3.2
        );
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          codeLabel || 'WRITE OR PASTE GIFT CODE HERE',
          x + w / 2,
          codeBoxY + codeBoxH / 2
        );
      }

      if (showToFrom) {
        const metaY = showCode ? bodyY + bodyH * 0.80 : bodyY + bodyH * 0.54;
        ctx.fillStyle = '#334155';
        ctx.font = `700 ${Math.max(8, Math.round(h * 0.115))}px ${FONT_SANS}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        const toStr = state.giftTo ? `TO: ${state.giftTo}` : 'TO: ________________';
        const fromStr = state.giftFrom ? `FROM: ${state.giftFrom}` : 'FROM: ______________';
        ctx.fillText(toStr, x + pad, metaY, (w - pad * 2.5) * 0.48);
        ctx.fillText(fromStr, x + w * 0.52, metaY, (w - pad * 2.5) * 0.46);
      }
    }

    ctx.restore();
  }

  /**
   * Renders the Front Panel (right-hand panel of full wrap).
   */
  function renderFrontPanel(ctx, geom, state, images) {
    const { platform, px, mm } = geom;
    const fx = px.front.x;
    const fy = px.front.y;
    const fw = px.front.w;
    const fh = px.front.h;
    const mx = (v) => v * px.pxPerMmX;
    const my = (v) => v * px.pxPerMmY;

    const bannerH = my(platform.frontBannerMm);
    const artY = fy + bannerH;
    const artH = fh - bannerH;

    // 1. Key Art Area
    if (images && images.frontArt) {
      drawImageCover(ctx, images.frontArt, fx, artY, fw, artH, state.frontArtTransform);
    } else {
      drawProceduralScene(ctx, fx, artY, fw, artH, state.artTheme, 0, state.accentColor);
    }

    // Subtle readability gradient overlay on key art
    const dim = Math.max(0, Math.min(0.85, Number(state.frontArtTransform?.dim ?? 0.22)));
    if (dim > 0) {
      const grad = ctx.createLinearGradient(fx, artY, fx, fy + fh);
      grad.addColorStop(0, `rgba(6, 10, 18, ${(dim * 0.45).toFixed(3)})`);
      grad.addColorStop(0.5, 'rgba(6, 10, 18, 0.04)');
      grad.addColorStop(1, `rgba(6, 10, 18, ${Math.min(0.92, dim * 2.2).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(fx, artY, fw, artH);
    }

    // 2. Authentic Platform Top Header Banner
    if (platform.id === 'switch2') {
      ctx.fillStyle = '#E60012';
      ctx.fillRect(fx, fy, fw, bannerH);

      // Subtle bottom white/dark trim edge
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(fx, fy + bannerH - my(0.45), fw, my(0.45));

      const iconSize = bannerH * 0.58;
      const iconX = fx + mx(5.5);
      const iconY = fy + (bannerH - iconSize * 0.92) / 2;
      const usedW = drawSwitch2Mark(ctx, iconX, iconY, iconSize, '#FFFFFF', '#E60012');

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = `800 ${Math.round(bannerH * 0.22)}px ${FONT_SANS}`;
      ctx.fillText('NINTENDO', iconX + usedW + mx(1.8), fy + bannerH * 0.45);
      ctx.font = `900 ${Math.round(bannerH * 0.31)}px ${FONT_SANS}`;
      ctx.fillText('SWITCH 2', iconX + usedW + mx(1.8), fy + bannerH * 0.77);

      if (state.frontCallout) {
        const pillText = state.frontCallout.toUpperCase();
        ctx.font = `800 ${Math.round(bannerH * 0.19)}px ${FONT_SANS}`;
        const tw = ctx.measureText(pillText).width;
        const pw = tw + mx(4.8);
        const ph = bannerH * 0.42;
        const px0 = fx + fw - mx(5.0) - pw;
        const py0 = fy + (bannerH - ph) / 2;
        roundRectPath(ctx, px0, py0, pw, ph, ph / 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.fillStyle = '#E60012';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillText, px0 + pw / 2, py0 + ph / 2);
      }
    } else if (platform.id === 'xbox') {
      ctx.fillStyle = '#107C10';
      ctx.fillRect(fx, fy, fw, bannerH);

      // Angled Series X|S dark right-side tab
      const tabW = fw * 0.48;
      ctx.fillStyle = '#14171A';
      ctx.beginPath();
      ctx.moveTo(fx + fw - tabW, fy);
      ctx.lineTo(fx + fw, fy);
      ctx.lineTo(fx + fw, fy + bannerH);
      ctx.lineTo(fx + fw - tabW + mx(5.5), fy + bannerH);
      ctx.closePath();
      ctx.fill();

      const r = bannerH * 0.29;
      drawXboxSphere(ctx, fx + mx(6.5) + r, fy + bannerH / 2, r, '#FFFFFF', '#107C10');

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${Math.round(bannerH * 0.44)}px ${FONT_SANS}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('XBOX', fx + mx(6.5) + r * 2.4, fy + bannerH * 0.52);

      ctx.font = `800 ${Math.round(bannerH * 0.22)}px ${FONT_SANS}`;
      ctx.textAlign = 'right';
      ctx.fillText('XBOX SERIES X|S  •  XBOX ONE', fx + fw - mx(5.5), fy + bannerH * 0.52);

      // Optional Xbox Series X|S corner tech badge on upper-right of art
      if (state.frontCallout) {
        const bw = mx(28);
        const bh = my(9.5);
        const bx = fx + fw - mx(5.5) - bw;
        const by = artY + my(4.0);
        roundRectPath(ctx, bx, by, bw, bh, my(1.2));
        ctx.fillStyle = 'rgba(16, 20, 23, 0.90)';
        ctx.fill();
        ctx.strokeStyle = '#107C10';
        ctx.lineWidth = mx(0.45);
        ctx.stroke();

        ctx.fillStyle = '#9EF01A';
        fitFontSize(ctx, state.frontCallout.toUpperCase(), '800', FONT_SANS, bh * 0.36, 9, bw - mx(3));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(state.frontCallout.toUpperCase(), bx + bw / 2, by + bh / 2);
      }
    } else if (platform.id === 'ps5') {
      // Authentic PS5 crisp white top banner + PlayStation Blue bottom trim bar
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(fx, fy, fw, bannerH);

      const blueTrimH = my(1.55);
      ctx.fillStyle = '#00439C';
      ctx.fillRect(fx, fy + bannerH - blueTrimH, fw, blueTrimH);

      // Subtle PlayStation geometric emblem badge + bold PS5 wordmark
      const badgeH = bannerH * 0.56;
      const badgeW = badgeH * 1.18;
      const bx0 = fx + mx(6.0);
      const by0 = fy + (bannerH - blueTrimH - badgeH) / 2;
      roundRectPath(ctx, bx0, by0, badgeW, badgeH, my(1.4));
      ctx.fillStyle = '#00439C';
      ctx.fill();

      // Four minimalist PlayStation button symbols (triangle, circle, cross, square) inside emblem
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = Math.max(1.5, badgeH * 0.09);
      const symR = badgeH * 0.14;
      const c1x = bx0 + badgeW * 0.30;
      const c2x = bx0 + badgeW * 0.70;
      const r1y = by0 + badgeH * 0.31;
      const r2y = by0 + badgeH * 0.69;
      ctx.beginPath();
      ctx.moveTo(c1x, r1y - symR);
      ctx.lineTo(c1x + symR, r1y + symR * 0.85);
      ctx.lineTo(c1x - symR, r1y + symR * 0.85);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(c2x, r1y, symR * 0.9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(c1x - symR * 0.8, r2y - symR * 0.8);
      ctx.lineTo(c1x + symR * 0.8, r2y + symR * 0.8);
      ctx.moveTo(c1x + symR * 0.8, r2y - symR * 0.8);
      ctx.lineTo(c1x - symR * 0.8, r2y + symR * 0.8);
      ctx.stroke();
      ctx.strokeRect(c2x - symR * 0.8, r2y - symR * 0.8, symR * 1.6, symR * 1.6);

      ctx.fillStyle = '#0B1324';
      ctx.font = `900 ${Math.round(bannerH * 0.46)}px ${FONT_SANS}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('PS5', bx0 + badgeW + mx(3.2), fy + (bannerH - blueTrimH) * 0.52);

      ctx.fillStyle = '#475569';
      ctx.font = `700 ${Math.round(bannerH * 0.18)}px ${FONT_SANS}`;
      ctx.fillText('PLAYSTATION 5', bx0 + badgeW + mx(20.5), fy + (bannerH - blueTrimH) * 0.53);

      if (state.frontCallout) {
        const pillText = state.frontCallout.toUpperCase();
        ctx.font = `800 ${Math.round(bannerH * 0.19)}px ${FONT_SANS}`;
        const tw = ctx.measureText(pillText).width;
        const pw = tw + mx(5.2);
        const ph = bannerH * 0.40;
        const px0 = fx + fw - mx(5.5) - pw;
        const py0 = fy + (bannerH - blueTrimH - ph) / 2;
        roundRectPath(ctx, px0, py0, pw, ph, ph / 2);
        ctx.fillStyle = '#00439C';
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillText, px0 + pw / 2, py0 + ph / 2);
      }
    } else {
      // Steam (PC) Charcoal/Midnight header bar
      const headGrad = ctx.createLinearGradient(fx, fy, fx + fw, fy);
      headGrad.addColorStop(0, '#171A21');
      headGrad.addColorStop(0.65, '#1B2838');
      headGrad.addColorStop(1, '#14202E');
      ctx.fillStyle = headGrad;
      ctx.fillRect(fx, fy, fw, bannerH);

      // Steam ice-blue accent rule
      ctx.fillStyle = '#66C0F4';
      ctx.fillRect(fx, fy + bannerH - my(0.65), fw, my(0.65));

      const r = bannerH * 0.30;
      drawSteamMark(ctx, fx + mx(6.5) + r, fy + bannerH * 0.48, r, '#FFFFFF', '#171A21');

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${Math.round(bannerH * 0.40)}px ${FONT_SANS}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('STEAM', fx + mx(6.5) + r * 2.45, fy + bannerH * 0.56);

      ctx.fillStyle = '#90A4AE';
      ctx.font = `700 ${Math.round(bannerH * 0.18)}px ${FONT_SANS}`;
      ctx.fillText('PC / MAC DIGITAL EDITION', fx + mx(6.5) + r * 2.48, fy + bannerH * 0.80);

      if (state.frontCallout) {
        const pillText = state.frontCallout.toUpperCase();
        ctx.font = `800 ${Math.round(bannerH * 0.19)}px ${FONT_SANS}`;
        const tw = ctx.measureText(pillText).width;
        const pw = tw + mx(7.5);
        const ph = bannerH * 0.44;
        const px0 = fx + fw - mx(5.5) - pw;
        const py0 = fy + (bannerH - ph) / 2;
        roundRectPath(ctx, px0, py0, pw, ph, ph / 2);
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        ctx.fill();
        ctx.strokeStyle = '#66C0F4';
        ctx.lineWidth = mx(0.35);
        ctx.stroke();

        // Green verified dot
        ctx.fillStyle = '#59BF40';
        ctx.beginPath();
        ctx.arc(px0 + mx(2.8), py0 + ph / 2, ph * 0.22, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillText, px0 + mx(4.8), py0 + ph / 2);
      }
    }

    // 3. Game Title Logo OR Stylized Display Typography
    const titleScale = Math.max(0.55, Math.min(1.5, Number(state.titleScale) || 1.0));
    const posMode = state.titlePosition || 'bottom';
    const centerY =
      posMode === 'top'
        ? artY + artH * 0.24
        : posMode === 'center'
        ? artY + artH * 0.48
        : artY + artH * 0.68;

    if (images && images.titleLogo) {
      const logoMaxW = fw * 0.82 * titleScale;
      const logoMaxH = artH * 0.28 * titleScale;
      drawImageContain(
        ctx,
        images.titleLogo,
        fx + (fw - logoMaxW) / 2,
        centerY - logoMaxH / 2,
        logoMaxW,
        logoMaxH
      );
    } else if (state.showFrontTitle !== false && state.title) {
      ctx.save();
      const maxTitleW = fw - mx(13);
      const baseTitlePx = mx(mm.front.w > 110 ? 11.5 : 9.4) * titleScale;
      const titleText = String(state.title).toUpperCase();

      // Edition overline pill if set
      if (state.editionBadge) {
        ctx.font = `800 ${Math.round(my(2.6))}px ${FONT_SANS}`;
        const ebText = state.editionBadge.toUpperCase();
        const ebW = ctx.measureText(ebText).width + mx(5);
        const ebH = my(4.4);
        const ebX = fx + (fw - ebW) / 2;
        const ebY = centerY - baseTitlePx * 0.92 - ebH;
        roundRectPath(ctx, ebX, ebY, ebW, ebH, ebH / 2);
        ctx.fillStyle = 'rgba(12, 16, 24, 0.82)';
        ctx.fill();
        ctx.strokeStyle = state.accentColor || '#FFD166';
        ctx.lineWidth = mx(0.35);
        ctx.stroke();

        ctx.fillStyle = state.accentColor || '#FFD166';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ebText, fx + fw / 2, ebY + ebH / 2);
      }

      // Main Title with subtle drop shadow
      const fittedTitlePx = fitFontSize(
        ctx,
        titleText,
        '900',
        FONT_DISPLAY,
        baseTitlePx,
        my(5.0),
        maxTitleW
      );
      ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
      ctx.shadowBlur = my(2.6);
      ctx.shadowOffsetY = my(0.7);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(titleText, fx + fw / 2, centerY);

      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      // Accent rule + Subtitle
      if (state.subtitle) {
        const ruleW = Math.min(maxTitleW * 0.65, mx(52));
        const ruleY = centerY + fittedTitlePx * 0.56;
        ctx.fillStyle = state.accentColor || '#FFD166';
        ctx.fillRect(fx + (fw - ruleW) / 2, ruleY, ruleW, my(0.65));

        fitFontSize(
          ctx,
          state.subtitle.toUpperCase(),
          '800',
          FONT_SANS,
          my(3.3) * titleScale,
          my(2.2),
          maxTitleW
        );
        ctx.fillStyle = '#F1F5F9';
        ctx.fillText(state.subtitle.toUpperCase(), fx + fw / 2, ruleY + my(3.4));
      }
      ctx.restore();
    }

    // 4. Front Bottom-Left ESRB Badge
    const esrbW = mx(11.5);
    const esrbH = my(16.0);
    const esrbX = fx + mx(5.5);
    const esrbY = fy + fh - my(5.5) - esrbH;
    drawEsrbBadge(ctx, esrbX, esrbY, esrbW, esrbH, state.esrb, '', '', false);

    // 5. Front Bottom-Right Publisher Lockup
    if (state.publisher) {
      const pubText = state.publisher.toUpperCase();
      ctx.save();
      fitFontSize(ctx, pubText, '800', FONT_SANS, my(2.8), my(2.0), fw * 0.5);
      const pw = ctx.measureText(pubText).width + mx(4.5);
      const ph = my(5.6);
      const px0 = fx + fw - mx(5.5) - pw;
      const py0 = fy + fh - my(5.5) - ph;

      roundRectPath(ctx, px0, py0, pw, ph, my(1.0));
      ctx.fillStyle = 'rgba(12, 15, 22, 0.80)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = mx(0.28);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pubText, px0 + pw / 2, py0 + ph / 2);
      ctx.restore();
    }
  }

  /**
   * Renders the Center Spine Panel.
   */
  function renderSpinePanel(ctx, geom, state) {
    const { platform, px } = geom;
    const sx = px.spine.x;
    const sy = px.spine.y;
    const sw = px.spine.w;
    const sh = px.spine.h;
    const mx = (v) => v * px.pxPerMmX;
    const my = (v) => v * px.pxPerMmY;

    const styleObj =
      platform.spineStyles.find((s) => s.id === state.spineStyle) || platform.spineStyles[0];

    ctx.save();
    ctx.fillStyle = styleObj.bg;
    ctx.fillRect(sx, sy, sw, sh);

    const fgColor = styleObj.fg;

    // Platform Top Mark on Spine
    if (platform.id === 'switch2') {
      const markSize = sw * 0.56;
      drawSwitch2Mark(
        ctx,
        sx + sw / 2,
        sy + my(4.8),
        markSize,
        fgColor,
        styleObj.bg,
        true
      );
    } else if (platform.id === 'xbox') {
      const capH = my(platform.frontBannerMm);
      if (styleObj.id === 'dark') {
        ctx.fillStyle = '#107C10';
        ctx.fillRect(sx, sy, sw, capH);
      }
      drawXboxSphere(
        ctx,
        sx + sw / 2,
        sy + capH / 2,
        sw * 0.30,
        '#FFFFFF',
        styleObj.id === 'dark' ? '#107C10' : '#107C10'
      );
    } else if (platform.id === 'ps5') {
      const capH = my(platform.frontBannerMm);
      ctx.fillStyle = '#00439C';
      ctx.fillRect(sx, sy, sw, capH);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${Math.round(sw * 0.42)}px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('PS5', sx + sw / 2, sy + capH / 2);
    } else {
      // Steam
      const capH = my(platform.frontBannerMm);
      drawSteamMark(
        ctx,
        sx + sw / 2,
        sy + capH / 2,
        sw * 0.30,
        fgColor,
        styleObj.bg
      );
    }

    // Centered Vertical Spine Title
    const titleSpanTop = sy + my(23);
    const titleSpanBot = sy + sh - my(23);
    const maxSpineTextLen = titleSpanBot - titleSpanTop;
    const fullSpineTitle = state.subtitle
      ? `${state.title} — ${state.subtitle}`
      : state.title || 'GAME TITLE';

    ctx.save();
    ctx.translate(sx + sw / 2, (titleSpanTop + titleSpanBot) / 2);
    const rotateAngle = state.spineOrientation === 'bottom-up' ? -Math.PI / 2 : Math.PI / 2;
    ctx.rotate(rotateAngle);

    fitFontSize(
      ctx,
      fullSpineTitle.toUpperCase(),
      '800',
      FONT_SANS,
      sw * 0.46,
      my(2.3),
      maxSpineTextLen
    );
    ctx.fillStyle = fgColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fullSpineTitle.toUpperCase(), 0, 0);
    ctx.restore();

    // Bottom Spine Brand Pill / Mark
    if (platform.id === 'switch2') {
      // Classic Nintendo Racetrack Oval rotated vertically or crisp horizontal pill
      ctx.save();
      ctx.translate(sx + sw / 2, sy + sh - my(11.5));
      ctx.rotate(Math.PI / 2);
      const pillW = my(14.5);
      const pillH = sw * 0.52;
      roundRectPath(ctx, -pillW / 2, -pillH / 2, pillW, pillH, pillH / 2);
      ctx.strokeStyle = fgColor;
      ctx.lineWidth = mx(0.42);
      ctx.stroke();

      ctx.fillStyle = fgColor;
      ctx.font = `800 ${Math.round(pillH * 0.54)}px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Nintendo', 0, 0);
      ctx.restore();
    } else if (platform.id === 'xbox') {
      ctx.save();
      ctx.translate(sx + sw / 2, sy + sh - my(11.5));
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = fgColor;
      ctx.font = `800 ${Math.round(sw * 0.24)}px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SERIES X|S', 0, 0);
      ctx.restore();
    } else if (platform.id === 'ps5') {
      ctx.save();
      ctx.translate(sx + sw / 2, sy + sh - my(11.5));
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = fgColor;
      ctx.font = `800 ${Math.round(sw * 0.25)}px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('PS5', 0, 0);
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(sx + sw / 2, sy + sh - my(11.5));
      ctx.rotate(Math.PI / 2);
      ctx.fillStyle = fgColor;
      ctx.font = `800 ${Math.round(sw * 0.24)}px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('STEAM PC', 0, 0);
      ctx.restore();
    }

    // Subtle hairline fold shadow hints along spine edges? No, keep pure crisp color for clean folds!
    ctx.restore();
  }

  /**
   * Renders Switch 2's TV / Tabletop / Handheld Play Modes Grid on Back Panel.
   */
  function drawSwitchPlayModesGrid(ctx, x, y, w, h, players, specsLine, px, vis = {}) {
    const mx = (v) => v * px.pxPerMmX;
    const my = (v) => v * px.pxPerMmY;
    const showModes = vis.switchPlayModes !== false;
    const showStrip = vis.switchSpecsStrip !== false && Boolean(specsLine);
    if (!showModes && !showStrip) return;

    ctx.save();
    roundRectPath(ctx, x, y, w, h, my(1.5));
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = mx(0.3);
    ctx.stroke();

    if (!showModes && showStrip) {
      ctx.fillStyle = '#E2E8F0';
      fitFontSize(ctx, specsLine, '600', FONT_SANS, h * 0.48, 8, w - mx(4));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(specsLine, x + w / 2, y + h / 2);
      ctx.restore();
      return;
    }

    const headerH = showStrip ? h * 0.23 : h * 0.28;
    ctx.fillStyle = '#E60012';
    ctx.save();
    roundRectPath(ctx, x, y, w, h, my(1.5));
    ctx.clip();
    ctx.fillRect(x, y, w, headerH);
    ctx.restore();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(headerH * 0.58)}px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PLAY MODES  •  NINTENDO SWITCH 2', x + w / 2, y + headerH / 2);

    const footerH = showStrip ? h * 0.20 : 0;
    const gridY = y + headerH;
    const gridH = h - headerH - footerH;
    const colW = w / 3;

    const modes = [
      { label: 'TV MODE', val: players?.tv || '1–4', kind: 'tv' },
      { label: 'TABLETOP', val: players?.tabletop || '1–4', kind: 'tabletop' },
      { label: 'HANDHELD', val: players?.handheld || '1', kind: 'handheld' }
    ];

    modes.forEach((m, idx) => {
      const cx = x + colW * idx + colW / 2;
      if (idx > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.beginPath();
        ctx.moveTo(x + colW * idx, gridY + gridH * 0.12);
        ctx.lineTo(x + colW * idx, gridY + gridH * 0.88);
        ctx.stroke();
      }

      const iy = gridY + gridH * 0.14;
      const iw = mx(8.5);
      const ih = gridH * 0.34;
      ctx.strokeStyle = '#FFFFFF';
      ctx.fillStyle = '#FFFFFF';
      ctx.lineWidth = mx(0.45);

      if (m.kind === 'tv') {
        ctx.strokeRect(cx - iw / 2, iy, iw, ih * 0.82);
        ctx.fillRect(cx - iw * 0.24, iy + ih * 0.9, iw * 0.48, ih * 0.12);
      } else if (m.kind === 'tabletop') {
        ctx.strokeRect(cx - iw * 0.42, iy + ih * 0.08, iw * 0.84, ih * 0.72);
        ctx.beginPath();
        ctx.moveTo(cx + iw * 0.2, iy + ih * 0.8);
        ctx.lineTo(cx + iw * 0.4, iy + ih * 0.96);
        ctx.stroke();
      } else {
        roundRectPath(ctx, cx - iw * 0.56, iy + ih * 0.12, iw * 1.12, ih * 0.72, my(0.9));
        ctx.stroke();
        ctx.strokeRect(cx - iw * 0.32, iy + ih * 0.22, iw * 0.64, ih * 0.52);
      }

      ctx.font = `700 ${Math.round(gridH * 0.16)}px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#CBD5E1';
      ctx.fillText(m.label, cx, gridY + gridH * 0.64);

      ctx.font = `900 ${Math.round(gridH * 0.22)}px ${FONT_SANS}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(m.val, cx, gridY + gridH * 0.85);
    });

    if (showStrip) {
      const fy = y + h - footerH;
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.moveTo(x, fy);
      ctx.lineTo(x + w, fy);
      ctx.stroke();

      ctx.fillStyle = '#E2E8F0';
      fitFontSize(ctx, specsLine, '600', FONT_SANS, footerH * 0.52, 8, w - mx(4));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(specsLine, x + w / 2, fy + footerH / 2);
    }

    ctx.restore();
  }

  /**
   * Renders PlayStation 5 Technical Capabilities & Specs module on Back Panel.
   */
  function drawPs5SpecsBlock(ctx, x, y, w, h, state, px, vis = {}) {
    const mx = (v) => v * px.pxPerMmX;
    const my = (v) => v * px.pxPerMmY;
    const showBadges = vis.ps5Badges !== false;
    const showGrid = vis.ps5SpecsGrid !== false;
    if (!showBadges && !showGrid) return;

    ctx.save();
    roundRectPath(ctx, x, y, w, h, my(1.4));
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 112, 209, 0.72)';
    ctx.lineWidth = mx(0.35);
    ctx.stroke();

    const pad = mx(3.0);

    if (showBadges) {
      const badges =
        Array.isArray(state.ps5Badges) && state.ps5Badges.length
          ? state.ps5Badges
          : ['4K ULTRA HD', 'HDR', 'DUALSENSE HAPTICS', '3D AUDIO'];
      const pillH = showGrid ? h * 0.34 : h * 0.66;
      const pillY = showGrid ? y + h * 0.10 : y + (h - pillH) / 2;
      const gap = mx(1.8);
      const pillW = (w - pad * 2 - gap * (badges.length - 1)) / badges.length;

      badges.forEach((b, i) => {
        const bx = x + pad + i * (pillW + gap);
        roundRectPath(ctx, bx, pillY, pillW, pillH, my(0.9));
        ctx.fillStyle = '#00439C';
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        fitFontSize(ctx, String(b).toUpperCase(), '800', FONT_SANS, pillH * 0.44, 7, pillW - mx(2));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(b).toUpperCase(), bx + pillW / 2, pillY + pillH / 2);
      });
    }

    if (showGrid) {
      const specs = state.ps5Specs || {};
      const cells = [
        { k: 'PLAYERS', v: specs.players || '1 Player' },
        { k: 'NETWORK', v: specs.online || 'Online Play Optional' },
        { k: 'STORAGE', v: specs.storage || '60 GB Minimum SSD' },
        { k: 'DUALSENSE', v: specs.haptics || 'Vibration & Trigger Effect' }
      ];
      const rowY = showBadges ? y + h * 0.56 : y + h * 0.22;
      const rowH = showBadges ? h * 0.38 : h * 0.60;
      const colW = (w - pad * 2) / cells.length;

      cells.forEach((c, idx) => {
        const cx = x + pad + colW * idx + colW / 2;
        if (idx > 0) {
          ctx.strokeStyle = 'rgba(255,255,255,0.14)';
          ctx.beginPath();
          ctx.moveTo(x + pad + colW * idx, rowY);
          ctx.lineTo(x + pad + colW * idx, rowY + rowH);
          ctx.stroke();
        }
        ctx.fillStyle = '#7DD3FC';
        ctx.font = `700 ${Math.round(rowH * 0.30)}px ${FONT_SANS}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(c.k, cx, rowY);

        ctx.fillStyle = '#FFFFFF';
        fitFontSize(ctx, c.v, '700', FONT_SANS, rowH * 0.36, 8, colW - mx(2));
        ctx.fillText(c.v, cx, rowY + rowH * 0.42);
      });
    }

    ctx.restore();
  }

  /**
   * Renders Xbox Technical Capabilities & Specs module on Back Panel.
   */
  function drawXboxSpecsBlock(ctx, x, y, w, h, state, px, vis = {}) {
    const mx = (v) => v * px.pxPerMmX;
    const my = (v) => v * px.pxPerMmY;
    const showBadges = vis.xboxBadges !== false;
    const showGrid = vis.xboxSpecsGrid !== false;
    if (!showBadges && !showGrid) return;

    ctx.save();
    roundRectPath(ctx, x, y, w, h, my(1.4));
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(16, 124, 16, 0.65)';
    ctx.lineWidth = mx(0.35);
    ctx.stroke();

    const pad = mx(3.0);

    if (showBadges) {
      const badges =
        Array.isArray(state.xboxBadges) && state.xboxBadges.length
          ? state.xboxBadges
          : ['4K ULTRA HD', 'HDR10', '60 FPS+', 'SMART DELIVERY'];
      const pillH = showGrid ? h * 0.34 : h * 0.66;
      const pillY = showGrid ? y + h * 0.10 : y + (h - pillH) / 2;
      const gap = mx(1.8);
      const pillW = (w - pad * 2 - gap * (badges.length - 1)) / badges.length;

      badges.forEach((b, i) => {
        const bx = x + pad + i * (pillW + gap);
        roundRectPath(ctx, bx, pillY, pillW, pillH, my(0.9));
        ctx.fillStyle = '#107C10';
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        fitFontSize(ctx, b.toUpperCase(), '800', FONT_SANS, pillH * 0.45, 7, pillW - mx(2));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.toUpperCase(), bx + pillW / 2, pillY + pillH / 2);
      });
    }

    if (showGrid) {
      const specs = state.xboxSpecs || {};
      const cells = [
        { k: 'LOCAL', v: specs.players || '1–2 Players' },
        { k: 'NETWORK', v: specs.online || 'Online Co-op' },
        { k: 'STORAGE', v: specs.storage || '60 GB SSD' },
        { k: 'AUDIO', v: specs.audio || 'Dolby Atmos' }
      ];
      const rowH = showBadges ? h * 0.38 : h * 0.66;
      const rowY = showBadges ? y + h * 0.54 : y + (h - rowH) / 2;
      const cw = (w - pad * 2) / cells.length;

      cells.forEach((c, i) => {
        const cx = x + pad + cw * i;
        if (i > 0) {
          ctx.strokeStyle = 'rgba(255,255,255,0.14)';
          ctx.beginPath();
          ctx.moveTo(cx, rowY);
          ctx.lineTo(cx, rowY + rowH);
          ctx.stroke();
        }
        ctx.fillStyle = '#86EFAC';
        ctx.font = `800 ${Math.round(rowH * 0.34)}px ${FONT_SANS}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(c.k, cx + cw / 2, rowY);

        ctx.fillStyle = '#FFFFFF';
        fitFontSize(ctx, c.v, '600', FONT_SANS, rowH * 0.38, 7, cw - mx(2));
        ctx.textBaseline = 'bottom';
        ctx.fillText(c.v, cx + cw / 2, rowY + rowH);
      });
    }

    ctx.restore();
  }

  /**
   * Renders Steam Feature Chips + PC/Mac Minimum & Recommended System Requirements Table.
   */
  function drawSteamSpecsBlock(ctx, x, y, w, h, state, px, vis = {}) {
    const mx = (v) => v * px.pxPerMmX;
    const my = (v) => v * px.pxPerMmY;
    const showChips = vis.steamFeatures !== false;
    const showSysReq = vis.steamSysReq !== false;
    if (!showChips && !showSysReq) return;

    ctx.save();

    const chipH = showChips ? (showSysReq ? h * 0.17 : h) : 0;

    if (showChips) {
      const chips =
        Array.isArray(state.steamFeatures) && state.steamFeatures.length
          ? state.steamFeatures.slice(0, 6)
          : ['Single-player', 'Steam Achievements', 'Full Controller Support', 'Steam Cloud'];
      const gap = mx(1.5);
      const chipW = (w - gap * (chips.length - 1)) / chips.length;

      chips.forEach((ch, idx) => {
        const cx = x + idx * (chipW + gap);
        roundRectPath(ctx, cx, y, chipW, chipH, my(0.9));
        const isDeck = /deck/i.test(ch);
        ctx.fillStyle = isDeck ? 'rgba(89, 191, 64, 0.18)' : 'rgba(102, 192, 244, 0.14)';
        ctx.fill();
        ctx.strokeStyle = isDeck ? '#59BF40' : 'rgba(102, 192, 244, 0.45)';
        ctx.lineWidth = mx(0.25);
        ctx.stroke();

        ctx.fillStyle = isDeck ? '#A7F3D0' : '#E0F2FE';
        fitFontSize(ctx, ch, '700', FONT_SANS, chipH * 0.44, 6.5, chipW - mx(2));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ch, cx + chipW / 2, y + chipH / 2);
      });
    }

    if (showSysReq) {
      const boxY = showChips ? y + chipH + my(1.8) : y;
      const boxH = showChips ? h - chipH - my(1.8) : h;
      roundRectPath(ctx, x, boxY, w, boxH, my(1.4));
      ctx.fillStyle = 'rgba(11, 18, 26, 0.85)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(102, 192, 244, 0.35)';
      ctx.lineWidth = mx(0.3);
      ctx.stroke();

      const headH = boxH * 0.18;
      ctx.fillStyle = 'rgba(102, 192, 244, 0.16)';
      ctx.save();
      roundRectPath(ctx, x, boxY, w, boxH, my(1.4));
      ctx.clip();
      ctx.fillRect(x, boxY, w, headH);
      ctx.restore();

      const pad = mx(2.8);
      const colW = (w - pad * 3) / 2;
      const leftX = x + pad;
      const rightX = x + pad * 2 + colW;

      ctx.fillStyle = '#66C0F4';
      ctx.font = `800 ${Math.round(headH * 0.58)}px ${FONT_SANS}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('MINIMUM SYSTEM REQUIREMENTS', leftX, boxY + headH / 2);
      ctx.fillText('RECOMMENDED SPECIFICATIONS', rightX, boxY + headH / 2);

      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(x + w / 2, boxY + headH);
      ctx.lineTo(x + w / 2, boxY + boxH);
      ctx.stroke();

      const min = state.sysReqMin || {};
      const rec = state.sysReqRec || {};
      const rows = [
        ['OS', min.os, rec.os],
        ['CPU', min.cpu, rec.cpu],
        ['MEM', min.ram, rec.ram],
        ['GPU', min.gpu, rec.gpu],
        ['DISK', min.storage, rec.storage]
      ];

      const bodyY = boxY + headH + my(1.0);
      const rowH = (boxH - headH - my(2.0)) / rows.length;
      const labelW = mx(8.5);

      rows.forEach(([lbl, minVal, recVal], idx) => {
        const ry = bodyY + idx * rowH + rowH / 2;
        ctx.font = `800 ${Math.max(7, Math.round(rowH * 0.54))}px ${FONT_SANS}`;
        ctx.fillStyle = '#94A3B8';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillText(lbl + ':', leftX, ry);
        ctx.fillText(lbl + ':', rightX, ry);

        ctx.fillStyle = '#F1F5F9';
        fitFontSize(ctx, minVal || '-', '500', FONT_SANS, rowH * 0.56, 6.5, colW - labelW);
        ctx.fillText(minVal || '-', leftX + labelW, ry);

        fitFontSize(ctx, recVal || '-', '500', FONT_SANS, rowH * 0.56, 6.5, colW - labelW);
        ctx.fillText(recVal || '-', rightX + labelW, ry);
      });
    }

    ctx.restore();
  }

  /**
   * Renders the Back Panel (left-hand panel of full wrap).
   */
  function renderBackPanel(ctx, geom, state, images) {
    const { platform, px } = geom;
    const bx = px.back.x;
    const by = px.back.y;
    const bw = px.back.w;
    const bh = px.back.h;
    const mx = (v) => v * px.pxPerMmX;
    const my = (v) => v * px.pxPerMmY;
    const vis = state.backVisibility || {};

    const theme = ART_THEMES[state.artTheme] || ART_THEMES['crimson-nebula'];

    // 1. Rich editorial dark background with subtle ambient top glow from theme
    ctx.save();
    ctx.beginPath();
    ctx.rect(bx, by, bw, bh);
    ctx.clip();

    const bgGrad = ctx.createLinearGradient(bx, by, bx, by + bh);
    bgGrad.addColorStop(0, platform.backBgDefault);
    bgGrad.addColorStop(0.45, '#0D1219');
    bgGrad.addColorStop(1, '#090C11');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(bx, by, bw, bh);

    // Optional full-bleed Back Cover Key Art with adjustable readability scrim (0%..95%)
    if (vis.backArt !== false && images && images.backArt) {
      drawImageCover(ctx, images.backArt, bx, by, bw, bh, state.backArtTransform);
      const backDim = Math.max(0, Math.min(0.96, Number(state.backArtDim ?? 0.72)));
      if (backDim > 0.005) {
        const scrim = ctx.createLinearGradient(bx, by, bx, by + bh);
        scrim.addColorStop(0, `rgba(9, 12, 18, ${Math.min(0.96, backDim * 1.04).toFixed(3)})`);
        scrim.addColorStop(0.5, `rgba(9, 12, 18, ${(backDim * 0.86).toFixed(3)})`);
        scrim.addColorStop(1, `rgba(8, 10, 15, ${Math.min(0.98, backDim * 1.15).toFixed(3)})`);
        ctx.fillStyle = scrim;
        ctx.fillRect(bx, by, bw, bh);
      }
    } else {
      const wash = ctx.createRadialGradient(
        bx + bw * 0.8,
        by + bh * 0.14,
        mx(5),
        bx + bw * 0.8,
        by + bh * 0.14,
        bw * 0.75
      );
      wash.addColorStop(0, (state.accentColor || theme.glow) + '26');
      wash.addColorStop(1, '#00000000');
      ctx.fillStyle = wash;
      ctx.fillRect(bx, by, bw, bh);
    }

    // Top platform accent bar
    const topBarH = vis.topAccentBar !== false ? my(4.0) : 0;
    if (topBarH > 0) {
      ctx.fillStyle =
        platform.id === 'switch2'
          ? '#E60012'
          : platform.id === 'xbox'
          ? '#107C10'
          : platform.id === 'ps5'
          ? '#00439C'
          : '#66C0F4';
      ctx.fillRect(bx, by, bw, topBarH);
    }

    const padX = mx(6.0);
    const innerW = bw - padX * 2;
    let curY = by + topBarH + my(4.8);

    // 2. Back Headline & Story Blurb
    const accent = state.accentColor || '#FFD166';
    if (vis.headline !== false && state.backHeadline) {
      fitFontSize(
        ctx,
        state.backHeadline.toUpperCase(),
        '900',
        FONT_DISPLAY,
        my(4.8),
        my(3.0),
        innerW
      );
      ctx.fillStyle = accent;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(state.backHeadline.toUpperCase(), bx + padX, curY);
      curY += my(5.8);
    }

    if (vis.blurb !== false && state.backBlurb) {
      const blurbFont = my(platform.id === 'switch2' ? 2.55 : 2.75);
      ctx.font = `500 ${Math.round(blurbFont)}px ${FONT_SANS}`;
      ctx.fillStyle = '#E2E8F0';
      const maxBlurbLines = platform.id === 'steam' ? 5 : 4;
      const lines = wrapTextLines(ctx, state.backBlurb, innerW).slice(0, maxBlurbLines);
      for (const line of lines) {
        ctx.fillText(line, bx + padX, curY);
        curY += blurbFont * 1.28;
      }
      curY += my(2.2);
    }

    // 3. Gameplay Screenshots Showcase (supports 3, 2, 1, or 0 visible shots)
    if (vis.screenshots !== false) {
      const showCaps = vis.screenshotCaptions !== false;
      const captions = state.screenshotCaptions || [];
      const rawShots = [
        { idx: 0, enabled: vis.shot1 !== false, img: images?.screen1, cap: captions[0] },
        { idx: 1, enabled: vis.shot2 !== false, img: images?.screen2, cap: captions[1] },
        { idx: 2, enabled: vis.shot3 !== false, img: images?.screen3, cap: captions[2] }
      ].filter((s) => s.enabled);

      if (rawShots.length === 3 && platform.id === 'switch2') {
        const gap = mx(2.6);
        const smallW = (innerW - gap) / 2;
        const smallH = (smallW * 9) / 16;
        const heroH = my(24.5);

        drawFramedScreenshot(
          ctx,
          bx + padX,
          curY,
          innerW,
          heroH,
          rawShots[0].img,
          state.artTheme,
          rawShots[0].idx + 1,
          showCaps ? rawShots[0].cap : '',
          accent,
          px
        );
        curY += heroH + my(2.4);

        drawFramedScreenshot(
          ctx,
          bx + padX,
          curY,
          smallW,
          smallH,
          rawShots[1].img,
          state.artTheme,
          rawShots[1].idx + 1,
          showCaps ? rawShots[1].cap : '',
          accent,
          px
        );
        drawFramedScreenshot(
          ctx,
          bx + padX + smallW + gap,
          curY,
          smallW,
          smallH,
          rawShots[2].img,
          state.artTheme,
          rawShots[2].idx + 1,
          showCaps ? rawShots[2].cap : '',
          accent,
          px
        );
        curY += smallH + my(3.2);
      } else if (rawShots.length >= 2) {
        const count = rawShots.length;
        const gap = mx(2.8);
        const shotW = (innerW - gap * (count - 1)) / count;
        const baseH = (shotW * 9) / 16;
        const shotH = Math.min(
          my(platform.id === 'steam' ? 32 : 26),
          baseH + (platform.id === 'steam' && count === 3 ? my(4.0) : 0)
        );
        rawShots.forEach((s, i) => {
          drawFramedScreenshot(
            ctx,
            bx + padX + i * (shotW + gap),
            curY,
            shotW,
            shotH,
            s.img,
            state.artTheme,
            s.idx + 1,
            showCaps ? s.cap : '',
            accent,
            px
          );
        });
        curY += shotH + my(3.6);
      } else if (rawShots.length === 1) {
        const heroH = my(platform.id === 'steam' ? 38.0 : 31.0);
        drawFramedScreenshot(
          ctx,
          bx + padX,
          curY,
          innerW,
          heroH,
          rawShots[0].img,
          state.artTheme,
          rawShots[0].idx + 1,
          showCaps ? rawShots[0].cap : '',
          accent,
          px
        );
        curY += heroH + my(3.4);
      }
    }

    // 4. Feature Bullets
    if (vis.features !== false) {
      const rawFeats = state.features || [];
      const featEnabled = [vis.feat1 !== false, vis.feat2 !== false, vis.feat3 !== false];
      const features = rawFeats
        .filter((val, idx) => idx < 3 && featEnabled[idx] && Boolean(val && val.trim()));

      if (features.length) {
        const featFont = my(platform.id === 'switch2' ? 2.45 : 2.65);
        ctx.font = `600 ${Math.round(featFont)}px ${FONT_SANS}`;
        for (const feat of features) {
          ctx.fillStyle = accent;
          ctx.fillRect(bx + padX, curY + featFont * 0.28, mx(1.5), mx(1.5));

          ctx.fillStyle = '#F8FAFC';
          const wrapped = wrapTextLines(ctx, feat, innerW - mx(3.2));
          ctx.fillText(wrapped[0] || '', bx + padX + mx(3.0), curY);
          curY += featFont * 1.48;
        }
        curY += my(2.0);
      }
    }

    // Calculate bottom footer heights based on visibility
    const legalContent = state.legalText || platform.legalDefault;
    const showLegal = vis.legal !== false && Boolean(legalContent && legalContent.trim());
    const showBackEsrb = vis.backEsrb !== false;
    const showGiftBox = vis.giftBox !== false;
    const hasFooterBoxes = showBackEsrb || showGiftBox;

    const legalH = showLegal ? my(6.2) : 0;
    const footerBoxH = hasFooterBoxes ? my(platform.id === 'steam' ? 22.0 : 20.0) : 0;
    const footerY = by + bh - my(4.5) - legalH - footerBoxH;

    // 5. Platform-Specific Spec Module fitted cleanly above Footer
    if (vis.specsBlock !== false) {
      const specAnchorBottom = hasFooterBoxes
        ? footerY - my(2.8)
        : showLegal
        ? footerY - my(2.2)
        : by + bh - my(5.5);
      const availSpecH = Math.max(my(8), specAnchorBottom - curY);

      if (platform.id === 'switch2') {
        const showModes = vis.switchPlayModes !== false;
        const showStrip = vis.switchSpecsStrip !== false && Boolean(state.switchSpecs);
        if (showModes || showStrip) {
          const targetH = showModes && showStrip ? my(25.5) : showModes ? my(20.5) : my(6.8);
          const gridH = Math.min(targetH, availSpecH);
          drawSwitchPlayModesGrid(
            ctx,
            bx + padX,
            specAnchorBottom - gridH,
            innerW,
            gridH,
            state.switchPlayers,
            state.switchSpecs,
            px,
            vis
          );
        }
      } else if (platform.id === 'xbox') {
        const showBadges = vis.xboxBadges !== false;
        const showGrid = vis.xboxSpecsGrid !== false;
        if (showBadges || showGrid) {
          const targetH = showBadges && showGrid ? my(24.0) : showBadges ? my(10.5) : my(13.5);
          const gridH = Math.min(targetH, availSpecH);
          drawXboxSpecsBlock(
            ctx,
            bx + padX,
            specAnchorBottom - gridH,
            innerW,
            gridH,
            state,
            px,
            vis
          );
        }
      } else if (platform.id === 'ps5') {
        const showBadges = vis.ps5Badges !== false;
        const showGrid = vis.ps5SpecsGrid !== false;
        if (showBadges || showGrid) {
          const targetH = showBadges && showGrid ? my(24.0) : showBadges ? my(10.5) : my(13.5);
          const gridH = Math.min(targetH, availSpecH);
          drawPs5SpecsBlock(
            ctx,
            bx + padX,
            specAnchorBottom - gridH,
            innerW,
            gridH,
            state,
            px,
            vis
          );
        }
      } else {
        const showChips = vis.steamFeatures !== false;
        const showSysReq = vis.steamSysReq !== false;
        if (showChips || showSysReq) {
          const targetH = showChips && showSysReq ? my(38.0) : showChips ? my(6.6) : my(30.0);
          const gridH = Math.min(targetH, availSpecH);
          drawSteamSpecsBlock(
            ctx,
            bx + padX,
            specAnchorBottom - gridH,
            innerW,
            gridH,
            state,
            px,
            vis
          );
        }
      }
    }

    // 6. Bottom Row: ESRB Full Descriptor Box (Left) + Gift / Barcode Box (Right)
    if (hasFooterBoxes) {
      const footerGap = mx(2.8);
      const esrbFullW = showBackEsrb && showGiftBox ? innerW * 0.47 : innerW * 0.52;
      const giftBoxW =
        showBackEsrb && showGiftBox ? innerW - esrbFullW - footerGap : innerW * 0.56;

      if (showBackEsrb) {
        drawEsrbBadge(
          ctx,
          bx + padX,
          footerY,
          esrbFullW,
          footerBoxH,
          state.esrb,
          state.esrbDescriptors,
          state.esrbInteract,
          true
        );
      }

      if (showGiftBox) {
        const gx = showBackEsrb
          ? bx + padX + esrbFullW + footerGap
          : bx + padX + innerW - giftBoxW;
        drawGiftOrBarcodeBox(
          ctx,
          gx,
          footerY,
          giftBoxW,
          footerBoxH,
          state,
          platform.id === 'switch2'
            ? '#E60012'
            : platform.id === 'xbox'
            ? '#107C10'
            : '#66C0F4'
        );
      }
    }

    // 7. Legal / Copyright Fine Print
    if (showLegal) {
      const legalY = footerY + (hasFooterBoxes ? footerBoxH + my(1.6) : 0);
      const legalFont = my(1.75);
      ctx.font = `400 ${Math.max(8, Math.round(legalFont))}px ${FONT_SANS}`;
      ctx.fillStyle = '#94A3B8';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const legalLines = wrapTextLines(ctx, legalContent, innerW).slice(0, 2);
      legalLines.forEach((ln, idx) => {
        ctx.fillText(ln, bx + padX, legalY + idx * legalFont * 1.25);
      });
    }

    ctx.restore();
  }

  function drawFramedScreenshot(ctx, x, y, w, h, img, artTheme, seed, caption, accent, px) {
    const mx = (v) => v * px.pxPerMmX;
    const my = (v) => v * px.pxPerMmY;

    ctx.save();
    roundRectPath(ctx, x, y, w, h, my(1.1));
    ctx.clip();

    if (img) {
      drawImageCover(ctx, img, x, y, w, h, { zoom: 1 });
    } else {
      drawProceduralScene(ctx, x, y, w, h, artTheme, seed, accent);
    }

    if (caption) {
      const capH = Math.max(my(4.2), h * 0.22);
      const grad = ctx.createLinearGradient(x, y + h - capH * 1.4, x, y + h);
      grad.addColorStop(0, 'rgba(8, 11, 18, 0)');
      grad.addColorStop(1, 'rgba(8, 11, 18, 0.88)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y + h - capH * 1.4, w, capH * 1.4);

      ctx.fillStyle = '#F8FAFC';
      fitFontSize(ctx, caption, '700', FONT_SANS, my(2.1), 7, w - mx(3));
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(caption, x + mx(1.8), y + h - my(1.0));
    }
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, x, y, w, h, my(1.1));
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = mx(0.32);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Non-printing interactive studio overlay showing Spine Fold Lines & 5mm Case Safe Zones.
   * Only rendered on the preview canvas when options.showGuidesOverlay === true;
   * NEVER enabled when rendering the PDF export canvas!
   */
  function renderStudioGuidesOverlay(ctx, geom) {
    const { px, platform } = geom;
    const mx = (v) => v * px.pxPerMmX;
    const my = (v) => v * px.pxPerMmY;

    ctx.save();

    // Spine fold lines
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = Math.max(3, mx(0.35));
    ctx.setLineDash([mx(2.0), mx(1.4)]);

    ctx.beginPath();
    ctx.moveTo(px.spine.x, 0);
    ctx.lineTo(px.spine.x, px.height);
    ctx.moveTo(px.front.x, 0);
    ctx.lineTo(px.front.x, px.height);
    ctx.stroke();

    // 5mm safe zone inside Back and Front panels
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.78)';
    ctx.lineWidth = Math.max(2, mx(0.25));
    ctx.setLineDash([mx(1.2), mx(1.2)]);
    const safeX = mx(5.0);
    const safeY = my(5.0);
    ctx.strokeRect(px.back.x + safeX, safeY, px.back.w - safeX * 2, px.height - safeY * 2);
    ctx.strokeRect(px.front.x + safeX, safeY, px.front.w - safeX * 2, px.height - safeY * 2);

    ctx.setLineDash([]);
    // Top dimension callout pills
    const badges = [
      { x: px.back.x + px.back.w / 2, text: `BACK (${platform.panelMm} × ${platform.heightMm} mm)` },
      { x: px.spine.x + px.spine.w / 2, text: `SPINE (${platform.spineMm} mm)` },
      { x: px.front.x + px.front.w / 2, text: `FRONT (${platform.panelMm} × ${platform.heightMm} mm)` }
    ];

    ctx.font = `800 ${Math.round(my(2.6))}px ${FONT_MONO}`;
    badges.forEach((b) => {
      const tw = ctx.measureText(b.text).width + mx(4);
      const th = my(4.6);
      roundRectPath(ctx, b.x - tw / 2, my(1.5), tw, th, th / 2);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
      ctx.fill();
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = mx(0.25);
      ctx.stroke();

      ctx.fillStyle = '#E0F2FE';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.text, b.x, my(1.5) + th / 2);
    });

    ctx.restore();
  }

  /**
   * Main entry point: renders full 300 DPI cover wrap onto `canvas`.
   */
  function renderFullWrapCover(canvas, state, images = {}, options = {}) {
    const geom = getLayoutGeometry(state.platform);
    const { width, height } = geom.px;

    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.fillStyle = '#0B0F17';
    ctx.fillRect(0, 0, width, height);

    renderBackPanel(ctx, geom, state, images);
    renderSpinePanel(ctx, geom, state);
    renderFrontPanel(ctx, geom, state, images);

    if (options.showGuidesOverlay) {
      renderStudioGuidesOverlay(ctx, geom);
    }

    return geom;
  }

  return {
    renderFullWrapCover,
    drawProceduralScene
  };
});
