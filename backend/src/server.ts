import 'dotenv/config';
import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { initDatabase } from './db/index.js';
import { createApp } from './app.js';
import { verifyAuthToken } from './middleware/auth.js';
import { registerNotificationBroadcaster } from './services/notificationService.js';
import { registerChatBroadcaster } from './routes/recoveryRoutes.js';
import { seedDemoDataIfEmpty } from './db/seed.js';

async function bootstrap() {
  await initDatabase();

  if (process.env.ENABLE_DEMO_SEED === 'true') {
    await seedDemoDataIfEmpty();
  }

  const app = createApp();
  const server = http.createServer(app);

  // WebSocket server for real-time notifications & anonymous recovery chat
  const wss = new WebSocketServer({ server, path: '/ws' });
  const userSockets = new Map<string, Set<WebSocket>>();
  const recoverySockets = new Map<string, Set<WebSocket>>();

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const token = url.searchParams.get('token');
    const recoveryId = url.searchParams.get('recoveryId');
    const auth = token ? verifyAuthToken(token) : null;

    if (!auth?.sub) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    if (!userSockets.has(auth.sub)) userSockets.set(auth.sub, new Set());
    userSockets.get(auth.sub)!.add(ws);

    if (recoveryId) {
      if (!recoverySockets.has(recoveryId)) recoverySockets.set(recoveryId, new Set());
      recoverySockets.get(recoveryId)!.add(ws);
    }

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString());
        if (parsed.type === 'subscribe_recovery' && parsed.recoveryId) {
          if (!recoverySockets.has(parsed.recoveryId)) recoverySockets.set(parsed.recoveryId, new Set());
          recoverySockets.get(parsed.recoveryId)!.add(ws);
        }
      } catch {
        // Ignore malformed messages
      }
    });

    ws.on('close', () => {
      userSockets.get(auth.sub)?.delete(ws);
      for (const set of recoverySockets.values()) {
        set.delete(ws);
      }
    });
  });

  registerNotificationBroadcaster((userId, payload) => {
    const sockets = userSockets.get(userId);
    if (!sockets) return;
    const msg = JSON.stringify(payload);
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) sock.send(msg);
    }
  });

  registerChatBroadcaster((recoveryId, payload) => {
    const sockets = recoverySockets.get(recoveryId);
    if (!sockets) return;
    const msg = JSON.stringify(payload);
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) sock.send(msg);
    }
  });

  const port = Number(process.env.PORT || 4000);
  server.listen(port, () => {
    console.log(`FindIt AI API & WebSocket server listening on http://localhost:${port}`);
  });
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
