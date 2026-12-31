import { defineConfig } from 'astro/config';
import configHandler from './api/moss/config.ts';
import speechHandler from './api/moss/speech.ts';
import voicesHandler from './api/moss/voices.ts';

const MOSS_ROUTES = {
  '/api/moss/config': configHandler,
  '/api/moss/speech': speechHandler,
  '/api/moss/voices': voicesHandler,
};

// Dev and preview run the same handlers Vercel deploys, so `/api/moss/*`
// validates, rate-limits and forwards exactly like production.
function mossApiMiddleware(req, res, next) {
  const path = (req.url ?? '').split('?')[0]?.replace(/\/+$/, '') ?? '';
  const handler = MOSS_ROUTES[path];
  if (!handler) {
    next();
    return;
  }
  void (async () => {
    await handler(req, res);
  })().catch(() => {
    if (res.headersSent) {
      res.end();
      return;
    }
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        error: {
          code: 'proxy_error',
          message: 'MOSS proxy failed.',
          type: 'proxy_error',
          param: null,
        },
      })
    );
  });
}

function mossApi() {
  return {
    name: 'moss-api',
    configureServer(server) {
      server.middlewares.use(mossApiMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(mossApiMiddleware);
    },
  };
}

export default defineConfig({
  output: 'static',
  vite: {
    plugins: [mossApi()],
  },
});
