import 'dotenv/config';
import express, { type ErrorRequestHandler } from 'express';
import { closeDb, connectDb } from './db.js';
import authRoutes from './routes/auth.js';
import profileRoutes from './routes/profile.js';

async function main(): Promise<void> {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is missing. Add it to .env and restart the server.');
  }

  await connectDb();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api/auth', authRoutes);
  app.use('/api/profile', profileRoutes);
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'unknown', message: 'Endpoint not found.' } });
  });

  const onError: ErrorRequestHandler = (error, _req, res, _next) => {
    console.error('[TazBlur] Request failed:', error);
    if (res.headersSent) return;
    res.status(500).json({ error: { code: 'unknown', message: 'Something went wrong. Please try again.' } });
  };
  app.use(onError);

  const port = Number(process.env.PORT || 3001);
  const server = app.listen(port, () => {
    console.info(`[TazBlur] API listening on http://localhost:${port}/api`);
  });

  const shutdown = (): void => {
    server.close(() => {
      void closeDb().finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error) => {
  console.error('[TazBlur] Could not start the API:', error);
  process.exit(1);
});
