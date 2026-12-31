import type { ServerResponse } from 'node:http';
import { errorBody, hasServerKey, sendJson, type VercelRequest } from './_shared.ts';

export default function handler(req: VercelRequest, res: ServerResponse): void {
  if (req.method !== 'GET') {
    sendJson(res, 405, errorBody('method_not_allowed', 'Use GET.'));
    return;
  }
  sendJson(res, 200, { serverKey: hasServerKey() });
}
