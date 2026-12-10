import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { encryptSensitive, decryptSensitive } from '../utils/crypto.js';
import { analyzeImageBuffer } from '../ai/visionService.js';
import { generateSmartDescription } from '../ai/nlpService.js';
import { haversineDistanceKm } from '../ai/geoTimeService.js';
import { runItemAnalysisAgent } from '../agents/orchestrator.js';

export const itemsRouter = Router();

const UPLOAD_DIR = process.env.VERCEL
  ? '/tmp/uploads'
  : path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype)) {
      cb(new Error('Only JPEG, PNG, WebP, and GIF images are allowed'));
      return;
    }
    cb(null, true);
  },
});

function sanitizeImageRow(row: Record<string, any>) {
  return {
    id: row.id,
    filePath: row.file_path,
    width: row.width,
    height: row.height,
    dominantColors: safeJson(row.dominant_colors, []),
    aiLabels: safeJson(row.ai_labels, []),
  };
}

function safeJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return (raw as T) ?? fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function processUploadedImages(
  files: Express.Multer.File[],
  itemType: 'lost' | 'found',
  itemId: string,
  hintText: string
) {
  const db = getDb();
  const savedImages: any[] = [];

  for (const file of files) {
    const ext = file.mimetype === 'image/png' ? 'png' : file.mimetype === 'image/webp' ? 'webp' : 'jpg';
    const filename = `${itemType}_${itemId}_${uuidv4().slice(0, 8)}.${ext}`;
    const fullPath = path.join(UPLOAD_DIR, filename);
    fs.writeFileSync(fullPath, file.buffer);

    const cv = await analyzeImageBuffer(file.buffer, hintText);
    const imgId = uuidv4();

    await db.execute(
      `INSERT INTO item_images (id, item_type, item_id, file_path, original_name, mime_type, width, height, dominant_colors, perceptual_hash, visual_vector, ai_labels)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        imgId,
        itemType,
        itemId,
        `/uploads/${filename}`,
        file.originalname,
        file.mimetype,
        cv.width,
        cv.height,
        JSON.stringify(cv.dominantColors),
        cv.perceptualHash,
        JSON.stringify(cv.visualVector),
        JSON.stringify(cv.aiLabels),
      ]
    );

    savedImages.push({
      id: imgId,
      filePath: `/uploads/${filename}`,
      width: cv.width,
      height: cv.height,
      dominantColors: cv.dominantColors,
      aiLabels: cv.aiLabels,
      provider: cv.provider,
    });
  }

  return savedImages;
}

itemsRouter.post('/ai-describe', requireAuth, upload.single('image'), async (req, res) => {
  try {
    const { title, category, brand, color, model, rawNotes } = req.body;
    let visionTags: string[] = [];
    if (req.file) {
      const cv = await analyzeImageBuffer(req.file.buffer, `${title || ''} ${category || ''}`);
      visionTags = cv.aiLabels;
    }
    const result = await generateSmartDescription({
      title: title || 'Personal Item',
      category: category || 'Other',
      brand,
      color,
      model,
      rawNotes: rawNotes || '',
      visionTags,
    });
    res.json({ description: result.description, provider: result.provider, visionTags });
  } catch (err) {
    console.error('AI describe error:', err);
    res.status(500).json({ error: 'Failed to generate AI description' });
  }
});

const lostSchema = z.object({
  title: z.string().min(2).max(180),
  category: z.string().min(2).max(80),
  description: z.string().min(8).max(3000),
  brand: z.string().max(100).optional(),
  color: z.string().max(80).optional(),
  model: z.string().max(120).optional(),
  identifyingFeatures: z.string().max(1000).optional(),
  privateIdentifyingDetails: z.string().max(1000).optional(),
  serialNumber: z.string().max(120).optional(),
  lastSeenAt: z.string().min(4),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  locationName: z.string().max(255).optional(),
  contactPreference: z.enum(['in_app', 'email', 'phone']).default('in_app'),
  rewardInfo: z.string().max(180).optional(),
  isAnonymous: z.union([z.boolean(), z.string()]).optional(),
});

itemsRouter.post('/lost', requireAuth, upload.array('images', 5), async (req, res) => {
  try {
    const parsed = lostSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid lost item payload' });
      return;
    }
    const d = parsed.data;
    const isAnon = d.isAnonymous === true || d.isAnonymous === 'true';
    const itemId = uuidv4();
    const db = getDb();

    await db.execute(
      `INSERT INTO lost_items (
        id, user_id, is_anonymous, title, category, description, brand, color, model,
        identifying_features, private_identifying_details_enc, serial_number_enc,
        last_seen_at, latitude, longitude, location_name, contact_preference, reward_info, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'Report Submitted')`,
      [
        itemId,
        req.user!.id,
        isAnon ? 1 : 0,
        d.title.trim(),
        d.category.trim(),
        d.description.trim(),
        d.brand?.trim() || null,
        d.color?.trim() || null,
        d.model?.trim() || null,
        d.identifyingFeatures?.trim() || null,
        encryptSensitive(d.privateIdentifyingDetails?.trim() || null),
        encryptSensitive(d.serialNumber?.trim() || null),
        d.lastSeenAt,
        d.latitude,
        d.longitude,
        d.locationName?.trim() || null,
        d.contactPreference,
        d.rewardInfo?.trim() || null,
      ]
    );

    const files = (req.files as Express.Multer.File[]) || [];
    const savedImages = await processUploadedImages(
      files,
      'lost',
      itemId,
      `${d.title} ${d.category} ${d.brand || ''} ${d.color || ''}`
    );

    // Run autonomous analysis + fraud detection + matching pipeline
    await runItemAnalysisAgent('lost', itemId);

    const updated = await db.queryOne<Record<string, any>>(`SELECT * FROM lost_items WHERE id = $1`, [itemId]);
    const matches = await db.query<{ id: string; confidence_score: number; confidence_band: string }>(
      `SELECT id, confidence_score, confidence_band FROM ai_matches WHERE lost_item_id = $1 ORDER BY confidence_score DESC`,
      [itemId]
    );

    res.status(201).json({
      item: {
        id: updated?.id,
        title: updated?.title,
        category: updated?.category,
        status: updated?.status,
        aiGeneratedDescription: updated?.ai_generated_description,
        visionTags: safeJson(updated?.vision_tags, []),
        images: savedImages,
      },
      matchesFound: matches.length,
      topMatches: matches.slice(0, 5),
    });
  } catch (err) {
    console.error('Create lost item error:', err);
    res.status(500).json({ error: 'Failed to submit lost item report' });
  }
});

const foundSchema = z.object({
  title: z.string().min(2).max(180),
  category: z.string().min(2).max(80),
  description: z.string().min(8).max(3000),
  brand: z.string().max(100).optional(),
  color: z.string().max(80).optional(),
  model: z.string().max(120).optional(),
  privateIdentifyingDetails: z.string().min(3).max(1500),
  foundAt: z.string().min(4),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  locationName: z.string().max(255).optional(),
  custodyStatus: z.enum(['safely_stored', 'handed_to_authority']).default('safely_stored'),
  authorityDetails: z.string().max(255).optional(),
  isAnonymous: z.union([z.boolean(), z.string()]).optional(),
});

itemsRouter.post('/found', requireAuth, upload.array('images', 5), async (req, res) => {
  try {
    const parsed = foundSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid found item payload' });
      return;
    }
    const d = parsed.data;
    const isAnon = d.isAnonymous === true || d.isAnonymous === 'true';
    const itemId = uuidv4();
    const db = getDb();

    await db.execute(
      `INSERT INTO found_items (
        id, user_id, is_anonymous, title, category, description, brand, color, model,
        private_identifying_details_enc, found_at, latitude, longitude, location_name,
        custody_status, authority_details, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'Report Submitted')`,
      [
        itemId,
        req.user!.id,
        isAnon ? 1 : 0,
        d.title.trim(),
        d.category.trim(),
        d.description.trim(),
        d.brand?.trim() || null,
        d.color?.trim() || null,
        d.model?.trim() || null,
        encryptSensitive(d.privateIdentifyingDetails.trim()),
        d.foundAt,
        d.latitude,
        d.longitude,
        d.locationName?.trim() || null,
        d.custodyStatus,
        d.authorityDetails?.trim() || null,
      ]
    );

    const files = (req.files as Express.Multer.File[]) || [];
    const savedImages = await processUploadedImages(
      files,
      'found',
      itemId,
      `${d.title} ${d.category} ${d.brand || ''} ${d.color || ''}`
    );

    await runItemAnalysisAgent('found', itemId);

    const updated = await db.queryOne<Record<string, any>>(`SELECT * FROM found_items WHERE id = $1`, [itemId]);
    const matches = await db.query<{ id: string; confidence_score: number; confidence_band: string }>(
      `SELECT id, confidence_score, confidence_band FROM ai_matches WHERE found_item_id = $1 ORDER BY confidence_score DESC`,
      [itemId]
    );

    res.status(201).json({
      item: {
        id: updated?.id,
        title: updated?.title,
        category: updated?.category,
        status: updated?.status,
        publicSummary: updated?.public_summary,
        visionTags: safeJson(updated?.vision_tags, []),
        images: savedImages,
      },
      matchesFound: matches.length,
      topMatches: matches.slice(0, 5),
    });
  } catch (err) {
    console.error('Create found item error:', err);
    res.status(500).json({ error: 'Failed to submit found item report' });
  }
});

itemsRouter.get('/lost', optionalAuth, async (req, res) => {
  try {
    const db = getDb();
    const { q, category, location, dateFrom, dateTo, mine } = req.query;

    let sql = `SELECT id, user_id, is_anonymous, title, category, description, ai_generated_description, brand, color, model, identifying_features, last_seen_at, latitude, longitude, location_name, reward_info, status, vision_tags, created_at FROM lost_items WHERE 1=1`;
    const params: any[] = [];
    let p = 1;

    if (mine === 'true' && req.user) {
      sql += ` AND user_id = $${p++}`;
      params.push(req.user.id);
    }
    if (category && category !== 'All') {
      sql += ` AND LOWER(category) = LOWER($${p++})`;
      params.push(String(category));
    }
    if (location) {
      sql += ` AND LOWER(COALESCE(location_name, '')) LIKE LOWER($${p++})`;
      params.push(`%${String(location)}%`);
    }
    if (dateFrom) {
      sql += ` AND last_seen_at >= $${p++}`;
      params.push(String(dateFrom));
    }
    if (dateTo) {
      sql += ` AND last_seen_at <= $${p++}`;
      params.push(String(dateTo));
    }
    if (q) {
      const like = `%${String(q)}%`;
      sql += ` AND (LOWER(title) LIKE LOWER($${p}) OR LOWER(description) LIKE LOWER($${p + 1}) OR LOWER(COALESCE(brand,'')) LIKE LOWER($${p + 2}) OR LOWER(COALESCE(color,'')) LIKE LOWER($${p + 3}))`;
      params.push(like, like, like, like);
      p += 4;
    }

    sql += ` ORDER BY created_at DESC LIMIT 100`;
    const rows = await db.query<Record<string, any>>(sql, params);

    const enriched = await Promise.all(
      rows.map(async (row) => {
        const imgs = await db.query<Record<string, any>>(
          `SELECT id, file_path, width, height, dominant_colors, ai_labels FROM item_images WHERE item_type = 'lost' AND item_id = $1`,
          [row.id]
        );
        const matchCountRow = await db.queryOne<{ cnt: number }>(
          `SELECT COUNT(*) as cnt FROM ai_matches WHERE lost_item_id = $1`,
          [row.id]
        );
        return {
          id: row.id,
          isMine: req.user?.id === row.user_id,
          isAnonymous: Boolean(row.is_anonymous),
          title: row.title,
          category: row.category,
          description: row.description,
          aiGeneratedDescription: row.ai_generated_description,
          brand: row.brand,
          color: row.color,
          model: row.model,
          identifyingFeatures: row.identifying_features,
          lastSeenAt: row.last_seen_at,
          latitude: Number(row.latitude),
          longitude: Number(row.longitude),
          locationName: row.location_name,
          rewardInfo: row.reward_info,
          status: row.status,
          visionTags: safeJson(row.vision_tags, []),
          images: imgs.map(sanitizeImageRow),
          matchCount: Number(matchCountRow?.cnt || 0),
          createdAt: row.created_at,
        };
      })
    );

    res.json({ items: enriched });
  } catch (err) {
    console.error('List lost items error:', err);
    res.status(500).json({ error: 'Failed to load lost items' });
  }
});

itemsRouter.get('/found', optionalAuth, async (req, res) => {
  try {
    const db = getDb();
    const { q, category, location, dateFrom, dateTo, mine, lat, lng, radiusKm } = req.query;

    // Never expose private_identifying_details_enc in public found listings!
    let sql = `SELECT id, user_id, is_anonymous, title, category, public_summary, description, ai_generated_description, brand, color, model, found_at, latitude, longitude, location_name, custody_status, authority_details, status, vision_tags, created_at FROM found_items WHERE 1=1`;
    const params: any[] = [];
    let p = 1;

    if (mine === 'true' && req.user) {
      sql += ` AND user_id = $${p++}`;
      params.push(req.user.id);
    }
    if (category && category !== 'All') {
      sql += ` AND LOWER(category) = LOWER($${p++})`;
      params.push(String(category));
    }
    if (location) {
      sql += ` AND LOWER(COALESCE(location_name, '')) LIKE LOWER($${p++})`;
      params.push(`%${String(location)}%`);
    }
    if (dateFrom) {
      sql += ` AND found_at >= $${p++}`;
      params.push(String(dateFrom));
    }
    if (dateTo) {
      sql += ` AND found_at <= $${p++}`;
      params.push(String(dateTo));
    }
    if (q) {
      const like = `%${String(q)}%`;
      sql += ` AND (LOWER(title) LIKE LOWER($${p}) OR LOWER(COALESCE(public_summary, description)) LIKE LOWER($${p + 1}) OR LOWER(COALESCE(brand,'')) LIKE LOWER($${p + 2}))`;
      params.push(like, like, like);
      p += 3;
    }

    sql += ` ORDER BY created_at DESC LIMIT 100`;
    const rows = await db.query<Record<string, any>>(sql, params);

    const userLat = lat !== undefined ? Number(lat) : null;
    const userLng = lng !== undefined ? Number(lng) : null;
    const maxRadius = radiusKm !== undefined ? Number(radiusKm) : null;

    const enriched = (
      await Promise.all(
        rows.map(async (row) => {
          const dist =
            userLat !== null && userLng !== null && !Number.isNaN(userLat) && !Number.isNaN(userLng)
              ? haversineDistanceKm(userLat, userLng, Number(row.latitude), Number(row.longitude))
              : null;
          if (maxRadius && dist !== null && dist > maxRadius) return null;

          const imgs = await db.query<Record<string, any>>(
            `SELECT id, file_path, width, height, dominant_colors, ai_labels FROM item_images WHERE item_type = 'found' AND item_id = $1`,
            [row.id]
          );
          const matchCountRow = await db.queryOne<{ cnt: number }>(
            `SELECT COUNT(*) as cnt FROM ai_matches WHERE found_item_id = $1`,
            [row.id]
          );
          return {
            id: row.id,
            isMine: req.user?.id === row.user_id,
            isAnonymous: Boolean(row.is_anonymous),
            title: row.title,
            category: row.category,
            // Redacted public summary prevents exposing hidden private verification clues
            description: row.public_summary || row.ai_generated_description || row.description,
            brand: row.brand,
            color: row.color,
            model: row.model,
            foundAt: row.found_at,
            latitude: Number(row.latitude),
            longitude: Number(row.longitude),
            distanceKm: dist,
            locationName: row.location_name,
            custodyStatus: row.custody_status,
            authorityDetails: row.authority_details,
            status: row.status,
            visionTags: safeJson(row.vision_tags, []),
            images: imgs.map(sanitizeImageRow),
            matchCount: Number(matchCountRow?.cnt || 0),
            createdAt: row.created_at,
          };
        })
      )
    ).filter(Boolean);

    res.json({ items: enriched });
  } catch (err) {
    console.error('List found items error:', err);
    res.status(500).json({ error: 'Failed to load found items' });
  }
});

itemsRouter.get('/:type/:id', optionalAuth, async (req, res) => {
  const { type, id } = req.params;
  if (type !== 'lost' && type !== 'found') {
    res.status(400).json({ error: 'Invalid item type' });
    return;
  }
  const db = getDb();
  const table = type === 'lost' ? 'lost_items' : 'found_items';
  const row = await db.queryOne<Record<string, any>>(`SELECT * FROM ${table} WHERE id = $1`, [id]);
  if (!row) {
    res.status(404).json({ error: 'Item not found' });
    return;
  }
  const imgs = await db.query<Record<string, any>>(
    `SELECT id, file_path, width, height, dominant_colors, ai_labels FROM item_images WHERE item_type = $1 AND item_id = $2`,
    [type, id]
  );

  const canSeePrivate = req.user && (req.user.id === row.user_id || req.user.role === 'admin');
  res.json({
    id: row.id,
    type,
    title: row.title,
    category: row.category,
    description:
      type === 'found' && !canSeePrivate
        ? row.public_summary || row.ai_generated_description || row.description
        : row.description,
    aiGeneratedDescription: row.ai_generated_description,
    brand: row.brand,
    color: row.color,
    model: row.model,
    timestamp: type === 'lost' ? row.last_seen_at : row.found_at,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    locationName: row.location_name,
    status: row.status,
    visionTags: safeJson(row.vision_tags, []),
    images: imgs.map(sanitizeImageRow),
    ...(canSeePrivate
      ? {
          privateIdentifyingDetails: decryptSensitive(row.private_identifying_details_enc),
          serialNumber: row.serial_number_enc ? decryptSensitive(row.serial_number_enc) : null,
        }
      : {}),
  });
});
