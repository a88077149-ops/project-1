import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';

import { initDatabase } from '../src/db/index.js';
import { analyzeImageBuffer, computeImageSimilarity } from '../src/ai/visionService.js';
import { computeSemanticSimilarity, computeTextEmbedding, scoreVerificationAnswer } from '../src/ai/nlpService.js';
import { computeWeightedMatch } from '../src/ai/matchingEngine.js';
import { encryptSensitive } from '../src/utils/crypto.js';
import {
  evaluateOwnershipClaim,
  runFraudDetectionAgent,
  runItemAnalysisAgent,
} from '../src/agents/orchestrator.js';

async function makeTestPng(bgHex: string, fgHex: string): Promise<Buffer> {
  return sharp(
    Buffer.from(
      `<svg width="200" height="200" xmlns="http://www.w3.org/2000/svg"><rect width="200" height="200" fill="${bgHex}"/><rect x="50" y="30" width="100" height="140" rx="12" fill="${fgHex}"/></svg>`
    )
  )
    .png()
    .toBuffer();
}

test('Computer Vision extracts dominant colors, dHash, and discriminates similar vs different images', async () => {
  const navyPhoneA = await makeTestPng('#e2e8f0', '#182d5c');
  const navyPhoneB = await makeTestPng('#cbd5e1', '#1b3163');
  const redWallet = await makeTestPng('#f8fafc', '#d02c36');

  const cvA = await analyzeImageBuffer(navyPhoneA, 'Navy iPhone');
  const cvB = await analyzeImageBuffer(navyPhoneB, 'Dark Blue Smartphone');
  const cvC = await analyzeImageBuffer(redWallet, 'Red Wallet');

  assert.ok(cvA.perceptualHash.length === 16);
  assert.ok(cvA.visualVector.length === 48);

  const simMatch = computeImageSimilarity(cvA, cvB);
  const simMismatch = computeImageSimilarity(cvA, cvC);

  assert.ok(simMatch > simMismatch, `Expected similar image (${simMatch}) > different (${simMismatch})`);
  assert.ok(simMatch > 0.7, `Expected similar visual score > 0.7, got ${simMatch}`);
});

test('NLP Semantic Similarity connects synonyms across different wording', () => {
  const lostDesc = 'Midnight navy Apple iPhone smartphone with cracked screen protector';
  const foundDesc = 'Dark blue mobile phone with damaged tempered glass cover';
  const unrelatedDesc = 'Brown leather wallet with silver zipper';

  const embLost = computeTextEmbedding(lostDesc);
  const embFound = computeTextEmbedding(foundDesc);
  const embUnrelated = computeTextEmbedding(unrelatedDesc);

  const simMatch = computeSemanticSimilarity(lostDesc, embLost, foundDesc, embFound);
  const simUnrelated = computeSemanticSimilarity(lostDesc, embLost, unrelatedDesc, embUnrelated);

  assert.ok(simMatch > simUnrelated, `Expected semantic match (${simMatch}) > unrelated (${simUnrelated})`);
  assert.ok(simMatch > 0.45, `Expected meaningful semantic similarity, got ${simMatch}`);
});

test('Weighted Matching Engine produces realistic confidence bands', async () => {
  const imgA = await analyzeImageBuffer(await makeTestPng('#e2e8f0', '#182d5c'));
  const imgB = await makeTestPng('#cbd5e1', '#1b3163').then((b) => analyzeImageBuffer(b));

  const lostTime = new Date(Date.now() - 5 * 3600 * 1000).toISOString();
  const foundTime = new Date(Date.now() - 2 * 3600 * 1000).toISOString();

  const strong = computeWeightedMatch(
    {
      id: 'l1',
      title: 'Midnight Navy iPhone 15 Pro',
      category: 'Electronics',
      description: 'Apple smartphone in clear case near Hitec Metro',
      brand: 'Apple',
      color: 'Navy Blue',
      model: 'iPhone 15 Pro',
      timestamp: lostTime,
      latitude: 17.4486,
      longitude: 78.3808,
      textEmbedding: computeTextEmbedding('Midnight Navy iPhone 15 Pro Electronics Apple clear case'),
      images: [imgA],
    },
    {
      id: 'f1',
      title: 'Dark Blue Apple Smartphone',
      category: 'Electronics',
      description: 'Found Apple iPhone 15 Pro in transparent case near Metro counter',
      brand: 'Apple',
      color: 'Navy Blue',
      model: 'iPhone 15 Pro',
      timestamp: foundTime,
      latitude: 17.449,
      longitude: 78.3812,
      textEmbedding: computeTextEmbedding('Dark Blue Apple Smartphone Electronics iPhone 15 Pro transparent case'),
      images: [imgB],
    }
  );

  assert.ok(strong.confidenceScore >= 75, `Expected >= 75% match, got ${strong.confidenceScore}`);
  assert.ok(
    strong.confidenceBand === 'Very strong potential match' ||
      strong.confidenceBand === 'Strong potential match'
  );
});

