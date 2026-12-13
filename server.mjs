#!/usr/bin/env node
/**
 * Zero-dependency HTTP Studio Server + SteamGridDB API v2 & Image Proxy.
 *
 * Why a local proxy?
 * 1. SteamGridDB API v2 requires `Authorization: Bearer <key>` which browsers block via CORS.
 * 2. Fetching CDN artwork server-side and returning a clean data URL prevents HTML5 <canvas>
 *    cross-origin tainting so 100%-scale 300 DPI PDF export always succeeds!
 */
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
loadDotEnv(path.join(ROOT, '.env'));

const PORT = Number(process.env.PORT) || 4173;
const SGDB_BASE = 'https://www.steamgriddb.com/api/v2';

const ALLOWED_IMAGE_HOSTS = [
  'steamgriddb.com',
  '.steamgriddb.com',
  '.steamstatic.com',
  '.akamaihd.net'
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};

function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function isAllowedImageHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return ALLOWED_IMAGE_HOSTS.some((rule) =>
    rule.startsWith('.') ? h.endsWith(rule) : h === rule
  );
}

function httpsGetBuffer(targetUrl, headers = {}, timeoutMs = 12000, redirectsLeft = 4) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'https:') {
      reject(new Error('Only HTTPS upstream URLs are permitted.'));
      return;
    }

    const req = https.request(
      parsed,
      {
        method: 'GET',
        headers: {
          'User-Agent': 'GameBoxMaker/1.1 (Local Printable Cover Studio)',
          Accept: 'application/json, image/*, */*',
          ...headers
        }
      },
      (res) => {
        const status = res.statusCode || 500;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error('Too many upstream redirects.'));
            return;
          }
          const nextUrl = new URL(res.headers.location, parsed).toString();
          resolve(httpsGetBuffer(nextUrl, headers, timeoutMs, redirectsLeft - 1));
          return;
        }

        const chunks = [];
        let total = 0;
        const MAX_BYTES = 25 * 1024 * 1024; // 25 MB safety cap

        res.on('data', (chunk) => {
          total += chunk.length;
          if (total > MAX_BYTES) {
            req.destroy(new Error('Upstream response exceeded 25 MB limit.'));
            return;
          }
          chunks.push(chunk);
        });

        res.on('end', () => {
          resolve({
            status,
            headers: res.headers,
            buffer: Buffer.concat(chunks)
          });
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('Upstream request timed out.'));
    });

    req.on('error', reject);
    req.end();
  });
}

function httpsPostJson(targetUrl, bodyObj, headers = {}, timeoutMs = 25000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'https:') {
      reject(new Error('Only HTTPS upstream URLs are permitted.'));
      return;
    }

    const payload = Buffer.from(JSON.stringify(bodyObj), 'utf8');
    const req = https.request(
      parsed,
      {
        method: 'POST',
        headers: {
          'User-Agent': 'GameBoxMaker/1.2 (Local Printable Cover Studio)',
          'Content-Type': 'application/json',
          'Content-Length': String(payload.length),
          Accept: 'application/json',
          ...headers
        }
      },
      (res) => {
        const status = res.statusCode || 500;
        const chunks = [];
        let total = 0;
        const MAX_BYTES = 4 * 1024 * 1024;
        res.on('data', (chunk) => {
          total += chunk.length;
          if (total > MAX_BYTES) {
            req.destroy(new Error('AI response exceeded size limit.'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // handled by caller
          }
          resolve({ status, text, json });
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('AI generation request timed out.'));
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    if (typeof req._mockBody === 'string') {
      try {
        resolve(JSON.parse(req._mockBody || '{}'));
      } catch {
        reject(new Error('Invalid JSON request body.'));
      }
      return;
    }
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON request body.'));
      }
    });
    req.on('error', reject);
  });
}

async function sgdbFetchJson(endpointPath, apiKey) {
  const res = await httpsGetBuffer(`${SGDB_BASE}${endpointPath}`, {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json'
  });

  let body = null;
  try {
    body = JSON.parse(res.buffer.toString('utf8'));
  } catch {
    throw new Error(`Unexpected response from SteamGridDB (HTTP ${res.status})`);
  }

  if (res.status === 401 || res.status === 403) {
    const err = new Error('Invalid or unauthorized SteamGridDB API key.');
    err.statusCode = 401;
    throw err;
  }

  if (res.status >= 400 || body?.success === false) {
    const msg =
      (Array.isArray(body?.errors) && body.errors.join(', ')) ||
      `SteamGridDB error (HTTP ${res.status})`;
    const err = new Error(msg);
    err.statusCode = res.status >= 400 ? res.status : 502;
    throw err;
  }

  return body;
}

