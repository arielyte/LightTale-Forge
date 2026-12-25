import express, { type ErrorRequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { join } from 'node:path';
import { authRoutes } from './auth.ts';
import type { AppConfig } from './config.ts';
import { ManuscriptError } from './manuscript.ts';
import { projects } from './projects.ts';

export function createApp(config: AppConfig, clientDir?: string, databaseReady = async () => false) {
  const app = express();
  const api = express.Router();
  const auth = authRoutes(config);
  app.disable('x-powered-by');
  if (config.trustedProxy) {
    app.set('trust proxy', config.trustedProxy);
    const trustAddress = app.get('trust proxy fn') as (ip: string) => boolean;
    app.set('trust proxy', (ip: string, hop: number) => hop === 0 && trustAddress(ip));
  }
  app.get('/health', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ status: 'ok' });
  });
  app.get('/ready', async (_req, res) => {
    const ready = await databaseReady();
    res.set('Cache-Control', 'no-store').status(ready ? 200 : 503)
      .json({ status: ready ? 'ready' : 'unavailable' });
  });
  app.use('/api', api);

  api.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    // Browser mutations send Origin even through the Vite proxy. Reject missing origins too.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.get('Origin') !== config.origin) {
      res.status(403).json({ error: 'Request origin is not allowed.' });
      return;
    }
    next();
  });
  api.post(['/auth/login', '/auth/register'], rateLimit({
    windowMs: 60_000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Ignore forwarded addresses unless Express explicitly trusts the immediate proxy.
    validate: { xForwardedForHeader: false },
    message: { error: 'Too many sign-in or registration attempts. Try again in a minute.' },
  }));
  api.patch('/projects/:id/scenes/:sceneId', express.json({ limit: '256kb' }));
  api.patch('/projects/:id/notes/:noteId', express.json({ limit: '256kb' }));
  api.patch(['/projects/:id/chapter-order', '/projects/:id/chapters/:chapterId/scene-order'], express.json({ limit: '256kb' }));
  api.use(express.json({ limit: '16kb' }));
  api.use('/auth', auth.router);
  api.use('/projects', auth.requireUser, projects);
  api.use((_req, res) => { res.status(404).json({ error: 'Endpoint not found.' }); });

  if (clientDir) {
    app.use('/assets', express.static(join(clientDir, 'assets'), { immutable: true, maxAge: '1y' }),
      (_req, res) => { res.sendStatus(404); });
    app.use(express.static(clientDir));
    app.get('/{*path}', (_req, res) => res.sendFile(join(clientDir, 'index.html')));
  }

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ManuscriptError) {
      res.status(error.status).json({ error: error.message, revision: error.revision, code: error.code });
    } else if (error.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request.' });
    } else if (error.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request is too large.' });
    } else {
      console.error('Unhandled application request error');
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  };
  app.use(handleError);
  return app;
}
