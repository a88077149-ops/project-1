import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import QRCode from 'qrcode';
import { getDb } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { decryptSensitive, encryptSensitive } from '../utils/crypto.js';
import { suggestSafePickupPoints } from '../ai/geoTimeService.js';
import { dispatchNotification } from '../services/notificationService.js';

export const recoveryRouter = Router();

type ChatBroadcaster = (recoveryId: string, payload: unknown) => void;
let chatBroadcaster: ChatBroadcaster | null = null;

export function registerChatBroadcaster(fn: ChatBroadcaster) {
  chatBroadcaster = fn;
}

recoveryRouter.get('/', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const isAdmin = req.user!.role === 'admin';
    const sql = isAdmin
      ? `SELECT r.*, m.confidence_score, l.title as lost_title, f.title as found_title
         FROM recovery_requests r
         JOIN ai_matches m ON m.id = r.match_id
         JOIN lost_items l ON l.id = m.lost_item_id
         JOIN found_items f ON f.id = m.found_item_id
         ORDER BY r.updated_at DESC`
      : `SELECT r.*, m.confidence_score, l.title as lost_title, f.title as found_title
         FROM recovery_requests r
         JOIN ai_matches m ON m.id = r.match_id
         JOIN lost_items l ON l.id = m.lost_item_id
         JOIN found_items f ON f.id = m.found_item_id
         WHERE r.claimant_id = $1 OR r.finder_id = $2
         ORDER BY r.updated_at DESC`;

    const rows = isAdmin
      ? await db.query<Record<string, any>>(sql)
      : await db.query<Record<string, any>>(sql, [req.user!.id, req.user!.id]);

    res.json({
      recoveries: rows.map((r) => ({
        id: r.id,
        matchId: r.match_id,
        status: r.status,
        verificationConfidence: Number(r.verification_confidence || 0),
        confidenceScore: Number(r.confidence_score || 0),
        lostTitle: r.lost_title,
        foundTitle: r.found_title,
        pickupPointName: r.pickup_point_name,
        scheduledAt: r.scheduled_at,
        qrToken: r.qr_token,
        ownerConfirmed: Boolean(r.owner_confirmed),
        finderConfirmed: Boolean(r.finder_confirmed),
        adminApproved: Boolean(r.admin_approved),
        updatedAt: r.updated_at,
      })),
    });
  } catch (err) {
    console.error('List recoveries error:', err);
    res.status(500).json({ error: 'Failed to load recovery workflows' });
  }
});

recoveryRouter.get('/qr/:token', requireAuth, async (req, res) => {
  const db = getDb();
  const row = await db.queryOne<Record<string, any>>(
    `SELECT r.*, l.title as lost_title, f.title as found_title
     FROM recovery_requests r
     JOIN ai_matches m ON m.id = r.match_id
     JOIN lost_items l ON l.id = m.lost_item_id
     JOIN found_items f ON f.id = m.found_item_id
     WHERE r.qr_token = $1`,
    [req.params.token]
  );
  if (!row) {
    res.status(404).json({ error: 'Invalid or unknown recovery QR token' });
    return;
  }
  res.json({
    recoveryId: row.id,
    status: row.status,
    lostTitle: row.lost_title,
    foundTitle: row.found_title,
    pickupPointName: row.pickup_point_name,
    ownerConfirmed: Boolean(row.owner_confirmed),
    finderConfirmed: Boolean(row.finder_confirmed),
  });
});