/**
 * Optional non-blocking lookup of official 16:9 Steam Store screenshots & short blurb
 * when SteamGridDB knows the game's Steam App ID.
 */
async function fetchOptionalSteamStoreDetails(steamAppId) {
  if (!steamAppId || !/^\d+$/.test(String(steamAppId))) return null;
  try {
    const res = await httpsGetBuffer(
      `https://store.steampowered.com/api/appdetails?appids=${steamAppId}&l=english`,
      {},
      4500
    );
    if (res.status !== 200) return null;
    const json = JSON.parse(res.buffer.toString('utf8'));
    const entry = json?.[String(steamAppId)];
    if (!entry?.success || !entry?.data) return null;
    const d = entry.data;
    return {
      steamAppId: String(steamAppId),
      shortDescription: d.short_description || '',
      publishers: Array.isArray(d.publishers) ? d.publishers : [],
      developers: Array.isArray(d.developers) ? d.developers : [],
      screenshots: Array.isArray(d.screenshots)
        ? d.screenshots.slice(0, 12).map((s, idx) => ({
            id: `steam-shot-${s.id ?? idx}`,
            url: s.path_full,
            thumb: s.path_thumbnail || s.path_full,
            width: 1920,
            height: 1080,
            author: 'Steam Store Official',
            sourceKind: 'screenshot'
          }))
        : []
    };
  } catch {
    return null;
  }
}

function sendJson(res, statusCode, payload) {
  const data = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-SGDB-Key, X-AI-Key, X-AI-Provider',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Cache-Control': 'no-store'
  });
  res.end(data);
}

function resolveApiKey(req) {
  const headerKey = String(req.headers['x-sgdb-key'] || '').trim();
  if (headerKey) return headerKey;
  return String(process.env.STEAMGRIDDB_API_KEY || '').trim();
}

function resolveAiConfig(req) {
  const headerKey = String(req.headers['x-ai-key'] || '').trim();
  const headerProvider = String(req.headers['x-ai-provider'] || '').trim().toLowerCase();
  const envGemini = String(process.env.GEMINI_API_KEY || '').trim();
  const envOpenAi = String(process.env.OPENAI_API_KEY || '').trim();
  const envModel = String(process.env.AI_MODEL || '').trim();

  if (headerKey) {
    const provider =
      headerProvider === 'openai' || headerProvider === 'gemini'
        ? headerProvider
        : headerKey.startsWith('sk-')
        ? 'openai'
        : 'gemini';
    return {
      apiKey: headerKey,
      provider,
      model: envModel || (provider === 'openai' ? 'gpt-4o-mini' : 'gemini-3.5-flash-lite'),
      source: 'header'
    };
  }

  if (envGemini) {
    return {
      apiKey: envGemini,
      provider: 'gemini',
      model: envModel || 'gemini-3.5-flash-lite',
      source: 'env'
    };
  }

  if (envOpenAi) {
    return {
      apiKey: envOpenAi,
      provider: 'openai',
      model: envModel || 'gpt-4o-mini',
      source: 'env'
    };
  }

  return { apiKey: '', provider: null, model: envModel || 'gemini-3.5-flash-lite', source: null };
}

