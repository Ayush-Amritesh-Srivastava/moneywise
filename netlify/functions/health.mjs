/* GET /api/health — tells the app whether this site has shared AI keys. */
import { json, providers } from '../lib/ai.mjs';

export async function handler(event) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: { 'Access-Control-Allow-Methods': 'GET, OPTIONS' }, body: '' };
  }
  if (event.httpMethod !== 'GET' && event.httpMethod !== 'HEAD') {
    return json(405, { error: 'Use GET for /api/health.' });
  }

  const keys = providers();
  return json(200, {
    ok: true,
    configured: keys.groq || keys.gemini,
    providers: keys,
    host: 'netlify',
    version: 1
  });
}
