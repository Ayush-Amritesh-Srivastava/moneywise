/* POST /api/extract-bill — reads a bill photo and returns form fields. */
import { AIError, json, readBody, scanBill } from '../lib/ai.mjs';

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: { 'Access-Control-Allow-Methods': 'POST, OPTIONS' }, body: '' };
  }
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Use POST for /api/extract-bill.' });
  }

  let payload;
  try {
    payload = readBody(event);
  } catch (err) {
    return json(err.status || 400, { error: err.message });
  }

  try {
    return json(200, await scanBill(payload));
  } catch (err) {
    const body = {
      error: err.message || 'The bill could not be read.',
      code: err.code || 'ai_unavailable'
    };
    if (err.providers) body.providers = err.providers;
    if (!(err instanceof AIError)) body.error = 'The bill could not be read.';
    return json(err.status || 500, body);
  }
}