function buildCopyPrompt({ title, subtitle, platform, publisher, existingBlurb, tone }) {
  const platformName =
    platform === 'switch2'
      ? 'Nintendo Switch 2'
      : platform === 'xbox'
      ? 'Xbox Series X|S & Xbox One'
      : 'Steam (PC / Steam Deck)';

  const toneGuide = {
    retail: 'Authentic, punchy official retail game box packaging copy.',
    epic: 'Sweeping, dramatic, cinematic action-adventure retail box copy.',
    playful: 'Upbeat, fun, energetic, family-friendly retail box copy.',
    gift: 'Warm, celebratory retail box copy crafted for a special digital gift edition.'
  }[tone] || 'Authentic, punchy official retail game box packaging copy.';

  const fullTitle = subtitle ? `${title}: ${subtitle}` : title;
  const contextLines = [
    `Game Title: ${fullTitle}`,
    `Target Platform: ${platformName}`,
    publisher ? `Publisher: ${publisher}` : null,
    existingBlurb ? `Reference Description: ${existingBlurb}` : null,
    `Tone: ${toneGuide}`
  ]
    .filter(Boolean)
    .join('\n');

  return `You are an expert video game retail packaging copywriter.
Write print-ready back-of-box cover copy for the game below.
Be accurate to the real game if it is a known released or announced video game; if it is an original or custom title, write compelling, fitting retail copy based on the title and genre cues.

${contextLines}

Strict length limits so text fits cleanly on the physical box insert without truncation:
- backHeadline: ALL-CAPS punchy splash hook (3 to 7 words, max 56 characters, no trailing period).
- backBlurb: Engaging 2 to 3 sentence back-cover summary (190 to 300 characters total, plain text, no markdown).
- features: Exactly 3 concise bullet highlights tailored to the game and ${platformName} (each 42 to 76 characters, no leading bullet symbols).
- screenshotCaptions: Exactly 3 short gameplay screenshot captions (2 to 4 words each, max 26 characters).

Return ONLY a valid JSON object with keys: backHeadline, backBlurb, features, screenshotCaptions.`;
}

function sanitizeCopyPayload(raw) {
  const clamp = (str, max) =>
    String(str || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max);

  const featuresRaw = Array.isArray(raw?.features) ? raw.features : [];
  const capsRaw = Array.isArray(raw?.screenshotCaptions) ? raw.screenshotCaptions : [];

  return {
    backHeadline: clamp(raw?.backHeadline, 68).toUpperCase(),
    backBlurb: clamp(raw?.backBlurb, 360),
    features: [0, 1, 2].map((i) =>
      clamp(String(featuresRaw[i] || '').replace(/^[-•*▪]\s*/, ''), 85)
    ),
    screenshotCaptions: [0, 1, 2].map((i) => clamp(capsRaw[i] || '', 32))
  };
}

async function generateBoxCopyWithGemini({ apiKey, model, prompt }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const payload = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.75,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          backHeadline: { type: 'STRING' },
          backBlurb: { type: 'STRING' },
          features: { type: 'ARRAY', items: { type: 'STRING' } },
          screenshotCaptions: { type: 'ARRAY', items: { type: 'STRING' } }
        },
        required: ['backHeadline', 'backBlurb', 'features', 'screenshotCaptions']
      }
    }
  };

  const res = await httpsPostJson(endpoint, payload);
  if (res.status === 400 || res.status === 401 || res.status === 403) {
    const msg = res.json?.error?.message || `Gemini API authentication failed (HTTP ${res.status}).`;
    const err = new Error(msg);
    err.statusCode = res.status === 400 ? 400 : 401;
    throw err;
  }
  if (res.status >= 400) {
    const err = new Error(res.json?.error?.message || `Gemini API error (HTTP ${res.status}).`);
    err.statusCode = res.status;
    throw err;
  }

  const text = res.json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const cleaned = text.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  return sanitizeCopyPayload(JSON.parse(cleaned));
}

async function generateBoxCopyWithOpenAI({ apiKey, model, prompt }) {
  const payload = {
    model,
    temperature: 0.75,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content: 'You write authentic, concise retail video game box packaging copy and respond strictly in JSON.'
      },
      { role: 'user', content: prompt }
    ]
  };

  const res = await httpsPostJson('https://api.openai.com/v1/chat/completions', payload, {
    Authorization: `Bearer ${apiKey}`
  });

  if (res.status === 401 || res.status === 403) {
    const err = new Error(res.json?.error?.message || 'Invalid OpenAI API key.');
    err.statusCode = 401;
    throw err;
  }
  if (res.status >= 400) {
    const err = new Error(res.json?.error?.message || `OpenAI API error (HTTP ${res.status}).`);
    err.statusCode = res.status;
    throw err;
  }

  const text = res.json?.choices?.[0]?.message?.content || '';
  return sanitizeCopyPayload(JSON.parse(text));
}

