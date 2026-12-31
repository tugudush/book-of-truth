import type { ServerResponse } from 'node:http';
import {
  MOSS_API_BASE,
  UPSTREAM_TIMEOUT_MS,
  checkSharedKeyRateLimit,
  clientIp,
  errorBody,
  getServerKey,
  readBearerKey,
  readJsonBody,
  sendJson,
  validateSpeechBody,
  type VercelRequest,
} from './_shared.ts';

export default async function handler(req: VercelRequest, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, errorBody('method_not_allowed', 'Use POST.'));
    return;
  }
  const clientKey = readBearerKey(req);
  const apiKey = clientKey ?? getServerKey();
  if (!apiKey) {
    sendJson(
      res,
      401,
      errorBody('moss_key_missing', 'Add a MOSS API key in Voice and speed settings.')
    );
    return;
  }
  if (!clientKey && !checkSharedKeyRateLimit(clientIp(req))) {
    sendJson(res, 429, errorBody('rate_limit_exceeded', 'Too many requests. Try again shortly.'));
    return;
  }
  let raw: unknown;
  try {
    raw = await readJsonBody(req);
  } catch {
    sendJson(res, 400, errorBody('invalid_request', 'Invalid JSON body.'));
    return;
  }
  const validation = validateSpeechBody(raw);
  if (!validation.ok) {
    sendJson(res, 400, errorBody('invalid_request', validation.error));
    return;
  }
  try {
    const upstream = await fetch(`${MOSS_API_BASE}/v1/audio/speech`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(validation.body),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    const contentType = upstream.headers.get('content-type') ?? 'application/octet-stream';
    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.statusCode = upstream.status;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.end(buffer);
  } catch {
    sendJson(res, 502, errorBody('upstream_unreachable', 'MOSS API request failed.'));
  }
}
