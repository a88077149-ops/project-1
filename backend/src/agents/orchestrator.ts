import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/index.js';
import {
  computeTextEmbedding,
  extractAttributesFromText,
  generateSmartDescription,
  scoreVerificationAnswer,
} from '../ai/nlpService.js';
import { computeWeightedMatch, type ItemMatchInput } from '../ai/matchingEngine.js';
import { suggestSafePickupPoints } from '../ai/geoTimeService.js';
import { decryptSensitive, encryptSensitive } from '../utils/crypto.js';
import { dispatchNotification } from '../services/notificationService.js';

export type AgentName =
  | 'LostItemAnalysisAgent'
  | 'FoundItemAnalysisAgent'
  | 'MatchingAgent'
  | 'OwnershipVerificationAgent'
  | 'NotificationAgent'
  | 'RecoveryCoordinationAgent'
  | 'FraudDetectionAgent';

export const RECOVERY_STAGES = [
  'Report Submitted',
  'AI Analysis in Progress',
  'Potential Match Found',
  'Ownership Verification Pending',
  'Ownership Verified',
  'Recovery Coordination',
  'Item Returned',
  'Case Closed',
] as const;

async function logAgentExecution(params: {
  agentName: AgentName;
  triggerEvent: string;
  targetId?: string | null;
  status: 'completed' | 'flagged' | 'awaiting_human_approval' | 'failed';
  requiresHumanApproval?: boolean;
  summary: string;
  metadata?: Record<string, unknown>;
}) {
  const db = getDb();
  await db.execute(
    `INSERT INTO agent_executions (id, agent_name, trigger_event, target_id, status, requires_human_approval, summary, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      uuidv4(),
      params.agentName,
      params.triggerEvent,
      params.targetId ?? null,
      params.status,
      params.requiresHumanApproval ? 1 : 0,
      params.summary,
      JSON.stringify(params.metadata ?? {}),
    ]
  );
}

/**
 * Agent 7: Fraud Detection Agent
 * Detects duplicate images (perceptual hash), duplicate text spam, rapid multi-submissions,
 * and suspicious serial/phishing attempts.
 */
export async function runFraudDetectionAgent(input: {
  targetType: 'lost_item' | 'found_item' | 'claim';
  targetId: string;
  userId: string | null;
  title?: string;
  description?: string;
  perceptualHashes?: string[];
}): Promise<{ flagged: boolean; reasons: string[]; severity: 'low' | 'medium' | 'high' | 'critical' }> {
  const db = getDb();
  const reasons: string[] = [];
  let severity: 'low' | 'medium' | 'high' | 'critical' = 'low';

  // 1. Check duplicate perceptual image hashes across different submissions
  if (input.perceptualHashes && input.perceptualHashes.length > 0) {
    for (const hash of input.perceptualHashes) {
      if (!hash) continue;
      const dupes = await db.query<{ item_id: string; item_type: string }>(
        `SELECT item_id, item_type FROM item_images WHERE perceptual_hash = $1 AND item_id != $2`,
        [hash, input.targetId]
      );
      if (dupes.length > 0) {
        reasons.push(`Duplicate photograph hash (${hash.slice(0, 8)}...) already used on ${dupes.length} other report(s).`);
        severity = 'high';
      }
    }
  }

  // 2. Check duplicate or spam text
  if (input.description) {
    const lower = input.description.toLowerCase();
    const spamPatterns = ['http://', 'https://', 'whatsapp me on', 'wire money', 'send fee', 'crypto', 'telegram @'];
    if (spamPatterns.some((p) => lower.includes(p))) {
      reasons.push('Suspicious external solicitation or spam link detected in description.');
      severity = 'critical';
    }

    if (input.targetType !== 'claim') {
      const table = input.targetType === 'lost_item' ? 'lost_items' : 'found_items';
      const existing = await db.query<{ id: string; title: string; description: string }>(
        `SELECT id, title, description FROM ${table} WHERE id != $1 ORDER BY created_at DESC LIMIT 25`,
        [input.targetId]
      );
      for (const row of existing) {
        if (
          row.title.trim().toLowerCase() === (input.title || '').trim().toLowerCase() &&
          row.description.trim().toLowerCase() === input.description.trim().toLowerCase()
        ) {
          reasons.push(`Exact duplicate report content detected (matches report ${row.id.slice(0, 8)}).`);
          if (severity === 'low') severity = 'medium';
          break;
        }
      }
    }
  }

  // 3. Rapid claim or submission burst check
  if (input.userId && input.targetType === 'claim') {
    const recentClaims = await db.query<{ id: string }>(
      `SELECT DISTINCT match_id as id FROM verification_answers WHERE claimant_id = $1`,
      [input.userId]
    );
    if (recentClaims.length >= 5) {
      reasons.push(`User has submitted verification claims on ${recentClaims.length} separate matches.`);
      severity = severity === 'critical' ? 'critical' : 'high';
    }
  }

  const flagged = reasons.length > 0;
  if (flagged) {
    await db.execute(
      `INSERT INTO fraud_reports (id, target_type, target_id, reporter_id, reason, severity, agent_confidence, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'open')`,
      [
        uuidv4(),
        input.targetType,
        input.targetId,
        input.userId,
        reasons.join(' | '),
        severity,
        severity === 'critical' ? 95 : severity === 'high' ? 84 : 68,
      ]
    );

    const admins = await db.query<{ id: string }>(`SELECT id FROM users WHERE role = 'admin'`);
    for (const admin of admins) {
      await dispatchNotification({
        userId: admin.id,
        title: `Fraud Alert (${severity.toUpperCase()})`,
        message: `FraudDetectionAgent flagged ${input.targetType} ${input.targetId.slice(0, 8)}: ${reasons[0]}`,
        type: 'fraud_alert',
      });
    }
  }

  await logAgentExecution({
    agentName: 'FraudDetectionAgent',
    triggerEvent: `${input.targetType}_submitted`,
    targetId: input.targetId,
    status: flagged ? 'flagged' : 'completed',
    requiresHumanApproval: flagged,
    summary: flagged
      ? `Flagged ${input.targetType} (${severity}): ${reasons.join(' ')}`
      : `Cleared ${input.targetType} with no spam, duplicate, or abuse signals.`,
    metadata: { reasons, severity },
  });

  return { flagged, reasons, severity };
}

/**
 * Agent 1 & Agent 2: Item Analysis Agents (Lost & Found)
 */
export async function runItemAnalysisAgent(
  itemType: 'lost' | 'found',
  itemId: string
): Promise<void> {
  const db = getDb();
  const table = itemType === 'lost' ? 'lost_items' : 'found_items';
  const agentName: AgentName =
    itemType === 'lost' ? 'LostItemAnalysisAgent' : 'FoundItemAnalysisAgent';

  const item = await db.queryOne<Record<string, any>>(`SELECT * FROM ${table} WHERE id = $1`, [itemId]);
  if (!item) return;

  await db.execute(`UPDATE ${table} SET status = 'AI Analysis in Progress', updated_at = $1 WHERE id = $2`, [
    new Date().toISOString(),
    itemId,
  ]);

  const images = await db.query<Record<string, any>>(
    `SELECT * FROM item_images WHERE item_type = $1 AND item_id = $2`,
    [itemType, itemId]
  );

  const visionTags = images.flatMap((img) => {
    try {
      return JSON.parse(img.ai_labels || '[]') as string[];
    } catch {
      return [];
    }
  });

  const combinedText = [
    item.title,
    item.category,
    item.brand,
    item.color,
    item.model,
    item.description,
    item.identifying_features,
    ...visionTags,
  ]
    .filter(Boolean)
    .join(' ');

  const attrs = extractAttributesFromText(combinedText);
  const embedding = computeTextEmbedding(combinedText);
  const smartDesc = await generateSmartDescription({
    title: item.title,
    category: item.category,
    brand: item.brand || attrs.detectedBrand || undefined,
    color: item.color || attrs.detectedColor || undefined,
    model: item.model || undefined,
    rawNotes: item.description,
    visionTags,
  });

  const brand = item.brand || attrs.detectedBrand;
  const color = item.color || attrs.detectedColor;

  if (itemType === 'found') {
    // Public summary excludes private_identifying_details
    await db.execute(
      `UPDATE found_items SET brand = $1, color = $2, ai_generated_description = $3, public_summary = $4, text_embedding = $5, vision_tags = $6, updated_at = $7 WHERE id = $8`,
      [
        brand,
        color,
        smartDesc.description,
        smartDesc.description,
        JSON.stringify(embedding),
        JSON.stringify(Array.from(new Set(visionTags))),
        new Date().toISOString(),
        itemId,
      ]
    );
  } else {
    await db.execute(
      `UPDATE lost_items SET brand = $1, color = $2, ai_generated_description = $3, text_embedding = $4, vision_tags = $5, updated_at = $6 WHERE id = $7`,
      [
        brand,
        color,
        smartDesc.description,
        JSON.stringify(embedding),
        JSON.stringify(Array.from(new Set(visionTags))),
        new Date().toISOString(),
        itemId,
      ]
    );
  }

  await logAgentExecution({
    agentName,
    triggerEvent: `${itemType}_item_analyzed`,
    targetId: itemId,
    status: 'completed',
    summary: `Extracted attributes (brand: ${brand || 'N/A'}, color: ${color || 'N/A'}), ${images.length} visual vectors, and 128-dim semantic embedding via ${smartDesc.provider}.`,
    metadata: { keywords: attrs.keywords, visionTags },
  });

  const hashes = images.map((i) => i.perceptual_hash).filter(Boolean);
  await runFraudDetectionAgent({
    targetType: itemType === 'lost' ? 'lost_item' : 'found_item',
    targetId: itemId,
    userId: item.user_id,
    title: item.title,
    description: item.description,
    perceptualHashes: hashes,
  });

  await runMatchingAgent(itemType, itemId);
}

async function loadMatchInputs(
  itemType: 'lost' | 'found',
  rows: Record<string, any>[]
): Promise<ItemMatchInput[]> {
  const db = getDb();
  const result: ItemMatchInput[] = [];
  for (const row of rows) {
    const imgs = await db.query<Record<string, any>>(
      `SELECT visual_vector, perceptual_hash, dominant_colors FROM item_images WHERE item_type = $1 AND item_id = $2`,
      [itemType, row.id]
    );
    result.push({
      id: row.id,
      title: row.title,
      category: row.category,
      description: `${row.description} ${row.ai_generated_description || ''}`,
      brand: row.brand,
      color: row.color,
      model: row.model,
      timestamp: itemType === 'lost' ? row.last_seen_at : row.found_at,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      textEmbedding: safeParseJson(row.text_embedding, []),
      images: imgs.map((i) => ({
        visualVector: safeParseJson(i.visual_vector, []),
        perceptualHash: i.perceptual_hash || '',
        dominantColors: safeParseJson(i.dominant_colors, []),
      })),
    });
  }
  return result;
}

function safeParseJson<T>(val: unknown, fallback: T): T {
  if (typeof val !== 'string') return (val as T) ?? fallback;
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

/**
 * Agent 3: Matching Agent
 * Compares new/updated submission against all open opposite-type reports.
 * Generates matches, verification questions, and notifies owner + finder via NotificationAgent.
 */
export async function runMatchingAgent(
  triggerType: 'lost' | 'found',
  itemId: string
): Promise<number> {
  const db = getDb();
  let createdOrUpdatedMatches = 0;

  if (triggerType === 'lost') {
    const lostRow = await db.queryOne<Record<string, any>>(`SELECT * FROM lost_items WHERE id = $1`, [itemId]);
    if (!lostRow) return 0;
    const foundRows = await db.query<Record<string, any>>(
      `SELECT * FROM found_items WHERE status NOT IN ('Item Returned', 'Case Closed')`
    );
    const [lostInput] = await loadMatchInputs('lost', [lostRow]);
    const foundInputs = await loadMatchInputs('found', foundRows);

    for (let i = 0; i < foundInputs.length; i++) {
      const fRow = foundRows[i];
      const fInput = foundInputs[i];
      if (lostRow.user_id && fRow.user_id && lostRow.user_id === fRow.user_id) continue;
      const saved = await upsertMatchRecord(lostRow, fRow, lostInput, fInput);
      if (saved) createdOrUpdatedMatches++;
    }
  } else {
    const foundRow = await db.queryOne<Record<string, any>>(`SELECT * FROM found_items WHERE id = $1`, [itemId]);
    if (!foundRow) return 0;
    const lostRows = await db.query<Record<string, any>>(
      `SELECT * FROM lost_items WHERE status NOT IN ('Item Returned', 'Case Closed')`
    );
    const [foundInput] = await loadMatchInputs('found', [foundRow]);
    const lostInputs = await loadMatchInputs('lost', lostRows);

    for (let i = 0; i < lostInputs.length; i++) {
      const lRow = lostRows[i];
      const lInput = lostInputs[i];
      if (lRow.user_id && foundRow.user_id && lRow.user_id === foundRow.user_id) continue;
      const saved = await upsertMatchRecord(lRow, foundRow, lInput, foundInput);
      if (saved) createdOrUpdatedMatches++;
    }
  }

  await logAgentExecution({
    agentName: 'MatchingAgent',
    triggerEvent: `${triggerType}_item_matched`,
    targetId: itemId,
    status: 'completed',
    summary: `Compared ${triggerType} item ${itemId.slice(0, 8)} against active inventory; generated/updated ${createdOrUpdatedMatches} potential match(es) >= 35%.`,
  });

  return createdOrUpdatedMatches;
}

async function upsertMatchRecord(
  lostRow: Record<string, any>,
  foundRow: Record<string, any>,
  lostInput: ItemMatchInput,
  foundInput: ItemMatchInput
): Promise<boolean> {
  const db = getDb();
  const scoreResult = computeWeightedMatch(lostInput, foundInput);

  // Store meaningful candidates (>= 35% threshold)
  if (scoreResult.confidenceScore < 35) {
    return false;
  }

  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM ai_matches WHERE lost_item_id = $1 AND found_item_id = $2`,
    [lostRow.id, foundRow.id]
  );

  const matchId = existing?.id || uuidv4();
  const now = new Date().toISOString();
  const aiMode = process.env.OPENAI_API_KEY ? 'openai-hybrid' : 'local-cv-nlp';

  if (existing) {
    await db.execute(
      `UPDATE ai_matches SET confidence_score = $1, confidence_band = $2, image_similarity = $3, text_similarity = $4, category_similarity = $5, location_similarity = $6, time_similarity = $7, distance_km = $8, explanation = $9, ai_mode = $10, updated_at = $11 WHERE id = $12`,
      [
        scoreResult.confidenceScore,
        scoreResult.confidenceBand,
        scoreResult.imageSimilarity,
        scoreResult.textSimilarity,
        scoreResult.categorySimilarity,
        scoreResult.locationSimilarity,
        scoreResult.timeSimilarity,
        scoreResult.distanceKm,
        scoreResult.explanation,
        aiMode,
        now,
        matchId,
      ]
    );
  } else {
    await db.execute(
      `INSERT INTO ai_matches (id, lost_item_id, found_item_id, confidence_score, confidence_band, image_similarity, text_similarity, category_similarity, location_similarity, time_similarity, distance_km, explanation, ai_mode, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'pending')`,
      [
        matchId,
        lostRow.id,
        foundRow.id,
        scoreResult.confidenceScore,
        scoreResult.confidenceBand,
        scoreResult.imageSimilarity,
        scoreResult.textSimilarity,
        scoreResult.categorySimilarity,
        scoreResult.locationSimilarity,
        scoreResult.timeSimilarity,
        scoreResult.distanceKm,
        scoreResult.explanation,
        aiMode,
      ]
    );

    if (scoreResult.confidenceScore >= 50) {
      await db.execute(
        `UPDATE lost_items SET status = 'Potential Match Found', updated_at = $1 WHERE id = $2 AND status IN ('Report Submitted', 'AI Analysis in Progress')`,
        [now, lostRow.id]
      );
      await db.execute(
        `UPDATE found_items SET status = 'Potential Match Found', updated_at = $1 WHERE id = $2 AND status IN ('Report Submitted', 'AI Analysis in Progress')`,
        [now, foundRow.id]
      );

      // Agent 4 generates personalized verification questions immediately
      await generateVerificationQuestionsForMatch(matchId, lostRow, foundRow);

      // Agent 5 notifies both parties
      if (lostRow.user_id) {
        await dispatchNotification({
          userId: lostRow.user_id,
          title: `Potential Match Found (${scoreResult.confidenceScore}%)`,
          message: `FindIt AI identified a ${scoreResult.confidenceBand.toLowerCase()} for "${lostRow.title}". Complete ownership verification to proceed.`,
          type: 'match_found',
          relatedMatchId: matchId,
          sendEmail: true,
          sendSms: true,
        });
      }
      if (foundRow.user_id) {
        await dispatchNotification({
          userId: foundRow.user_id,
          title: `Matching Lost Report Detected (${scoreResult.confidenceScore}%)`,
          message: `A lost report for "${lostRow.title}" matches the found "${foundRow.title}" you submitted. Ownership verification will protect privacy.`,
          type: 'new_report_match',
          relatedMatchId: matchId,
          sendEmail: true,
        });
      }

      await logAgentExecution({
        agentName: 'NotificationAgent',
        triggerEvent: 'potential_match_found',
        targetId: matchId,
        status: 'completed',
        summary: `Dispatched multi-channel notifications for ${scoreResult.confidenceScore}% match between lost "${lostRow.title}" and found "${foundRow.title}".`,
      });
    }
  }

  return true;
}

