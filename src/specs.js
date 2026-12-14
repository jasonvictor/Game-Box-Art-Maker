/**
 * Exact 300 DPI & physical millimeter specifications for printable full-wrap
 * video game box cover inserts (Back + Spine + Front).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.GameBoxSpecs = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MM_PER_INCH = 25.4;
  const PT_PER_INCH = 72;
  const PT_PER_MM = PT_PER_INCH / MM_PER_INCH; // 2.834645669291339

  function mmToPt(mm) {
    return mm * PT_PER_MM;
  }

  function ptToMm(pt) {
    return pt / PT_PER_MM;
  }

  function mmToIn(mm) {
    return mm / MM_PER_INCH;
  }

  /**
   * Platform specifications strictly matching the 300 DPI print targets.
   * Full wrap layout order (left to right when laid flat, outside facing up):
   *   [ Back Panel ] | [ Spine ] | [ Front Panel ]
   */
  const PLATFORMS = {
    switch2: {
      id: 'switch2',
      name: 'Nintendo Switch 2',
      shortName: 'Switch 2',
      widthMm: 206.0,
      heightMm: 159.0,
      spineMm: 10.5,
      panelMm: 97.75, // (206.0 - 10.5) / 2
      displayInches: '8.13 × 6.25 in',
      canvasWidth: 2438,
      canvasHeight: 1875,
      spinePx: 124,
      panelPx: 1157, // (2438 - 124) / 2
      brandColor: '#E60012',
      brandSecondary: '#B8000E',
      backBgDefault: '#14161D',
      frontBannerMm: 17.5,
      spineStyles: [
        { id: 'red', label: 'Official Nintendo Red (#E60012)', bg: '#E60012', fg: '#FFFFFF' },
        { id: 'dark', label: 'Collector Charcoal (#181A20)', bg: '#181A20', fg: '#FFFFFF' }
      ],
      defaultSpineStyle: 'red',
      recommendedSheet: 'letter',
      legalDefault:
        '© 2026 Publisher Inc. All rights reserved. Nintendo Switch is a trademark of Nintendo. Digital game gift insert — full game redeemable via Nintendo eShop.'
    },
    xbox: {
      id: 'xbox',
      name: 'Xbox (One / Series X)',
      shortName: 'Xbox Series X|S',
      widthMm: 272.0,
      heightMm: 183.0,
      spineMm: 13.5,
      panelMm: 129.25, // (272.0 - 13.5) / 2
      displayInches: '10.71 × 7.20 in',
      canvasWidth: 3212,
      canvasHeight: 2161,
      spinePx: 160,
      panelPx: 1526, // (3212 - 160) / 2
      brandColor: '#107C10',
      brandSecondary: '#0B5A0B',
      backBgDefault: '#101417',
      frontBannerMm: 16.0,
      spineStyles: [
        { id: 'dark', label: 'Series X Charcoal + Green Cap', bg: '#1A1D20', fg: '#FFFFFF' },
        { id: 'green', label: 'Classic Xbox Green (#107C10)', bg: '#107C10', fg: '#FFFFFF' }
      ],
      defaultSpineStyle: 'dark',
      recommendedSheet: 'a4',
      legalDefault:
        '© 2026 Publisher Studios. Microsoft, Xbox, Xbox Series X|S, Xbox One, and the Xbox logos are trademarks of the Microsoft group of companies. Digital gift edition.'
    },
    steam: {
      id: 'steam',
      name: 'Steam (PC)',
      shortName: 'Steam PC',
      widthMm: 272.0,
      heightMm: 183.0,
      spineMm: 13.5,
      panelMm: 129.25, // (272.0 - 13.5) / 2
      displayInches: '10.71 × 7.20 in',
      canvasWidth: 3212,
      canvasHeight: 2161,
      spinePx: 160,
      panelPx: 1526, // (3212 - 160) / 2
      brandColor: '#171A21',
      brandSecondary: '#66C0F4',
      backBgDefault: '#121A24',
      frontBannerMm: 17.5,
      spineStyles: [
        { id: 'dark', label: 'Steam Charcoal (#171A21)', bg: '#171A21', fg: '#FFFFFF' },
        { id: 'white', label: 'Clean Retail White (#F4F6F9)', bg: '#F4F6F9', fg: '#171A21' }
      ],
      defaultSpineStyle: 'dark',
      recommendedSheet: 'a4',
      legalDefault:
        '© 2026 Valve Corporation. Steam and the Steam logo are trademarks and/or registered trademarks of Valve Corporation in the U.S. and/or other countries. NOT FOR RESALE.'
    },
    ps5: {
      id: 'ps5',
      name: 'PlayStation 5',
      shortName: 'PS5',
      widthMm: 272.0,
      heightMm: 183.0,
      spineMm: 13.5,
      panelMm: 129.25, // (272.0 - 13.5) / 2
      displayInches: '10.71 × 7.20 in',
      canvasWidth: 3212,
      canvasHeight: 2161,
      spinePx: 160,
      panelPx: 1526, // (3212 - 160) / 2
      brandColor: '#00439C',
      brandSecondary: '#0070D1',
      backBgDefault: '#0D1322',
      frontBannerMm: 17.5,
      spineStyles: [
        { id: 'white', label: 'PS5 Retail White (#F7F9FC)', bg: '#F7F9FC', fg: '#0B1324' },
        { id: 'blue', label: 'PlayStation Blue (#00439C)', bg: '#00439C', fg: '#FFFFFF' },
        { id: 'dark', label: 'Midnight Black (#141821)', bg: '#141821', fg: '#FFFFFF' }
      ],
      defaultSpineStyle: 'white',
      recommendedSheet: 'a4',
      legalDefault:
        '© 2026 Publisher Inc. All rights reserved. "PlayStation", "PS5", and the PlayStation Family Mark are registered trademarks of Sony Interactive Entertainment Inc. Digital gift edition.'
    }
  };

  /**
   * Printable PDF page sheet modes (Landscape orientation).
   * In all sheet modes, the cover insert itself is placed at 100.00% true millimeter scale.
   */
  const SHEETS = {
    trim: {
      id: 'trim',
      name: 'Exact Insert Trim Size (1:1 Page)',
      shortName: 'Exact Trim (1:1)',
      description: 'PDF page matches exact physical insert size (borderless / print-shop trim).',
      isExactTrim: true
    },
    letter: {
      id: 'letter',
      name: 'US Letter Landscape (11 × 8.5 in)',
      shortName: 'US Letter (11 × 8.5 in)',
      widthMm: 279.4,
      heightMm: 215.9,
      description: 'Standard North American letter sheet with crop marks & 50 mm scale ruler.'
    },
    a4: {
      id: 'a4',
      name: 'A4 Landscape (297 × 210 mm)',
      shortName: 'A4 (297 × 210 mm)',
      widthMm: 297.0,
      heightMm: 210.0,
      description: 'International A4 sheet — fits Switch 2, Xbox, and Steam with crop marks.'
    },
    legal: {
      id: 'legal',
      name: 'US Legal Landscape (14 × 8.5 in)',
      shortName: 'US Legal (14 × 8.5 in)',
      widthMm: 355.6,
      heightMm: 215.9,
      description: 'Wide North American sheet — fits Xbox & Steam with generous 41 mm side margins.'
    },
    tabloid: {
      id: 'tabloid',
      name: 'Tabloid / Ledger (17 × 11 in)',
      shortName: 'Tabloid (17 × 11 in)',
      widthMm: 431.8,
      heightMm: 279.4,
      description: 'Oversized 11 × 17 in sheet for commercial printers and heavy cardstock.'
    }
  };

  const ESRB_RATINGS = {
    E: {
      code: 'E',
      label: 'EVERYONE',
      shortSymbol: 'E',
      defaultDescriptors: ['Mild Fantasy Violence']
    },
    'E10+': {
      code: 'E10+',
      label: 'EVERYONE 10+',
      shortSymbol: 'E10+',
      defaultDescriptors: ['Fantasy Violence', 'Mild Lyrics']
    },
    T: {
      code: 'T',
      label: 'TEEN',
      shortSymbol: 'T',
      defaultDescriptors: ['Violence', 'Mild Blood', 'Simulated Gambling']
    },
    M: {
      code: 'M',
      label: 'MATURE 17+',
      shortSymbol: 'M',
      defaultDescriptors: ['Blood and Gore', 'Intense Violence', 'Strong Language']
    },
    RP: {
      code: 'RP',
      label: 'RATING PENDING',
      shortSymbol: 'RP',
      defaultDescriptors: ['May contain content inappropriate for children.']
    }
  };

  const ART_THEMES = {
    'crimson-nebula': {
      id: 'crimson-nebula',
      name: 'Crimson Odyssey (Sci-Fi)',
      skyTop: '#090B1A',
      skyMid: '#28113B',
      skyBottom: '#BA1E45',
      glow: '#FF6B4A',
      accent: '#FFD166',
      horizon: '#12091C',
      motif: 'planet'
    },
    'emerald-horizon': {
      id: 'emerald-horizon',
      name: 'Emerald Frontier (Tactical)',
      skyTop: '#071318',
      skyMid: '#0F382F',
      skyBottom: '#1F7A4C',
      glow: '#6FFFE9',
      accent: '#9EF01A',
      horizon: '#091412',
      motif: 'ringworld'
    },
    'cyber-citadel': {
      id: 'cyber-citadel',
      name: 'Neon Citadel (Synth/Cyber)',
      skyTop: '#0B0720',
      skyMid: '#1C1B4B',
      skyBottom: '#0B5269',
      glow: '#00E5FF',
      accent: '#FF2A85',
      horizon: '#080A14',
      motif: 'monolith'
    },
    'golden-myth': {
      id: 'golden-myth',
      name: 'Sunken Mythos (Fantasy)',
      skyTop: '#160F0B',
      skyMid: '#4A2511',
      skyBottom: '#B66A1E',
      glow: '#FFE082',
      accent: '#FF9F1C',
      horizon: '#120C08',
      motif: 'citadel'
    },
    'pastel-valley': {
      id: 'pastel-valley',
      name: 'Starlit Valley (Cozy Indie)',
      skyTop: '#1B2A4A',
      skyMid: '#466995',
      skyBottom: '#E09F7D',
      glow: '#FFF3B0',
      accent: '#A8DADC',
      horizon: '#1D352E',
      motif: 'hills'
    }
  };

  /**
   * Evaluates how well a chosen platform insert fits on a chosen physical sheet.
   */
  function checkSheetFit(platformId, sheetId) {
    const platform = PLATFORMS[platformId] || PLATFORMS.switch2;
    const sheet = SHEETS[sheetId] || SHEETS.trim;

    if (sheet.isExactTrim) {
      return {
        fits: true,
        level: 'exact',
        widthMm: platform.widthMm,
        heightMm: platform.heightMm,
        marginXMm: 0,
        marginYMm: 0,
        message: `Exact 1:1 Trim Page (${platform.widthMm} × ${platform.heightMm} mm). Print at 100% / Actual Size.`
      };
    }

    const marginXMm = (sheet.widthMm - platform.widthMm) / 2;
    const marginYMm = (sheet.heightMm - platform.heightMm) / 2;

    if (marginXMm < 0 || marginYMm < 0) {
      return {
        fits: false,
        level: 'error',
        widthMm: sheet.widthMm,
        heightMm: sheet.heightMm,
        marginXMm,
        marginYMm,
        message: `Insert (${platform.widthMm} × ${platform.heightMm} mm) exceeds ${sheet.shortName}. Choose A4, US Legal, or Exact Trim.`
      };
    }

    if (marginXMm < 5.0 || marginYMm < 5.0) {
      const minSide = Math.min(marginXMm, marginYMm).toFixed(1);
      return {
        fits: true,
        level: 'tight',
        widthMm: sheet.widthMm,
        heightMm: sheet.heightMm,
        marginXMm,
        marginYMm,
        message: `Tight ${minSide} mm edge margin on ${sheet.shortName} — enable Borderless Printing, or switch to A4 / US Legal for standard printers.`
      };
    }

    return {
      fits: true,
      level: 'good',
      widthMm: sheet.widthMm,
      heightMm: sheet.heightMm,
      marginXMm,
      marginYMm,
      message: `Fits ${sheet.shortName} cleanly (${marginXMm.toFixed(1)} mm L/R, ${marginYMm.toFixed(1)} mm T/B margins) with crop marks & scale ruler.`
    };
  }

  /**
   * Computes exact panel geometry in both millimeters and 300 DPI pixels.
   */
  function getLayoutGeometry(platformId) {
    const p = PLATFORMS[platformId] || PLATFORMS.switch2;
    return {
      platform: p,
      mm: {
        width: p.widthMm,
        height: p.heightMm,
        back: { x: 0, y: 0, w: p.panelMm, h: p.heightMm },
        spine: { x: p.panelMm, y: 0, w: p.spineMm, h: p.heightMm },
        front: { x: p.panelMm + p.spineMm, y: 0, w: p.panelMm, h: p.heightMm }
      },
      px: {
        width: p.canvasWidth,
        height: p.canvasHeight,
        pxPerMmX: p.canvasWidth / p.widthMm,
        pxPerMmY: p.canvasHeight / p.heightMm,
        back: { x: 0, y: 0, w: p.panelPx, h: p.canvasHeight },
        spine: { x: p.panelPx, y: 0, w: p.spinePx, h: p.canvasHeight },
        front: { x: p.panelPx + p.spinePx, y: 0, w: p.panelPx, h: p.canvasHeight }
      },
      pt: {
        width: mmToPt(p.widthMm),
        height: mmToPt(p.heightMm),
        spine: mmToPt(p.spineMm),
        panel: mmToPt(p.panelMm)
      }
    };
  }

  const PRESETS = {
    'switch2-chrono': {
      id: 'switch2-chrono',
      label: 'Switch 2 — Astral Riders: Horizon',
      state: {
        platform: 'switch2',
        sheetSize: 'letter',
        includeCropMarks: true,
        includeFoldGuides: true,
        includeScaleRuler: true,
        title: 'ASTRAL RIDERS',
        subtitle: 'HORIZON PROTOCOL',
        editionBadge: 'DIGITAL GIFT EDITION',
        frontCallout: '',
        publisher: 'HYPERION INTERACTIVE',
        developer: 'STARFORGE KYOTO',
        artTheme: 'crimson-nebula',
        accentColor: '#FFD166',
        titlePosition: 'bottom',
        titleScale: 1.0,
        showFrontTitle: true,
        spineStyle: 'red',
        spineOrientation: 'top-down',
        esrb: 'T',
        esrbDescriptors: 'Sci-Fi Violence, Mild Language, In-Game Purchases',
        esrbInteract: 'Users Interact',
        backHeadline: 'SOAR BEYOND THE SHATTERED ORBIT',
        backBlurb:
          'Command a customizable grav-skiff across drifting megastructures and molten sky-seas. Master high-velocity aerial combat, forge alliances across six frontier colonies, and uncover the signal hidden inside the Crimson Rift.',
        features: [
          'Seamless 60 FPS open-sky exploration built for Nintendo Switch 2',
          'Drop-in local wireless & online squad co-op for up to 4 pilots',
          'Dynamic HDR weather systems and HD Rumble 2 flight telemetry'
        ],
        screenshotCaptions: [
          'High-G Canyon Pursuit',
          'Modular Skiff Hangar',
          'Orbital Titan Boss Raid'
        ],
        switchPlayers: {
          tv: '1–4',
          tabletop: '1–4',
          handheld: '1'
        },
        switchSpecs: 'Pro Controller Compatible  •  Save Data Cloud  •  4K HDR (Docked)  •  28.4 GB',
        xboxBadges: ['4K ULTRA HD', 'HDR10', '60 FPS+', 'SMART DELIVERY', 'CLOUD SAVES'],
        xboxSpecs: {
          players: '1–2 Local',
          online: '2–4 Online Co-op',
          storage: '48 GB Minimum',
          audio: 'Spatial Audio / Dolby Atmos'
        },
        ps5Badges: ['4K ULTRA HD', 'HDR', 'DUALSENSE HAPTICS', '3D AUDIO', '60 FPS'],
        ps5Specs: {
          players: '1 Player',
          online: 'Online Play Optional',
          storage: '60 GB Minimum SSD',
          haptics: 'Vibration & Trigger Effect'
        },
        steamFeatures: [
          'Single-player',
          'Online Co-op',
          'Steam Achievements',
          'Full Controller Support',
          'Steam Cloud',
          'Steam Deck Verified'
        ],
        steamDeckStatus: 'VERIFIED',
        sysReqMin: {
          os: 'Windows 10/11 64-bit',
          cpu: 'Intel Core i5-10400 / Ryzen 5 3600',
          ram: '16 GB RAM',
          gpu: 'GeForce RTX 2060 / Radeon RX 6600',
          storage: '45 GB SSD available space'
        },
        sysReqRec: {
          os: 'Windows 11 64-bit / SteamOS 3+',
          cpu: 'Intel Core i7-12700K / Ryzen 7 5800X',
          ram: '16 GB RAM',
          gpu: 'GeForce RTX 3070 / Radeon RX 6800 XT',
          storage: '45 GB NVMe SSD'
        },
        giftMode: 'barcode',
        giftTo: '',
        giftFrom: '',
        giftCode: 'XXXX-XXXX-XXXX-XXXX',
        giftBadgeText: 'DIGITAL GAME GIFT — NOT FOR RESALE',
        barcodeDigits: '045496599843',
        legalText: PLATFORMS.switch2.legalDefault,
        images: {
          frontArt: null,
          backArt: null,
          titleLogo: null,
          screen1: null,
          screen2: null,
          screen3: null
        },
        frontArtTransform: { zoom: 1.0, offsetX: 0, offsetY: 0, dim: 0.22 },
        backArtTransform: { zoom: 1.0, offsetX: 0, offsetY: 0 },
        backArtDim: 0.72
      }
    },
    'xbox-vanguard': {
      id: 'xbox-vanguard',
      label: 'Xbox Series X — Emerald Vanguard',
      state: {
        platform: 'xbox',
        sheetSize: 'a4',
        includeCropMarks: true,
        includeFoldGuides: true,
        includeScaleRuler: true,
        title: 'AEGIS VANGUARD',
        subtitle: 'RECLAMATION',
        editionBadge: 'OPTIMIZED FOR SERIES X|S',
        frontCallout: '',
        publisher: 'SOLSTICE STUDIOS',
        developer: 'IRONWAKE GAMES',
        artTheme: 'emerald-horizon',
        accentColor: '#9EF01A',
        titlePosition: 'bottom',
        titleScale: 1.0,
        showFrontTitle: true,
        spineStyle: 'dark',
        spineOrientation: 'top-down',
        esrb: 'M',
        esrbDescriptors: 'Blood, Intense Sci-Fi Violence, Strong Language',
        esrbInteract: 'Users Interact, In-Game Purchases',
        backHeadline: 'HOLD THE LINE AT THE EDGE OF EXTINCTION',
        backBlurb:
          'Deploy behind orbital siege lines as Elite Recon Unit 09. Combine kinetic exo-armor abilities, destructible battlefield cover, and tactical squad command across an interconnected ringworld campaign.',
        features: [
          'True 4K Ultra HD resolution at up to 120 FPS on Xbox Series X',
          'Full 4-player campaign co-op with cross-generation Smart Delivery',
          'Hardware-accelerated ray-traced lighting and Dolby Atmos soundstage'
        ],
        screenshotCaptions: [
          'Orbital Drop Assault',
          'Squad Tactical Overwatch',
          'Ringworld Core Breach'
        ],
        switchPlayers: { tv: '1–2', tabletop: '1–2', handheld: '1' },
        switchSpecs: 'Pro Controller Compatible  •  Save Data Cloud  •  34 GB',
        xboxBadges: ['4K ULTRA HD', 'HDR10', '120 FPS', 'RAY TRACING', 'SMART DELIVERY'],
        xboxSpecs: {
          players: '1–2 Split-Screen',
          online: '2–16 Online Multiplayer',
          storage: '72 GB Ultra-Fast SSD',
          audio: 'Dolby Atmos / Windows Sonic'
        },
        ps5Badges: ['4K ULTRA HD', 'HDR', 'DUALSENSE HAPTICS', '3D AUDIO', '120 HZ'],
        ps5Specs: {
          players: '1–2 Players',
          online: '2–16 Network Players',
          storage: '72 GB Minimum SSD',
          haptics: 'Vibration & Trigger Effect'
        },
        steamFeatures: [
          'Single-player',
          'Online Co-op',
          'Steam Achievements',
          'Full Controller Support',
          'Steam Cloud'
        ],
        steamDeckStatus: 'PLAYABLE',
        sysReqMin: {
          os: 'Windows 10 64-bit',
          cpu: 'Intel Core i5-11600K / Ryzen 5 5600X',
          ram: '16 GB RAM',
          gpu: 'GeForce RTX 3060 / Radeon RX 6600 XT',
          storage: '72 GB SSD'
        },
        sysReqRec: {
          os: 'Windows 11 64-bit',
          cpu: 'Intel Core i7-13700K / Ryzen 7 7800X3D',
          ram: '32 GB RAM',
          gpu: 'GeForce RTX 4070 / Radeon RX 7800 XT',
          storage: '72 GB NVMe SSD'
        },
        giftMode: 'barcode',
        giftTo: '',
        giftFrom: '',
        giftCode: 'XXXXX-XXXXX-XXXXX-XXXXX-XXXXX',
        giftBadgeText: 'DIGITAL GIFT EDITION — REDEEM ON XBOX',
        barcodeDigits: '889842651324',
        legalText: PLATFORMS.xbox.legalDefault,
        images: {
          frontArt: null,
          backArt: null,
          titleLogo: null,
          screen1: null,
          screen2: null,
          screen3: null
        },
        frontArtTransform: { zoom: 1.0, offsetX: 0, offsetY: 0, dim: 0.24 },
        backArtTransform: { zoom: 1.0, offsetX: 0, offsetY: 0 },
        backArtDim: 0.72
      }
    },
    'steam-clockwork': {
      id: 'steam-clockwork',
      label: 'Steam PC — Neon Sovereign',
      state: {
        platform: 'steam',
        sheetSize: 'a4',
        includeCropMarks: true,
        includeFoldGuides: true,
        includeScaleRuler: true,
        title: 'NEON SOVEREIGN',
        subtitle: 'DIRECTORS CUT',
        editionBadge: 'STEAM DIGITAL GIFT',
        frontCallout: '',
        publisher: 'ARCANE LOOM',
        developer: 'NORTHLIGHT COLLECTIVE',
        artTheme: 'cyber-citadel',
        accentColor: '#66C0F4',
        titlePosition: 'bottom',
        titleScale: 1.0,
        showFrontTitle: true,
        spineStyle: 'dark',
        spineOrientation: 'top-down',
        esrb: 'T',
        esrbDescriptors: 'Violence, Mild Blood, Suggestive Themes, Language',
        esrbInteract: 'Steam Workshop Mod Support',
        backHeadline: 'REWRITE THE CODE OF A RAIN-SOAKED METROPOLIS',
        backBlurb:
          'Step into an atmospheric immersive sim where every neural implant, security grid, and faction alliance bends to your choices. Hack towering arcologies, craft custom cyberware builds, and shape the fate of New Veridia.',
        features: [
          'Deep branching narrative with 5 distinct endings and full voice acting',
          'Ultrawide 21:9/32:9 support, DLSS/FSR, and uncapped frame rates',
          'Steam Deck Verified with cloud saves and full Steam Workshop tools'
        ],
        screenshotCaptions: [
          'Upper Spire Rain District',
          'Neural Breaching Matrix',
          'Syndicate Conclave Choice'
        ],
        switchPlayers: { tv: '1', tabletop: '1', handheld: '1' },
        switchSpecs: 'Pro Controller Compatible  •  Save Data Cloud  •  32 GB',
        xboxBadges: ['4K ULTRA HD', 'HDR10', '60 FPS+', 'CLOUD SAVES'],
        xboxSpecs: {
          players: 'Single Player',
          online: 'Leaderboards & Mods',
          storage: '55 GB SSD',
          audio: 'Spatial 3D Audio'
        },
        ps5Badges: ['4K ULTRA HD', 'HDR', 'DUALSENSE HAPTICS', '3D AUDIO'],
        ps5Specs: {
          players: '1 Player',
          online: 'PS Plus Optional',
          storage: '55 GB Minimum SSD',
          haptics: 'Vibration & Trigger Effect'
        },
        steamFeatures: [
          'Single-player',
          'Steam Achievements',
          'Full Controller Support',
          'Steam Workshop',
          'Steam Cloud',
          'Steam Deck Verified'
        ],
        steamDeckStatus: 'VERIFIED',
        sysReqMin: {
          os: 'Windows 10 64-bit / macOS 14+ / SteamOS',
          cpu: 'Intel Core i5-10400 / Apple M1 Pro / Ryzen 5 3600',
          ram: '16 GB RAM',
          gpu: 'GTX 1660 Super / Radeon RX 5600 XT (6 GB)',
          storage: '55 GB SSD available space'
        },
        sysReqRec: {
          os: 'Windows 11 64-bit / macOS 15+ / SteamOS 3.6',
          cpu: 'Intel Core i7-12700 / Apple M3 Pro / Ryzen 7 5800X3D',
          ram: '16 GB RAM',
          gpu: 'RTX 3070 / Radeon RX 6800 (8 GB+)',
          storage: '55 GB NVMe SSD'
        },
        giftMode: 'barcode',
        giftTo: '',
        giftFrom: '',
        giftCode: 'XXXXX-XXXXX-XXXXX',
        giftBadgeText: 'NOT FOR RESALE — DIGITAL STEAM GIFT',
        barcodeDigits: '791483209518',
        legalText: PLATFORMS.steam.legalDefault,
        images: {
          frontArt: null,
          backArt: null,
          titleLogo: null,
          screen1: null,
          screen2: null,
          screen3: null
        },
        frontArtTransform: { zoom: 1.0, offsetX: 0, offsetY: 0, dim: 0.22 },
        backArtTransform: { zoom: 1.0, offsetX: 0, offsetY: 0 },
        backArtDim: 0.72
      }
    },
    'ps5-eclipse': {
      id: 'ps5-eclipse',
      label: 'PlayStation 5 — Eclipse Protocol',
      state: {
        platform: 'ps5',
        sheetSize: 'a4',
        includeCropMarks: true,
        includeFoldGuides: true,
        includeScaleRuler: true,
        title: 'ECLIPSE PROTOCOL',
        subtitle: 'VALKYRIE DESCENT',
        editionBadge: 'PLAYSTATION 5 EDITION',
        frontCallout: '',
        publisher: 'VALKYRIE STUDIOS',
        developer: 'SOLARIS INTERACTIVE',
        artTheme: 'golden-myth',
        accentColor: '#38BDF8',
        titlePosition: 'bottom',
        titleScale: 1.0,
        showFrontTitle: true,
        spineStyle: 'white',
        spineOrientation: 'top-down',
        esrb: 'T',
        esrbDescriptors: 'Fantasy Violence, Mild Blood, Language',
        esrbInteract: 'In-Game Purchases',
        backHeadline: 'ASCEND THROUGH THE SHATTERED CITADEL',
        backBlurb:
          'Wield celestial armaments and feel every clash through DualSense adaptive triggers. Explore sunlit floating ruins, master fluid aerial combat, and restore the fallen starlight beacons across a vast mythic realm.',
        features: [
          'Crisp 4K visuals with 60 FPS Performance Mode and Ray Tracing',
          'Full DualSense haptic feedback and adaptive trigger tension',
          'Tempest 3D AudioTech and ultra-fast SSD realm transitions'
        ],
        screenshotCaptions: [
          'Citadel Skyway Crossing',
          'Celestial Forge Combat',
          'Guardian of the Rift'
        ],
        switchPlayers: { tv: '1', tabletop: '1', handheld: '1' },
        switchSpecs: 'Pro Controller Compatible  •  Save Data Cloud  •  42 GB',
        xboxBadges: ['4K ULTRA HD', 'HDR10', '60 FPS+', 'CLOUD SAVES'],
        xboxSpecs: {
          players: 'Single Player',
          online: 'Cloud Leaderboards',
          storage: '68 GB SSD',
          audio: 'Spatial 3D Audio'
        },
        ps5Badges: ['4K ULTRA HD', 'HDR', 'DUALSENSE HAPTICS', '3D AUDIO', '60 FPS'],
        ps5Specs: {
          players: '1 Player',
          online: 'Online Play Optional',
          storage: '68 GB Minimum SSD',
          haptics: 'Vibration & Trigger Effect'
        },
        steamFeatures: [
          'Single-player',
          'Steam Achievements',
          'Full Controller Support',
          'Steam Cloud'
        ],
        steamDeckStatus: 'PLAYABLE',
        sysReqMin: {
          os: 'Windows 10/11 64-bit',
          cpu: 'Intel Core i5-10600K / Ryzen 5 5600',
          ram: '16 GB RAM',
          gpu: 'GeForce RTX 2060 Super / RX 6600',
          storage: '68 GB SSD available space'
        },
        sysReqRec: {
          os: 'Windows 11 64-bit',
          cpu: 'Intel Core i7-12700K / Ryzen 7 5800X',
          ram: '16 GB RAM',
          gpu: 'GeForce RTX 3070 / RX 6800 XT',
          storage: '68 GB NVMe SSD'
        },
        giftMode: 'barcode',
        giftTo: '',
        giftFrom: '',
        giftCode: 'XXXX-XXXX-XXXX',
        giftBadgeText: 'DIGITAL GIFT EDITION — REDEEM ON PS STORE',
        barcodeDigits: '711719541288',
        legalText: PLATFORMS.ps5.legalDefault,
        images: {
          frontArt: null,
          backArt: null,
          titleLogo: null,
          screen1: null,
          screen2: null,
          screen3: null
        },
        frontArtTransform: { zoom: 1.0, offsetX: 0, offsetY: 0, dim: 0.22 },
        backArtTransform: { zoom: 1.0, offsetX: 0, offsetY: 0 },
        backArtDim: 0.72
      }
    }
  };

  const DEFAULT_BACK_VISIBILITY = {
    // Tab 4: Back Cover Art, Copy & Screenshots
    topAccentBar: true,
    backArt: true,
    headline: true,
    blurb: true,
    features: true,
    feat1: true,
    feat2: true,
    feat3: true,
    screenshots: true,
    shot1: true,
    shot2: true,
    shot3: true,
    screenshotCaptions: true,
    // Tab 5: Platform Technical Specs
    specsBlock: true,
    switchPlayModes: true,
    switchSpecsStrip: true,
    xboxBadges: true,
    xboxSpecsGrid: true,
    ps5Badges: true,
    ps5SpecsGrid: true,
    steamFeatures: true,
    steamSysReq: true,
    // Tab 6: Gift Code Pass, Barcode, Back ESRB & Legal
    backEsrb: true,
    giftBox: true,
    giftHeader: true,
    giftCode: true,
    giftToFrom: true,
    legal: true
  };

  function cloneState(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function createDefaultState(presetKey) {
    const preset = PRESETS[presetKey] || PRESETS['switch2-chrono'];
    const cloned = cloneState(preset.state);
    cloned.backVisibility = {
      ...DEFAULT_BACK_VISIBILITY,
      ...(cloned.backVisibility || {})
    };
    return cloned;
  }

  /**
   *Deterministic UPC-A 12-digit bar pattern generator (95 modules) so barcodes look crisp & authentic.
   */
  function encodeUpcBars(rawDigits) {
    const L = {
      0: '0001101',
      1: '0011001',
      2: '0010011',
      3: '0111101',
      4: '0100011',
      5: '0110001',
      6: '0101111',
      7: '0111011',
      8: '0110111',
      9: '0001011'
    };
    const R = {
      0: '1110010',
      1: '1100110',
      2: '1101100',
      3: '1000010',
      4: '1011100',
      5: '1001110',
      6: '1010000',
      7: '1000100',
      8: '1001000',
      9: '1110100'
    };
    const cleaned = String(rawDigits || '045496599843')
      .replace(/\D/g, '')
      .padEnd(11, '0')
      .slice(0, 11);
    let oddSum = 0;
    let evenSum = 0;
    for (let i = 0; i < 11; i++) {
      const d = Number(cleaned[i]);
      if (i % 2 === 0) oddSum += d;
      else evenSum += d;
    }
    const checkDigit = (10 - ((oddSum * 3 + evenSum) % 10)) % 10;
    const digits = cleaned + String(checkDigit);

    let bits = '101';
    for (let i = 0; i < 6; i++) bits += L[digits[i]];
    bits += '01010';
    for (let i = 6; i < 12; i++) bits += R[digits[i]];
    bits += '101';

    return { digits, bits };
  }

  return {
    MM_PER_INCH,
    PT_PER_INCH,
    PT_PER_MM,
    mmToPt,
    ptToMm,
    mmToIn,
    PLATFORMS,
    SHEETS,
    ESRB_RATINGS,
    ART_THEMES,
    PRESETS,
    DEFAULT_BACK_VISIBILITY,
    checkSheetFit,
    getLayoutGeometry,
    createDefaultState,
    encodeUpcBars
  };
});
