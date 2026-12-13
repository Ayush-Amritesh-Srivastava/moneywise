#!/usr/bin/env node
/* =========================================================
   MoneyWise server
   - Serves the static app.
   - Reads GROQ_API_KEY / GEMINI_API_KEY from .env (or the
     hosting provider's environment).
   - Proxies /api/chat so every device on this URL shares the
     same server-side keys.
   - Queues bursts, retries models, falls back to Gemini, and
     caches repeated questions so many devices stay smooth.
   No npm dependencies. Node 18+.
   ========================================================= */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { URL } = require('url');

/* ---------------------------------------------------------
   .env loader (no dependency; real environment wins)
   --------------------------------------------------------- */
function readEnvFile(file) {
  const map = {};
  if (!fs.existsSync(file)) return map;
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    return map;
  }
  text.split(/\r?\n/).forEach(function (line) {
    if (!line || /^\s*#/.test(line)) return;
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) return;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    map[match[1]] = value;
  });
  return map;
}

const loadedEnvKeys = new Set();
// Keys that came from the real environment (Render/Railway/shell) must keep
// winning, even when .env is edited and reloaded live.
const REAL_ENV_KEYS = new Set(Object.keys(process.env));

// override: false -> a real environment variable always wins (first load)
// override: true  -> values from .env replace earlier ones (live reload)
function loadEnv(file, override) {
  const map = readEnvFile(file);
  const keys = Object.keys(map);
  if (override) {
    loadedEnvKeys.forEach(function (key) {
      if (!(key in map) && !REAL_ENV_KEYS.has(key)) delete process.env[key];
    });
  }
  keys.forEach(function (key) {
    if (REAL_ENV_KEYS.has(key)) return;
    if (override || process.env[key] === undefined) process.env[key] = map[key];
  });
  loadedEnvKeys.clear();
  keys.forEach(function (key) { loadedEnvKeys.add(key); });
  return map;
}

const ROOT = __dirname;
const ENV_FILE = path.join(ROOT, '.env');
loadEnv(ENV_FILE, false);

function intEnv(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? Math.trunc(value) : fallback;
}
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function listEnv(name, fallback) {
  const raw = String(process.env[name] || '').trim();
  const list = (raw ? raw.split(',') : fallback).map(function (value) { return value.trim(); }).filter(Boolean);
  return list.length ? list : fallback;
}

const CONFIG = {
  port: clamp(intEnv('PORT', 8080), 1, 65535),
  host: process.env.HOST || '0.0.0.0',
  trustProxy: process.env.TRUST_PROXY === '1',
  groqKey: String(process.env.GROQ_API_KEY || '').trim(),
  geminiKey: String(process.env.GEMINI_API_KEY || '').trim(),
  groqModels: listEnv('GROQ_MODELS', ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']),
  groqVisionModels: listEnv('GROQ_VISION_MODELS', ['meta-llama/llama-4-scout-17b-16e-instruct']),
  geminiModels: listEnv('GEMINI_MODELS', ['gemini-3.5-flash-lite', 'gemini-3.6-flash']),
  maxConcurrency: clamp(intEnv('AI_MAX_CONCURRENCY', 6), 1, 16),
  maxQueue: clamp(intEnv('AI_MAX_QUEUE', 120), 0, 500),
  rateLimit: clamp(intEnv('AI_RATE_LIMIT', 120), 0, 10000),
  timeoutMs: clamp(intEnv('AI_TIMEOUT_MS', 20000), 3000, 60000),
  maxBodyBytes: 96 * 1024,
  maxImageBodyBytes: 8 * 1024 * 1024,
  cacheMax: 300,
  cacheGeneralMs: 24 * 60 * 60 * 1000,
  cacheLiveMs: 15 * 60 * 1000
};

// Everything except PORT/HOST can change while the process is running.
function applyRuntimeEnv() {
  CONFIG.trustProxy = process.env.TRUST_PROXY === '1';
  CONFIG.groqKey = String(process.env.GROQ_API_KEY || '').trim();
  CONFIG.geminiKey = String(process.env.GEMINI_API_KEY || '').trim();
  CONFIG.groqModels = listEnv('GROQ_MODELS', ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']);
  CONFIG.groqVisionModels = listEnv('GROQ_VISION_MODELS', ['meta-llama/llama-4-scout-17b-16e-instruct']);
  CONFIG.geminiModels = listEnv('GEMINI_MODELS', ['gemini-3.5-flash-lite', 'gemini-3.6-flash']);
  CONFIG.maxConcurrency = clamp(intEnv('AI_MAX_CONCURRENCY', 6), 1, 16);
  CONFIG.maxQueue = clamp(intEnv('AI_MAX_QUEUE', 120), 0, 500);
  CONFIG.rateLimit = clamp(intEnv('AI_RATE_LIMIT', 120), 0, 10000);
  CONFIG.timeoutMs = clamp(intEnv('AI_TIMEOUT_MS', 20000), 3000, 60000);
  ALLOWED_ORIGINS = String(process.env.ALLOWED_ORIGIN || '*')
    .split(',')
    .map(function (value) { return value.trim(); })
    .filter(Boolean);
}

function providerSummary() {
  const list = [];
  if (CONFIG.groqKey) list.push('Groq');
  if (CONFIG.geminiKey) list.push('Gemini');
  return list.length ? list.join(' → ') : 'not configured';
}

function envSignature() {
  return [
    CONFIG.groqKey,
    CONFIG.geminiKey,
    CONFIG.groqModels.join(','),
    CONFIG.groqVisionModels.join(','),
    CONFIG.geminiModels.join(',')
  ].join('|');
}

function reloadEnv() {
  const before = envSignature();
  loadEnv(ENV_FILE, true);
  applyRuntimeEnv();
  if (before !== envSignature()) {
    cooldown.groq = 0;
    cooldown.gemini = 0;
    cache.clear();
    inflight.clear();
    log('Reloaded .env — AI providers: ' + providerSummary());
  }
}

let ALLOWED_ORIGINS = String(process.env.ALLOWED_ORIGIN || '*')
  .split(',')
  .map(function (value) { return value.trim(); })
  .filter(Boolean);

/* ---------------------------------------------------------
   Small helpers
   --------------------------------------------------------- */
function log(message) {
  console.log('[MoneyWise] ' + message);
}
function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}
function nowMs() {
  return Date.now();
}
function hashKey(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}
function safeProviderCode(err) {
  if (!err) return 'unknown';
  return (err.kind || 'error') + (err.status ? ' ' + err.status : '');
}
function parseRetryAfter(value) {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return clamp(seconds, 0, 3600);
  const date = Date.parse(String(value));
  if (!Number.isNaN(date)) return clamp(Math.ceil((date - Date.now()) / 1000), 0, 3600);
  return 0;
}

class AppError extends Error {
  constructor(status, message, retryAfter) {
    super(message);
    this.name = 'AppError';
    this.status = status || 500;
    this.retryAfter = retryAfter || 0;
  }
}

class ProviderError extends Error {
  constructor(message, status, kind) {
    super(message);
    this.name = 'ProviderError';
    this.status = status || 0;
    if (kind) this.kind = kind;
    else if (status === 401 || status === 403) this.kind = 'auth';
    else if (status === 429) this.kind = 'rate';
    else if (status >= 500) this.kind = 'server';
    else this.kind = 'http';
    this.retryAfter = 0;
  }
}

/* ---------------------------------------------------------
   CORS
   --------------------------------------------------------- */
function originAllowed(origin) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.indexOf('*') !== -1) return true;
  return ALLOWED_ORIGINS.indexOf(origin) !== -1;
}
function applyCors(req, res) {
  const origin = req.headers.origin;
  if (origin && originAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGINS.indexOf('*') !== -1 ? '*' : origin);
  } else if (!origin && ALLOWED_ORIGINS.indexOf('*') !== -1) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Max-Age', '86400');
}

