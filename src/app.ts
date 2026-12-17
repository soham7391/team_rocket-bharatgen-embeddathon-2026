import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { Express } from 'express';
import { AppConfig, createApiRouter } from './api/routes.js';

const publicDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'public'
);

export function createApp(config: AppConfig): Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', createApiRouter(config));
  app.use(express.static(publicDir));
  return app;
}
