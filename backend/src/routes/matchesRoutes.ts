import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { evaluateOwnershipClaim, runMatchingAgent } from '../agents/orchestrator.js';

export const matchesRouter = Router();

function safeJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return (raw as T) ?? fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

matchesRouter.get('/', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const isAdmin = req.user!.role === 'admin';

    const sql = isAdmin
      ? `SELECT m.*,
           l.title as lost_title, l.category as lost_category, l.description as lost_description, l.location_name as lost_location, l.last_seen_at, l.latitude as lost_lat, l.longitude as lost_lng, l.user_id as lost_user_id,
           f.title as found_title, f.category as found_category, f.public_summary as found_description, f.location_name as found_location, f.found_at, f.latitude as found_lat, f.longitude as found_lng, f.user_id as found_user_id, f.custody_status
         FROM ai_matches m
         JOIN lost_items l ON l.id = m.lost_item_id
         JOIN found_items f ON f.id = m.found_item_id
         ORDER BY m.confidence_score DESC`
      : `SELECT m.*,
           l.title as lost_title, l.category as lost_category, l.description as lost_description, l.location_name as lost_location, l.last_seen_at, l.latitude as lost_lat, l.longitude as lost_lng, l.user_id as lost_user_id,
           f.title as found_title, f.category as found_category, f.public_summary as found_description, f.location_name as found_location, f.found_at, f.latitude as found_lat, f.longitude as found_lng, f.user_id as found_user_id, f.custody_status
         FROM ai_matches m
         JOIN lost_items l ON l.id = m.lost_item_id
         JOIN found_items f ON f.id = m.found_item_id
         WHERE l.user_id = $1 OR f.user_id = $2
         ORDER BY m.confidence_score DESC`;

    const rows = isAdmin
      ? await db.query<Record<string, any>>(sql)
      : await db.query<Record<string, any>>(sql, [req.user!.id, req.user!.id]);

    const enriched = await Promise.all(
      rows.map(async (r) => {
        const lostImages = await db.query<Record<string, any>>(
          `SELECT id, file_path, dominant_colors, ai_labels FROM item_images WHERE item_type = 'lost' AND item_id = $1`,
          [r.lost_item_id]
        );
        const foundImages = await db.query<Record<string, any>>(
          `SELECT id, file_path, dominant_colors, ai_labels FROM item_images WHERE item_type = 'found' AND item_id = $1`,
          [r.found_item_id]
        );
        const recovery = await db.queryOne<{ id: string; status: string; verification_confidence: number }>(
          `SELECT id, status, verification_confidence FROM recovery_requests WHERE match_id = $1`,
          [r.id]
        );
        return {
          id: r.id,
          confidenceScore: Number(r.confidence_score),
          confidenceBand: r.confidence_band,
          imageSimilarity: Number(r.image_similarity),
          textSimilarity: Number(r.text_similarity),
          categorySimilarity: Number(r.category_similarity),
          locationSimilarity: Number(r.location_similarity),
          timeSimilarity: Number(r.time_similarity),
          distanceKm: Number(r.distance_km),
          explanation: r.explanation,
          aiMode: r.ai_mode,
          status: r.status,
          roleInMatch:
            r.lost_user_id === req.user!.id
              ? 'owner'
              : r.found_user_id === req.user!.id
              ? 'finder'
              : 'admin',
          recovery: recovery || null,
          lostItem: {
            id: r.lost_item_id,
            title: r.lost_title,
            category: r.lost_category,
            description: r.lost_description,
            locationName: r.lost_location,
            lastSeenAt: r.last_seen_at,
            latitude: Number(r.lost_lat),
            longitude: Number(r.lost_lng),
            images: lostImages.map((i) => ({
              id: i.id,
              filePath: i.file_path,
              dominantColors: safeJson(i.dominant_colors, []),
              aiLabels: safeJson(i.ai_labels, []),
            })),
          },
          foundItem: {
            id: r.found_item_id,
            title: r.found_title,
            category: r.found_category,
            description: r.found_description,
            locationName: r.found_location,
            foundAt: r.found_at,
            latitude: Number(r.found_lat),
            longitude: Number(r.found_lng),
            custodyStatus: r.custody_status,
            images: foundImages.map((i) => ({
              id: i.id,
              filePath: i.file_path,
              dominantColors: safeJson(i.dominant_colors, []),
              aiLabels: safeJson(i.ai_labels, []),
            })),
          },
          createdAt: r.created_at,
        };
      })
    );

    res.json({ matches: enriched });
  } catch (err) {
    console.error('List matches error:', err);
    res.status(500).json({ error: 'Failed to load AI matches' });
  }
});