async function handleAiRequest(req, res, reqUrl) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, X-SGDB-Key, X-AI-Key, X-AI-Provider',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
    });
    res.end();
    return;
  }

  if (reqUrl.pathname === '/api/ai/status') {
    const cfg = resolveAiConfig({ headers: {} });
    sendJson(res, 200, {
      ok: true,
      hasServerKey: Boolean(cfg.apiKey),
      provider: cfg.provider,
      model: cfg.model
    });
    return;
  }

  if (reqUrl.pathname === '/api/ai/generate-copy') {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'Use POST for /api/ai/generate-copy.' });
      return;
    }

    const cfg = resolveAiConfig(req);
    if (!cfg.apiKey) {
      sendJson(res, 401, {
        ok: false,
        error:
          'AI API key required. Paste a free Gemini key (aistudio.google.com/apikey) or OpenAI key in the AI Settings panel, or add GEMINI_API_KEY to .env.'
      });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
      return;
    }

    const title = String(body.title || '').trim();
    if (!title) {
      sendJson(res, 400, {
        ok: false,
        error: 'Enter a Game Title first (in Section 2 or via SteamGridDB) so AI knows what game to write copy for.'
      });
      return;
    }

    const prompt = buildCopyPrompt({
      title,
      subtitle: String(body.subtitle || '').trim(),
      platform: String(body.platform || 'switch2'),
      publisher: String(body.publisher || '').trim(),
      existingBlurb: String(body.existingBlurb || '').trim(),
      tone: String(body.tone || 'retail')
    });

    try {
      const copy =
        cfg.provider === 'openai'
          ? await generateBoxCopyWithOpenAI({ apiKey: cfg.apiKey, model: cfg.model, prompt })
          : await generateBoxCopyWithGemini({ apiKey: cfg.apiKey, model: cfg.model, prompt });

      sendJson(res, 200, {
        ok: true,
        provider: cfg.provider,
        model: cfg.model,
        copy
      });
    } catch (err) {
      sendJson(res, err.statusCode || 502, { ok: false, error: err.message });
    }
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Unknown AI endpoint.' });
}

