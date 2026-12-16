import cors from 'cors';
import express, { Express } from 'express';
import { AppConfig, createApiRouter } from './api/routes.js';

export function createApp(config: AppConfig): Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', createApiRouter(config));
  return app;
}