/* ---------------------------------------------------------
   Responses
   --------------------------------------------------------- */
function sendJSON(req, res, status, payload, extraHeaders) {
  const body = JSON.stringify(payload);
  applyCors(req, res);
  res.writeHead(status, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  }, extraHeaders || {}));
  res.end(body);
}
function sendText(req, res, status, text) {
  const body = String(text);
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

/* ---------------------------------------------------------
   Rate limit (per IP, fixed minute window)
   --------------------------------------------------------- */
const rateBuckets = new Map();

function clientIp(req) {
  if (CONFIG.trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];
    if (forwarded) return String(forwarded).split(',')[0].trim();
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}
function takeRate(ip) {
  if (!CONFIG.rateLimit) return { ok: true, retryAfter: 0 };
  const now = nowMs();
  let bucket = rateBuckets.get(ip);
  if (!bucket || now >= bucket.reset) {
    bucket = { count: 0, reset: now + 60000 };
    rateBuckets.set(ip, bucket);
  }
  bucket.count++;
  if (bucket.count > CONFIG.rateLimit) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((bucket.reset - now) / 1000)) };
  }
  return { ok: true, retryAfter: 0 };
}

/* ---------------------------------------------------------
   Concurrency queue
   --------------------------------------------------------- */
let activeRequests = 0;
const waiting = [];

function acquireSlot() {
  return new Promise(function (resolve, reject) {
    if (activeRequests < CONFIG.maxConcurrency) {
      activeRequests++;
      return resolve();
    }
    if (waiting.length >= CONFIG.maxQueue) {
      const error = new AppError(503, 'The coach is handling a lot of questions right now. Try again in a few seconds.', 3);
      error.code = 'busy';
      error.retryable = true;
      return reject(error);
    }
    waiting.push(resolve);
  });
}
function releaseSlot() {
  activeRequests = Math.max(0, activeRequests - 1);
  if (waiting.length) {
    activeRequests++;
    const next = waiting.shift();
    next();
  }
}

/* ---------------------------------------------------------
   Response cache + single-flight
   --------------------------------------------------------- */
const cache = new Map();
const inflight = new Map();

