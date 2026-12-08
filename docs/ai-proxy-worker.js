/**
 * MoneyWise AI proxy — optional Cloudflare Worker.
 *
 * Why: the static app can call Groq/Gemini directly with keys saved in each
 * visitor's browser. That is fine for a personal copy, but on a public site
 * every visitor would need their own key. This Worker keeps one set of keys
 * on the server so any number of devices (and visitors) share the coach.
 *
 * Groq answers first; Gemini takes over when Groq fails. Gemini Search
 * grounding is used for live market questions when available.
 *
 * Deploy:
 *   1. npm i -g wrangler
 *   2. wrangler secret put GROQ_API_KEY
 *   3. wrangler secret put GEMINI_API_KEY
 *   4. Optional: wrangler secret put ALLOWED_ORIGIN   (e.g. https://you.github.io)
 *   5. wrangler deploy
 *
 * Then paste the Worker URL into MoneyWise → Settings → AI coach → Shared proxy.
 */

const GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash'];
const TIMEOUT_MS = 18000;
const MAX_BODY_BYTES = 96 * 1024;

function cors(env, request) {
  const allowed = String(env.ALLOWED_ORIGIN || '*').trim();
  const origin = request.headers.get('Origin') || '';
  let allow = allowed;
  if (allowed !== '*') allow = origin === allowed ? origin : 'null';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
    'Cache-Control': 'no-store'
  };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers)
  });
}

async function post(url, body, headers) {
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const raw = await res.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch (err) { data = {}; }
    return { ok: res.ok, status: res.status, data: data };
  } finally {
    clearTimeout(timer);
  }
}

async function groq(env, system, messages, maxTokens) {
  if (!env.GROQ_API_KEY) return null;
  let last = null;
  for (const model of GROQ_MODELS) {
    const res = await post('https://api.groq.com/openai/v1/chat/completions', Object.assign({
      model: model,
      messages: [{ role: 'system', content: system }].concat(messages),
      temperature: 0.55,
      top_p: 0.9,
      max_tokens: maxTokens,
      stream: false
    }, model.indexOf('gpt-oss') !== -1 ? { reasoning_effort: 'low' } : {}), {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + env.GROQ_API_KEY
    });
    if (res.ok) {
      const text = res.data && res.data.choices && res.data.choices[0] &&
        res.data.choices[0].message && res.data.choices[0].message.content;
      if (text && String(text).trim()) {
        return { answer: String(text).trim(), provider: 'Groq', model: model, sources: [] };
      }
      last = { status: 502, message: 'Groq returned an empty answer.' };
    } else {
      last = { status: res.status, message: (res.data.error && res.data.error.message) || 'Groq failed.' };
      // A bad key or blocked network will not improve with a smaller model.
      if (res.status === 401 || res.status === 403) break;
    }
  }
  throw last || { status: 502, message: 'Groq is unavailable.' };
}

async function gemini(env, system, messages, live, maxTokens) {
  if (!env.GEMINI_API_KEY) return null;
  let last = null;
  for (const model of GEMINI_MODELS) {
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map(function (m) {
        return { role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] };
      }),
      generationConfig: { temperature: 0.55, topP: 0.9, maxOutputTokens: maxTokens, thinkingConfig: { thinkingBudget: 0 } }
    };
    if (live) body.tools = [{ google_search: {} }];

    let res = await post(
      'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
      body,
      { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }
    );

    if (!res.ok && res.status === 400) {
      delete body.generationConfig.thinkingConfig;
      res = await post(
        'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
        body,
        { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }
      );
    }
    if (!res.ok && live && res.status === 400) {
      delete body.tools;
      res = await post(
        'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
        body,
        { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }
      );
    }

    if (res.ok) {
      const candidate = res.data && res.data.candidates && res.data.candidates[0];
      const text = candidate && candidate.content && Array.isArray(candidate.content.parts)
        ? candidate.content.parts.map(function (p) { return p.text || ''; }).join('').trim()
        : '';
      if (!text) {
        last = { status: 502, message: 'Gemini returned an empty answer.' };
        continue;
      }
      const sources = [];
      const chunks = candidate.groundingMetadata && candidate.groundingMetadata.groundingChunks;
      if (Array.isArray(chunks)) {
        chunks.forEach(function (chunk) {
          const web = chunk && chunk.web;
          if (!web || !web.uri) return;
          try {
            const url = new URL(web.uri);
            if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
            if (sources.some(function (s) { return s.uri === url.href; })) return;
            sources.push({ title: String(web.title || url.hostname), uri: url.href });
          } catch (err) { /* ignore a bad URL */ }
        });
      }
      return {
        answer: text,
        provider: live ? 'Gemini Search' : 'Gemini',
        model: model,
        sources: sources.slice(0, 4)
      };
    }
    last = { status: res.status, message: (res.data.error && res.data.error.message) || 'Gemini failed.' };
    if (res.status === 401 || res.status === 403) break;
  }
  throw last || { status: 502, message: 'Gemini is unavailable.' };
}

export default {
  async fetch(request, env) {
    const headers = cors(env, request);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: headers });
    }
    if (request.method !== 'POST') {
      return json({ error: 'Use POST.' }, 405, headers);
    }
    if (String(env.ALLOWED_ORIGIN || '*') !== '*') {
      const origin = request.headers.get('Origin') || '';
      if (origin !== String(env.ALLOWED_ORIGIN)) {
        return json({ error: 'Origin not allowed.' }, 403, headers);
      }
    }
    if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY_BYTES) {
      return json({ error: 'Request too large.' }, 413, headers);
    }

    let payload;
    try {
      payload = await request.json();
    } catch (err) {
      return json({ error: 'Invalid JSON.' }, 400, headers);
    }

    const system = String(payload.system || '').slice(0, 8000);
    const messages = Array.isArray(payload.messages) ? payload.messages.slice(-12).map(function (m) {
      return {
        role: m && m.role === 'assistant' ? 'assistant' : 'user',
        content: String((m && m.content) || '').slice(0, 4000)
      };
    }).filter(function (m) { return m.content.trim(); }) : [];

    if (!messages.length) {
      return json({ error: 'No messages supplied.' }, 400, headers);
    }

    const maxTokens = Math.min(1600, Math.max(16, Number(payload.maxTokens) || 850));
    const live = !!payload.live;
    const errors = [];

    try {
      const fast = await groq(env, system, messages, maxTokens);
      if (fast) return json(fast, 200, headers);
      errors.push('groq: no key configured');
    } catch (err) {
      errors.push('groq: ' + err.message);
    }

    try {
      const fallback = await gemini(env, system, messages, live, maxTokens);
      if (fallback) return json(fallback, 200, headers);
      errors.push('gemini: no key configured');
    } catch (err) {
      errors.push('gemini: ' + err.message);
    }

    return json({ error: 'No AI provider is available.', detail: errors }, 503, headers);
  }
};
