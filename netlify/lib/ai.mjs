/* =========================================================
   MoneyWise AI provider helpers (Netlify Functions)
   Groq first, Gemini fallback. Gemini Vision reads bill photos.
   Keys come from Netlify environment variables:
     GROQ_API_KEY, GEMINI_API_KEY
   No npm dependencies; Node 18+ (global fetch).
   ========================================================= */
'use strict';

const GROQ_MODELS = listEnv('GROQ_MODELS', ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']);
const GEMINI_MODELS = listEnv('GEMINI_MODELS', ['gemini-3.5-flash-lite', 'gemini-3.6-flash']);
const GROQ_VISION_MODELS = listEnv('GROQ_VISION_MODELS', ['meta-llama/llama-4-scout-17b-16e-instruct']);
const TIMEOUT_MS = clampInt(process.env.AI_TIMEOUT_MS, 8000, 2000, 26000);
// Netlify synchronous functions stop at 10s on the free plan. Keep a small
// margin so a slow provider still leaves room for a clean JSON error.
const DEADLINE_MS = clampInt(process.env.AI_DEADLINE_MS, 9000, 3000, 26000);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function listEnv(name, fallback) {
  const raw = String(process.env[name] || '').trim();
  const list = (raw ? raw.split(',') : fallback)
    .map(function (value) { return value.trim(); })
    .filter(Boolean);
  return list.length ? list : fallback;
}

function clampInt(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

export class AIError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'AIError';
    this.status = status || 503;
    this.code = code || 'ai_unavailable';
  }
}

export function providers() {
  return {
    groq: !!String(process.env.GROQ_API_KEY || '').trim(),
    gemini: !!String(process.env.GEMINI_API_KEY || '').trim()
  };
}

export function json(statusCode, data) {
  return {
    statusCode: statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    },
    body: JSON.stringify(data)
  };
}

export function readBody(event) {
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body || '', 'base64').toString('utf8')
    : (event.body || '');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new AIError('Invalid JSON.', 400, 'bad_request');
  }
}

/* ---------------------------------------------------------
   Upstream calls
   --------------------------------------------------------- */
async function postJSON(url, body, headers, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, Math.max(1000, timeoutMs));
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const text = await response.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (err) { data = {}; }
    const detail = data && data.error && (data.error.message || data.error.status);
    return { ok: response.ok, status: response.status, data: data, detail: detail };
  } catch (err) {
    if (err && err.name === 'AbortError') return { ok: false, status: 0, data: {}, detail: 'Timed out' };
    return { ok: false, status: 0, data: {}, detail: 'Network error' };
  } finally {
    clearTimeout(timer);
  }
}

async function groqChat(groqKey, system, messages, maxTokens, deadline) {
  let last = 'Groq is unavailable.';
  for (const model of GROQ_MODELS) {
    const left = deadline - Date.now();
    if (left < 1200) break;
    const body = {
      model: model,
      messages: [{ role: 'system', content: system }].concat(messages),
      temperature: 0.55,
      top_p: 0.9,
      max_tokens: maxTokens,
      stream: false
    };
    // gpt-oss spends part of the budget on hidden reasoning; keep it short.
    if (model.indexOf('gpt-oss') !== -1) body.reasoning_effort = 'low';

    const res = await postJSON('https://api.groq.com/openai/v1/chat/completions', body, {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + groqKey
    }, Math.min(TIMEOUT_MS, left));

    if (res.ok) {
      const text = res.data && res.data.choices && res.data.choices[0] &&
        res.data.choices[0].message && res.data.choices[0].message.content;
      if (text && String(text).trim()) {
        return { answer: String(text).trim(), provider: 'Groq', model: model, sources: [] };
      }
      last = 'Groq returned an empty answer.';
      continue;
    }
    last = res.detail || ('Groq replied with HTTP ' + res.status + '.');
    if (res.status === 401 || res.status === 403) break;
  }
  throw new AIError(last, 502, 'upstream_error');
}