function readCache(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (nowMs() - entry.at > entry.ttl) {
    cache.delete(key);
    return null;
  }
  return Object.assign({}, entry.value, { cached: true });
}
function writeCache(key, value, live) {
  cache.set(key, {
    at: nowMs(),
    ttl: live ? CONFIG.cacheLiveMs : CONFIG.cacheGeneralMs,
    value: value
  });
  if (cache.size > CONFIG.cacheMax) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

/* ---------------------------------------------------------
   Provider calls
   --------------------------------------------------------- */
const cooldown = { groq: 0, gemini: 0 };
const visionCooldown = { groq: 0, gemini: 0 };

async function fetchJSON(url, body, headers) {
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, CONFIG.timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch (err) { data = {}; }

    if (!response.ok) {
      const upstream = data && data.error && (data.error.message || data.error.status);
      const error = new ProviderError(upstream || ('HTTP ' + response.status), response.status);
      error.retryAfter = parseRetryAfter(response.headers.get('retry-after'));
      throw error;
    }
    return data;
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    if (err && err.name === 'AbortError') throw new ProviderError('Timeout', 0, 'timeout');
    throw new ProviderError('Network error', 0, 'network');
  } finally {
    clearTimeout(timer);
  }
}

async function callGroq(system, messages, maxTokens) {
  if (!CONFIG.groqKey) throw new ProviderError('No Groq key', 0, 'missing');
  if (nowMs() < cooldown.groq) throw new ProviderError('Groq cooling down', 0, 'cooldown');

  let lastError = null;
  for (const model of CONFIG.groqModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const body = {
          model: model,
          messages: [{ role: 'system', content: system }].concat(messages.map(function (m) {
            return { role: m.role, content: m.content };
          })),
          temperature: 0.55,
          top_p: 0.9,
          max_tokens: maxTokens,
          stream: false
        };
        // gpt-oss spends part of the budget on hidden reasoning; keep it short
        // so the visible answer is not cut off.
        if (model.indexOf('gpt-oss') !== -1) body.reasoning_effort = 'low';

        const data = await fetchJSON('https://api.groq.com/openai/v1/chat/completions', body, {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + CONFIG.groqKey
        });

        const text = data && data.choices && data.choices[0] &&
          data.choices[0].message && data.choices[0].message.content;
        if (!text || !String(text).trim()) throw new ProviderError('Empty answer', 502, 'empty');

        cooldown.groq = 0;
        return { answer: String(text).trim(), provider: 'Groq', model: model, sources: [] };
      } catch (err) {
        lastError = err;
        if (err.kind === 'auth') {
          cooldown.groq = nowMs() + 10 * 60 * 1000;
          throw err;
        }
        if (err.kind === 'rate') {
          cooldown.groq = nowMs() + Math.max(30, err.retryAfter || 0) * 1000;
          throw err;
        }
        if (err.kind === 'timeout' || err.kind === 'network') {
          cooldown.groq = nowMs() + 15000;
          throw err;
        }
        if (attempt === 0 && err.status >= 500) {
          await sleep(250 + Math.floor(Math.random() * 250));
          continue;
        }
        break;
      }
    }
  }
  cooldown.groq = nowMs() + 20000;
  throw lastError || new ProviderError('Groq unavailable', 502);
}

async function callGemini(system, messages, live, maxTokens) {
  if (!CONFIG.geminiKey) throw new ProviderError('No Gemini key', 0, 'missing');
  if (nowMs() < cooldown.gemini) throw new ProviderError('Gemini cooling down', 0, 'cooldown');

  let lastError = null;
  for (const model of CONFIG.geminiModels) {
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map(function (m) {
        return {
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }]
        };
      }),
      generationConfig: {
        temperature: 0.55,
        topP: 0.9,
        maxOutputTokens: maxTokens
      }
    };
    if (live) body.tools = [{ google_search: {} }];
    // Gemini 3 models use part of the budget for hidden thinking. Ask for none,
    // and drop the hint (then grounding) if the model rejects it.
    body.generationConfig.thinkingConfig = { thinkingBudget: 0 };

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        let data;
        const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
          encodeURIComponent(model) + ':generateContent';
        const headers = { 'Content-Type': 'application/json', 'x-goog-api-key': CONFIG.geminiKey };

        try {
          data = await fetchJSON(url, body, headers);
        } catch (err) {
          if (err.status !== 400) throw err;
          if (body.generationConfig.thinkingConfig) {
            delete body.generationConfig.thinkingConfig;
            data = await fetchJSON(url, body, headers);
          } else if (live && body.tools) {
            delete body.tools;
            data = await fetchJSON(url, body, headers);
          } else {
            throw err;
          }
        }

        const candidate = data && data.candidates && data.candidates[0];
        const text = candidate && candidate.content && Array.isArray(candidate.content.parts)
          ? candidate.content.parts.map(function (part) { return part.text || ''; }).join('').trim()
          : '';
        if (!text) throw new ProviderError('Empty answer', 502, 'empty');

        const sources = [];
        const chunks = candidate.groundingMetadata && candidate.groundingMetadata.groundingChunks;
        if (Array.isArray(chunks)) {
          chunks.forEach(function (chunk) {
            const web = chunk && chunk.web;
            if (!web || !web.uri) return;
            try {
              const parsed = new URL(web.uri);
              if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
              if (sources.some(function (source) { return source.uri === parsed.href; })) return;
              sources.push({ title: String(web.title || parsed.hostname), uri: parsed.href });
            } catch (err) { /* ignore malformed source */ }
          });
        }

        cooldown.gemini = 0;
        return {
          answer: text,
          provider: live ? 'Gemini Search' : 'Gemini',
          model: model,
          sources: sources.slice(0, 4)
        };
      } catch (err) {
        lastError = err;
        if (err.kind === 'auth') {
          cooldown.gemini = nowMs() + 10 * 60 * 1000;
          throw err;
        }
        if (err.kind === 'rate') {
          cooldown.gemini = nowMs() + Math.max(30, err.retryAfter || 0) * 1000;
          throw err;
        }
        if (err.kind === 'timeout' || err.kind === 'network') {
          cooldown.gemini = nowMs() + 15000;
          throw err;
        }
        if (attempt === 0 && err.status >= 500) {
          await sleep(250 + Math.floor(Math.random() * 250));
          continue;
        }
        break;
      }
    }
  }
  cooldown.gemini = nowMs() + 20000;
  throw lastError || new ProviderError('Gemini unavailable', 502);
}