/**
 * Agent 4: Ownership Verification Agent
 * Generates personalized hidden-trait questions without revealing private finder details,
 * and evaluates claimant responses.
 */
export async function generateVerificationQuestionsForMatch(
  matchId: string,
  lostRow: Record<string, any>,
  foundRow: Record<string, any>
): Promise<void> {
  const db = getDb();
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM verification_questions WHERE match_id = $1`,
    [matchId]
  );
  if (existing.length > 0) return;

  const privateFinderDetails =
    decryptSensitive(foundRow.private_identifying_details_enc) ||
    foundRow.description ||
    '';
  const serialLost = decryptSensitive(lostRow.serial_number_enc);
  const privateLost = decryptSensitive(lostRow.private_identifying_details_enc);

  const questions: Array<{ text: string; type: string; expectedHint: string; weight: number }> = [];

  if (privateFinderDetails.trim()) {
    questions.push({
      text: `Describe any hidden identifying marks, scratches, stickers, engravings, or unique contents inside/on your ${foundRow.category.toLowerCase()} that are not visible in public listings.`,
      type: 'hidden_mark',
      expectedHint: privateFinderDetails,
      weight: 1.5,
    });
  }

  if (foundRow.brand || foundRow.model || serialLost) {
    questions.push({
      text: `Confirm the exact model, variant, or last 4 characters of any serial/ID number associated with the item.`,
      type: 'serial_or_model',
      expectedHint: [foundRow.brand, foundRow.model, serialLost, privateLost, privateFinderDetails]
        .filter(Boolean)
        .join(' '),
      weight: 1.3,
    });
  }

  questions.push({
    text: `Where precisely and around what time did you last have possession of the item before losing it, and what accessories or case accompanied it?`,
    type: 'context_accessory',
    expectedHint: [
      foundRow.location_name,
      foundRow.color,
      foundRow.description,
      privateFinderDetails,
    ]
      .filter(Boolean)
      .join(' '),
    weight: 1.0,
  });

  for (const q of questions) {
    await db.execute(
      `INSERT INTO verification_questions (id, match_id, question_text, question_type, expected_hint_enc, weight)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [uuidv4(), matchId, q.text, q.type, encryptSensitive(q.expectedHint) || '', q.weight]
    );
  }

  await logAgentExecution({
    agentName: 'OwnershipVerificationAgent',
    triggerEvent: 'verification_questions_generated',
    targetId: matchId,
    status: 'completed',
    summary: `Generated ${questions.length} personalized ownership verification questions from private finder traits.`,
  });
}