async function handleApiRequest(req, res, reqUrl) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, X-SGDB-Key',
      'Access-Control-Allow-Methods': 'GET, OPTIONS'
    });
    res.end();
    return;
  }

  if (reqUrl.pathname === '/api/sgdb/status') {
    sendJson(res, 200, {
      ok: true,
      hasServerKey: Boolean(String(process.env.STEAMGRIDDB_API_KEY || '').trim())
    });
    return;
  }

  if (reqUrl.pathname === '/api/sgdb/image') {
    const rawUrl = reqUrl.searchParams.get('url') || '';
    let parsedTarget;
    try {
      parsedTarget = new URL(rawUrl);
    } catch {
      sendJson(res, 400, { ok: false, error: 'Invalid image URL.' });
      return;
    }

    if (parsedTarget.protocol !== 'https:' || !isAllowedImageHost(parsedTarget.hostname)) {
      sendJson(res, 403, {
        ok: false,
        error: `Image host "${parsedTarget.hostname}" is not in the SteamGridDB allowlist.`
      });
      return;
    }

    try {
      const upstream = await httpsGetBuffer(parsedTarget.toString(), {}, 15000);
      if (upstream.status >= 400) {
        sendJson(res, 502, {
          ok: false,
          error: `Failed to download image (HTTP ${upstream.status}).`
        });
        return;
      }
      const rawType = String(upstream.headers['content-type'] || 'image/jpeg').split(';')[0].trim();
      const mimeType = rawType.startsWith('image/') ? rawType : 'image/jpeg';
      const dataUrl = `data:${mimeType};base64,${upstream.buffer.toString('base64')}`;
      sendJson(res, 200, { ok: true, mimeType, bytes: upstream.buffer.length, dataUrl });
    } catch (err) {
      sendJson(res, 502, { ok: false, error: err.message });
    }
    return;
  }

  const apiKey = resolveApiKey(req);
  if (!apiKey) {
    sendJson(res, 401, {
      ok: false,
      error:
        'SteamGridDB API key required. Paste your free key from steamgriddb.com/profile/preferences/api above (or set STEAMGRIDDB_API_KEY in .env).'
    });
    return;
  }

  if (reqUrl.pathname === '/api/sgdb/search') {
    const term = String(reqUrl.searchParams.get('term') || '').trim();
    if (!term) {
      sendJson(res, 200, { ok: true, games: [] });
      return;
    }
    try {
      const result = await sgdbFetchJson(
        `/search/autocomplete/${encodeURIComponent(term)}`,
        apiKey
      );
      sendJson(res, 200, { ok: true, games: result.data || [] });
    } catch (err) {
      sendJson(res, err.statusCode || 502, { ok: false, error: err.message });
    }
    return;
  }

  if (reqUrl.pathname === '/api/sgdb/assets') {
    const gameId = String(reqUrl.searchParams.get('gameId') || '').trim();
    if (!/^\d+$/.test(gameId)) {
      sendJson(res, 400, { ok: false, error: 'Valid numeric gameId is required.' });
      return;
    }

    try {
      const [gameRes, gridsRes, heroesRes, logosRes] = await Promise.all([
        sgdbFetchJson(`/games/id/${gameId}?platformdata=steam`, apiKey).catch(() => ({ data: null })),
        sgdbFetchJson(`/grids/game/${gameId}?types=static&nsfw=false`, apiKey).catch(() => ({ data: [] })),
        sgdbFetchJson(`/heroes/game/${gameId}?types=static&nsfw=false`, apiKey).catch(() => ({ data: [] })),
        sgdbFetchJson(`/logos/game/${gameId}?types=static&nsfw=false`, apiKey).catch(() => ({ data: [] }))
      ]);

      const normalize = (arr, sourceKind) =>
        (Array.isArray(arr) ? arr : []).map((item) => ({
          id: item.id,
          url: item.url,
          thumb: item.thumb || item.url,
          width: Number(item.width) || 0,
          height: Number(item.height) || 0,
          style: item.style || '',
          mime: item.mime || '',
          author: item.author?.name || 'Community',
          score: Number(item.score) || 0,
          upvotes: Number(item.upvotes) || 0,
          sourceKind
        }));

      const allGrids = normalize(gridsRes.data, 'grid');
      const verticalGrids = allGrids.filter((g) => g.height >= g.width);
      const wideGrids = allGrids.filter((g) => g.width > g.height);
      const heroes = normalize(heroesRes.data, 'hero');
      const logos = normalize(logosRes.data, 'logo');

      const steamEntries = gameRes?.data?.external_platform_data?.steam;
      const steamAppId =
        Array.isArray(steamEntries) && steamEntries[0]?.id ? steamEntries[0].id : null;
      const steamDetails = await fetchOptionalSteamStoreDetails(steamAppId);

      sendJson(res, 200, {
        ok: true,
        game: gameRes.data || null,
        frontCovers: verticalGrids,
        backHeroes: [...heroes, ...wideGrids],
        logos,
        screenshots: steamDetails?.screenshots || [],
        steamMeta: steamDetails
          ? {
              steamAppId: steamDetails.steamAppId,
              shortDescription: steamDetails.shortDescription,
              publishers: steamDetails.publishers,
              developers: steamDetails.developers
            }
          : null
      });
    } catch (err) {
      sendJson(res, err.statusCode || 502, { ok: false, error: err.message });
    }
    return;
  }

  sendJson(res, 404, { ok: false, error: 'Unknown API endpoint.' });
}

export function createStudioServer() {
  return http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

    if (reqUrl.pathname.startsWith('/api/sgdb/')) {
      handleApiRequest(req, res, reqUrl);
      return;
    }

    if (reqUrl.pathname.startsWith('/api/ai/')) {
      handleAiRequest(req, res, reqUrl);
      return;
    }

    const relPath = reqUrl.pathname === '/' ? '/index.html' : reqUrl.pathname;
    const safePath = path.normalize(path.join(ROOT, relPath));

    if (!safePath.startsWith(ROOT)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.readFile(safePath, (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      const ext = path.extname(safePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache'
      });
      res.end(data);
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createStudioServer();
  server.listen(PORT, '127.0.0.1', () => {
    const keyStatus = process.env.STEAMGRIDDB_API_KEY
      ? 'STEAMGRIDDB_API_KEY detected in environment'
      : 'Enter SteamGridDB API key in UI or .env';
    console.log(`Game Box Maker Studio running at http://127.0.0.1:${PORT} (${keyStatus})`);
  });
}