/* ---------------------------------------------------------
   Bill photo extraction (vision)
   --------------------------------------------------------- */
const DEFAULT_VISION_CATEGORIES = [
  { key: 'food', label: 'Food & snacks' },
  { key: 'travel', label: 'Travel' },
  { key: 'books', label: 'Books & stationery' },
  { key: 'fun', label: 'Entertainment' },
  { key: 'mobile', label: 'Mobile & internet' },
  { key: 'clothes', label: 'Clothes' },
  { key: 'health', label: 'Health' },
  { key: 'gift-out', label: 'Gifts given' },
  { key: 'other-out', label: 'Other' }
];

function visionCategories(raw) {
  const list = [];
  if (Array.isArray(raw)) {
    raw.slice(0, 40).forEach(function (item) {
      let key = '';
      let label = '';
      if (typeof item === 'string') {
        key = item.trim().toLowerCase();
        label = key;
      } else if (item && typeof item === 'object') {
        key = String(item.key || '').trim().toLowerCase();
        label = String(item.label || key).trim();
      }
      if (!key || !/^[a-z0-9_-]{1,30}$/.test(key)) return;
      if (list.some(function (c) { return c.key === key; })) return;
      list.push({ key: key, label: label.slice(0, 40) || key });
    });
  }
  const chosen = list.length ? list : DEFAULT_VISION_CATEGORIES;
  return { list: chosen, keys: chosen.map(function (c) { return c.key; }) };
}

function parseAiJSON(text) {
  let raw = String(text || '').trim();
  if (!raw) return null;
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(raw); } catch (err) { /* try the first object */ }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try { return JSON.parse(raw.slice(start, end + 1)); } catch (err) { /* ignore */ }
  }
  return null;
}

function scanAmount(value) {
  if (typeof value === 'number') return isFinite(value) ? value : 0;
  const cleaned = String(value == null ? '' : value).replace(/[^\d.,]/g, '').replace(/,/g, '');
  if (!cleaned) return 0;
  const amount = Number(cleaned);
  return isFinite(amount) && amount > 0 ? amount : 0;
}

