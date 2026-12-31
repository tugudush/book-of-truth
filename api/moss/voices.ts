import type { ServerResponse } from 'node:http';
import {
  MOSS_API_BASE,
  UPSTREAM_TIMEOUT_MS,
  buildVoicesQuery,
  checkSharedKeyRateLimit,
  clientIp,
  errorBody,
  getServerKey,
  readBearerKey,
  sendJson,
  type VercelRequest,
} from './_shared.ts';

export default async function handler(req: VercelRequest, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, errorBody('method_not_allowed', 'Use GET.'));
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
  const query = buildVoicesQuery(req.url);
  if (!query) {
    sendJson(res, 400, errorBody('invalid_request', 'Unsupported query parameter.'));
    return;
  }
  try {
    const queryString = query.toString();
    const upstream = await fetch(
      `${MOSS_API_BASE}/v1/audio/voices/public${queryString ? `?${queryString}` : ''}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      }
    );
    const contentType = upstream.headers.get('content-type') ?? 'application/json; charset=utf-8';
    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.statusCode = upstream.status;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.end(buffer);
  } catch {
    sendJson(res, 502, errorBody('upstream_unreachable', 'MOSS API request failed.'));
  }
}
