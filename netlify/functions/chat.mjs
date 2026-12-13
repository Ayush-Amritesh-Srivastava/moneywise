/* POST /api/chat — shared AI coach (Groq first, Gemini fallback). */
import { AIError, answer, json, readBody } from '../lib/ai.mjs';

function normalize(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new AIError('Send a JSON object.', 400, 'bad_request');
  }
  const system = String(payload.system || '').slice(0, 10000);
  const messages = Array.isArray(payload.messages)
    ? payload.messages.slice(-12).map(function (message) {
        return {
          role: message && message.role === 'assistant' ? 'assistant' : 'user',
          content: String((message && message.content) || '').slice(0, 4000)
        };
      }).filter(function (message) { return message.content.trim(); })
    : [];
  if (!messages.length) throw new AIError('Send at least one message.', 400, 'bad_request');
  const maxTokens = Math.min(1600, Math.max(32, Math.trunc(Number(payload.maxTokens) || 850)));
  return { system: system, messages: messages, live: !!payload.live, maxTokens: maxTokens };
}

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: { 'Access-Control-Allow-Methods': 'POST, OPTIONS' }, body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Use POST for /api/chat.' });
  }

  let request;
  try {
    request = normalize(readBody(event));
  } catch (err) {
    return json(err.status || 400, { error: err.message });
  }

  try {
    const result = await answer(request.system, request.messages, request.live, request.maxTokens);
    return json(200, result);
  } catch (err) {
    const payload = {
      error: err.message || 'The AI coach could not answer.',
      code: err.code || 'ai_unavailable'
    };
    if (err.providers) payload.providers = err.providers;
    if (err.retryAfter) payload.retryAfter = err.retryAfter;
    if (!(err instanceof AIError)) payload.error = 'The AI coach could not answer.';
    return json(err.status || 500, payload);
  }
}