function scanDate(value) {
  const raw = String(value == null ? '' : value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(raw + 'T00:00:00Z');
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === raw ? raw : '';
  }
  const m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(raw);
  if (!m) return '';
  let day = Number(m[1]);
  let month = Number(m[2]);
  let year = Number(m[3]);
  if (year < 100) year += 2000;
  if (month > 12 && day <= 12) {
    const swap = day;
    day = month;
    month = swap;
  }
  const iso = year + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
  const d = new Date(iso + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : '';
}

function normalizeScanResult(parsed, categories) {
  const out = {
    ok: false,
    reason: 'unreadable',
    brief: '',
    amount: 0,
    category: '',
    dueDate: '',
    confidence: 'low',
    message: ''
  };
  if (!parsed || typeof parsed !== 'object') {
    out.message = 'The photo was too unclear to read. Try a sharper, well-lit picture with the whole bill in frame.';
    return out;
  }
  if (parsed.ok === false) {
    out.reason = parsed.reason === 'not_bill' ? 'not_bill' : 'unreadable';
    out.message = String(parsed.message || '').slice(0, 240) ||
      (out.reason === 'not_bill'
        ? 'This does not look like a bill. Try a photo of the bill itself.'
        : 'The photo was too unclear to read. Try again with more light and less blur.');
    return out;
  }

  out.brief = String(parsed.brief || parsed.name || parsed.title || '')
    .replace(/\s+/g, ' ').trim().slice(0, 60);
  const amount = scanAmount(parsed.amount);
  out.amount = amount > 0 && amount <= 10000000 ? Math.round(amount * 100) / 100 : 0;

  const categoryRaw = String(parsed.category || '').trim().toLowerCase();
  let category = categories.keys.indexOf(categoryRaw) !== -1 ? categoryRaw : '';
  if (!category) {
    const byLabel = categories.list.find(function (c) {
      return c.label.toLowerCase() === categoryRaw || c.key === categoryRaw;
    });
    if (byLabel) category = byLabel.key;
  }
  out.category = category;
  out.dueDate = scanDate(parsed.dueDate);

  const confidence = String(parsed.confidence || '').toLowerCase();
  out.confidence = /^(high|medium|low)$/.test(confidence) ? confidence : 'low';

  if (out.brief && out.amount > 0 && out.category && out.dueDate) {
    out.ok = true;
    out.reason = '';
    out.message = 'Read from your photo. Check the details before saving.';
  } else {
    out.reason = 'incomplete';
    out.message = 'Only part of the bill was readable. Check the missing fields, or try a sharper photo.';
  }
  return out;
}

function visionPrompt(categories) {
  const now = new Date();
  const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  const list = categories.list.map(function (c) { return '- ' + c.key + ': ' + c.label; }).join('\n');
  return 'Read the bill, invoice, fee slip or payment reminder in the attached photo.\n' +
    'Return only one JSON object, with no markdown fences or extra text, in this shape:\n' +
    '{"ok":true,"brief":"Mobile recharge","amount":499,"category":"mobile","dueDate":"2026-12-20","confidence":"high"}\n' +
    'If the photo is not a bill, or the amount and due date cannot be read, return:\n' +
    '{"ok":false,"reason":"not_bill" or "unreadable","message":"short reason for the user"}\n' +
    'Rules:\n' +
    '- brief: 2 to 6 words naming the biller and purpose, maximum 40 characters.\n' +
    '- amount: the total payable as a number only, with no currency symbol or commas.\n' +
    '- category: exactly one key from this list:\n' + list + '\n' +
    '- dueDate: YYYY-MM-DD. Use the printed due date. If only a bill date is visible, use that. If neither is readable, use "".\n' +
    '- confidence: high, medium or low.\n' +
    '- Never invent a number, date or biller that is not visible in the image.\n' +
    '- Today is ' + today + '.';
}

async function callGeminiVision(system, prompt, image, maxTokens) {
  if (!CONFIG.geminiKey) throw new ProviderError('No Gemini key', 0, 'missing');
  if (nowMs() < visionCooldown.gemini) throw new ProviderError('Gemini cooling down', 0, 'cooldown');

  let lastError = null;
  for (const model of CONFIG.geminiModels) {
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{
        role: 'user',
        parts: [
          { inlineData: { mimeType: image.mimeType, data: image.data } },
          { text: prompt }
        ]
      }],
      generationConfig: {
        temperature: 0.1,
        topP: 0.8,
        maxOutputTokens: maxTokens,
        responseMimeType: 'application/json'
      }
    };
    body.generationConfig.thinkingConfig = { thinkingBudget: 0 };

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        let data;
        const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
          encodeURIComponent(model) + ':generateContent';
        const headers = { 'Content-Type': 'application/json', 'x-goog-api-key': CONFIG.geminiKey };

        try {
          data = await fetchJSON(url, body, headers);
        } catch (err) {
          if (err.status !== 400) throw err;
          if (body.generationConfig.thinkingConfig) {
            delete body.generationConfig.thinkingConfig;
            data = await fetchJSON(url, body, headers);
          } else if (body.generationConfig.responseMimeType) {
            delete body.generationConfig.responseMimeType;
            data = await fetchJSON(url, body, headers);
          } else {
            throw err;
          }
        }

        const candidate = data && data.candidates && data.candidates[0];
        const text = candidate && candidate.content && Array.isArray(candidate.content.parts)
          ? candidate.content.parts.map(function (part) { return part.text || ''; }).join('').trim()
          : '';
        if (!text) throw new ProviderError('Empty answer', 502, 'empty');

        visionCooldown.gemini = 0;
        return { text: text, provider: 'Gemini Vision', model: model };
      } catch (err) {
        lastError = err;
        if (err.kind === 'auth') {
          visionCooldown.gemini = nowMs() + 10 * 60 * 1000;
          throw err;
        }
        if (err.kind === 'rate') {
          visionCooldown.gemini = nowMs() + Math.max(30, err.retryAfter || 0) * 1000;
          throw err;
        }
        if (err.kind === 'timeout' || err.kind === 'network') {
          visionCooldown.gemini = nowMs() + 15000;
          throw err;
        }
        if (attempt === 0 && err.status >= 500) {
          await sleep(250 + Math.floor(Math.random() * 250));
          continue;
        }
        break;
      }
    }
  }
  visionCooldown.gemini = nowMs() + 20000;
  throw lastError || new ProviderError('Gemini vision unavailable', 502);
}

async function callGroqVision(system, prompt, image, maxTokens) {
  if (!CONFIG.groqKey) throw new ProviderError('No Groq key', 0, 'missing');
  if (nowMs() < visionCooldown.groq) throw new ProviderError('Groq cooling down', 0, 'cooldown');

  let lastError = null;
  for (const model of CONFIG.groqVisionModels) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const body = {
          model: model,
          messages: [
            { role: 'system', content: system },
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                { type: 'image_url', image_url: { url: 'data:' + image.mimeType + ';base64,' + image.data } }
              ]
            }
          ],
          temperature: 0.1,
          top_p: 0.8,
          max_tokens: maxTokens,
          stream: false
        };
        const data = await fetchJSON('https://api.groq.com/openai/v1/chat/completions', body, {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + CONFIG.groqKey
        });
        const text = data && data.choices && data.choices[0] && data.choices[0].message
          ? String(data.choices[0].message.content || '').trim()
          : '';
        if (!text) throw new ProviderError('Empty answer', 502, 'empty');

        visionCooldown.groq = 0;
        return { text: text, provider: 'Groq Vision', model: model };
      } catch (err) {
        lastError = err;
        if (err.kind === 'auth') {
          visionCooldown.groq = nowMs() + 10 * 60 * 1000;
          throw err;
        }
        if (err.kind === 'rate') {
          visionCooldown.groq = nowMs() + Math.max(30, err.retryAfter || 0) * 1000;
          throw err;
        }
        if (err.kind === 'timeout' || err.kind === 'network') {
          visionCooldown.groq = nowMs() + 15000;
          throw err;
        }
        if (attempt === 0 && err.status >= 500) {
          await sleep(200 + Math.floor(Math.random() * 200));
          continue;
        }
        break;
      }
    }
  }
  visionCooldown.groq = nowMs() + 20000;
  throw lastError || new ProviderError('Groq vision unavailable', 502);
}

