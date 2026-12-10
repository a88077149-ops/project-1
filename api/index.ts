import type { IncomingMessage, ServerResponse } from 'node:http';
import { initDatabase } from '../backend/src/db/index.js';
import { createApp } from '../backend/src/app.js';
import { seedDemoDataIfEmpty } from '../backend/src/db/seed.js';

let appPromise: Promise<ReturnType<typeof createApp>> | null = null;

async function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      await initDatabase();
      if (process.env.ENABLE_DEMO_SEED === 'true') {
        await seedDemoDataIfEmpty();
      }
      return createApp();
    })();
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const app = await getApp();
  return app(req as any, res as any);
}