recoveryRouter.get('/:id', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const r = await db.queryOne<Record<string, any>>(
      `SELECT r.*, m.lost_item_id, m.found_item_id, m.confidence_score,
              l.title as lost_title, l.latitude as lost_lat, l.longitude as lost_lng, l.location_name as lost_location,
              f.title as found_title, f.latitude as found_lat, f.longitude as found_lng, f.location_name as found_location
       FROM recovery_requests r
       JOIN ai_matches m ON m.id = r.match_id
       JOIN lost_items l ON l.id = m.lost_item_id
       JOIN found_items f ON f.id = m.found_item_id
       WHERE r.id = $1`,
      [req.params.id]
    );
    if (!r) {
      res.status(404).json({ error: 'Recovery case not found' });
      return;
    }
    const allowed =
      req.user!.role === 'admin' ||
      req.user!.id === r.claimant_id ||
      req.user!.id === r.finder_id;
    if (!allowed) {
      res.status(403).json({ error: 'Not authorized for this recovery case' });
      return;
    }

    const history = await db.query<Record<string, any>>(
      `SELECT id, status, actor_role, notes, created_at FROM recovery_history WHERE recovery_id = $1 ORDER BY created_at ASC`,
      [r.id]
    );
    const msgs = await db.query<Record<string, any>>(
      `SELECT id, sender_id, sender_alias, body_enc, created_at FROM messages WHERE recovery_id = $1 ORDER BY created_at ASC`,
      [r.id]
    );

    const safePickupSuggestions = suggestSafePickupPoints(
      Number(r.lost_lat),
      Number(r.lost_lng),
      Number(r.found_lat),
      Number(r.found_lng)
    );

    const qrDataUrl = r.qr_token
      ? await QRCode.toDataURL(
          JSON.stringify({ recoveryId: r.id, qrToken: r.qr_token, platform: 'FindIt AI' })
        )
      : null;

    res.json({
      recovery: {
        id: r.id,
        matchId: r.match_id,
        status: r.status,
        verificationConfidence: Number(r.verification_confidence || 0),
        confidenceScore: Number(r.confidence_score || 0),
        lostTitle: r.lost_title,
        foundTitle: r.found_title,
        lostLocation: r.lost_location,
        foundLocation: r.found_location,
        pickupPointName: r.pickup_point_name,
        pickupPointLat: r.pickup_point_lat,
        pickupPointLng: r.pickup_point_lng,
        scheduledAt: r.scheduled_at,
        qrToken: r.qr_token,
        qrDataUrl,
        ownerConfirmed: Boolean(r.owner_confirmed),
        finderConfirmed: Boolean(r.finder_confirmed),
        adminApproved: Boolean(r.admin_approved),
        myRole:
          req.user!.role === 'admin'
            ? 'admin'
            : req.user!.id === r.claimant_id
            ? 'owner'
            : 'finder',
      },
      safePickupSuggestions,
      history: history.map((h) => ({
        id: h.id,
        status: h.status,
        actorRole: h.actor_role,
        notes: h.notes,
        createdAt: h.created_at,
      })),
      messages: msgs.map((m) => ({
        id: m.id,
        isMine: m.sender_id === req.user!.id,
        senderAlias: m.sender_alias,
        body: decryptSensitive(m.body_enc) || '[Encrypted Message]',
        createdAt: m.created_at,
      })),
    });
  } catch (err) {
    console.error('Get recovery detail error:', err);
    res.status(500).json({ error: 'Failed to load recovery details' });
  }
});