async function extractBillVision(image, categories) {
  const system = 'You are a careful OCR assistant for a personal finance app. ' +
    'You read bill photos and return structured JSON only. You never guess a value that is not visible.';
  const prompt = visionPrompt(categories);
  const errors = [];
  const order = CONFIG.geminiKey ? ['gemini', 'groq'] : ['groq', 'gemini'];

  for (const provider of order) {
    const ready = provider === 'gemini'
      ? CONFIG.geminiKey && nowMs() >= visionCooldown.gemini
      : CONFIG.groqKey && nowMs() >= visionCooldown.groq;
    if (!ready) continue;
    try {
      const out = provider === 'gemini'
        ? await callGeminiVision(system, prompt, image, 500)
        : await callGroqVision(system, prompt, image, 500);
      const parsed = parseAiJSON(out.text);
      if (!parsed) {
        errors.push(provider + ' unreadable-json');
        continue;
      }
      return {
        result: normalizeScanResult(parsed, categories),
        provider: out.provider,
        model: out.model
      };
    } catch (err) {
      errors.push(provider + ' ' + safeProviderCode(err));
      log('Bill scan failed: ' + provider + ' ' + safeProviderCode(err) + ' — ' + String(err.message || '').slice(0, 160));
    }
  }

  if (!CONFIG.groqKey && !CONFIG.geminiKey) {
    const error = new AppError(503, 'Photo reading needs an AI key on the server. Add GEMINI_API_KEY or GROQ_API_KEY to .env.');
    error.code = 'not_configured';
    throw error;
  }

  const error = new AppError(503, 'The AI could not read this photo right now. Please try again in a moment.', 5);
  error.code = 'unavailable';
  error.providers = errors;
  throw error;
}

async function generate(request) {
  const errors = [];
  let result = null;

  // Live prices need the web: Gemini Search goes first there, Groq otherwise.
  const order = request.live ? ['gemini', 'groq'] : ['groq', 'gemini'];

  for (const provider of order) {
    if (provider === 'groq' && CONFIG.groqKey && nowMs() >= cooldown.groq) {
      try {
        result = await callGroq(request.system, request.messages, request.maxTokens);
      } catch (err) {
        errors.push('groq ' + safeProviderCode(err));
        log('Groq failed: ' + safeProviderCode(err) + ' — ' + String(err.message || '').slice(0, 160));
      }
    }
    if (provider === 'gemini' && !result && CONFIG.geminiKey && nowMs() >= cooldown.gemini) {
      try {
        result = await callGemini(request.system, request.messages, request.live, request.maxTokens);
      } catch (err) {
        errors.push('gemini ' + safeProviderCode(err));
        log('Gemini failed: ' + safeProviderCode(err) + ' — ' + String(err.message || '').slice(0, 160));
      }
    }
    if (result) return result;
  }

  if (!CONFIG.groqKey && !CONFIG.geminiKey) {
    const error = new AppError(503, 'AI is not configured on this server. Add GROQ_API_KEY or GEMINI_API_KEY to .env and restart.');
    error.code = 'not_configured';
    throw error;
  }

  const retry = Math.min(
    cooldown.groq > nowMs() ? Math.ceil((cooldown.groq - nowMs()) / 1000) : 8,
    cooldown.gemini > nowMs() ? Math.ceil((cooldown.gemini - nowMs()) / 1000) : 8
  );
  const error = new AppError(503, 'The AI coach is temporarily busy. Please try again in a moment.', Math.max(3, retry));
  error.code = 'unavailable';
  error.providers = errors;
  throw error;
}

/* ---------------------------------------------------------
   Request validation
   --------------------------------------------------------- */
function normalizePayload(payload) {
  if (!payload || typeof payload !== 'object') throw new AppError(400, 'Send a JSON object.');
  const system = String(payload.system || '').slice(0, 10000);
  const messages = Array.isArray(payload.messages)
    ? payload.messages.slice(-12).map(function (message) {
        return {
          role: message && message.role === 'assistant' ? 'assistant' : 'user',
          content: String((message && message.content) || '').slice(0, 4000)
        };
      }).filter(function (message) { return message.content.trim(); })
    : [];
  if (!messages.length) throw new AppError(400, 'Send at least one message.');
  return {
    system: system,
    messages: messages,
    live: !!payload.live,
    maxTokens: clamp(Number(payload.maxTokens) || 850, 32, 1600)
  };
}

function readBody(req, maxBytes) {
  return new Promise(function (resolve, reject) {
    const limit = maxBytes || CONFIG.maxBodyBytes;
    let size = 0;
    let tooLarge = false;
    const chunks = [];
    req.on('data', function (chunk) {
      if (tooLarge) return;
      size += chunk.length;
      if (size > limit) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', function () {
      if (tooLarge) return reject(new AppError(413, 'Request is too large.'));
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(new AppError(400, 'Invalid JSON.'));
      }
    });
    req.on('error', function () {
      reject(new AppError(400, 'Could not read the request.'));
    });
  });
}

