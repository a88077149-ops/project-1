import { Router } from 'express';
import { getDb } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';

export const notificationsRouter = Router();

notificationsRouter.get('/', requireAuth, async (req, res) => {
  const db = getDb();
  const rows = await db.query<Record<string, any>>(
    `SELECT * FROM notifications WHERE user_id = $1 AND channel = 'in_app' ORDER BY created_at DESC LIMIT 50`,
    [req.user!.id]
  );
  res.json({
    notifications: rows.map((n) => ({
      id: n.id,
      title: n.title,
      message: n.message,
      type: n.type,
      relatedMatchId: n.related_match_id,
      isRead: Boolean(n.is_read),
      createdAt: n.created_at,
    })),
  });
});

notificationsRouter.patch('/:id/read', requireAuth, async (req, res) => {
  const db = getDb();
  await db.execute(`UPDATE notifications SET is_read = 1 WHERE id = $1 AND user_id = $2`, [
    req.params.id,
    req.user!.id,
  ]);
  res.json({ ok: true });
});

notificationsRouter.post('/read-all', requireAuth, async (req, res) => {
  const db = getDb();
  await db.execute(`UPDATE notifications SET is_read = 1 WHERE user_id = $1`, [req.user!.id]);
  res.json({ ok: true });
});
