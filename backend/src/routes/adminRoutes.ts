import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { decryptSensitive } from '../utils/crypto.js';
import { dispatchNotification } from '../services/notificationService.js';

export const adminRouter = Router();

adminRouter.use(requireAuth, requireRole('admin'));

async function logAdminAction(
  adminId: string,
  action: string,
  targetType: string,
  targetId: string,
  details: Record<string, unknown> = {}
) {
  const db = getDb();
  await db.execute(
    `INSERT INTO admin_logs (id, admin_id, action, target_type, target_id, details) VALUES ($1, $2, $3, $4, $5, $6)`,
    [uuidv4(), adminId, action, targetType, targetId, JSON.stringify(details)]
  );
}

adminRouter.get('/overview', async (_req, res) => {
  const db = getDb();
  const [
    usersCount,
    lostCount,
    foundCount,
    matchesCount,
    returnedCount,
    openFraudCount,
    escalatedCount,
    agentRuns,
  ] = await Promise.all([
    db.queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM users`),
    db.queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM lost_items`),
    db.queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM found_items`),
    db.queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM ai_matches`),
    db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM recovery_requests WHERE status IN ('Item Returned', 'Case Closed')`
    ),
    db.queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM fraud_reports WHERE status = 'open'`),
    db.queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM ai_matches WHERE status = 'admin_review'`),
    db.query<Record<string, any>>(`SELECT * FROM agent_executions ORDER BY created_at DESC LIMIT 20`),
  ]);

  const totalMatches = Number(matchesCount?.cnt || 0);
  const totalReturned = Number(returnedCount?.cnt || 0);
  const recoverySuccessRate = totalMatches > 0 ? Number(((totalReturned / totalMatches) * 100).toFixed(1)) : 0;

  res.json({
    metrics: {
      totalUsers: Number(usersCount?.cnt || 0),
      totalLostReports: Number(lostCount?.cnt || 0),
      totalFoundReports: Number(foundCount?.cnt || 0),
      totalMatches,
      itemsReturned: totalReturned,
      openFraudAlerts: Number(openFraudCount?.cnt || 0),
      escalatedClaims: Number(escalatedCount?.cnt || 0),
      recoverySuccessRate,
    },
    recentAgentExecutions: agentRuns.map((a) => ({
      id: a.id,
      agentName: a.agent_name,
      triggerEvent: a.trigger_event,
      targetId: a.target_id,
      status: a.status,
      requiresHumanApproval: Boolean(a.requires_human_approval),
      summary: a.summary,
      createdAt: a.created_at,
    })),
  });
});

adminRouter.get('/users', async (_req, res) => {
  const db = getDb();
  const rows = await db.query<Record<string, any>>(
    `SELECT id, name, email, role, auth_provider, is_verified, is_suspended, preferred_language, created_at FROM users ORDER BY created_at DESC`
  );
  res.json({
    users: rows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      authProvider: u.auth_provider,
      isVerified: Boolean(u.is_verified),
      isSuspended: Boolean(u.is_suspended),
      preferredLanguage: u.preferred_language,
      createdAt: u.created_at,
    })),
  });
});

adminRouter.patch('/users/:id/suspend', async (req, res) => {
  const suspend = Boolean(req.body?.suspend);
  const db = getDb();
  await db.execute(`UPDATE users SET is_suspended = $1, updated_at = $2 WHERE id = $3`, [
    suspend ? 1 : 0,
    new Date().toISOString(),
    req.params.id,
  ]);
  await logAdminAction(req.user!.id, suspend ? 'suspend_user' : 'unsuspend_user', 'user', req.params.id);
  res.json({ ok: true, isSuspended: suspend });
});

adminRouter.get('/reports', async (_req, res) => {
  const db = getDb();
  const [lost, found] = await Promise.all([
    db.query<Record<string, any>>(`SELECT id, title, category, location_name, status, created_at FROM lost_items ORDER BY created_at DESC`),
    db.query<Record<string, any>>(`SELECT id, title, category, location_name, custody_status, status, created_at FROM found_items ORDER BY created_at DESC`),
  ]);
  res.json({ lost, found });
});

adminRouter.get('/matches', async (_req, res) => {
  const db = getDb();
  const rows = await db.query<Record<string, any>>(
    `SELECT m.*, l.title as lost_title, f.title as found_title, r.id as recovery_id, r.status as recovery_status, r.verification_confidence
     FROM ai_matches m
     JOIN lost_items l ON l.id = m.lost_item_id
     JOIN found_items f ON f.id = m.found_item_id
     LEFT JOIN recovery_requests r ON r.match_id = m.id
     ORDER BY m.created_at DESC`
  );

  const detailed = await Promise.all(
    rows.map(async (m) => {
      const answers = await db.query<Record<string, any>>(
        `SELECT va.id, va.answer_enc, va.similarity_score, va.status, vq.question_text, vq.expected_hint_enc
         FROM verification_answers va
         JOIN verification_questions vq ON vq.id = va.question_id
         WHERE va.match_id = $1`,
        [m.id]
      );
      return {
        id: m.id,
        lostTitle: m.lost_title,
        foundTitle: m.found_title,
        confidenceScore: Number(m.confidence_score),
        confidenceBand: m.confidence_band,
        status: m.status,
        recoveryId: m.recovery_id,
        recoveryStatus: m.recovery_status,
        verificationConfidence: Number(m.verification_confidence || 0),
        qaAudit: answers.map((a) => ({
          id: a.id,
          questionText: a.question_text,
          claimantAnswer: decryptSensitive(a.answer_enc),
          finderHint: decryptSensitive(a.expected_hint_enc),
          similarityScore: Number(a.similarity_score),
          status: a.status,
        })),
      };
    })
  );

  res.json({ matches: detailed });
});

adminRouter.post('/matches/:id/decision', async (req, res) => {
  const schema = z.object({
    decision: z.enum(['approve', 'reject']),
    notes: z.string().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid admin decision' });
    return;
  }

  const db = getDb();
  const match = await db.queryOne<Record<string, any>>(
    `SELECT m.*, l.user_id as lost_user_id, f.user_id as found_user_id
     FROM ai_matches m
     JOIN lost_items l ON l.id = m.lost_item_id
     JOIN found_items f ON f.id = m.found_item_id
     WHERE m.id = $1`,
    [req.params.id]
  );
  if (!match) {
    res.status(404).json({ error: 'Match not found' });
    return;
  }

  const approved = parsed.data.decision === 'approve';
  const now = new Date().toISOString();
  await db.execute(`UPDATE ai_matches SET status = $1, updated_at = $2 WHERE id = $3`, [
    approved ? 'verified' : 'rejected',
    now,
    match.id,
  ]);

  const recovery = await db.queryOne<{ id: string }>(
    `SELECT id FROM recovery_requests WHERE match_id = $1`,
    [match.id]
  );
  if (recovery) {
    await db.execute(
      `UPDATE recovery_requests SET status = $1, admin_approved = $2, updated_at = $3 WHERE id = $4`,
      [approved ? 'Ownership Verified' : 'Ownership Verification Pending', approved ? 1 : 0, now, recovery.id]
    );
    await db.execute(
      `INSERT INTO recovery_history (id, recovery_id, status, actor_role, notes) VALUES ($1, $2, $3, 'admin', $4)`,
      [
        uuidv4(),
        recovery.id,
        approved ? 'Ownership Verified' : 'Claim Rejected by Admin',
        parsed.data.notes || `Administrator ${approved ? 'approved' : 'rejected'} escalated ownership claim.`,
      ]
    );
  }

  if (approved) {
    await db.execute(`UPDATE lost_items SET status = 'Ownership Verified', updated_at = $1 WHERE id = $2`, [
      now,
      match.lost_item_id,
    ]);
    await db.execute(`UPDATE found_items SET status = 'Ownership Verified', updated_at = $1 WHERE id = $2`, [
      now,
      match.found_item_id,
    ]);
  }

  for (const uid of [match.lost_user_id, match.found_user_id].filter(Boolean)) {
    await dispatchNotification({
      userId: uid,
      title: approved ? 'Admin Approved Ownership Verification' : 'Ownership Claim Declined',
      message: approved
        ? 'An administrator verified the claim. Recovery pickup coordination is now unlocked.'
        : 'An administrator declined the disputed ownership claim after manual review.',
      type: 'admin_notice',
      relatedMatchId: match.id,
      sendEmail: true,
    });
  }

  await logAdminAction(req.user!.id, `match_${parsed.data.decision}`, 'ai_match', match.id, {
    notes: parsed.data.notes,
  });

  res.json({ ok: true, status: approved ? 'verified' : 'rejected' });
});

adminRouter.get('/fraud', async (_req, res) => {
  const db = getDb();
  const rows = await db.query<Record<string, any>>(
    `SELECT * FROM fraud_reports ORDER BY created_at DESC LIMIT 100`
  );
  res.json({ fraudReports: rows });
});

adminRouter.patch('/fraud/:id', async (req, res) => {
  const schema = z.object({
    status: z.enum(['open', 'investigating', 'resolved', 'dismissed']),
    resolutionNotes: z.string().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid fraud status update' });
    return;
  }
  const db = getDb();
  await db.execute(
    `UPDATE fraud_reports SET status = $1, resolution_notes = $2, updated_at = $3 WHERE id = $4`,
    [parsed.data.status, parsed.data.resolutionNotes || null, new Date().toISOString(), req.params.id]
  );
  await logAdminAction(req.user!.id, 'update_fraud_report', 'fraud_report', req.params.id, {
    status: parsed.data.status,
  });
  res.json({ ok: true });
});

adminRouter.get('/logs', async (_req, res) => {
  const db = getDb();
  const rows = await db.query<Record<string, any>>(
    `SELECT l.*, u.name as admin_name FROM admin_logs l LEFT JOIN users u ON u.id = l.admin_id ORDER BY l.created_at DESC LIMIT 100`
  );
  res.json({ logs: rows });
});
