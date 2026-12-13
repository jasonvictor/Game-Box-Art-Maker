/**
 * Interactive Studio UI Controller for Game Box Maker.
 * Connects form state, local image uploads, SteamGridDB search & artwork picker,
 * camera views, JSON presets, and 100%-scale 300 DPI PDF export.
 */
(function () {
  'use strict';

  const Specs = window.GameBoxSpecs;
  const Pdf = window.GameBoxPdf;
  const Renderer = window.GameBoxCanvasRenderer;

  const {
    PLATFORMS,
    ESRB_RATINGS,
    checkSheetFit,
    createDefaultState
  } = Specs;

  const SGDB_STORAGE_KEY = 'gamebox_sgdb_api_key';
  const AI_KEY_STORAGE = 'gamebox_ai_api_key';
  const AI_PROVIDER_STORAGE = 'gamebox_ai_provider';
  const API_BASE = window.location.protocol.startsWith('http')
    ? ''
    : 'http://127.0.0.1:4173';

  const IMAGE_SLOTS = ['frontArt', 'backArt', 'titleLogo', 'screen1', 'screen2', 'screen3'];

  // Master offscreen 300 DPI canvas (used for clean zooming and pristine PDF export)
  const masterCanvas = document.createElement('canvas');
  const previewCanvas = document.getElementById('preview-canvas');

  let state = createDefaultState('switch2-chrono');
  const loadedImages = {
    frontArt: null,
    backArt: null,
    titleLogo: null,
    screen1: null,
    screen2: null,
    screen3: null
  };

  let activeView = 'full'; // 'full' | 'front' | 'spine' | 'back'
  let showStudioGuides = false;
  let renderQueued = false;

  // SteamGridDB browser state
  const sgdbState = {
    hasServerKey: false,
    proxyReachable: true,
    games: [],
    selectedGame: null,
    activeTab: 'frontCovers',
    assets: {
      frontCovers: [],
      backHeroes: [],
      logos: [],
      screenshots: []
    },
    steamMeta: null
  };

  // AI Box Copywriter state
  const aiState = {
    hasServerKey: false,
    serverProvider: null,
    serverModel: 'gemini-3.5-flash-lite',
    lastCopySnapshot: null
  };

  const el = (id) => document.getElementById(id);

  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      renderNow();
    });
  }

  function renderNow() {
    const geom = Renderer.renderFullWrapCover(masterCanvas, state, loadedImages, {
      showGuidesOverlay: showStudioGuides
    });

    const pCtx = previewCanvas.getContext('2d', { alpha: false });

    if (activeView === 'full') {
      previewCanvas.width = geom.px.width;
      previewCanvas.height = geom.px.height;
      pCtx.drawImage(masterCanvas, 0, 0);
    } else if (activeView === 'front') {
      const { x, y, w, h } = geom.px.front;
      previewCanvas.width = w;
      previewCanvas.height = h;
      pCtx.drawImage(masterCanvas, x, y, w, h, 0, 0, w, h);
    } else if (activeView === 'back') {
      const { x, y, w, h } = geom.px.back;
      previewCanvas.width = w;
      previewCanvas.height = h;
      pCtx.drawImage(masterCanvas, x, y, w, h, 0, 0, w, h);
    } else if (activeView === 'spine') {
      const pad = Math.round(geom.px.spine.w * 1.1);
      const sx = Math.max(0, geom.px.spine.x - pad);
      const sw = geom.px.spine.w + pad * 2;
      const sh = geom.px.height;
      previewCanvas.width = sw;
      previewCanvas.height = sh;
      pCtx.drawImage(masterCanvas, sx, 0, sw, sh, 0, 0, sw, sh);
    }

    updateTelemetryUI(geom);
    updatePanControlsUI();
    renderSgdbFooterSlotPills();
  }

  function updatePanControlsUI() {
    const canPan = Boolean(loadedImages.frontArt) && (activeView === 'full' || activeView === 'front');
    const isPanned =
      Math.abs(Number(state.frontArtTransform?.offsetX) || 0) > 0.5 ||
      Math.abs(Number(state.frontArtTransform?.offsetY) || 0) > 0.5;

    previewCanvas.classList.toggle('is-pannable', canPan);

    const hint = el('pan-hint');
    if (hint) hint.hidden = !canPan || isPanned;

    const resetBtn = el('btn-reset-pan');
    if (resetBtn) resetBtn.hidden = !canPan || !isPanned;
  }

  function updateTelemetryUI(geom) {
    const { platform } = geom;
    const brandForUi =
      platform.id === 'switch2'
        ? '#E60012'
        : platform.id === 'xbox'
        ? '#107C10'
        : '#2A75BB';
    document.body.style.setProperty('--platform-brand', brandForUi);

    el('meta-dims').textContent = `${platform.widthMm.toFixed(1)} × ${platform.heightMm.toFixed(
      1
    )} mm (${platform.displayInches})`;
    el('meta-spine').textContent = `${platform.spineMm} mm (${platform.spinePx} px)`;
    el('meta-px').textContent = `${platform.canvasWidth} × ${platform.canvasHeight} px`;

    const fit = checkSheetFit(state.platform, state.sheetSize);
    const banner = el('sheet-fit-banner');
    banner.textContent = fit.message;
    banner.className = `fit-banner fit-${fit.level}`;

    const marksFieldset = el('print-marks-fieldset');
    if (state.sheetSize === 'trim') {
      marksFieldset.setAttribute('inert', '');
    } else {
      marksFieldset.removeAttribute('inert');
    }
  }

  function populateSpineStyleOptions(platformId, selectedStyle) {
    const platform = PLATFORMS[platformId] || PLATFORMS.switch2;
    const select = el('spine-style');
    select.innerHTML = '';
    for (const s of platform.spineStyles) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.label;
      select.appendChild(opt);
    }
    const valid = platform.spineStyles.some((s) => s.id === selectedStyle)
      ? selectedStyle
      : platform.defaultSpineStyle;
    state.spineStyle = valid;
    select.value = valid;
  }

  function syncPlatformSpecPanes(platformId) {
    el('spec-pane-switch2').hidden = platformId !== 'switch2';
    el('spec-pane-xbox').hidden = platformId !== 'xbox';
    el('spec-pane-steam').hidden = platformId !== 'steam';
  }

  function syncGiftModePanes() {
    el('pane-gift-fields').hidden = state.giftMode !== 'gift';
    el('pane-barcode-fields').hidden = state.giftMode !== 'barcode';
  }

  function syncFormFromState() {
    const platRadio = document.querySelector(
      `input[name="platform"][value="${state.platform}"]`
    );
    if (platRadio) platRadio.checked = true;

    populateSpineStyleOptions(state.platform, state.spineStyle);
    syncPlatformSpecPanes(state.platform);

    el('sheet-size').value = state.sheetSize || 'letter';
    el('chk-crop').checked = state.includeCropMarks !== false;
    el('chk-fold').checked = state.includeFoldGuides !== false;
    el('chk-ruler').checked = state.includeScaleRuler !== false;

    el('game-title').value = state.title || '';
    el('game-subtitle').value = state.subtitle || '';
    el('accent-color').value = state.accentColor || '#FFD166';
    el('edition-badge').value = state.editionBadge || '';
    el('front-callout').value = state.frontCallout || '';
    el('publisher').value = state.publisher || '';
    el('art-theme').value = state.artTheme || 'crimson-nebula';

    el('title-position').value = state.titlePosition || 'bottom';
    const tScale = Number(state.titleScale) || 1;
    el('title-scale').value = String(tScale);
    el('val-title-scale').textContent = `${Math.round(tScale * 100)}%`;
    el('chk-show-title').checked = state.showFrontTitle !== false;

    const zoom = Number(state.frontArtTransform?.zoom) || 1;
    const dim = Number(state.frontArtTransform?.dim ?? 0.22);
    el('art-zoom').value = String(zoom);
    el('val-art-zoom').textContent = `${Math.round(zoom * 100)}%`;
    el('art-dim').value = String(dim);
    el('val-art-dim').textContent = `${Math.round(dim * 100)}%`;

    const backDim = Number(state.backArtDim ?? 0.72);
    el('back-art-dim').value = String(backDim);
    el('val-back-dim').textContent = `${Math.round(backDim * 100)}%`;

    el('spine-orientation').value = state.spineOrientation || 'top-down';

    const esrbRadio = document.querySelector(`input[name="esrb"][value="${state.esrb}"]`);
    if (esrbRadio) esrbRadio.checked = true;
    el('esrb-descriptors').value = state.esrbDescriptors || '';
    el('esrb-interact').value = state.esrbInteract || '';

    el('back-headline').value = state.backHeadline || '';
    el('back-blurb').value = state.backBlurb || '';

    const feats = state.features || [];
    el('feat-1').value = feats[0] || '';
    el('feat-2').value = feats[1] || '';
    el('feat-3').value = feats[2] || '';

    const caps = state.screenshotCaptions || [];
    el('cap-1').value = caps[0] || '';
    el('cap-2').value = caps[1] || '';
    el('cap-3').value = caps[2] || '';

    // Switch 2
    el('sw-tv').value = state.switchPlayers?.tv || '1–4';
    el('sw-tabletop').value = state.switchPlayers?.tabletop || '1–4';
    el('sw-handheld').value = state.switchPlayers?.handheld || '1';
    el('sw-specs').value = state.switchSpecs || '';

    // Xbox
    el('xb-badges').value = (state.xboxBadges || []).join(', ');
    el('xb-players').value = state.xboxSpecs?.players || '';
    el('xb-online').value = state.xboxSpecs?.online || '';
    el('xb-storage').value = state.xboxSpecs?.storage || '';
    el('xb-audio').value = state.xboxSpecs?.audio || '';

    // Steam
    el('st-features').value = (state.steamFeatures || []).join(', ');
    el('st-min-os').value = state.sysReqMin?.os || '';
    el('st-rec-os').value = state.sysReqRec?.os || '';
    el('st-min-cpu').value = state.sysReqMin?.cpu || '';
    el('st-rec-cpu').value = state.sysReqRec?.cpu || '';
    el('st-min-gpu').value = state.sysReqMin?.gpu || '';
    el('st-rec-gpu').value = state.sysReqRec?.gpu || '';
    el('st-min-ram').value = state.sysReqMin?.ram || '';
    el('st-min-disk').value = state.sysReqMin?.storage || '';

    // Gift / Barcode
    const gmRadio = document.querySelector(
      `input[name="giftMode"][value="${state.giftMode || 'gift'}"]`
    );
    if (gmRadio) gmRadio.checked = true;
    syncGiftModePanes();

    el('gift-badge-text').value = state.giftBadgeText || '';
    el('gift-code').value = state.giftCode || '';
    el('gift-to').value = state.giftTo || '';
    el('gift-from').value = state.giftFrom || '';
    el('barcode-digits').value = state.barcodeDigits || '';
    el('legal-text').value = state.legalText || '';

    syncVisibilityControlsUI();
  }

  function syncVisibilityControlsUI() {
    state.backVisibility = {
      ...(Specs.DEFAULT_BACK_VISIBILITY || {}),
      ...(state.backVisibility || {})
    };

    document.querySelectorAll('input[data-vis-key]').forEach((chk) => {
      const key = chk.dataset.visKey;
      const isVisible = state.backVisibility[key] !== false;
      chk.checked = isVisible;

      document.querySelectorAll(`[data-vis-target="${key}"]`).forEach((target) => {
        if (isVisible) {
          target.removeAttribute('inert');
        } else {
          target.setAttribute('inert', '');
        }
      });
    });
  }

  function loadDataUrlIntoSlot(slot, dataUrl, labelName = 'Custom Image') {
    if (!dataUrl) {
      loadedImages[slot] = null;
      state.images[slot] = null;
      updateUploadSlotUI(slot, null);
      scheduleRender();
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        loadedImages[slot] = img;
        state.images[slot] = dataUrl;
        updateUploadSlotUI(slot, labelName);
        scheduleRender();
        resolve();
      };
      img.onerror = () => {
        loadedImages[slot] = null;
        updateUploadSlotUI(slot, null);
        scheduleRender();
        showToast('Could not read that image file. Try a PNG, JPEG, or WebP image.', true);
        resolve();
      };
      img.src = dataUrl;
    });
  }

  function updateUploadSlotUI(slot, filename) {
    const container = document.querySelector(`.upload-slot[data-slot="${slot}"]`);
    const statusEl = el(`status-${slot}`);
    const clearBtn = document.querySelector(`.upload-clear[data-clear="${slot}"]`);
    if (!container || !statusEl || !clearBtn) return;

    if (filename) {
      container.classList.add('has-file');
      statusEl.textContent = filename;
      clearBtn.hidden = false;
    } else {
      container.classList.remove('has-file');
      statusEl.textContent =
        slot === 'frontArt'
          ? 'Procedural Scene (Drop Image)'
          : slot === 'backArt'
          ? 'Dark Theme Gradient (Drop Art)'
          : slot === 'titleLogo'
          ? 'Optional (Replaces Text)'
          : 'Auto Scene';
      clearBtn.hidden = true;
    }
  }

  function handleImageFile(slot, file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Unsupported file type. Drop a PNG, JPEG, or WebP image.', true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      loadDataUrlIntoSlot(slot, String(reader.result), file.name);
    };
    reader.readAsDataURL(file);
  }

  async function applyFullStateObject(nextState) {
    const platId = PLATFORMS[nextState.platform] ? nextState.platform : 'switch2';
    const fallback = createDefaultState(
      platId === 'xbox'
        ? 'xbox-vanguard'
        : platId === 'steam'
        ? 'steam-clockwork'
        : 'switch2-chrono'
    );

    state = {
      ...fallback,
      ...nextState,
      platform: platId,
      images: { ...fallback.images, ...(nextState.images || {}) },
      frontArtTransform: {
        ...fallback.frontArtTransform,
        ...(nextState.frontArtTransform || {})
      },
      backVisibility: {
        ...(fallback.backVisibility || {}),
        ...(nextState.backVisibility || {})
      },
      switchPlayers: { ...fallback.switchPlayers, ...(nextState.switchPlayers || {}) },
      xboxSpecs: { ...fallback.xboxSpecs, ...(nextState.xboxSpecs || {}) },
      sysReqMin: { ...fallback.sysReqMin, ...(nextState.sysReqMin || {}) },
      sysReqRec: { ...fallback.sysReqRec, ...(nextState.sysReqRec || {}) }
    };

    syncFormFromState();

    await Promise.all(
      IMAGE_SLOTS.map((slot) =>
        loadDataUrlIntoSlot(
          slot,
          state.images[slot],
          state.images[slot] ? 'Loaded Project Image' : null
        )
      )
    );
    renderNow();
  }

  function showToast(message, isError = false) {
    const toast = el('export-toast');
    toast.textContent = message;
    toast.classList.toggle('is-error', isError);
    toast.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
      toast.hidden = true;
    }, 6500);
  }

  function exportPrintablePdf() {
    const btn = el('btn-download-pdf');
    const labelSpan = btn.querySelector('span');
    const origLabel = labelSpan ? labelSpan.textContent : btn.textContent;
    btn.disabled = true;
    if (labelSpan) labelSpan.textContent = 'Generating PDF...';

    try {
      const exportCanvas = document.createElement('canvas');
      const geom = Renderer.renderFullWrapCover(exportCanvas, state, loadedImages, {
        showGuidesOverlay: false
      });

      const jpegDataUrl = exportCanvas.toDataURL('image/jpeg', 0.98);
      const jpegBytes = Pdf.dataUrlToUint8Array(jpegDataUrl);

      const pdfBytes = Pdf.buildPdfFromCanvasJpeg({
        jpegBytes,
        pixelWidth: geom.px.width,
        pixelHeight: geom.px.height,
        platformId: state.platform,
        sheetId: state.sheetSize,
        includeCropMarks: state.includeCropMarks !== false,
        includeFoldGuides: state.includeFoldGuides !== false,
        includeScaleRuler: state.includeScaleRuler !== false,
        gameTitle: state.title || 'Game Cover'
      });

      const report = Pdf.verifyPdfBytes(pdfBytes);
      if (!report.validPdf || !report.printScalingNone) {
        throw new Error('PDF verification check failed.');
      }

      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const slug = String(state.title || 'game-box-cover')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const filename = `${slug}-${state.platform}-100pct-print.pdf`;

      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);

      showToast(
        `Downloaded ${filename} — Verified ${report.trimWidthMm} × ${report.trimHeightMm} mm @ 300 DPI (100% Scale)`
      );
    } catch (err) {
      showToast(`PDF export failed: ${err.message}`, true);
    } finally {
      btn.disabled = false;
      if (labelSpan) labelSpan.textContent = origLabel;
    }
  }

  function exportProjectJson() {
    const payload = JSON.stringify({ version: 1, state }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const slug = String(state.title || 'game-cover')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-${state.platform}-project.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast(`✓ Saved repeatable JSON config (${slug}-${state.platform}-project.json)`);
  }

  /* ==================== SteamGridDB Integration ==================== */

  function getSavedSgdbKey() {
    try {
      return (localStorage.getItem(SGDB_STORAGE_KEY) || '').trim();
    } catch {
      return '';
    }
  }

  function saveSgdbKey(val) {
    try {
      if (val) localStorage.setItem(SGDB_STORAGE_KEY, val.trim());
      else localStorage.removeItem(SGDB_STORAGE_KEY);
    } catch {
      // ignore private browsing quota errors
    }
    updateSgdbKeyStatusUI();
  }

  function updateSgdbKeyStatusUI() {
    const localKey = getSavedSgdbKey();
    const badge = el('sgdb-key-badge');
    const details = el('sgdb-key-details');

    if (localKey) {
      badge.textContent = '✓ Browser API Key Ready';
      badge.className = 'sgdb-key-badge is-ready';
    } else if (sgdbState.hasServerKey) {
      badge.textContent = '✓ Server .env API Key Active';
      badge.className = 'sgdb-key-badge is-ready';
    } else {
      badge.textContent = 'API Key Required — Click to Set Up';
      badge.className = 'sgdb-key-badge is-missing';
      details.open = true;
    }
  }

  async function checkSgdbProxyStatus() {
    try {
      const res = await fetch(`${API_BASE}/api/sgdb/status`);
      if (!res.ok) throw new Error('Proxy unavailable');
      const data = await res.json();
      sgdbState.proxyReachable = true;
      sgdbState.hasServerKey = Boolean(data.hasServerKey);
      el('sgdb-proxy-note').textContent =
        'Connected to local SteamGridDB proxy — images import cleanly at full resolution with zero CORS/canvas restrictions.';
    } catch {
      sgdbState.proxyReachable = false;
      el('sgdb-proxy-note').textContent =
        'Local proxy server is not running. Run "npm start" (node server.mjs) and open http://127.0.0.1:4173 to enable live SteamGridDB search.';
    }
    updateSgdbKeyStatusUI();
  }

  async function sgdbApiGet(pathAndQuery) {
    const headers = {};
    const localKey = getSavedSgdbKey();
    if (localKey) headers['X-SGDB-Key'] = localKey;

    let res;
    try {
      res = await fetch(`${API_BASE}${pathAndQuery}`, { headers });
    } catch {
      throw new Error(
        'Could not reach local SteamGridDB proxy. Start the studio server with "npm start" and open http://127.0.0.1:4173.'
      );
    }

    const json = await res.json();
    if (!res.ok || json.ok === false) {
      if (res.status === 401) {
        el('sgdb-key-details').open = true;
      }
      throw new Error(json.error || `Request failed (${res.status})`);
    }
    return json;
  }

  function setSgdbStatus(msg) {
    el('sgdb-status-msg').textContent = msg || '';
  }

  function renderSgdbFooterSlotPills() {
    const wrap = el('sgdb-slot-pills');
    if (!wrap) return;
    const defs = [
      ['frontArt', 'Front Art'],
      ['backArt', 'Back Art'],
      ['titleLogo', 'Logo PNG'],
      ['screen1', 'Shot 1'],
      ['screen2', 'Shot 2'],
      ['screen3', 'Shot 3']
    ];
    wrap.innerHTML = '';
    for (const [slot, label] of defs) {
      const span = document.createElement('span');
      const filled = Boolean(state.images[slot]);
      span.className = `slot-state-pill${filled ? ' is-filled' : ''}`;
      span.textContent = filled ? `✓ ${label}` : label;
      wrap.appendChild(span);
    }
  }

  /**
   * Splits a game name like "Metroid Prime 4: Beyond" into Title + Subtitle cleanly.
   */
  function splitGameTitle(fullName) {
    const clean = String(fullName || '').trim();
    const colonIdx = clean.indexOf(':');
    if (colonIdx > 1 && colonIdx < clean.length - 2) {
      return {
        title: clean.slice(0, colonIdx).trim(),
        subtitle: clean.slice(colonIdx + 1).trim()
      };
    }
    const dashMatch = clean.match(/^(.+?)\s+[—–-]\s+(.+)$/);
    if (dashMatch) {
      return {
        title: dashMatch[1].trim(),
        subtitle: dashMatch[2].trim()
      };
    }
    return { title: clean, subtitle: '' };
  }

  async function searchSgdbGames(term) {
    const q = String(term || '').trim();
    if (!q) return;

    setSgdbStatus(`Searching SteamGridDB for "${q}"...`);
    try {
      const data = await sgdbApiGet(`/api/sgdb/search?term=${encodeURIComponent(q)}`);
      sgdbState.games = data.games || [];
      renderSgdbGamesList();

      if (sgdbState.games.length === 0) {
        setSgdbStatus(`No games found matching "${q}".`);
        el('sgdb-gallery').innerHTML =
          '<div class="sgdb-empty">No matching games found. Try a broader title keyword.</div>';
      } else {
        setSgdbStatus(`Found ${sgdbState.games.length} matching titles — loading #1 match...`);
        await selectSgdbGame(sgdbState.games[0]);
      }
    } catch (err) {
      setSgdbStatus(err.message);
      el('sgdb-gallery').innerHTML = '';
      const empty = document.createElement('div');
      empty.className = 'sgdb-empty';
      empty.textContent = err.message;
      el('sgdb-gallery').appendChild(empty);
    }
  }

  function renderSgdbGamesList() {
    const strip = el('sgdb-games-list');
    strip.innerHTML = '';
    for (const g of sgdbState.games) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sgdb-game-chip${sgdbState.selectedGame?.id === g.id ? ' is-selected' : ''}`;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', sgdbState.selectedGame?.id === g.id ? 'true' : 'false');

      const nameSpan = document.createElement('span');
      nameSpan.textContent = g.name;
      btn.appendChild(nameSpan);

      if (g.release_date) {
        const year = new Date(Number(g.release_date) * 1000).getUTCFullYear();
        if (year > 1970 && year < 2100) {
          const yrSpan = document.createElement('span');
          yrSpan.className = 'sgdb-game-year';
          yrSpan.textContent = `(${year})`;
          btn.appendChild(yrSpan);
        }
      }

      btn.addEventListener('click', () => {
        selectSgdbGame(g);
      });
      strip.appendChild(btn);
    }
  }

  async function selectSgdbGame(game) {
    sgdbState.selectedGame = game;
    renderSgdbGamesList();

    // Auto-apply Game Title & Subtitle if checkbox is enabled
    if (el('sgdb-sync-title').checked && game?.name) {
      const { title, subtitle } = splitGameTitle(game.name);
      state.title = title;
      state.subtitle = subtitle;
      el('game-title').value = title;
      el('game-subtitle').value = subtitle;
      scheduleRender();
    }

    el('sgdb-gallery').innerHTML =
      '<div class="sgdb-empty">Loading Front Covers, Back Heroes, Logos &amp; Screenshots...</div>';
    setSgdbStatus(`Loading artwork for ${game.name}...`);

    try {
      const data = await sgdbApiGet(`/api/sgdb/assets?gameId=${encodeURIComponent(game.id)}`);
      sgdbState.assets.frontCovers = data.frontCovers || [];
      sgdbState.assets.backHeroes = data.backHeroes || [];
      sgdbState.assets.logos = data.logos || [];
      sgdbState.assets.screenshots = data.screenshots || [];
      sgdbState.steamMeta = data.steamMeta || null;

      el('cnt-frontCovers').textContent = String(sgdbState.assets.frontCovers.length);
      el('cnt-backHeroes').textContent = String(sgdbState.assets.backHeroes.length);
      el('cnt-logos').textContent = String(sgdbState.assets.logos.length);
      el('cnt-screenshots').textContent = String(sgdbState.assets.screenshots.length);

      el('btn-import-steam-meta').hidden = !sgdbState.steamMeta?.shortDescription;

      renderSgdbGallery();
      setSgdbStatus(
        `Loaded ${game.name}: ${sgdbState.assets.frontCovers.length} front covers, ${sgdbState.assets.backHeroes.length} back heroes, ${sgdbState.assets.logos.length} logos.`
      );
    } catch (err) {
      setSgdbStatus(err.message);
    }
  }

  function setActiveSgdbTab(tabId) {
    sgdbState.activeTab = tabId;
    document.querySelectorAll('.sgdb-tab').forEach((btn) => {
      const active = btn.dataset.sgdbTab === tabId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    renderSgdbGallery();
  }

  function renderSgdbGallery() {
    const gallery = el('sgdb-gallery');
    const tab = sgdbState.activeTab;
    const list = sgdbState.assets[tab] || [];

    const isWide = tab === 'backHeroes' || tab === 'screenshots';
    const isLogo = tab === 'logos';
    gallery.classList.toggle('is-wide-grid', isWide || isLogo);
    gallery.innerHTML = '';

    if (!sgdbState.selectedGame) {
      gallery.innerHTML =
        '<div class="sgdb-empty">Search for a game title above to browse Front Cover Grids, Back Cover Heroes, Transparent Logos, and Screenshots.</div>';
      return;
    }

    if (list.length === 0) {
      gallery.innerHTML =
        '<div class="sgdb-empty">No artwork found in this category for this game. Try another tab above.</div>';
      return;
    }

    for (const item of list) {
      const card = document.createElement('article');
      card.className = `sgdb-card${isWide ? ' is-wide' : ''}${isLogo ? ' is-logo' : ''}`;

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'sgdb-thumb-wrap';

      const img = document.createElement('img');
      img.src = item.thumb || item.url;
      img.alt = `${sgdbState.selectedGame.name} artwork by ${item.author}`;
      img.loading = 'lazy';
      img.width = item.width || 300;
      img.height = item.height || 450;
      thumbWrap.appendChild(img);

      if (item.width && item.height) {
        const dim = document.createElement('span');
        dim.className = 'sgdb-dim-pill';
        dim.textContent = `${item.width}×${item.height}`;
        thumbWrap.appendChild(dim);
      }

      const meta = document.createElement('div');
      meta.className = 'sgdb-card-meta';
      meta.textContent = `By ${item.author}${item.style ? ` • ${item.style}` : ''}`;

      const actions = document.createElement('div');
      actions.className = 'sgdb-card-actions';

      const actionDefs = isLogo
        ? [{ slot: 'titleLogo', label: 'Use as Front Title Logo', primary: true }]
        : [
            { slot: 'frontArt', label: 'Front', primary: tab === 'frontCovers' },
            { slot: 'backArt', label: 'Back Art', primary: tab === 'backHeroes' },
            { slot: 'screen1', label: 'Shot 1', primary: tab === 'screenshots' },
            { slot: 'screen2', label: 'Shot 2', primary: false },
            { slot: 'screen3', label: 'Shot 3', primary: false }
          ];

      for (const act of actionDefs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `sgdb-apply-btn${act.primary ? ' is-primary-slot' : ''}`;
        btn.textContent = act.label;
        btn.addEventListener('click', () => {
          applySgdbAssetToSlot(item, act.slot, btn);
        });
        actions.appendChild(btn);
      }

      card.appendChild(thumbWrap);
      card.appendChild(meta);
      card.appendChild(actions);
      gallery.appendChild(card);
    }
  }

  async function applySgdbAssetToSlot(item, slot, buttonEl) {
    const origText = buttonEl.textContent;
    buttonEl.disabled = true;
    buttonEl.textContent = 'Loading...';
    setSgdbStatus(`Downloading full-resolution ${item.width}×${item.height} asset for ${slot}...`);

    try {
      const data = await sgdbApiGet(`/api/sgdb/image?url=${encodeURIComponent(item.url)}`);
      const label = `SGDB: ${sgdbState.selectedGame?.name || 'Art'} (${item.width}×${item.height})`;
      await loadDataUrlIntoSlot(slot, data.dataUrl, label);

      // Reset pan/zoom when choosing new front art; ensure assigned back/screenshot slots are visible
      if (slot === 'frontArt') {
        state.frontArtTransform.zoom = 1.0;
        state.frontArtTransform.offsetX = 0;
        state.frontArtTransform.offsetY = 0;
        el('art-zoom').value = '1';
        el('val-art-zoom').textContent = '100%';
      } else if (slot === 'backArt') {
        state.backVisibility.backArt = true;
        syncVisibilityControlsUI();
      } else if (slot === 'screen1' || slot === 'screen2' || slot === 'screen3') {
        state.backVisibility.screenshots = true;
        const shotKey = slot === 'screen1' ? 'shot1' : slot === 'screen2' ? 'shot2' : 'shot3';
        state.backVisibility[shotKey] = true;
        syncVisibilityControlsUI();
      }

      buttonEl.textContent = '✓ Applied';
      setSgdbStatus(`✓ Applied ${sgdbState.selectedGame?.name || ''} artwork to ${slot}!`);
      setTimeout(() => {
        buttonEl.textContent = origText;
        buttonEl.disabled = false;
      }, 1100);
    } catch (err) {
      buttonEl.textContent = origText;
      buttonEl.disabled = false;
      setSgdbStatus(`Error: ${err.message}`);
    }
  }

  function openSgdbModal(initialTab = 'frontCovers') {
    const dialog = el('sgdb-dialog');
    setActiveSgdbTab(initialTab);
    checkSgdbProxyStatus();
    renderSgdbFooterSlotPills();

    const searchInput = el('sgdb-search-input');
    // Pre-populate search input with current title if user hasn't searched yet
    if (!searchInput.value && state.title && state.title !== 'ASTRAL RIDERS') {
      searchInput.value = state.title;
    }

    dialog.showModal();
    searchInput.focus();
  }

  /**
   * Safari / cross-browser fallback for `<dialog closedby="any">` light-dismiss.
   */
  function attachDialogLightDismissFallback(dialog) {
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      dialog.addEventListener('click', (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!inside) dialog.close();
      });
    }
  }

  function bindEvents() {
    el('cover-form').addEventListener('submit', (e) => {
      e.preventDefault();
      exportPrintablePdf();
    });

    el('btn-download-pdf').addEventListener('click', exportPrintablePdf);
    el('btn-export-json').addEventListener('click', exportProjectJson);

    el('btn-import-json').addEventListener('click', () => {
      el('input-import-json').click();
    });

    el('input-import-json').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          applyFullStateObject(parsed.state ? parsed.state : parsed);
          showToast(`Loaded project config: ${file.name}`);
        } catch (err) {
          showToast(`Could not parse JSON config: ${err.message}`, true);
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // Dialogs & Light-Dismiss Fallback
    const printDialog = el('print-guide-dialog');
    const sgdbDialog = el('sgdb-dialog');
    attachDialogLightDismissFallback(printDialog);
    attachDialogLightDismissFallback(sgdbDialog);

    el('btn-print-help').addEventListener('click', () => {
      printDialog.showModal();
    });

    el('btn-open-sgdb').addEventListener('click', () => openSgdbModal('frontCovers'));
    el('btn-open-sgdb-inline').addEventListener('click', () => openSgdbModal('frontCovers'));
    el('btn-open-sgdb-back').addEventListener('click', () => openSgdbModal('backHeroes'));
    el('btn-close-sgdb').addEventListener('click', () => sgdbDialog.close());
    el('btn-done-sgdb').addEventListener('click', () => sgdbDialog.close());

    // SteamGridDB API Key controls
    const keyInput = el('sgdb-api-key');
    keyInput.value = getSavedSgdbKey();

    el('btn-toggle-sgdb-key').addEventListener('click', (e) => {
      const btn = e.currentTarget;
      const showing = keyInput.type === 'text';
      keyInput.type = showing ? 'password' : 'text';
      btn.setAttribute('aria-pressed', showing ? 'false' : 'true');
      btn.textContent = showing ? 'Show' : 'Hide';
    });

    el('btn-save-sgdb-key').addEventListener('click', () => {
      saveSgdbKey(keyInput.value);
      if (getSavedSgdbKey() || sgdbState.hasServerKey) {
        el('sgdb-key-details').open = false;
        setSgdbStatus('✓ API key saved locally in browser.');
        if (el('sgdb-search-input').value.trim()) {
          searchSgdbGames(el('sgdb-search-input').value.trim());
        }
      }
    });

    // SteamGridDB Search Form & Debounced Typing
    let searchDebounce = null;
    el('sgdb-search-form').addEventListener('submit', (e) => {
      e.preventDefault();
      clearTimeout(searchDebounce);
      searchSgdbGames(el('sgdb-search-input').value);
    });

    el('sgdb-search-input').addEventListener('input', (e) => {
      clearTimeout(searchDebounce);
      const val = e.target.value.trim();
      if (val.length >= 3) {
        searchDebounce = setTimeout(() => {
          searchSgdbGames(val);
        }, 380);
      }
    });

    const sgdbTabs = Array.from(document.querySelectorAll('.sgdb-tab'));
    sgdbTabs.forEach((tab, idx) => {
      tab.addEventListener('click', () => {
        setActiveSgdbTab(tab.dataset.sgdbTab);
      });
      tab.addEventListener('keydown', (e) => {
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % sgdbTabs.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + sgdbTabs.length) % sgdbTabs.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = sgdbTabs.length - 1;
        if (nextIdx !== -1) {
          e.preventDefault();
          sgdbTabs[nextIdx].focus();
          setActiveSgdbTab(sgdbTabs[nextIdx].dataset.sgdbTab);
        }
      });
    });

    el('btn-import-steam-meta').addEventListener('click', () => {
      const meta = sgdbState.steamMeta;
      if (!meta) return;
      if (meta.shortDescription) {
        state.backBlurb = meta.shortDescription;
        el('back-blurb').value = meta.shortDescription;
      }
      if (meta.publishers?.[0]) {
        state.publisher = meta.publishers[0];
        el('publisher').value = meta.publishers[0];
      }
      scheduleRender();
      setSgdbStatus('✓ Imported Steam description & publisher onto cover!');
    });

    // Template Preset Picker
    el('preset-select').addEventListener('change', (e) => {
      const next = createDefaultState(e.target.value);
      applyFullStateObject(next);
    });

    // Platform Radio Cards
    document.querySelectorAll('input[name="platform"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        const prevPlat = PLATFORMS[state.platform];
        const nextPlat = PLATFORMS[radio.value];
        state.platform = nextPlat.id;

        if (state.sheetSize === 'letter' && nextPlat.widthMm > 260) {
          state.sheetSize = 'a4';
          el('sheet-size').value = 'a4';
        } else if (nextPlat.id === 'switch2' && state.sheetSize === 'a4') {
          state.sheetSize = 'letter';
          el('sheet-size').value = 'letter';
        }

        if (!state.legalText || state.legalText === prevPlat.legalDefault) {
          state.legalText = nextPlat.legalDefault;
          el('legal-text').value = state.legalText;
        }

        populateSpineStyleOptions(nextPlat.id, nextPlat.defaultSpineStyle);
        syncPlatformSpecPanes(nextPlat.id);
        scheduleRender();
      });
    });

    // Sheet & Print Guides
    el('sheet-size').addEventListener('change', (e) => {
      state.sheetSize = e.target.value;
      scheduleRender();
    });
    el('chk-crop').addEventListener('change', (e) => {
      state.includeCropMarks = e.target.checked;
    });
    el('chk-fold').addEventListener('change', (e) => {
      state.includeFoldGuides = e.target.checked;
    });
    el('chk-ruler').addEventListener('change', (e) => {
      state.includeScaleRuler = e.target.checked;
    });

    const bindInput = (id, setter) => {
      el(id).addEventListener('input', (e) => {
        setter(e.target.value);
        scheduleRender();
      });
    };

    bindInput('game-title', (v) => (state.title = v));
    bindInput('game-subtitle', (v) => (state.subtitle = v));
    bindInput('accent-color', (v) => (state.accentColor = v));
    bindInput('edition-badge', (v) => (state.editionBadge = v));
    bindInput('front-callout', (v) => (state.frontCallout = v));
    bindInput('publisher', (v) => (state.publisher = v));
    bindInput('art-theme', (v) => (state.artTheme = v));
    bindInput('title-position', (v) => (state.titlePosition = v));

    el('title-scale').addEventListener('input', (e) => {
      state.titleScale = parseFloat(e.target.value);
      el('val-title-scale').textContent = `${Math.round(state.titleScale * 100)}%`;
      scheduleRender();
    });

    el('chk-show-title').addEventListener('change', (e) => {
      state.showFrontTitle = e.target.checked;
      scheduleRender();
    });

    el('art-zoom').addEventListener('input', (e) => {
      state.frontArtTransform.zoom = parseFloat(e.target.value);
      el('val-art-zoom').textContent = `${Math.round(state.frontArtTransform.zoom * 100)}%`;
      scheduleRender();
    });

    el('art-dim').addEventListener('input', (e) => {
      state.frontArtTransform.dim = parseFloat(e.target.value);
      el('val-art-dim').textContent = `${Math.round(state.frontArtTransform.dim * 100)}%`;
      scheduleRender();
    });

    el('back-art-dim').addEventListener('input', (e) => {
      state.backArtDim = parseFloat(e.target.value);
      el('val-back-dim').textContent = `${Math.round(state.backArtDim * 100)}%`;
      scheduleRender();
    });

    bindInput('spine-style', (v) => (state.spineStyle = v));
    bindInput('spine-orientation', (v) => (state.spineOrientation = v));

    document.querySelectorAll('input[name="esrb"]').forEach((r) => {
      r.addEventListener('change', () => {
        if (!r.checked) return;
        const prevDefault = (ESRB_RATINGS[state.esrb]?.defaultDescriptors || []).join(', ');
        state.esrb = r.value;
        if (!state.esrbDescriptors || state.esrbDescriptors === prevDefault) {
          state.esrbDescriptors = (ESRB_RATINGS[r.value]?.defaultDescriptors || []).join(', ');
          el('esrb-descriptors').value = state.esrbDescriptors;
        }
        scheduleRender();
      });
    });

    bindInput('esrb-descriptors', (v) => (state.esrbDescriptors = v));
    bindInput('esrb-interact', (v) => (state.esrbInteract = v));
    bindInput('back-headline', (v) => (state.backHeadline = v));
    bindInput('back-blurb', (v) => (state.backBlurb = v));

    const syncFeatures = () => {
      state.features = [el('feat-1').value, el('feat-2').value, el('feat-3').value];
    };
    bindInput('feat-1', syncFeatures);
    bindInput('feat-2', syncFeatures);
    bindInput('feat-3', syncFeatures);

    const syncCaptions = () => {
      state.screenshotCaptions = [el('cap-1').value, el('cap-2').value, el('cap-3').value];
    };
    bindInput('cap-1', syncCaptions);
    bindInput('cap-2', syncCaptions);
    bindInput('cap-3', syncCaptions);

    // Switch 2 specs
    bindInput('sw-tv', (v) => (state.switchPlayers.tv = v));
    bindInput('sw-tabletop', (v) => (state.switchPlayers.tabletop = v));
    bindInput('sw-handheld', (v) => (state.switchPlayers.handheld = v));
    bindInput('sw-specs', (v) => (state.switchSpecs = v));

    // Xbox specs
    bindInput('xb-badges', (v) => {
      state.xboxBadges = v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    });
    bindInput('xb-players', (v) => (state.xboxSpecs.players = v));
    bindInput('xb-online', (v) => (state.xboxSpecs.online = v));
    bindInput('xb-storage', (v) => (state.xboxSpecs.storage = v));
    bindInput('xb-audio', (v) => (state.xboxSpecs.audio = v));

    // Steam specs
    bindInput('st-features', (v) => {
      state.steamFeatures = v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    });
    bindInput('st-min-os', (v) => (state.sysReqMin.os = v));
    bindInput('st-rec-os', (v) => (state.sysReqRec.os = v));
    bindInput('st-min-cpu', (v) => (state.sysReqMin.cpu = v));
    bindInput('st-rec-cpu', (v) => (state.sysReqRec.cpu = v));
    bindInput('st-min-gpu', (v) => (state.sysReqMin.gpu = v));
    bindInput('st-rec-gpu', (v) => (state.sysReqRec.gpu = v));
    bindInput('st-min-ram', (v) => {
      state.sysReqMin.ram = v;
      state.sysReqRec.ram = v;
    });
    bindInput('st-min-disk', (v) => {
      state.sysReqMin.storage = v;
      state.sysReqRec.storage = v;
    });

    // Gift / Barcode
    document.querySelectorAll('input[name="giftMode"]').forEach((r) => {
      r.addEventListener('change', () => {
        if (!r.checked) return;
        state.giftMode = r.value;
        syncGiftModePanes();
        scheduleRender();
      });
    });

    bindInput('gift-badge-text', (v) => (state.giftBadgeText = v));
    bindInput('gift-code', (v) => (state.giftCode = v));
    bindInput('gift-to', (v) => (state.giftTo = v));
    bindInput('gift-from', (v) => (state.giftFrom = v));
    bindInput('barcode-digits', (v) => (state.barcodeDigits = v));
    bindInput('legal-text', (v) => (state.legalText = v));

    // Upload file pickers & drag-and-drop (all 6 slots including backArt)
    IMAGE_SLOTS.forEach((slot) => {
      const input = el(`file-${slot}`);
      const slotWrap = document.querySelector(`.upload-slot[data-slot="${slot}"]`);
      const clearBtn = document.querySelector(`.upload-clear[data-clear="${slot}"]`);
      if (!input || !slotWrap || !clearBtn) return;

      input.addEventListener('change', (e) => {
        const f = e.target.files?.[0];
        if (f) handleImageFile(slot, f);
        e.target.value = '';
      });

      clearBtn.addEventListener('click', () => {
        loadDataUrlIntoSlot(slot, null);
      });

      slotWrap.addEventListener('dragover', (e) => {
        e.preventDefault();
        slotWrap.classList.add('is-dragover');
      });
      slotWrap.addEventListener('dragleave', (e) => {
        if (!slotWrap.contains(e.relatedTarget)) {
          slotWrap.classList.remove('is-dragover');
        }
      });
      slotWrap.addEventListener('drop', (e) => {
        e.preventDefault();
        slotWrap.classList.remove('is-dragover');
        const f = e.dataTransfer?.files?.[0];
        if (f) handleImageFile(slot, f);
      });
    });

    // Back Cover Element Visibility Toggles (Tabs 4, 5, 6)
    document.querySelectorAll('input[data-vis-key]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const key = chk.dataset.visKey;
        state.backVisibility[key] = chk.checked;
        syncVisibilityControlsUI();
        scheduleRender();
      });
    });

    el('btn-back-show-all').addEventListener('click', () => {
      Object.keys(Specs.DEFAULT_BACK_VISIBILITY).forEach((k) => {
        state.backVisibility[k] = true;
      });
      syncVisibilityControlsUI();
      scheduleRender();
    });

    el('btn-back-hide-all').addEventListener('click', () => {
      Object.keys(Specs.DEFAULT_BACK_VISIBILITY).forEach((k) => {
        // Keep Back Key Art backdrop visible so full-bleed art shines when overlays are hidden
        state.backVisibility[k] = k === 'backArt';
      });
      syncVisibilityControlsUI();
      scheduleRender();
    });

    // AI Box Copywriter controls
    const aiKeyInput = el('ai-api-key');
    const aiProviderSelect = el('ai-provider');
    aiKeyInput.value = getSavedAiKey();
    aiProviderSelect.value = getSavedAiProvider();

    el('btn-toggle-ai-key').addEventListener('click', (e) => {
      const btn = e.currentTarget;
      const showing = aiKeyInput.type === 'text';
      aiKeyInput.type = showing ? 'password' : 'text';
      btn.setAttribute('aria-pressed', showing ? 'false' : 'true');
      btn.textContent = showing ? 'Show' : 'Hide';
    });

    el('btn-save-ai-key').addEventListener('click', () => {
      saveAiCredentials(aiKeyInput.value, aiProviderSelect.value);
      if (getSavedAiKey() || aiState.hasServerKey) {
        el('ai-key-details').open = false;
        setAiStatus('✓ AI API key saved locally in browser.', false);
      }
    });

    el('btn-ai-generate').addEventListener('click', generateAiBackCopy);

    el('btn-ai-undo').addEventListener('click', () => {
      const snap = aiState.lastCopySnapshot;
      if (!snap) return;
      state.backHeadline = snap.backHeadline;
      state.backBlurb = snap.backBlurb;
      state.features = [...snap.features];
      state.screenshotCaptions = [...snap.screenshotCaptions];
      syncFormFromState();
      scheduleRender();
      el('btn-ai-undo').hidden = true;
      setAiStatus('Restored previous back cover copy.', false);
    });

    // Camera View Tabs & Guides Overlay
    document.querySelectorAll('.view-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.view-tab').forEach((t) => {
          t.classList.remove('is-active');
          t.setAttribute('aria-pressed', 'false');
        });
        tab.classList.add('is-active');
        tab.setAttribute('aria-pressed', 'true');
        activeView = tab.dataset.view || 'full';
        scheduleRender();
      });
    });

    el('btn-reset-pan')?.addEventListener('click', () => {
      state.frontArtTransform.offsetX = 0;
      state.frontArtTransform.offsetY = 0;
      scheduleRender();
    });

    el('toggle-studio-guides').addEventListener('change', (e) => {
      showStudioGuides = e.target.checked;
      scheduleRender();
    });

    // Drag-to-pan Front Key Art directly on preview canvas
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    previewCanvas.addEventListener('pointerdown', (e) => {
      if (!loadedImages.frontArt || (activeView !== 'full' && activeView !== 'front')) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      previewCanvas.setPointerCapture(e.pointerId);
    });
    previewCanvas.addEventListener('pointermove', (e) => {
      if (!dragging || !loadedImages.frontArt) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      state.frontArtTransform.offsetX = Math.max(
        -100,
        Math.min(100, (state.frontArtTransform.offsetX || 0) + dx * 0.35)
      );
      state.frontArtTransform.offsetY = Math.max(
        -100,
        Math.min(100, (state.frontArtTransform.offsetY || 0) + dy * 0.35)
      );
      scheduleRender();
    });
    const endDrag = () => {
      dragging = false;
    };
    previewCanvas.addEventListener('pointerup', endDrag);
    previewCanvas.addEventListener('pointercancel', endDrag);
    previewCanvas.addEventListener('lostpointercapture', endDrag);
  }

  /* ==================== AI Box Copywriter ==================== */

  function getSavedAiKey() {
    try {
      return (localStorage.getItem(AI_KEY_STORAGE) || '').trim();
    } catch {
      return '';
    }
  }

  function getSavedAiProvider() {
    try {
      return localStorage.getItem(AI_PROVIDER_STORAGE) || 'auto';
    } catch {
      return 'auto';
    }
  }

  function saveAiCredentials(key, provider) {
    try {
      if (key && key.trim()) localStorage.setItem(AI_KEY_STORAGE, key.trim());
      else localStorage.removeItem(AI_KEY_STORAGE);
      localStorage.setItem(AI_PROVIDER_STORAGE, provider || 'auto');
    } catch {
      // ignore storage errors
    }
    updateAiStatusBadge();
  }

  function updateAiStatusBadge() {
    const badge = el('ai-key-badge');
    if (!badge) return;
    const localKey = getSavedAiKey();
    if (localKey) {
      const p = getSavedAiProvider();
      const label =
        p === 'openai' || (p === 'auto' && localKey.startsWith('sk-')) ? 'OpenAI' : 'Gemini';
      badge.textContent = `✓ ${label} Ready`;
      badge.className = 'sgdb-key-badge is-ready';
    } else if (aiState.hasServerKey) {
      const label = aiState.serverProvider === 'openai' ? 'OpenAI' : 'Gemini';
      badge.textContent = `✓ ${label} (.env)`;
      badge.className = 'sgdb-key-badge is-ready';
    } else {
      badge.textContent = 'API Key Needed';
      badge.className = 'sgdb-key-badge is-missing';
    }
  }

  function setAiStatus(message, isError = false) {
    const box = el('ai-status-msg');
    if (!box) return;
    if (!message) {
      box.hidden = true;
      return;
    }
    box.textContent = message;
    box.className = `ai-status-msg${isError ? ' is-error' : ''}`;
    box.hidden = false;
  }

  async function checkAiServerStatus() {
    try {
      const res = await fetch(`${API_BASE}/api/ai/status`);
      if (!res.ok) return;
      const data = await res.json();
      aiState.hasServerKey = Boolean(data.hasServerKey);
      aiState.serverProvider = data.provider || null;
      aiState.serverModel = data.model || 'gemini-3.5-flash-lite';
    } catch {
      // local server might not be running if opened via file://
    }
    updateAiStatusBadge();
  }

  async function generateAiBackCopy() {
    const btn = el('btn-ai-generate');
    const title = String(state.title || '').trim();
    if (!title) {
      setAiStatus('Enter a Game Title in Front Cover first.', true);
      el('game-title').focus();
      return;
    }

    btn.disabled = true;
    const origLabel = btn.textContent;
    btn.textContent = 'Writing...';
    setAiStatus(`Generating retail box copy for "${title}"...`, false);

    try {
      const headers = { 'Content-Type': 'application/json' };
      const localKey = getSavedAiKey();
      const localProvider = getSavedAiProvider();
      if (localKey) headers['X-AI-Key'] = localKey;
      if (localProvider && localProvider !== 'auto') headers['X-AI-Provider'] = localProvider;

      let res;
      try {
        res = await fetch(`${API_BASE}/api/ai/generate-copy`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            title,
            subtitle: state.subtitle || '',
            platform: state.platform,
            publisher: state.publisher || '',
            existingBlurb: sgdbState.steamMeta?.shortDescription || '',
            tone: el('ai-tone').value || 'retail'
          })
        });
      } catch {
        throw new Error(
          'Could not reach local server. Start the studio with "npm start" and open http://127.0.0.1:4173.'
        );
      }

      const data = await res.json();
      if (!res.ok || data.ok === false) {
        if (res.status === 401) {
          el('ai-key-details').open = true;
        }
        throw new Error(data.error || `AI request failed (${res.status})`);
      }

      // Save undo snapshot before overwriting
      aiState.lastCopySnapshot = {
        backHeadline: state.backHeadline,
        backBlurb: state.backBlurb,
        features: [...(state.features || [])],
        screenshotCaptions: [...(state.screenshotCaptions || [])]
      };

      const copy = data.copy || {};
      if (copy.backHeadline) state.backHeadline = copy.backHeadline;
      if (copy.backBlurb) state.backBlurb = copy.backBlurb;
      if (Array.isArray(copy.features) && copy.features.length) {
        state.features = copy.features.slice(0, 3);
      }
      if (
        el('ai-include-captions').checked &&
        Array.isArray(copy.screenshotCaptions) &&
        copy.screenshotCaptions.length
      ) {
        state.screenshotCaptions = copy.screenshotCaptions.slice(0, 3);
      }

      // Ensure headline, blurb, and features are visible on the back cover
      state.backVisibility.headline = true;
      state.backVisibility.blurb = true;
      state.backVisibility.features = true;
      state.backVisibility.feat1 = true;
      state.backVisibility.feat2 = true;
      state.backVisibility.feat3 = true;

      syncFormFromState();
      scheduleRender();
      el('btn-ai-undo').hidden = false;
      setAiStatus(
        `✓ Generated box copy via ${data.provider === 'openai' ? 'OpenAI' : 'Gemini'} (${data.model}).`,
        false
      );
    } catch (err) {
      setAiStatus(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = origLabel;
    }
  }

  // Initialize Studio
  syncFormFromState();
  bindEvents();
  updateSgdbKeyStatusUI();
  checkAiServerStatus();
  renderNow();
})();