async function geminiChat(geminiKey, system, messages, live, maxTokens, deadline) {
  let last = 'Gemini is unavailable.';
  for (const model of GEMINI_MODELS) {
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map(function (message) {
        return {
          role: message.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: message.content }]
        };
      }),
      generationConfig: {
        temperature: 0.55,
        topP: 0.9,
        maxOutputTokens: maxTokens,
        thinkingConfig: { thinkingBudget: 0 }
      }
    };
    if (live) body.tools = [{ google_search: {} }];

    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(model) + ':generateContent';
    const headers = { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey };

    for (let attempt = 0; attempt < 3; attempt++) {
      const left = deadline - Date.now();
      if (left < 1200) break;
      let res = await postJSON(url, body, headers, Math.min(TIMEOUT_MS, left));

      // Older models reject the thinking hint, then the search tool.
      if (!res.ok && res.status === 400 && body.generationConfig.thinkingConfig) {
        delete body.generationConfig.thinkingConfig;
        res = await postJSON(url, body, headers, Math.min(TIMEOUT_MS, deadline - Date.now()));
      }
      if (!res.ok && res.status === 400 && live && body.tools) {
        delete body.tools;
        res = await postJSON(url, body, headers, Math.min(TIMEOUT_MS, deadline - Date.now()));
      }

      if (res.ok) {
        const candidate = res.data && res.data.candidates && res.data.candidates[0];
        const text = candidate && candidate.content && Array.isArray(candidate.content.parts)
          ? candidate.content.parts.map(function (part) { return part.text || ''; }).join('').trim()
          : '';
        if (!text) {
          last = 'Gemini returned an empty answer.';
          break;
        }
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
            } catch (err) { /* ignore a malformed source */ }
          });
        }
        return {
          answer: text,
          provider: live ? 'Gemini Search' : 'Gemini',
          model: model,
          sources: sources.slice(0, 4)
        };
      }

      last = res.detail || ('Gemini replied with HTTP ' + res.status + '.');
      if (res.status === 401 || res.status === 403) break;
      if (res.status >= 500 && attempt === 0) continue;
      break;
    }
  }
  throw new AIError(last, 502, 'upstream_error');
}

/* ---------------------------------------------------------
   Chat
   --------------------------------------------------------- */
export async function answer(system, messages, live, maxTokens) {
  const keys = providers();
  const groqKey = String(process.env.GROQ_API_KEY || '').trim();
  const geminiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const deadline = Date.now() + DEADLINE_MS;
  const errors = [];
  const order = live ? ['gemini', 'groq'] : ['groq', 'gemini'];

  for (const provider of order) {
    const hasKey = provider === 'groq' ? keys.groq : keys.gemini;
    if (!hasKey) continue;
    try {
      if (provider === 'groq') {
        return await groqChat(groqKey, system, messages, maxTokens, deadline);
      }
      return await geminiChat(geminiKey, system, messages, live, maxTokens, deadline);
    } catch (err) {
      errors.push(provider + ': ' + String(err && err.message || err).slice(0, 160));
    }
  }

  if (!keys.groq && !keys.gemini) {
    throw new AIError(
      'AI is not configured on this site. Add GROQ_API_KEY or GEMINI_API_KEY in Netlify → Site configuration → Environment variables.',
      503,
      'not_configured'
    );
  }

  const error = new AIError('The AI coach is temporarily busy. Please try again in a moment.', 503, 'unavailable');
  error.providers = errors;
  throw error;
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

function visionMime(value) {
  const mime = String(value || '').toLowerCase().split(';')[0].trim();
  if (mime === 'image/jpg') return 'image/jpeg';
  if (['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'].indexOf(mime) !== -1) return mime;
  return 'image/jpeg';
}

async function geminiVision(geminiKey, system, prompt, image, deadline) {
  let last = 'Gemini Vision is unavailable.';
  for (const model of GEMINI_MODELS) {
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
        maxOutputTokens: 500,
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingBudget: 0 }
      }
    };

    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(model) + ':generateContent';
    const headers = { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey };

    let res = await postJSON(url, body, headers, Math.min(TIMEOUT_MS, deadline - Date.now()));
    if (!res.ok && res.status === 400 && body.generationConfig.thinkingConfig) {
      delete body.generationConfig.thinkingConfig;
      res = await postJSON(url, body, headers, Math.min(TIMEOUT_MS, deadline - Date.now()));
    }
    if (!res.ok && res.status === 400 && body.generationConfig.responseMimeType) {
      delete body.generationConfig.responseMimeType;
      res = await postJSON(url, body, headers, Math.min(TIMEOUT_MS, deadline - Date.now()));
    }

    if (res.ok) {
      const candidate = res.data && res.data.candidates && res.data.candidates[0];
      const text = candidate && candidate.content && Array.isArray(candidate.content.parts)
        ? candidate.content.parts.map(function (part) { return part.text || ''; }).join('').trim()
        : '';
      if (text) return { text: text, provider: 'Gemini Vision', model: model };
      last = 'Gemini Vision returned an empty answer.';
      continue;
    }
    last = res.detail || ('Gemini Vision replied with HTTP ' + res.status + '.');
    if (res.status === 401 || res.status === 403) break;
  }
  throw new AIError(last, 502, 'upstream_error');
}