matchesRouter.get('/:id', requireAuth, async (req, res) => {
  try {
    const db = getDb();
    const match = await db.queryOne<Record<string, any>>(
      `SELECT m.*, l.user_id as lost_user_id, l.title as lost_title, l.location_name as lost_location, l.last_seen_at,
              f.user_id as found_user_id, f.title as found_title, f.public_summary as found_description, f.location_name as found_location, f.found_at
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
    const allowed =
      req.user!.role === 'admin' ||
      req.user!.id === match.lost_user_id ||
      req.user!.id === match.found_user_id;
    if (!allowed) {
      res.status(403).json({ error: 'You are not authorized to access this match' });
      return;
    }

    // Never return expected_hint_enc to the client!
    const questions = await db.query<{ id: string; question_text: string; question_type: string }>(
      `SELECT id, question_text, question_type FROM verification_questions WHERE match_id = $1`,
      [match.id]
    );

    const recovery = await db.queryOne<Record<string, any>>(
      `SELECT id, status, verification_confidence, qr_token FROM recovery_requests WHERE match_id = $1`,
      [match.id]
    );

    res.json({
      match: {
        id: match.id,
        confidenceScore: Number(match.confidence_score),
        confidenceBand: match.confidence_band,
        imageSimilarity: Number(match.image_similarity),
        textSimilarity: Number(match.text_similarity),
        categorySimilarity: Number(match.category_similarity),
        locationSimilarity: Number(match.location_similarity),
        timeSimilarity: Number(match.time_similarity),
        distanceKm: Number(match.distance_km),
        explanation: match.explanation,
        status: match.status,
        lostTitle: match.lost_title,
        lostLocation: match.lost_location,
        lastSeenAt: match.last_seen_at,
        foundTitle: match.found_title,
        foundDescription: match.found_description,
        foundLocation: match.found_location,
        foundAt: match.found_at,
      },
      questions: questions.map((q) => ({
        id: q.id,
        questionText: q.question_text,
        questionType: q.question_type,
      })),
      recovery,
    });
  } catch (err) {
    console.error('Get match detail error:', err);
    res.status(500).json({ error: 'Failed to load match details' });
  }
});

matchesRouter.post('/:id/verify', requireAuth, async (req, res) => {
  try {
    const schema = z.object({
      answers: z
        .array(
          z.object({
            questionId: z.string().min(1),
            answer: z.string().min(1).max(1000),
          })
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please answer all verification questions.' });
      return;
    }

    const db = getDb();
    const match = await db.queryOne<Record<string, any>>(
      `SELECT m.*, l.user_id as lost_user_id FROM ai_matches m JOIN lost_items l ON l.id = m.lost_item_id WHERE m.id = $1`,
      [req.params.id]
    );
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    if (req.user!.role !== 'admin' && req.user!.id !== match.lost_user_id) {
      res.status(403).json({ error: 'Only the lost item owner can submit verification claims for this report.' });
      return;
    }

    const result = await evaluateOwnershipClaim(match.id, req.user!.id, parsed.data.answers);
    res.json(result);
  } catch (err) {
    console.error('Verify ownership error:', err);
    res.status(500).json({ error: 'Verification evaluation failed' });
  }
});

matchesRouter.post('/:id/recalculate', requireAuth, async (req, res) => {
  const db = getDb();
  const match = await db.queryOne<{ lost_item_id: string }>(
    `SELECT lost_item_id FROM ai_matches WHERE id = $1`,
    [req.params.id]
  );
  if (!match) {
    res.status(404).json({ error: 'Match not found' });
    return;
  }
  const updated = await runMatchingAgent('lost', match.lost_item_id);
  res.json({ updatedMatches: updated });
});