/* ---------------------------------------------------------
   API routes
   --------------------------------------------------------- */
async function handleHealth(req, res) {
  sendJSON(req, res, 200, {
    ok: true,
    configured: !!(CONFIG.groqKey || CONFIG.geminiKey),
    providers: {
      groq: !!CONFIG.groqKey,
      gemini: !!CONFIG.geminiKey
    },
    active: activeRequests,
    queued: waiting.length,
    version: 1
  });
}

async function handleChat(req, res) {
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  if (req.method !== 'POST') {
    return sendJSON(req, res, 405, { error: 'Use POST for /api/chat.' });
  }
  if (req.headers.origin && !originAllowed(req.headers.origin)) {
    return sendJSON(req, res, 403, { error: 'This origin is not allowed.' });
  }

  const ip = clientIp(req);
  const rate = takeRate(ip);
  if (!rate.ok) {
    return sendJSON(req, res, 429, {
      error: 'Too many questions from this network. Wait a moment and try again.',
      code: 'rate_limited',
      retryAfter: rate.retryAfter
    }, { 'Retry-After': String(rate.retryAfter) });
  }

  const started = nowMs();
  let request;
  try {
    request = normalizePayload(await readBody(req));
  } catch (err) {
    return sendJSON(req, res, err.status || 400, { error: err.message });
  }

  const key = hashKey(JSON.stringify({
    system: request.system,
    messages: request.messages,
    live: request.live,
    maxTokens: request.maxTokens
  }));

  const cached = request.maxTokens > 16 ? readCache(key) : null;
  if (cached) {
    return sendJSON(req, res, 200, cached);
  }

  let job = inflight.get(key);
  if (!job) {
    job = (async function () {
      await acquireSlot();
      try {
        return await generate(request);
      } finally {
        releaseSlot();
      }
    })();
    inflight.set(key, job);
    job.then(function () { inflight.delete(key); }, function () { inflight.delete(key); });
  }

  try {
    const result = await job;
    if (request.maxTokens > 16) writeCache(key, result, request.live);
    log('Answered via ' + result.provider + ' · ' + result.model + ' · ' + (nowMs() - started) + 'ms · ' + ip);
    return sendJSON(req, res, 200, result);
  } catch (err) {
    const status = err.status || 503;
    const payload = {
      error: err.message || 'The AI coach could not answer.',
      code: err.code || 'ai_unavailable'
    };
    if (err.retryAfter) payload.retryAfter = err.retryAfter;
    if (err.retryable) payload.retryable = true;
    if (err.providers) payload.providers = err.providers;
    if (status === 503) res.setHeader('Retry-After', String(err.retryAfter || 5));
    log('Request failed (' + status + '): ' + String(err.message || '').slice(0, 180));
    return sendJSON(req, res, status, payload);
  }
}

/* ---------------------------------------------------------
   Bill photo extraction route
   --------------------------------------------------------- */
function visionMime(value) {
  const mime = String(value || '').toLowerCase().split(';')[0].trim();
  if (mime === 'image/jpg') return 'image/jpeg';
  if (['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].indexOf(mime) !== -1) return mime;
  return 'image/jpeg';
}

async function handleExtractBill(req, res) {
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }
  if (req.method !== 'POST') {
    return sendJSON(req, res, 405, { error: 'Use POST for /api/extract-bill.' });
  }
  if (req.headers.origin && !originAllowed(req.headers.origin)) {
    return sendJSON(req, res, 403, { error: 'This origin is not allowed.' });
  }

  const ip = clientIp(req);
  const rate = takeRate(ip);
  if (!rate.ok) {
    return sendJSON(req, res, 429, {
      error: 'Too many photo scans from this network. Wait a moment and try again.',
      code: 'rate_limited',
      retryAfter: rate.retryAfter
    }, { 'Retry-After': String(rate.retryAfter) });
  }

  const started = nowMs();
  let body;
  try {
    body = await readBody(req, CONFIG.maxImageBodyBytes);
  } catch (err) {
    return sendJSON(req, res, err.status || 400, { error: err.message });
  }

  const raw = String(body.image || '').trim();
  const imageData = raw.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!imageData) {
    return sendJSON(req, res, 400, { error: 'Send an image as base64.' });
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(imageData)) {
    return sendJSON(req, res, 400, { error: 'That image data is not valid base64.' });
  }
  if (imageData.length > CONFIG.maxImageBodyBytes) {
    return sendJSON(req, res, 413, { error: 'That photo is too large. Use a smaller image.' });
  }

  const image = { data: imageData, mimeType: visionMime(body.mimeType) };
  const categories = visionCategories(body.categories);
  const key = 'vision:' + hashKey(image.mimeType + '|' + image.data);

  let job = inflight.get(key);
  if (!job) {
    job = (async function () {
      await acquireSlot();
      try {
        return await extractBillVision(image, categories);
      } finally {
        releaseSlot();
      }
    })();
    inflight.set(key, job);
    job.then(function () { inflight.delete(key); }, function () { inflight.delete(key); });
  }

  try {
    const out = await job;
    log('Bill scan via ' + out.provider + ' · ' + out.model + ' · ' + (nowMs() - started) + 'ms · ' + ip);
    return sendJSON(req, res, 200, Object.assign({}, out.result, {
      provider: out.provider,
      model: out.model
    }));
  } catch (err) {
    const status = err.status || 503;
    const payload = {
      error: err.message || 'The bill could not be read.',
      code: err.code || 'ai_unavailable'
    };
    if (err.retryAfter) payload.retryAfter = err.retryAfter;
    if (err.providers) payload.providers = err.providers;
    if (status === 503) res.setHeader('Retry-After', String(err.retryAfter || 5));
    log('Bill scan failed (' + status + '): ' + String(err.message || '').slice(0, 180));
    return sendJSON(req, res, status, payload);
  }
}