async function groqVision(groqKey, system, prompt, image, deadline) {
  let last = 'Groq Vision is unavailable.';
  for (const model of GROQ_VISION_MODELS) {
    const left = deadline - Date.now();
    if (left < 1200) break;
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
      max_tokens: 500,
      stream: false
    };
    const res = await postJSON('https://api.groq.com/openai/v1/chat/completions', body, {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + groqKey
    }, Math.min(TIMEOUT_MS, left));

    if (res.ok) {
      const text = res.data && res.data.choices && res.data.choices[0] &&
        res.data.choices[0].message && res.data.choices[0].message.content;
      if (text && String(text).trim()) {
        return { text: String(text).trim(), provider: 'Groq Vision', model: model };
      }
      last = 'Groq Vision returned an empty answer.';
      continue;
    }
    last = res.detail || ('Groq Vision replied with HTTP ' + res.status + '.');
    if (res.status === 401 || res.status === 403) break;
  }
  throw new AIError(last, 502, 'upstream_error');
}

export async function scanBill(payload) {
  const raw = String(payload.image || '').trim();
  const imageData = raw.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!imageData) throw new AIError('Send an image as base64.', 400, 'bad_request');
  if (!/^[A-Za-z0-9+/=]+$/.test(imageData)) {
    throw new AIError('That image data is not valid base64.', 400, 'bad_request');
  }
  if (imageData.length > MAX_IMAGE_BYTES) {
    throw new AIError('That photo is too large. Use a smaller image.', 413, 'too_large');
  }

  const keys = providers();
  if (!keys.groq && !keys.gemini) {
    throw new AIError(
      'Photo reading needs an AI key on the site. Add GEMINI_API_KEY or GROQ_API_KEY in Netlify → Site configuration → Environment variables.',
      503,
      'not_configured'
    );
  }

  const image = { data: imageData, mimeType: visionMime(payload.mimeType) };
  const categories = visionCategories(payload.categories);
  const system = 'You are a careful OCR assistant for a personal finance app. ' +
    'You read bill photos and return structured JSON only. You never guess a value that is not visible.';
  const prompt = visionPrompt(categories);
  const deadline = Date.now() + DEADLINE_MS;
  const order = keys.gemini ? ['gemini', 'groq'] : ['groq', 'gemini'];
  const errors = [];

  for (const provider of order) {
    try {
      const out = provider === 'gemini'
        ? await geminiVision(String(process.env.GEMINI_API_KEY || '').trim(), system, prompt, image, deadline)
        : await groqVision(String(process.env.GROQ_API_KEY || '').trim(), system, prompt, image, deadline);
      const parsed = parseAiJSON(out.text);
      if (!parsed) {
        errors.push(provider + ': unreadable-json');
        continue;
      }
      return Object.assign({}, normalizeScanResult(parsed, categories), {
        provider: out.provider,
        model: out.model
      });
    } catch (err) {
      errors.push(provider + ': ' + String(err && err.message || err).slice(0, 160));
    }
  }

  const error = new AIError('The AI could not read this photo right now. Please try again in a moment.', 503, 'unavailable');
  error.providers = errors;
  throw error;
}
