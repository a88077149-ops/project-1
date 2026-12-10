import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import { v4 as uuidv4 } from 'uuid';
import { initDatabase, getDb } from './index.js';
import { encryptSensitive, hashIdentifier } from '../utils/crypto.js';
import { analyzeImageBuffer } from '../ai/visionService.js';
import { runItemAnalysisAgent } from '../agents/orchestrator.js';

async function createSampleImage(filename: string, svgMarkup: string): Promise<Buffer> {
  const uploadDir = path.resolve(process.cwd(), 'uploads');
  fs.mkdirSync(uploadDir, { recursive: true });
  const buffer = await sharp(Buffer.from(svgMarkup)).png().toBuffer();
  fs.writeFileSync(path.join(uploadDir, filename), buffer);
  return buffer;
}

export async function seedDemoDataIfEmpty(): Promise<void> {
  const db = getDb();
  const existingUsers = await db.queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM users`);
  if (Number(existingUsers?.cnt || 0) > 0) return;

  console.log('[DEMO SEED] Populating demo environment accounts and sample reports...');
  const passwordHash = await bcrypt.hash('DemoPass123!', 10);
  const now = new Date().toISOString();

  const ownerId = uuidv4();
  const finderId = uuidv4();
  const adminId = uuidv4();

  await db.execute(
    `INSERT INTO users (id, name, email, phone_hash, phone_enc, password_hash, role, auth_provider, is_verified, preferred_language, consent_accepted_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'owner', 'email', 1, 'en', $7)`,
    [
      ownerId,
      'Aarav Sharma (Demo Owner)',
      'owner@findit.demo',
      hashIdentifier('+919876543210'),
      encryptSensitive('+919876543210'),
      passwordHash,
      now,
    ]
  );

  await db.execute(
    `INSERT INTO users (id, name, email, phone_hash, phone_enc, password_hash, role, auth_provider, is_verified, preferred_language, consent_accepted_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'finder', 'email', 1, 'en', $7)`,
    [
      finderId,
      'Priya Nair (Demo Finder)',
      'finder@findit.demo',
      hashIdentifier('+919876500001'),
      encryptSensitive('+919876500001'),
      passwordHash,
      now,
    ]
  );

  await db.execute(
    `INSERT INTO users (id, name, email, password_hash, role, auth_provider, is_verified, preferred_language, consent_accepted_at)
     VALUES ($1, $2, $3, $4, 'admin', 'email', 1, 'en', $5)`,
    [adminId, 'Platform Admin (Demo)', 'admin@findit.demo', passwordHash, now]
  );

  // Generate sample visual PNGs for realistic CV matching
  const lostPhoneImg = await createSampleImage(
    'demo_lost_iphone.png',
    `<svg width="320" height="240" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="240" fill="#e2e8f0"/><rect x="110" y="30" width="100" height="180" rx="16" fill="#182d5c"/><circle cx="135" cy="58" r="8" fill="#0f172a"/><circle cx="155" cy="58" r="8" fill="#0f172a"/><circle cx="145" cy="76" r="8" fill="#0f172a"/></svg>`
  );
  const foundPhoneImg = await createSampleImage(
    'demo_found_iphone.png',
    `<svg width="320" height="240" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="240" fill="#cbd5e1"/><rect x="108" y="28" width="104" height="184" rx="16" fill="#1b3163"/><circle cx="135" cy="58" r="8" fill="#0f172a"/><circle cx="155" cy="58" r="8" fill="#0f172a"/><circle cx="145" cy="76" r="8" fill="#0f172a"/></svg>`
  );
  const lostWalletImg = await createSampleImage(
    'demo_lost_wallet.png',
    `<svg width="320" height="240" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="240" fill="#f1f5f9"/><rect x="65" y="65" width="190" height="115" rx="12" fill="#7e4e30"/><rect x="75" y="75" width="170" height="95" rx="8" fill="none" stroke="#d7af40" stroke-width="2" stroke-dasharray="6 4"/></svg>`
  );

  // Lost Item 1: Navy Blue iPhone 15 Pro near Hitec City Metro
  const lost1Id = uuidv4();
  const hoursAgo6 = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
  await db.execute(
    `INSERT INTO lost_items (id, user_id, title, category, description, brand, color, model, identifying_features, private_identifying_details_enc, serial_number_enc, last_seen_at, latitude, longitude, location_name, reward_info, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'Report Submitted')`,
    [
      lost1Id,
      ownerId,
      'Midnight Navy iPhone 15 Pro',
      'Electronics',
      'Lost my midnight navy Apple iPhone 15 Pro in a clear MagSafe case near Hitec City Metro concourse.',
      'Apple',
      'Navy Blue',
      'iPhone 15 Pro',
      'Clear case with small astronaut sticker inside',
      encryptSensitive('Astronaut sticker inside clear case, wallpaper is golden retriever dog, last 4 IMEI 8842'),
      encryptSensitive('IMEI-XXXX-XXXX-8842'),
      hoursAgo6,
      17.4486,
      78.3808,
      'Hitec City Metro Station, Hyderabad',
      '₹2,000 Gratitude Reward',
    ]
  );
  const cvLost1 = await analyzeImageBuffer(lostPhoneImg, 'Apple iPhone 15 Pro Navy Blue');
  await db.execute(
    `INSERT INTO item_images (id, item_type, item_id, file_path, original_name, mime_type, width, height, dominant_colors, perceptual_hash, visual_vector, ai_labels)
     VALUES ($1,'lost',$2,'/uploads/demo_lost_iphone.png','demo_lost_iphone.png','image/png',$3,$4,$5,$6,$7,$8)`,
    [
      uuidv4(),
      lost1Id,
      cvLost1.width,
      cvLost1.height,
      JSON.stringify(cvLost1.dominantColors),
      cvLost1.perceptualHash,
      JSON.stringify(cvLost1.visualVector),
      JSON.stringify(cvLost1.aiLabels),
    ]
  );

  // Lost Item 2: Brown Leather Wallet
  const lost2Id = uuidv4();
  const hoursAgo20 = new Date(Date.now() - 20 * 3600 * 1000).toISOString();
  await db.execute(
    `INSERT INTO lost_items (id, user_id, title, category, description, brand, color, model, identifying_features, private_identifying_details_enc, last_seen_at, latitude, longitude, location_name, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'Report Submitted')`,
    [
      lost2Id,
      ownerId,
      'Brown Fossil Leather Bifold Wallet',
      'Wallets & Bags',
      'Brown genuine leather wallet with gold stitching lost outside Jubilee Hills Coffee House.',
      'Fossil',
      'Brown',
      'Derrick Bifold',
      'Gold inner monogram',
      encryptSensitive('Embossed initials A.S. inside left flap and metro smart card ending 4419'),
      hoursAgo20,
      17.4318,
      78.4071,
      'Jubilee Hills Check Post, Hyderabad',
    ]
  );
  const cvLost2 = await analyzeImageBuffer(lostWalletImg, 'Brown Fossil Leather Wallet');
  await db.execute(
    `INSERT INTO item_images (id, item_type, item_id, file_path, original_name, mime_type, width, height, dominant_colors, perceptual_hash, visual_vector, ai_labels)
     VALUES ($1,'lost',$2,'/uploads/demo_lost_wallet.png','demo_lost_wallet.png','image/png',$3,$4,$5,$6,$7,$8)`,
    [
      uuidv4(),
      lost2Id,
      cvLost2.width,
      cvLost2.height,
      JSON.stringify(cvLost2.dominantColors),
      cvLost2.perceptualHash,
      JSON.stringify(cvLost2.visualVector),
      JSON.stringify(cvLost2.aiLabels),
    ]
  );

  // Found Item 1: Matching Dark Blue Apple Smartphone near Cyber Towers / Hitec City
  const found1Id = uuidv4();
  const hoursAgo3 = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
  await db.execute(
    `INSERT INTO found_items (id, user_id, title, category, description, brand, color, model, private_identifying_details_enc, found_at, latitude, longitude, location_name, custody_status, authority_details, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'handed_to_authority','Hitec City Metro Security Desk','Report Submitted')`,
    [
      found1Id,
      finderId,
      'Dark Blue Apple Smartphone in Transparent Cover',
      'Electronics',
      'Found a dark navy blue Apple iPhone 15 Pro inside a transparent MagSafe cover on the ticket counter bench.',
      'Apple',
      'Navy Blue',
      'iPhone 15 Pro',
      encryptSensitive('Has a small astronaut sticker tucked inside the clear case and golden retriever dog lockscreen wallpaper; IMEI ends 8842'),
      hoursAgo3,
      17.4492,
      78.3814,
      'Hitec City Metro Ticket Counter, Hyderabad',
    ]
  );
  const cvFound1 = await analyzeImageBuffer(foundPhoneImg, 'Dark Blue Apple Smartphone');
  await db.execute(
    `INSERT INTO item_images (id, item_type, item_id, file_path, original_name, mime_type, width, height, dominant_colors, perceptual_hash, visual_vector, ai_labels)
     VALUES ($1,'found',$2,'/uploads/demo_found_iphone.png','demo_found_iphone.png','image/png',$3,$4,$5,$6,$7,$8)`,
    [
      uuidv4(),
      found1Id,
      cvFound1.width,
      cvFound1.height,
      JSON.stringify(cvFound1.dominantColors),
      cvFound1.perceptualHash,
      JSON.stringify(cvFound1.visualVector),
      JSON.stringify(cvFound1.aiLabels),
    ]
  );

  await runItemAnalysisAgent('lost', lost1Id);
  await runItemAnalysisAgent('lost', lost2Id);
  await runItemAnalysisAgent('found', found1Id);

  console.log('[DEMO SEED] Seed completed successfully.');
}

// Allow running directly: npm run seed
if (process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js')) {
  initDatabase()
    .then(() => seedDemoDataIfEmpty())
    .then(() => process.exit(0))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