/* ---------------------------------------------------------
   Static files
   --------------------------------------------------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

function resolveStatic(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch (err) {
    return null;
  }
  if (decoded.indexOf('\0') !== -1) return null;
  if (decoded === '/' || decoded === '') decoded = '/index.html';
  if (decoded.endsWith('/')) decoded += 'index.html';

  const segments = decoded.split('/');
  if (segments.some(function (segment) { return segment && segment.startsWith('.'); })) return null;
  if (/(^|\/)(server\.js|package(-lock)?\.json)$/i.test(decoded)) return null;

  const full = path.resolve(ROOT, '.' + decoded);
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) return null;
  return full;
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendText(req, res, 405, 'Method not allowed');
  }

  const file = resolveStatic(pathname);
  if (!file) return sendText(req, res, 404, 'Not found');

  fs.stat(file, function (err, stat) {
    if (err || !stat.isFile()) return sendText(req, res, 404, 'Not found');

    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const name = path.basename(file);
    const cacheControl = (ext === '.html' || name === 'sw.js')
      ? 'no-cache'
      : 'public, max-age=300';

    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin'
    });

    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', function () { res.destroy(); }).pipe(res);
  });
}

/* ---------------------------------------------------------
   Router
   --------------------------------------------------------- */
async function handle(req, res) {
  let url;
  try {
    url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  } catch (err) {
    return sendText(req, res, 400, 'Bad request');
  }

  if (url.pathname === '/api/health') return handleHealth(req, res);
  if (url.pathname === '/api/chat') return handleChat(req, res);
  if (url.pathname === '/api/extract-bill') return handleExtractBill(req, res);
  if (url.pathname.startsWith('/api/')) {
    return sendJSON(req, res, 404, { error: 'Unknown API route.' });
  }
  return serveStatic(req, res, url.pathname);
}

/* ---------------------------------------------------------
   Startup
   --------------------------------------------------------- */
const server = http.createServer(function (req, res) {
  handle(req, res).catch(function (err) {
    log('Unhandled request error: ' + String(err && err.stack || err));
    if (!res.headersSent) sendJSON(req, res, 500, { error: 'Internal server error.' });
    else res.end();
  });
});

server.on('clientError', function (err, socket) {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

server.on('error', function (err) {
  if (err && err.code === 'EADDRINUSE') {
    console.error('\nPort ' + CONFIG.port + ' is already in use. Set PORT in .env or stop the other server.\n');
    process.exit(1);
  }
  console.error('Server error:', err);
});

function lanAddresses() {
  const found = [];
  const interfaces = os.networkInterfaces();
  Object.keys(interfaces).forEach(function (name) {
    (interfaces[name] || []).forEach(function (item) {
      if (item && item.family === 'IPv4' && !item.internal) found.push(item.address);
    });
  });
  return found;
}

server.listen(CONFIG.port, CONFIG.host, function () {
  console.log('');
  console.log('  MoneyWise is running');
  console.log('  Local:    http://localhost:' + CONFIG.port);
  if (CONFIG.host === '0.0.0.0') {
    lanAddresses().forEach(function (ip) {
      console.log('  Network:  http://' + ip + ':' + CONFIG.port + '   (phones on the same Wi-Fi)');
    });
  }
  console.log('  AI:       ' + (providerSummary() === 'not configured' ? 'not configured — offline coach only' : providerSummary() + ' (server-side .env keys)'));
  console.log('  Limits:   ' + CONFIG.maxConcurrency + ' concurrent, ' + CONFIG.maxQueue + ' queued, ' + (CONFIG.rateLimit || 'no') + ' req/min per IP');
  console.log('');
  if (providerSummary() === 'not configured') {
    console.log('  Add GROQ_API_KEY and/or GEMINI_API_KEY to .env.');
    console.log('  Keys are picked up automatically — no restart needed.');
    console.log('  The app still works with the on-device offline coach.\n');
  }
});

// Live .env reload: paste keys into .env and they become active within ~2s.
try {
  fs.watchFile(ENV_FILE, { interval: 1500 }, function (curr, prev) {
    if (curr.mtimeMs !== prev.mtimeMs) reloadEnv();
  });
  console.log('  Watching .env for key changes (no restart needed).\n');
} catch (err) {
  log('Could not watch .env: ' + String(err && err.message || err));
}

process.on('SIGHUP', function () {
  reloadEnv();
  log('Reloaded .env on SIGHUP.');
});

process.on('SIGINT', function () {
  log('Shutting down.');
  server.close(function () { process.exit(0); });
  setTimeout(function () { process.exit(0); }, 3000).unref();
});
process.on('SIGTERM', function () {
  server.close(function () { process.exit(0); });
  setTimeout(function () { process.exit(0); }, 3000).unref();
});
