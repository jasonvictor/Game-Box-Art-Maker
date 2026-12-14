/**
 * Interactive Studio UI Controller for Game Box Maker.
 * Guided 4-step workflow:
 *   1. Platform -> 2. Find Game (SteamGridDB + auto-defaults) -> 3. Artwork -> 4. Details & Print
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
  const STEPS = ['platform', 'game', 'artwork', 'details'];

  const PLATFORM_DEFAULTS = {
    switch2: {
      editionBadge: 'DIGITAL GIFT EDITION',
      frontCallout: '',
      giftBadgeText: 'DIGITAL GAME GIFT — NOT FOR RESALE',
      giftCode: 'XXXX-XXXX-XXXX-XXXX',
      accentColor: '#FFD166'
    },
    xbox: {
      editionBadge: 'OPTIMIZED FOR SERIES X|S',
      frontCallout: '',
      giftBadgeText: 'DIGITAL GIFT EDITION — REDEEM ON XBOX',
      giftCode: 'XXXXX-XXXXX-XXXXX-XXXXX-XXXXX',
      accentColor: '#9EF01A'
    },
    ps5: {
      editionBadge: 'PLAYSTATION 5 EDITION',
      frontCallout: '',
      giftBadgeText: 'DIGITAL GIFT EDITION — REDEEM ON PS STORE',
      giftCode: 'XXXX-XXXX-XXXX',
      accentColor: '#38BDF8'
    },
    steam: {
      editionBadge: 'STEAM DIGITAL GIFT',
      frontCallout: '',
      giftBadgeText: 'NOT FOR RESALE — DIGITAL STEAM GIFT',
      giftCode: 'XXXXX-XXXXX-XXXXX',
      accentColor: '#66C0F4'
    }
  };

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

  let activeStep = 'platform';
  let activeView = 'full'; // 'full' | 'front' | 'spine' | 'back'
  let showStudioGuides = false;
  let renderQueued = false;
  let selectionSeq = 0;

  // SteamGridDB & Game Metadata state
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
    selectedAssetUrls: {
      frontArt: null,
      backArt: null,
      titleLogo: null,
      screen1: null,
      screen2: null,
      screen3: null
    },
    gameMeta: null,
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

  /* ==================== Stepper Workflow Navigation ==================== */

  function setActiveStep(stepId) {
    if (!STEPS.includes(stepId)) return;
    activeStep = stepId;
    const activeIdx = STEPS.indexOf(stepId);

    document.querySelectorAll('.step-btn').forEach((btn) => {
      const s = btn.dataset.step;
      const idx = STEPS.indexOf(s);
      const isActive = s === stepId;
      const isDone =
        idx < activeIdx ||
        (s === 'game' && Boolean(sgdbState.selectedGame)) ||
        (s === 'artwork' && Boolean(state.images.frontArt));

      btn.classList.toggle('is-active', isActive);
      btn.classList.toggle('is-done', !isActive && isDone);
      if (isActive) btn.setAttribute('aria-current', 'step');
      else btn.removeAttribute('aria-current');
    });

    document.querySelectorAll('.step-panel').forEach((panel) => {
      panel.hidden = panel.dataset.stepPanel !== stepId;
    });

    const scrollContainer = el('cover-form');
    if (scrollContainer) scrollContainer.scrollTop = 0;

    if (stepId === 'game') {
      checkSgdbProxyStatus();
      const input = el('sgdb-search-input');
      if (input && !sgdbState.selectedGame) {
        setTimeout(() => input.focus(), 40);
      }
    } else if (stepId === 'artwork') {
      renderAllSgdbGalleries();
      renderSgdbFooterSlotPills();
    }
  }

  /* ==================== Canvas Rendering & Telemetry ==================== */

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
    const canPanFront =
      Boolean(loadedImages.frontArt) && (activeView === 'full' || activeView === 'front');
    const canPanBack =
      Boolean(loadedImages.backArt) &&
      state.backVisibility?.backArt !== false &&
      (activeView === 'full' || activeView === 'back');
    const canPan = canPanFront || canPanBack;

    const frontPanned =
      Math.abs(Number(state.frontArtTransform?.offsetX) || 0) > 0.5 ||
      Math.abs(Number(state.frontArtTransform?.offsetY) || 0) > 0.5;
    const backPanned =
      Math.abs(Number(state.backArtTransform?.offsetX) || 0) > 0.5 ||
      Math.abs(Number(state.backArtTransform?.offsetY) || 0) > 0.5;
    const isPanned = (canPanFront && frontPanned) || (canPanBack && backPanned);

    previewCanvas.classList.toggle('is-pannable', canPan);

    const hint = el('pan-hint');
    if (hint) {
      if (canPanFront && canPanBack) hint.textContent = 'Drag front or back art to reposition';
      else if (canPanBack) hint.textContent = 'Drag back art to reposition';
      else hint.textContent = 'Drag front art to reposition';
      hint.hidden = !canPan || isPanned;
    }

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
        : platform.id === 'ps5'
        ? '#0070D1'
        : '#2A75BB';
    document.body.style.setProperty('--platform-brand', brandForUi);

    el('meta-dims').textContent = `${platform.widthMm.toFixed(1)} × ${platform.heightMm.toFixed(
      1
    )} mm (${platform.displayInches})`;
    el('meta-spine').textContent = `${platform.spineMm} mm (${platform.spinePx} px)`;
    el('meta-px').textContent = `${platform.canvasWidth} × ${platform.canvasHeight} px`;

    const fit = checkSheetFit(state.platform, state.sheetSize);
    const banner = el('sheet-fit-banner');
    if (banner) {
      banner.textContent = fit.message;
      banner.className = `fit-banner fit-${fit.level}`;
    }

    const marksFieldset = el('print-marks-fieldset');
    if (marksFieldset) {
      if (state.sheetSize === 'trim') {
        marksFieldset.setAttribute('inert', '');
      } else {
        marksFieldset.removeAttribute('inert');
      }
    }
  }

  /* ==================== Platform & Legal Helpers ==================== */

  function buildPlatformLegalText(platformId, publisher, releaseYear) {
    const yr = releaseYear || new Date().getFullYear();
    const pub = String(publisher || '').trim() || 'Original Publisher';
    if (platformId === 'switch2') {
      return `© ${yr} ${pub}. All rights reserved. Nintendo Switch is a trademark of Nintendo. Digital game gift insert — full game redeemable via Nintendo eShop.`;
    }
    if (platformId === 'xbox') {
      return `© ${yr} ${pub}. Microsoft, Xbox, Xbox Series X|S, Xbox One, and the Xbox logos are trademarks of the Microsoft group of companies. Digital gift edition.`;
    }
    if (platformId === 'ps5') {
      return `© ${yr} ${pub}. All rights reserved. "PlayStation", "PS5", and the PlayStation Family Mark are registered trademarks of Sony Interactive Entertainment Inc. Digital gift edition.`;
    }
    return `© ${yr} ${pub}. All rights reserved. Steam and the Steam logo are trademarks of Valve Corporation in the U.S. and/or other countries. NOT FOR RESALE.`;
  }

  function applyPlatformChange(nextPlatId) {
    const prevPlat = PLATFORMS[state.platform] || PLATFORMS.switch2;
    const nextPlat = PLATFORMS[nextPlatId] || PLATFORMS.switch2;
    const prevDefs = PLATFORM_DEFAULTS[prevPlat.id] || PLATFORM_DEFAULTS.switch2;
    const nextDefs = PLATFORM_DEFAULTS[nextPlat.id] || PLATFORM_DEFAULTS.switch2;

    state.platform = nextPlat.id;

    if (state.sheetSize === 'letter' && nextPlat.widthMm > 260) {
      state.sheetSize = 'a4';
      el('sheet-size').value = 'a4';
    } else if (nextPlat.id === 'switch2' && state.sheetSize === 'a4') {
      state.sheetSize = 'letter';
      el('sheet-size').value = 'letter';
    }

    // Update platform-specific default badges/gift text if user hasn't customized them
    if (!state.editionBadge || state.editionBadge === prevDefs.editionBadge) {
      state.editionBadge = nextDefs.editionBadge;
      el('edition-badge').value = state.editionBadge;
    }
    if (!state.frontCallout || state.frontCallout === prevDefs.frontCallout) {
      state.frontCallout = nextDefs.frontCallout;
      el('front-callout').value = state.frontCallout;
    }
    if (!state.giftBadgeText || state.giftBadgeText === prevDefs.giftBadgeText) {
      state.giftBadgeText = nextDefs.giftBadgeText;
      el('gift-badge-text').value = state.giftBadgeText;
    }
    if (!state.giftCode || state.giftCode === prevDefs.giftCode) {
      state.giftCode = nextDefs.giftCode;
      el('gift-code').value = state.giftCode;
    }
    if (state.accentColor === prevDefs.accentColor) {
      state.accentColor = nextDefs.accentColor;
      el('accent-color').value = state.accentColor;
    }

    // Keep real publisher/year in legal text if a game was selected
    if (sgdbState.selectedGame) {
      state.legalText = buildPlatformLegalText(
        nextPlat.id,
        state.publisher || sgdbState.gameMeta?.publisher,
        sgdbState.gameMeta?.releaseYear
      );
      el('legal-text').value = state.legalText;
    } else if (!state.legalText || state.legalText === prevPlat.legalDefault) {
      state.legalText = nextPlat.legalDefault;
      el('legal-text').value = state.legalText;
    }

    populateSpineStyleOptions(nextPlat.id, nextPlat.defaultSpineStyle);
    syncPlatformSpecPanes(nextPlat.id);
    scheduleRender();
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
    el('spec-pane-ps5').hidden = platformId !== 'ps5';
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

    const backZoom = Number(state.backArtTransform?.zoom) || 1;
    el('back-art-zoom').value = String(backZoom);
    el('val-back-zoom').textContent = `${Math.round(backZoom * 100)}%`;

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
    el('sw-tv').value = state.switchPlayers?.tv || '1';
    el('sw-tabletop').value = state.switchPlayers?.tabletop || '1';
    el('sw-handheld').value = state.switchPlayers?.handheld || '1';
    el('sw-specs').value = state.switchSpecs || '';

    // Xbox
    el('xb-badges').value = (state.xboxBadges || []).join(', ');
    el('xb-players').value = state.xboxSpecs?.players || '';
    el('xb-online').value = state.xboxSpecs?.online || '';
    el('xb-storage').value = state.xboxSpecs?.storage || '';
    el('xb-audio').value = state.xboxSpecs?.audio || '';

    // PlayStation 5
    el('ps5-badges').value = (state.ps5Badges || []).join(', ');
    el('ps5-players').value = state.ps5Specs?.players || '';
    el('ps5-online').value = state.ps5Specs?.online || '';
    el('ps5-storage').value = state.ps5Specs?.storage || '';
    el('ps5-haptics').value = state.ps5Specs?.haptics || '';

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
      `input[name="giftMode"][value="${state.giftMode || 'barcode'}"]`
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

  /* ==================== Image Slot Loading ==================== */

  function loadDataUrlIntoSlot(slot, dataUrl, labelName = 'Custom Image') {
    if (!dataUrl) {
      loadedImages[slot] = null;
      state.images[slot] = null;
      sgdbState.selectedAssetUrls[slot] = null;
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
      sgdbState.selectedAssetUrls[slot] = null;
      loadDataUrlIntoSlot(slot, String(reader.result), file.name);
    };
    reader.readAsDataURL(file);
  }

  async function applyFullStateObject(nextState) {
    const platId = PLATFORMS[nextState.platform] ? nextState.platform : 'switch2';
    const fallback = createDefaultState(
      platId === 'xbox'
        ? 'xbox-vanguard'
        : platId === 'ps5'
        ? 'ps5-eclipse'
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
      backArtTransform: {
        ...fallback.backArtTransform,
        ...(nextState.backArtTransform || {})
      },
      backVisibility: {
        ...(fallback.backVisibility || {}),
        ...(nextState.backVisibility || {})
      },
      switchPlayers: { ...fallback.switchPlayers, ...(nextState.switchPlayers || {}) },
      xboxSpecs: { ...fallback.xboxSpecs, ...(nextState.xboxSpecs || {}) },
      ps5Specs: { ...fallback.ps5Specs, ...(nextState.ps5Specs || {}) },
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

  /* ==================== PDF & JSON Export ==================== */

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
    showToast(`Saved repeatable JSON config (${slug}-${state.platform}-project.json)`);
  }

  /* ==================== SteamGridDB & Auto-Defaulting ==================== */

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
    if (!badge || !details) return;

    if (localKey) {
      badge.textContent = 'Browser Key Ready';
      badge.className = 'sgdb-key-badge is-ready';
    } else if (sgdbState.hasServerKey) {
      badge.textContent = 'Server .env Key Active';
      badge.className = 'sgdb-key-badge is-ready';
    } else {
      badge.textContent = 'API Key Required';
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
        'Connected to local SteamGridDB proxy — images import cleanly at full resolution.';
    } catch {
      sgdbState.proxyReachable = false;
      el('sgdb-proxy-note').textContent =
        'Local proxy server is not running. Run "npm start" and open http://127.0.0.1:4173.';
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
    const s1 = el('sgdb-status-msg');
    const s2 = el('sgdb-modal-status');
    if (s1) s1.textContent = msg || '';
    if (s2) s2.textContent = msg || '';
  }

  function renderSgdbFooterSlotPills() {
    const wrap = el('sgdb-slot-pills');
    if (!wrap) return;
    const defs = [
      ['frontArt', 'Front', 'frontCovers'],
      ['backArt', 'Back', 'backHeroes'],
      ['titleLogo', 'Logo', 'logos'],
      ['screen1', 'Shot 1', 'screenshots'],
      ['screen2', 'Shot 2', 'screenshots'],
      ['screen3', 'Shot 3', 'screenshots']
    ];
    wrap.innerHTML = '';
    for (const [slot, label, tab] of defs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const filled = Boolean(state.images[slot]);
      btn.className = `slot-state-pill${filled ? ' is-filled' : ''}`;
      btn.textContent = filled ? `✓ ${label}` : label;
      btn.addEventListener('click', () => setActiveSgdbTab(tab));
      wrap.appendChild(btn);
    }
  }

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

  function buildGameFeatures(meta, platform) {
    const genres = (meta?.genres || []).filter(Boolean);
    const cats = (meta?.categories || []).filter(Boolean);
    const bullets = [];

    if (genres.length) {
      bullets.push(`${genres.slice(0, 3).join(', ')} experience for ${platform.name}`.slice(0, 82));
    } else {
      bullets.push(`Full digital gift edition ready to play on ${platform.name}`.slice(0, 82));
    }

    const mpCats = cats.filter((c) => /co-op|multi-player|pvp|split screen|cross-platform/i.test(c));
    if (mpCats.length) {
      bullets.push(`Includes ${mpCats.slice(0, 3).join(', ')}`.slice(0, 82));
    } else if (cats.some((c) => /single-player/i.test(c))) {
      bullets.push('Rich single-player campaign with cloud save support');
    } else if (meta?.developer) {
      bullets.push(`Crafted by ${meta.developer}`.slice(0, 82));
    } else {
      bullets.push(`Official ${platform.shortName} digital download edition`);
    }

    const techCats = cats.filter((c) => /controller|achievement|cloud|workshop|hdr|remote play/i.test(c));
    if (techCats.length) {
      bullets.push(`Supports ${techCats.slice(0, 3).join(', ')}`.slice(0, 82));
    } else if (platform.id === 'switch2') {
      bullets.push('Play at home in TV mode or on the go in Tabletop and Handheld modes');
    } else if (platform.id === 'xbox') {
      bullets.push('Optimized console performance with cloud saves and achievements');
    } else if (platform.id === 'ps5') {
      bullets.push('DualSense haptic feedback, adaptive triggers, and Tempest 3D AudioTech');
    } else {
      bullets.push('Full PC customization with Steam Cloud saves and achievements');
    }

    return bullets.slice(0, 3);
  }

  function buildGameHeadline(title, subtitle, genres, platform) {
    if (subtitle && subtitle.length >= 4 && subtitle.length <= 44) {
      return `${title} — ${subtitle}`.toUpperCase().slice(0, 64);
    }
    if (genres?.length) {
      return `${genres.slice(0, 2).join(' & ')} ON ${platform.shortName}`.toUpperCase().slice(0, 64);
    }
    return `EXPERIENCE ${title}`.toUpperCase().slice(0, 64);
  }

  function applyGameMetadataToState(game, meta, assetsData) {
    const platform = PLATFORMS[state.platform] || PLATFORMS.switch2;
    const platDefs = PLATFORM_DEFAULTS[platform.id] || PLATFORM_DEFAULTS.switch2;
    const { title, subtitle } = splitGameTitle(game?.name || meta?.name || '');

    state.title = title;
    state.subtitle = subtitle;
    state.publisher = (meta?.publisher || meta?.developer || '').slice(0, 36);
    state.developer = (meta?.developer || meta?.publisher || '').slice(0, 36);

    // Platform-aligned front badges & gift pass defaults
    state.editionBadge = platDefs.editionBadge;
    state.frontCallout = platDefs.frontCallout;
    state.giftBadgeText = platDefs.giftBadgeText;
    if (!state.giftCode || /^X+(-X+)+$/.test(state.giftCode)) {
      state.giftCode = platDefs.giftCode;
    }

    // Legal text with real publisher & release year
    state.legalText = buildPlatformLegalText(platform.id, state.publisher, meta?.releaseYear);

    // ESRB Rating & Descriptors
    if (meta?.esrb?.rating && ESRB_RATINGS[meta.esrb.rating]) {
      state.esrb = meta.esrb.rating;
      state.esrbDescriptors =
        meta.esrb.descriptors ||
        (ESRB_RATINGS[meta.esrb.rating]?.defaultDescriptors || []).join(', ');
      state.esrbInteract = meta.esrb.interact || '';
    } else {
      state.esrb = 'RP';
      state.esrbDescriptors = (ESRB_RATINGS.RP.defaultDescriptors || []).join(', ');
      state.esrbInteract = '';
    }

    // Back Cover Copy (never leave stale sample copy)
    state.backHeadline = buildGameHeadline(title, subtitle, meta?.genres, platform);
    state.backBlurb = (
      meta?.shortDescription ||
      `Experience ${game?.name || title} on ${platform.name}. Redeem your digital gift code to download and play.`
    ).slice(0, 380);
    state.features = buildGameFeatures(meta, platform);
    state.screenshotCaptions = ['In-Game Action', 'Explore the World', 'Key Moments'];

    // Platform-Specific Specs inferred from Steam categories / PC requirements
    const cats = meta?.categories || [];
    const hasLocalCoop = cats.some((c) => /shared\/split screen|local co-op|local multi/i.test(c));
    const hasOnline = cats.some((c) => /online co-op|online pvp|multi-player|cross-platform/i.test(c));
    const storageHint = meta?.pcRequirements?.min?.storage || meta?.pcRequirements?.rec?.storage || '';

    // Steam specs
    if (cats.length) {
      const preferredOrder = [
        'Single-player',
        'Multi-player',
        'Online Co-op',
        'Shared/Split Screen Co-op',
        'Full controller support',
        'Steam Achievements',
        'Steam Cloud',
        'Steam Workshop',
        'HDR available',
        'Remote Play on TV'
      ];
      const matched = preferredOrder.filter((p) =>
        cats.some((c) => c.toLowerCase() === p.toLowerCase())
      );
      const extras = cats.filter(
        (c) => !matched.some((m) => m.toLowerCase() === c.toLowerCase())
      );
      state.steamFeatures = [...matched, ...extras].slice(0, 6);
    }

    if (meta?.pcRequirements?.min) {
      const m = meta.pcRequirements.min;
      state.sysReqMin = {
        os: m.os || state.sysReqMin.os,
        cpu: m.cpu || state.sysReqMin.cpu,
        ram: m.ram || state.sysReqMin.ram,
        gpu: m.gpu || state.sysReqMin.gpu,
        storage: m.storage || state.sysReqMin.storage
      };
    }
    if (meta?.pcRequirements?.rec) {
      const r = meta.pcRequirements.rec;
      state.sysReqRec = {
        os: r.os || state.sysReqMin.os,
        cpu: r.cpu || state.sysReqMin.cpu,
        ram: r.ram || state.sysReqMin.ram,
        gpu: r.gpu || state.sysReqMin.gpu,
        storage: r.storage || state.sysReqMin.storage
      };
    }

    // Switch 2 specs
    state.switchPlayers = {
      tv: hasLocalCoop ? '1–4' : '1',
      tabletop: hasLocalCoop ? '1–4' : '1',
      handheld: '1'
    };
    const swParts = ['Pro Controller Compatible', 'Save Data Cloud'];
    if (hasOnline) swParts.push('Online Play');
    if (storageHint) swParts.push(storageHint.replace(/\s*available space/i, '').trim());
    state.switchSpecs = swParts.join('  •  ').slice(0, 95);

    // Xbox specs
    state.xboxSpecs = {
      players: hasLocalCoop ? '1–2 Local' : 'Single Player',
      online: hasOnline ? 'Online Multiplayer / Co-op' : 'Single Player / Cloud',
      storage: storageHint ? storageHint.replace(/\s*available space/i, '').trim() : 'SSD Required',
      audio: 'Spatial Audio / Dolby Atmos'
    };

    // PlayStation 5 specs
    state.ps5Specs = {
      players: hasLocalCoop ? '1–2 Players' : '1 Player',
      online: hasOnline ? 'Online Play Optional' : 'Offline Play Enabled',
      storage: storageHint ? storageHint.replace(/\s*available space/i, '').trim() : 'SSD Required',
      haptics: 'Vibration & Trigger Effect'
    };

    // Show/hide screenshots cleanly based on availability
    const hasScreenshots = (assetsData?.screenshots || []).length > 0;
    state.backVisibility.screenshots = hasScreenshots;
    state.backVisibility.shot1 = hasScreenshots;
    state.backVisibility.shot2 = (assetsData?.screenshots || []).length >= 2;
    state.backVisibility.shot3 = (assetsData?.screenshots || []).length >= 3;

    // Update Auto-Fill Summary Card in Step 2
    const summary = el('game-autofill-summary');
    if (summary) {
      el('autofill-game-name').textContent =
        meta?.releaseYear ? `${game.name} (${meta.releaseYear})` : game.name;
      const srcMap = {
        steam: 'Steam Store',
        wikipedia: 'Wikipedia',
        inferred: 'Franchise Match',
        sgdb: 'SteamGridDB'
      };
      el('autofill-source-badge').textContent = srcMap[meta?.source] || 'Auto-Filled';
      el('autofill-publisher').textContent = state.publisher || 'Not listed (editable in Step 4)';
      const esrbSuffix = meta?.esrb?.source === 'estimated' ? ' (est.)' : '';
      el('autofill-esrb').textContent = meta?.esrb?.rating
        ? `${state.esrb}${esrbSuffix} — ${state.esrbDescriptors || 'Rated'}`
        : 'RP (editable in Step 4)';
      el('autofill-art-counts').textContent =
        `${assetsData.frontCovers.length} front • ${assetsData.backHeroes.length} back • ${assetsData.screenshots.length} shots`;
      summary.hidden = false;
    }

    syncFormFromState();
    scheduleRender();
  }

  async function autoApplyDefaultArtwork(assetsData, seqId) {
    // Clear previous game's artwork cleanly
    for (const slot of IMAGE_SLOTS) {
      loadedImages[slot] = null;
      state.images[slot] = null;
      sgdbState.selectedAssetUrls[slot] = null;
      updateUploadSlotUI(slot, null);
    }

    const jobs = [];
    const queueSlot = (slot, item) => {
      if (!item?.url) return;
      jobs.push(
        sgdbApiGet(`/api/sgdb/image?url=${encodeURIComponent(item.url)}`)
          .then((data) => {
            if (seqId !== selectionSeq) return;
            sgdbState.selectedAssetUrls[slot] = item.url;
            const label = `SGDB: ${sgdbState.selectedGame?.name || 'Art'} (${item.width}×${item.height})`;
            return loadDataUrlIntoSlot(slot, data.dataUrl, label).then(() => {
              if (seqId !== selectionSeq) return;
              if (slot === 'frontArt') {
                state.frontArtTransform.zoom = 1.0;
                state.frontArtTransform.offsetX = 0;
                state.frontArtTransform.offsetY = 0;
                // SteamGridDB box grids already include official title art
                state.showFrontTitle = false;
                el('art-zoom').value = '1';
                el('val-art-zoom').textContent = '100%';
                el('chk-show-title').checked = false;
              } else if (slot === 'backArt') {
                state.backArtTransform = { zoom: 1.0, offsetX: 0, offsetY: 0 };
                el('back-art-zoom').value = '1';
                el('val-back-zoom').textContent = '100%';
                state.backVisibility.backArt = true;
              }
            });
          })
          .catch(() => {
            // Non-blocking: user can still pick another image in Step 3
          })
      );
    };

    queueSlot('frontArt', assetsData.frontCovers?.[0]);
    queueSlot('backArt', assetsData.backHeroes?.[0]);
    queueSlot('screen1', assetsData.screenshots?.[0]);
    queueSlot('screen2', assetsData.screenshots?.[1]);
    queueSlot('screen3', assetsData.screenshots?.[2]);

    await Promise.all(jobs);
    if (seqId !== selectionSeq) return;
    syncVisibilityControlsUI();
    renderAllSgdbGalleries();
    scheduleRender();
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
        setSgdbStatus(`No games found matching "${q}". Try a shorter title.`);
      } else {
        setSgdbStatus(`Found ${sgdbState.games.length} matches — click a game to auto-fill your cover.`);
      }
    } catch (err) {
      setSgdbStatus(err.message);
    }
  }

  function renderSgdbGamesList() {
    const list = el('sgdb-games-list');
    if (!list) return;
    list.innerHTML = '';

    for (const g of sgdbState.games.slice(0, 12)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = sgdbState.selectedGame?.id === g.id;
      btn.className = `sgdb-game-row${isSelected ? ' is-selected' : ''}`;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');

      const nameSpan = document.createElement('span');
      nameSpan.className = 'sgdb-game-row-title';
      nameSpan.textContent = g.name;
      btn.appendChild(nameSpan);

      const metaSpan = document.createElement('span');
      metaSpan.className = 'sgdb-game-row-year';
      if (g.release_date) {
        const year = new Date(Number(g.release_date) * 1000).getUTCFullYear();
        if (year > 1970 && year < 2100) metaSpan.textContent = String(year);
      }
      if (isSelected) {
        metaSpan.textContent = metaSpan.textContent ? `${metaSpan.textContent} • Selected` : 'Selected';
      }
      btn.appendChild(metaSpan);

      btn.addEventListener('click', () => {
        selectSgdbGame(g);
      });
      list.appendChild(btn);
    }
  }

  async function selectSgdbGame(game) {
    const mySeq = ++selectionSeq;
    sgdbState.selectedGame = game;
    renderSgdbGamesList();

    setSgdbStatus(`Loading metadata & artwork for ${game.name}...`);

    try {
      const data = await sgdbApiGet(`/api/sgdb/assets?gameId=${encodeURIComponent(game.id)}`);
      if (mySeq !== selectionSeq) return;

      sgdbState.assets.frontCovers = data.frontCovers || [];
      sgdbState.assets.backHeroes = data.backHeroes || [];
      sgdbState.assets.logos = data.logos || [];
      sgdbState.assets.screenshots = data.screenshots || [];
      sgdbState.gameMeta = data.gameMeta || null;
      sgdbState.steamMeta = data.steamMeta || null;

      updateArtworkTabCounts();

      // Auto-default all game metadata immediately
      applyGameMetadataToState(game, sgdbState.gameMeta, sgdbState.assets);

      const expandBtn = el('btn-expand-gallery');
      if (expandBtn) expandBtn.hidden = false;
      const artSub = el('artwork-subtitle');
      if (artSub) artSub.textContent = `Swapping artwork for ${game.name}.`;
      const modalSub = el('sgdb-modal-sub');
      if (modalSub) modalSub.textContent = `Showing all SteamGridDB assets for ${game.name}.`;

      setSgdbStatus(`Applying best-fit artwork for ${game.name}...`);
      await autoApplyDefaultArtwork(sgdbState.assets, mySeq);
      if (mySeq !== selectionSeq) return;

      setSgdbStatus(`Ready! Auto-filled ${game.name} — review artwork in Step 3 or download PDF.`);
      showToast(`Auto-filled cover defaults for ${game.name}`);
      setActiveStep(activeStep); // Refresh step completion checkmarks
    } catch (err) {
      if (mySeq !== selectionSeq) return;
      setSgdbStatus(err.message);
    }
  }

  function updateArtworkTabCounts() {
    const tabs = ['frontCovers', 'backHeroes', 'logos', 'screenshots'];
    for (const t of tabs) {
      const countStr = String((sgdbState.assets[t] || []).length);
      const primary = el(`cnt-${t}`);
      if (primary) primary.textContent = countStr;
      document.querySelectorAll(`[data-cnt-mirror="${t}"]`).forEach((node) => {
        node.textContent = countStr;
      });
    }
  }

  function setActiveSgdbTab(tabId) {
    sgdbState.activeTab = tabId;
    document.querySelectorAll('.sgdb-tab').forEach((btn) => {
      const active = btn.dataset.sgdbTab === tabId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    renderAllSgdbGalleries();
  }

  function renderAllSgdbGalleries() {
    renderSgdbGalleryInto(el('sgdb-gallery'), true);
    const dialog = el('sgdb-dialog');
    if (dialog && dialog.open) {
      renderSgdbGalleryInto(el('sgdb-modal-gallery'), false);
    }
  }

  function renderSgdbGalleryInto(gallery, isInline) {
    if (!gallery) return;
    const tab = sgdbState.activeTab;
    const list = sgdbState.assets[tab] || [];

    const isWide = tab === 'backHeroes' || tab === 'screenshots';
    const isLogo = tab === 'logos';
    gallery.classList.toggle('is-wide-grid', isWide || isLogo);
    gallery.innerHTML = '';

    if (!sgdbState.selectedGame) {
      gallery.innerHTML =
        '<div class="sgdb-empty">Search and select a game in Step 2 to browse Front Covers, Back Heroes, Logos, and Screenshots — or upload local images below.</div>';
      return;
    }

    if (list.length === 0) {
      gallery.innerHTML =
        '<div class="sgdb-empty">No artwork found in this category for this game. Try another tab or upload a local file below.</div>';
      return;
    }

    const defaultSlotForTab =
      tab === 'frontCovers'
        ? 'frontArt'
        : tab === 'backHeroes'
        ? 'backArt'
        : tab === 'logos'
        ? 'titleLogo'
        : null;

    for (const item of list) {
      const assignedSlots = [];
      if (sgdbState.selectedAssetUrls.frontArt === item.url) assignedSlots.push('frontArt');
      if (sgdbState.selectedAssetUrls.backArt === item.url) assignedSlots.push('backArt');
      if (sgdbState.selectedAssetUrls.titleLogo === item.url) assignedSlots.push('titleLogo');
      if (sgdbState.selectedAssetUrls.screen1 === item.url) assignedSlots.push('screen1');
      if (sgdbState.selectedAssetUrls.screen2 === item.url) assignedSlots.push('screen2');
      if (sgdbState.selectedAssetUrls.screen3 === item.url) assignedSlots.push('screen3');

      const isActiveCard = assignedSlots.length > 0;

      const card = document.createElement('article');
      card.className = `sgdb-card${isWide ? ' is-wide' : ''}${isLogo ? ' is-logo' : ''}${
        isActiveCard ? ' is-selected-art' : ''
      }`;

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'sgdb-thumb-wrap';

      const img = document.createElement('img');
      img.src = item.thumb || item.url;
      img.alt = `${sgdbState.selectedGame.name} artwork by ${item.author}`;
      img.loading = 'lazy';
      img.width = item.width || 300;
      img.height = item.height || 450;
      thumbWrap.appendChild(img);

      if (isActiveCard) {
        const badge = document.createElement('span');
        badge.className = 'sgdb-active-pill';
        badge.textContent = 'Active';
        thumbWrap.appendChild(badge);
      }

      if (item.width && item.height) {
        const dim = document.createElement('span');
        dim.className = 'sgdb-dim-pill';
        dim.textContent = `${item.width}×${item.height}`;
        thumbWrap.appendChild(dim);
      }

      // Single-click thumbnail directly applies for Front / Back / Logo
      if (defaultSlotForTab) {
        thumbWrap.classList.add('is-clickable');
        thumbWrap.title = `Click to use as ${tab === 'frontCovers' ? 'Front Cover' : tab === 'backHeroes' ? 'Back Art' : 'Title Logo'}`;
        thumbWrap.addEventListener('click', () => {
          const primaryBtn = card.querySelector('.sgdb-apply-btn.is-primary-slot');
          applySgdbAssetToSlot(item, defaultSlotForTab, primaryBtn);
        });
      }

      const actions = document.createElement('div');
      actions.className = 'sgdb-card-actions';

      const compactShots = isInline && !isWide;
      const makeShotDefs = (firstIsPrimary = false) => [
        {
          slot: 'screen1',
          label:
            sgdbState.selectedAssetUrls.screen1 === item.url
              ? compactShots
                ? '✓ S1'
                : '✓ Shot 1'
              : compactShots
              ? 'S1'
              : 'Shot 1',
          title: 'Use as Screenshot 1',
          primary: firstIsPrimary,
          active: sgdbState.selectedAssetUrls.screen1 === item.url
        },
        {
          slot: 'screen2',
          label:
            sgdbState.selectedAssetUrls.screen2 === item.url
              ? compactShots
                ? '✓ S2'
                : '✓ Shot 2'
              : compactShots
              ? 'S2'
              : 'Shot 2',
          title: 'Use as Screenshot 2',
          primary: false,
          active: sgdbState.selectedAssetUrls.screen2 === item.url
        },
        {
          slot: 'screen3',
          label:
            sgdbState.selectedAssetUrls.screen3 === item.url
              ? compactShots
                ? '✓ S3'
                : '✓ Shot 3'
              : compactShots
              ? 'S3'
              : 'Shot 3',
          title: 'Use as Screenshot 3',
          primary: false,
          active: sgdbState.selectedAssetUrls.screen3 === item.url
        }
      ];

      let actionRows;
      if (tab === 'frontCovers') {
        actionRows = [
          [
            {
              slot: 'frontArt',
              label: sgdbState.selectedAssetUrls.frontArt === item.url ? '✓ Front' : 'Use Front',
              primary: true,
              active: sgdbState.selectedAssetUrls.frontArt === item.url
            },
            {
              slot: 'backArt',
              label: sgdbState.selectedAssetUrls.backArt === item.url ? '✓ Back' : 'Back',
              primary: false,
              active: sgdbState.selectedAssetUrls.backArt === item.url
            }
          ],
          makeShotDefs(false)
        ];
      } else if (tab === 'backHeroes') {
        actionRows = [
          [
            {
              slot: 'backArt',
              label: sgdbState.selectedAssetUrls.backArt === item.url ? '✓ Back' : 'Use Back',
              primary: true,
              active: sgdbState.selectedAssetUrls.backArt === item.url
            },
            {
              slot: 'frontArt',
              label: sgdbState.selectedAssetUrls.frontArt === item.url ? '✓ Front' : 'Front',
              primary: false,
              active: sgdbState.selectedAssetUrls.frontArt === item.url
            }
          ],
          makeShotDefs(false)
        ];
      } else if (tab === 'logos') {
        actionRows = [
          [
            {
              slot: 'titleLogo',
              label: sgdbState.selectedAssetUrls.titleLogo === item.url ? '✓ Logo Active' : 'Use Title Logo',
              primary: true,
              active: sgdbState.selectedAssetUrls.titleLogo === item.url
            }
          ]
        ];
      } else {
        actionRows = [makeShotDefs(true)];
      }

      for (let rIdx = 0; rIdx < actionRows.length; rIdx++) {
        const row = document.createElement('div');
        row.className = `sgdb-action-row${rIdx > 0 ? ' is-shot-row' : ''}`;
        for (const act of actionRows[rIdx]) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `sgdb-apply-btn${act.primary ? ' is-primary-slot' : ''}${
            act.active ? ' is-active-slot' : ''
          }`;
          btn.textContent = act.label;
          if (act.title) btn.title = act.title;
          btn.addEventListener('click', () => {
            applySgdbAssetToSlot(item, act.slot, btn);
          });
          row.appendChild(btn);
        }
        actions.appendChild(row);
      }

      card.appendChild(thumbWrap);
      card.appendChild(actions);
      gallery.appendChild(card);
    }
  }

  async function applySgdbAssetToSlot(item, slot, buttonEl) {
    const origText = buttonEl ? buttonEl.textContent : '';
    if (buttonEl) {
      buttonEl.disabled = true;
      buttonEl.textContent = 'Loading...';
    }
    setSgdbStatus(`Downloading ${item.width}×${item.height} artwork...`);

    try {
      const data = await sgdbApiGet(`/api/sgdb/image?url=${encodeURIComponent(item.url)}`);
      const label = `SGDB: ${sgdbState.selectedGame?.name || 'Art'} (${item.width}×${item.height})`;
      sgdbState.selectedAssetUrls[slot] = item.url;
      await loadDataUrlIntoSlot(slot, data.dataUrl, label);

      if (slot === 'frontArt') {
        state.frontArtTransform.zoom = 1.0;
        state.frontArtTransform.offsetX = 0;
        state.frontArtTransform.offsetY = 0;
        state.showFrontTitle = false;
        el('art-zoom').value = '1';
        el('val-art-zoom').textContent = '100%';
        el('chk-show-title').checked = false;
      } else if (slot === 'titleLogo') {
        state.showFrontTitle = true;
        el('chk-show-title').checked = true;
      } else if (slot === 'backArt') {
        state.backArtTransform = { zoom: 1.0, offsetX: 0, offsetY: 0 };
        el('back-art-zoom').value = '1';
        el('val-back-zoom').textContent = '100%';
        state.backVisibility.backArt = true;
        syncVisibilityControlsUI();
      } else if (slot === 'screen1' || slot === 'screen2' || slot === 'screen3') {
        state.backVisibility.screenshots = true;
        const shotKey = slot === 'screen1' ? 'shot1' : slot === 'screen2' ? 'shot2' : 'shot3';
        state.backVisibility[shotKey] = true;
        syncVisibilityControlsUI();
      }

      scheduleRender();
      renderAllSgdbGalleries();
      setSgdbStatus(`Applied artwork to ${slot}.`);
    } catch (err) {
      if (buttonEl) {
        buttonEl.textContent = origText;
        buttonEl.disabled = false;
      }
      setSgdbStatus(`Error: ${err.message}`);
    }
  }

  /**
   * Safari / cross-browser fallback for `<dialog closedby="any">` light-dismiss.
   */
  function attachDialogLightDismissFallback(dialog) {
    if (!dialog) return;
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

  /* ==================== Event Bindings ==================== */

  function bindEvents() {
    el('cover-form').addEventListener('submit', (e) => {
      e.preventDefault();
      exportPrintablePdf();
    });

    // Stepper navigation buttons
    document.querySelectorAll('.step-btn').forEach((btn) => {
      btn.addEventListener('click', () => setActiveStep(btn.dataset.step));
    });
    el('btn-next-game')?.addEventListener('click', () => setActiveStep('game'));
    el('btn-back-platform')?.addEventListener('click', () => setActiveStep('platform'));
    el('btn-next-artwork')?.addEventListener('click', () => setActiveStep('artwork'));
    el('btn-back-game')?.addEventListener('click', () => setActiveStep('game'));
    el('btn-next-details')?.addEventListener('click', () => setActiveStep('details'));
    el('btn-back-artwork')?.addEventListener('click', () => setActiveStep('artwork'));

    // Topbar actions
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
          setActiveStep('details');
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

    el('btn-expand-gallery')?.addEventListener('click', () => {
      sgdbDialog.showModal();
      renderSgdbGalleryInto(el('sgdb-modal-gallery'), false);
    });
    el('btn-close-sgdb')?.addEventListener('click', () => sgdbDialog.close());
    el('btn-done-sgdb')?.addEventListener('click', () => sgdbDialog.close());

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
        setSgdbStatus('API key saved locally in browser.');
        if (el('sgdb-search-input').value.trim()) {
          searchSgdbGames(el('sgdb-search-input').value.trim());
        }
      }
    });

    // Inline SteamGridDB Search (Enter key + button + debounced typing)
    let searchDebounce = null;
    el('btn-sgdb-search').addEventListener('click', () => {
      clearTimeout(searchDebounce);
      searchSgdbGames(el('sgdb-search-input').value);
    });

    el('sgdb-search-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        clearTimeout(searchDebounce);
        searchSgdbGames(el('sgdb-search-input').value);
      }
    });

    el('sgdb-search-input').addEventListener('input', (e) => {
      clearTimeout(searchDebounce);
      const val = e.target.value.trim();
      if (val.length >= 3) {
        searchDebounce = setTimeout(() => {
          searchSgdbGames(val);
        }, 420);
      }
    });

    // Artwork Category Tabs (both inline and expanded modal stay synced)
    document.querySelectorAll('.sgdb-tabs').forEach((tablist) => {
      const tabs = Array.from(tablist.querySelectorAll('.sgdb-tab'));
      tabs.forEach((tab, idx) => {
        tab.addEventListener('click', () => {
          setActiveSgdbTab(tab.dataset.sgdbTab);
        });
        tab.addEventListener('keydown', (e) => {
          let nextIdx = -1;
          if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
          else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
          else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = tabs.length - 1;
          if (nextIdx !== -1) {
            e.preventDefault();
            tabs[nextIdx].focus();
            setActiveSgdbTab(tabs[nextIdx].dataset.sgdbTab);
          }
        });
      });
    });

    // Sample Template Preset Picker (Step 1)
    el('preset-select').addEventListener('change', (e) => {
      sgdbState.selectedGame = null;
      const summary = el('game-autofill-summary');
      if (summary) summary.hidden = true;
      const next = createDefaultState(e.target.value);
      applyFullStateObject(next);
    });

    // Platform Radio Cards (Step 1)
    document.querySelectorAll('input[name="platform"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        applyPlatformChange(radio.value);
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
      const node = el(id);
      if (!node) return;
      node.addEventListener('input', (e) => {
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

    el('back-art-zoom').addEventListener('input', (e) => {
      if (!state.backArtTransform) state.backArtTransform = { zoom: 1.0, offsetX: 0, offsetY: 0 };
      state.backArtTransform.zoom = parseFloat(e.target.value);
      el('val-back-zoom').textContent = `${Math.round(state.backArtTransform.zoom * 100)}%`;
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

    // PlayStation 5 specs
    bindInput('ps5-badges', (v) => {
      state.ps5Badges = v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    });
    bindInput('ps5-players', (v) => (state.ps5Specs.players = v));
    bindInput('ps5-online', (v) => (state.ps5Specs.online = v));
    bindInput('ps5-storage', (v) => (state.ps5Specs.storage = v));
    bindInput('ps5-haptics', (v) => (state.ps5Specs.haptics = v));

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

    // Upload file pickers & drag-and-drop (all 6 slots)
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
        renderAllSgdbGalleries();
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

    // Back Cover Element Visibility Toggles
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
        setAiStatus('AI API key saved locally in browser.', false);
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
      if (activeView === 'full' || activeView === 'front') {
        state.frontArtTransform.offsetX = 0;
        state.frontArtTransform.offsetY = 0;
      }
      if (activeView === 'full' || activeView === 'back') {
        if (!state.backArtTransform) state.backArtTransform = { zoom: 1.0, offsetX: 0, offsetY: 0 };
        state.backArtTransform.offsetX = 0;
        state.backArtTransform.offsetY = 0;
      }
      scheduleRender();
    });

    el('toggle-studio-guides').addEventListener('change', (e) => {
      showStudioGuides = e.target.checked;
      scheduleRender();
    });

    // Drag-to-pan Front & Back Key Art directly on preview canvas
    let dragTarget = null; // 'front' | 'back' | null
    let lastX = 0;
    let lastY = 0;
    previewCanvas.addEventListener('pointerdown', (e) => {
      const canPanFront = Boolean(loadedImages.frontArt);
      const canPanBack = Boolean(loadedImages.backArt) && state.backVisibility?.backArt !== false;

      if (activeView === 'front') {
        if (!canPanFront) return;
        dragTarget = 'front';
      } else if (activeView === 'back') {
        if (!canPanBack) return;
        dragTarget = 'back';
      } else if (activeView === 'full') {
        const rect = previewCanvas.getBoundingClientRect();
        const relX = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
        const geom = Specs.getLayoutGeometry(state.platform);
        const backEndRatio = geom.mm.back.w / geom.mm.width;
        const frontStartRatio = geom.mm.front.x / geom.mm.width;

        if (relX <= backEndRatio && canPanBack) {
          dragTarget = 'back';
        } else if (relX >= frontStartRatio && canPanFront) {
          dragTarget = 'front';
        } else {
          return;
        }
      } else {
        return;
      }

      lastX = e.clientX;
      lastY = e.clientY;
      previewCanvas.setPointerCapture(e.pointerId);
    });
    previewCanvas.addEventListener('pointermove', (e) => {
      if (!dragTarget) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;

      const targetTransform =
        dragTarget === 'back'
          ? (state.backArtTransform ||= { zoom: 1.0, offsetX: 0, offsetY: 0 })
          : state.frontArtTransform;

      targetTransform.offsetX = Math.max(
        -100,
        Math.min(100, (targetTransform.offsetX || 0) + dx * 0.35)
      );
      targetTransform.offsetY = Math.max(
        -100,
        Math.min(100, (targetTransform.offsetY || 0) + dy * 0.35)
      );
      scheduleRender();
    });
    const endDrag = () => {
      dragTarget = null;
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
      badge.textContent = `${label} Ready`;
      badge.className = 'sgdb-key-badge is-ready';
    } else if (aiState.hasServerKey) {
      const label = aiState.serverProvider === 'openai' ? 'OpenAI' : 'Gemini';
      badge.textContent = `${label} (.env)`;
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
      setAiStatus('Select a game in Step 2 or enter a Game Title first.', true);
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
            existingBlurb:
              sgdbState.gameMeta?.shortDescription || sgdbState.steamMeta?.shortDescription || '',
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
        `Generated box copy via ${data.provider === 'openai' ? 'OpenAI' : 'Gemini'} (${data.model}).`,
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
  checkSgdbProxyStatus();
  checkAiServerStatus();
  setActiveStep('platform');
  renderNow();
})();