test('End-to-end 7-Agent pipeline: matching, ownership verification, fraud detection, and escalation', async () => {
  const db = await initDatabase(':memory:');
  const pw = await bcrypt.hash('TestPass123!', 8);

  const ownerId = uuidv4();
  const finderId = uuidv4();
  await db.execute(
    `INSERT INTO users (id, name, email, password_hash, role, is_verified) VALUES ($1, 'Owner', 'o@test.dev', $2, 'owner', 1)`,
    [ownerId, pw]
  );
  await db.execute(
    `INSERT INTO users (id, name, email, password_hash, role, is_verified) VALUES ($1, 'Finder', 'f@test.dev', $2, 'finder', 1)`,
    [finderId, pw]
  );

  const lostId = uuidv4();
  const foundId = uuidv4();

  await db.execute(
    `INSERT INTO lost_items (id, user_id, title, category, description, brand, color, model, serial_number_enc, last_seen_at, latitude, longitude, location_name)
     VALUES ($1, $2, 'Navy iPhone 15 Pro', 'Electronics', 'Lost Apple iPhone 15 Pro in clear case at Metro', 'Apple', 'Navy Blue', 'iPhone 15 Pro', $3, $4, 17.4486, 78.3808, 'Hitec Metro')`,
    [lostId, ownerId, encryptSensitive('IMEI-8842'), new Date(Date.now() - 4 * 3600 * 1000).toISOString()]
  );

  await db.execute(
    `INSERT INTO found_items (id, user_id, title, category, description, brand, color, model, private_identifying_details_enc, found_at, latitude, longitude, location_name)
     VALUES ($1, $2, 'Dark Blue Apple iPhone 15 Pro', 'Electronics', 'Found Apple smartphone in transparent case at Metro', 'Apple', 'Navy Blue', 'iPhone 15 Pro', $3, $4, 17.4489, 78.381, 'Hitec Metro Desk')`,
    [
      foundId,
      finderId,
      encryptSensitive('Astronaut sticker inside case and dog wallpaper, IMEI 8842'),
      new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    ]
  );

  await runItemAnalysisAgent('lost', lostId);
  await runItemAnalysisAgent('found', foundId);

  const matches = await db.query<Record<string, any>>(
    `SELECT * FROM ai_matches WHERE lost_item_id = $1 AND found_item_id = $2`,
    [lostId, foundId]
  );
  assert.equal(matches.length, 1);
  const match = matches[0];
  assert.ok(match.confidence_score >= 60, `Expected high confidence match, got ${match.confidence_score}`);

  const questions = await db.query<Record<string, any>>(
    `SELECT id, question_text FROM verification_questions WHERE match_id = $1`,
    [match.id]
  );
  assert.ok(questions.length >= 2, 'Expected OwnershipVerificationAgent to generate questions');

  // Test wrong answers -> rejected
  const wrongRes = await evaluateOwnershipClaim(
    match.id,
    ownerId,
    questions.map((q) => ({ questionId: q.id, answer: 'Purple cat sticker and Samsung Galaxy S21' }))
  );
  assert.equal(wrongRes.decision, 'rejected');

  // Test accurate owner answers -> verified
  const goodScore = scoreVerificationAnswer(
    'Astronaut sticker inside case and dog wallpaper IMEI 8842',
    'There is an astronaut sticker inside the case and a dog wallpaper, IMEI ends 8842'
  );
  assert.ok(goodScore >= 0.6);

  const verifiedRes = await evaluateOwnershipClaim(
    match.id,
    ownerId,
    questions.map((q) => ({
      questionId: q.id,
      answer: 'Apple iPhone 15 Pro IMEI 8842 with astronaut sticker inside clear case and dog wallpaper at Hitec Metro',
    }))
  );
  assert.equal(verifiedRes.decision, 'verified');

  // Test FraudDetectionAgent flags duplicate image hash
  const dupId = uuidv4();
  await db.execute(
    `INSERT INTO item_images (id, item_type, item_id, file_path, perceptual_hash) VALUES ($1, 'lost', $2, '/uploads/test.png', 'deadbeef12345678')`,
    [uuidv4(), lostId]
  );
  const fraudCheck = await runFraudDetectionAgent({
    targetType: 'found_item',
    targetId: dupId,
    userId: finderId,
    title: 'Suspicious item',
    description: 'Contact me via https://scam.example.com and wire money',
    perceptualHashes: ['deadbeef12345678'],
  });
  assert.equal(fraudCheck.flagged, true);
  assert.equal(fraudCheck.severity, 'critical');

  await db.close();
});