recoveryRouter.patch('/:id/pickup', requireAuth, async (req, res) => {
  const schema = z.object({
    pickupPointName: z.string().min(2).max(200),
    pickupPointLat: z.number().min(-90).max(90),
    pickupPointLng: z.number().min(-180).max(180),
    scheduledAt: z.string().min(4),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid pickup point and schedule time are required.' });
    return;
  }

  const db = getDb();
  const r = await db.queryOne<Record<string, any>>(`SELECT * FROM recovery_requests WHERE id = $1`, [
    req.params.id,
  ]);
  if (!r) {
    res.status(404).json({ error: 'Recovery request not found' });
    return;
  }
  if (req.user!.role !== 'admin' && req.user!.id !== r.claimant_id && req.user!.id !== r.finder_id) {
    res.status(403).json({ error: 'Unauthorized' });
    return;
  }
  if (r.status === 'Ownership Verification Pending') {
    res.status(400).json({ error: 'Ownership must be verified before arranging pickup.' });
    return;
  }

  const now = new Date().toISOString();
  await db.execute(
    `UPDATE recovery_requests SET pickup_point_name = $1, pickup_point_lat = $2, pickup_point_lng = $3, scheduled_at = $4, status = 'Recovery Coordination', updated_at = $5 WHERE id = $6`,
    [
      parsed.data.pickupPointName,
      parsed.data.pickupPointLat,
      parsed.data.pickupPointLng,
      parsed.data.scheduledAt,
      now,
      r.id,
    ]
  );

  await db.execute(
    `INSERT INTO recovery_history (id, recovery_id, status, actor_role, notes) VALUES ($1, $2, 'Recovery Coordination', $3, $4)`,
    [
      uuidv4(),
      r.id,
      req.user!.role,
      `Safe pickup arranged at ${parsed.data.pickupPointName} for ${parsed.data.scheduledAt}.`,
    ]
  );

  const otherUserId = req.user!.id === r.claimant_id ? r.finder_id : r.claimant_id;
  if (otherUserId) {
    await dispatchNotification({
      userId: otherUserId,
      title: 'Recovery Pickup Arranged',
      message: `A safe public meeting point was scheduled at ${parsed.data.pickupPointName}.`,
      type: 'meeting_arranged',
      relatedMatchId: r.match_id,
      sendEmail: true,
    });
  }

  res.json({ message: 'Pickup arranged', status: 'Recovery Coordination' });
});

recoveryRouter.post('/:id/messages', requireAuth, async (req, res) => {
  const schema = z.object({ body: z.string().min(1).max(2000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Message body is required' });
    return;
  }

  const db = getDb();
  const r = await db.queryOne<Record<string, any>>(`SELECT * FROM recovery_requests WHERE id = $1`, [
    req.params.id,
  ]);
  if (!r) {
    res.status(404).json({ error: 'Recovery request not found' });
    return;
  }
  if (req.user!.role !== 'admin' && req.user!.id !== r.claimant_id && req.user!.id !== r.finder_id) {
    res.status(403).json({ error: 'Unauthorized' });
    return;
  }

  const alias =
    req.user!.role === 'admin'
      ? 'Platform Administrator'
      : req.user!.id === r.claimant_id
      ? 'Lost Item Owner (Anonymous)'
      : 'Finder (Anonymous)';

  const msgId = uuidv4();
  const createdAt = new Date().toISOString();
  await db.execute(
    `INSERT INTO messages (id, recovery_id, sender_id, sender_alias, body_enc, created_at) VALUES ($1, $2, $3, $4, $5, $6)`,
    [msgId, r.id, req.user!.id, alias, encryptSensitive(parsed.data.body.trim()) || '', createdAt]
  );

  if (chatBroadcaster) {
    chatBroadcaster(r.id, {
      event: 'chat_message',
      recoveryId: r.id,
      message: {
        id: msgId,
        senderId: req.user!.id,
        senderAlias: alias,
        body: parsed.data.body.trim(),
        createdAt,
      },
    });
  }

  const otherUserId = req.user!.id === r.claimant_id ? r.finder_id : r.claimant_id;
  if (otherUserId) {
    await dispatchNotification({
      userId: otherUserId,
      title: 'New Secure Recovery Message',
      message: `${alias} sent a message regarding your recovery coordination.`,
      type: 'party_responded',
      relatedMatchId: r.match_id,
    });
  }

  res.status(201).json({
    message: {
      id: msgId,
      isMine: true,
      senderAlias: alias,
      body: parsed.data.body.trim(),
      createdAt,
    },
  });
});

recoveryRouter.post('/:id/confirm', requireAuth, async (req, res) => {
  const db = getDb();
  const r = await db.queryOne<Record<string, any>>(
    `SELECT r.*, m.lost_item_id, m.found_item_id FROM recovery_requests r JOIN ai_matches m ON m.id = r.match_id WHERE r.id = $1`,
    [req.params.id]
  );
  if (!r) {
    res.status(404).json({ error: 'Recovery request not found' });
    return;
  }

  const { qrToken } = req.body || {};
  const qrValid = Boolean(qrToken && r.qr_token && qrToken === r.qr_token);
  const now = new Date().toISOString();

  let ownerConfirmed = Boolean(r.owner_confirmed);
  let finderConfirmed = Boolean(r.finder_confirmed);

  if (req.user!.id === r.claimant_id) ownerConfirmed = true;
  if (req.user!.id === r.finder_id) finderConfirmed = true;
  if (qrValid) {
    ownerConfirmed = true;
    finderConfirmed = true;
  }

  let newStatus = r.status;
  if (ownerConfirmed && finderConfirmed) {
    newStatus = 'Case Closed';
  } else if (ownerConfirmed || finderConfirmed) {
    newStatus = 'Item Returned';
  }

  await db.execute(
    `UPDATE recovery_requests SET owner_confirmed = $1, finder_confirmed = $2, status = $3, updated_at = $4 WHERE id = $5`,
    [ownerConfirmed ? 1 : 0, finderConfirmed ? 1 : 0, newStatus, now, r.id]
  );

  await db.execute(
    `INSERT INTO recovery_history (id, recovery_id, status, actor_role, notes) VALUES ($1, $2, $3, $4, $5)`,
    [
      uuidv4(),
      r.id,
      newStatus,
      req.user!.role,
      qrValid
        ? 'Handover confirmed via QR verification token. Case completed.'
        : `Handover confirmed by ${req.user!.role}.`,
    ]
  );

  if (newStatus === 'Case Closed' || newStatus === 'Item Returned') {
    await db.execute(`UPDATE lost_items SET status = $1, updated_at = $2 WHERE id = $3`, [
      newStatus,
      now,
      r.lost_item_id,
    ]);
    await db.execute(`UPDATE found_items SET status = $1, updated_at = $2 WHERE id = $3`, [
      newStatus,
      now,
      r.found_item_id,
    ]);
    if (newStatus === 'Case Closed') {
      await db.execute(`UPDATE ai_matches SET status = 'closed', updated_at = $1 WHERE id = $2`, [
        now,
        r.match_id,
      ]);
    }

    for (const uid of [r.claimant_id, r.finder_id].filter(Boolean)) {
      await dispatchNotification({
        userId: uid,
        title: newStatus === 'Case Closed' ? 'Item Returned & Case Closed!' : 'Return Confirmation Recorded',
        message:
          newStatus === 'Case Closed'
            ? 'Both parties confirmed safe handover. Thank you for using FindIt AI!'
            : 'One party confirmed handover. Awaiting final confirmation to close the case.',
        type: 'item_returned',
        relatedMatchId: r.match_id,
        sendEmail: true,
      });
    }
  }

  res.json({
    status: newStatus,
    ownerConfirmed,
    finderConfirmed,
  });
});