export async function evaluateOwnershipClaim(
  matchId: string,
  claimantId: string,
  answers: Array<{ questionId: string; answer: string }>
): Promise<{
  verificationScore: number;
  decision: 'verified' | 'admin_review' | 'rejected';
  recoveryId: string;
}> {
  const db = getDb();
  const match = await db.queryOne<Record<string, any>>(`SELECT * FROM ai_matches WHERE id = $1`, [matchId]);
  if (!match) throw new Error('Match not found');

  const lostItem = await db.queryOne<Record<string, any>>(`SELECT * FROM lost_items WHERE id = $1`, [match.lost_item_id]);
  const foundItem = await db.queryOne<Record<string, any>>(`SELECT * FROM found_items WHERE id = $1`, [match.found_item_id]);
  const questions = await db.query<Record<string, any>>(
    `SELECT * FROM verification_questions WHERE match_id = $1`,
    [matchId]
  );

  // Run Fraud Detection Agent on the claim first
  await runFraudDetectionAgent({
    targetType: 'claim',
    targetId: matchId,
    userId: claimantId,
    description: answers.map((a) => a.answer).join(' '),
  });

  let weightedScoreSum = 0;
  let totalWeight = 0;

  for (const q of questions) {
    const submitted = answers.find((a) => a.questionId === q.id);
    const ansText = submitted?.answer?.trim() || '';
    const expectedHint = decryptSensitive(q.expected_hint_enc) || '';
    const sim = scoreVerificationAnswer(expectedHint, ansText);
    const weight = Number(q.weight || 1);

    weightedScoreSum += sim * weight;
    totalWeight += weight;

    await db.execute(
      `INSERT INTO verification_answers (id, match_id, question_id, claimant_id, answer_enc, similarity_score, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        uuidv4(),
        matchId,
        q.id,
        claimantId,
        encryptSensitive(ansText) || '',
        Number((sim * 100).toFixed(1)),
        sim >= 0.6 ? 'verified' : sim >= 0.35 ? 'escalated' : 'rejected',
      ]
    );
  }

  const verificationScore =
    totalWeight > 0 ? Number(((weightedScoreSum / totalWeight) * 100).toFixed(1)) : 0;

  // Never use AI match score alone; require strong answer verification >= 65% or escalate 40-64% to admin
  let decision: 'verified' | 'admin_review' | 'rejected' = 'rejected';
  let recoveryStatus = 'Ownership Verification Pending';
  if (verificationScore >= 65) {
    decision = 'verified';
    recoveryStatus = 'Ownership Verified';
  } else if (verificationScore >= 40) {
    decision = 'admin_review';
    recoveryStatus = 'Ownership Verification Pending';
  }

  const now = new Date().toISOString();
  await db.execute(`UPDATE ai_matches SET status = $1, updated_at = $2 WHERE id = $3`, [
    decision === 'verified' ? 'verified' : decision === 'admin_review' ? 'admin_review' : 'rejected',
    now,
    matchId,
  ]);

  // Create or update recovery request via Recovery Coordination Agent
  const existingRecovery = await db.queryOne<{ id: string }>(
    `SELECT id FROM recovery_requests WHERE match_id = $1`,
    [matchId]
  );
  const pickupSuggestions = suggestSafePickupPoints(
    Number(lostItem?.latitude || 17.385),
    Number(lostItem?.longitude || 78.4867),
    Number(foundItem?.latitude || 17.385),
    Number(foundItem?.longitude || 78.4867)
  );
  const recoveryId = existingRecovery?.id || uuidv4();
  const qrToken = `FINDIT-QR-${recoveryId.slice(0, 8).toUpperCase()}-${Math.random()
    .toString(36)
    .slice(2, 6)
    .toUpperCase()}`;

  if (existingRecovery) {
    await db.execute(
      `UPDATE recovery_requests SET status = $1, verification_confidence = $2, updated_at = $3 WHERE id = $4`,
      [recoveryStatus, verificationScore, now, recoveryId]
    );
  } else {
    await db.execute(
      `INSERT INTO recovery_requests (id, match_id, claimant_id, finder_id, status, verification_confidence, pickup_point_name, pickup_point_lat, pickup_point_lng, qr_token)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        recoveryId,
        matchId,
        claimantId,
        foundItem?.user_id ?? null,
        recoveryStatus,
        verificationScore,
        pickupSuggestions[0].name,
        pickupSuggestions[0].latitude,
        pickupSuggestions[0].longitude,
        qrToken,
      ]
    );
  }

  await db.execute(
    `INSERT INTO recovery_history (id, recovery_id, status, actor_role, notes)
     VALUES ($1, $2, $3, 'system_agent', $4)`,
    [
      uuidv4(),
      recoveryId,
      recoveryStatus,
      `OwnershipVerificationAgent evaluated claim at ${verificationScore}% (${decision}).`,
    ]
  );

  if (decision === 'verified') {
    await db.execute(`UPDATE lost_items SET status = 'Ownership Verified', updated_at = $1 WHERE id = $2`, [
      now,
      match.lost_item_id,
    ]);
    await db.execute(`UPDATE found_items SET status = 'Ownership Verified', updated_at = $1 WHERE id = $2`, [
      now,
      match.found_item_id,
    ]);
  } else {
    await db.execute(
      `UPDATE lost_items SET status = 'Ownership Verification Pending', updated_at = $1 WHERE id = $2`,
      [now, match.lost_item_id]
    );
  }

  // Escalate uncertain claims to Admins
  if (decision === 'admin_review') {
    const admins = await db.query<{ id: string }>(`SELECT id FROM users WHERE role = 'admin'`);
    for (const admin of admins) {
      await dispatchNotification({
        userId: admin.id,
        title: 'Ownership Verification Escalated',
        message: `Claim on match ${matchId.slice(0, 8)} scored ${verificationScore}% and requires administrator review.`,
        type: 'verification_required',
        relatedMatchId: matchId,
      });
    }
  }

  if (foundItem?.user_id) {
    await dispatchNotification({
      userId: foundItem.user_id,
      title:
        decision === 'verified'
          ? 'Claimant Verified – Ready for Pickup Coordination'
          : 'Ownership Verification Submitted',
      message:
        decision === 'verified'
          ? `Ownership was verified (${verificationScore}%). You can now coordinate a safe public pickup in-app.`
          : `A claimant submitted answers for your found item. Status: ${decision}.`,
      type: 'verification_required',
      relatedMatchId: matchId,
      sendEmail: true,
    });
  }

  await logAgentExecution({
    agentName: 'OwnershipVerificationAgent',
    triggerEvent: 'claim_evaluated',
    targetId: matchId,
    status: decision === 'admin_review' ? 'awaiting_human_approval' : 'completed',
    requiresHumanApproval: decision !== 'rejected',
    summary: `Verification score ${verificationScore}% -> ${decision}. Recovery ${recoveryId.slice(0, 8)} updated.`,
    metadata: { verificationScore, decision, recoveryId },
  });

  await logAgentExecution({
    agentName: 'RecoveryCoordinationAgent',
    triggerEvent: 'recovery_initialized',
    targetId: recoveryId,
    status: 'completed',
    summary: `Suggested safe pickup point "${pickupSuggestions[0].name}" and issued QR verification token.`,
    metadata: { pickupSuggestions },
  });

  return { verificationScore, decision, recoveryId };
}
