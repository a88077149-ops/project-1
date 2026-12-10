import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import pg from 'pg';

const require = createRequire(import.meta.url);

export interface DBAdapter {
  client: 'sqlite' | 'postgres';
  query<T = Record<string, any>>(sql: string, params?: any[]): Promise<T[]>;
  queryOne<T = Record<string, any>>(sql: string, params?: any[]): Promise<T | null>;
  execute(sql: string, params?: any[]): Promise<{ changes: number }>;
  execRaw(sql: string): Promise<void>;
  close(): Promise<void>;
}

const SQLITE_SCHEMA = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE,
  phone_hash TEXT UNIQUE,
  phone_enc TEXT,
  password_hash TEXT,
  role TEXT NOT NULL CHECK (role IN ('owner', 'finder', 'admin')),
  auth_provider TEXT NOT NULL DEFAULT 'email' CHECK (auth_provider IN ('email', 'phone', 'google')),
  google_sub TEXT UNIQUE,
  is_verified INTEGER NOT NULL DEFAULT 0,
  preferred_language TEXT NOT NULL DEFAULT 'en',
  consent_accepted_at TEXT,
  is_suspended INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS otp_codes (
  id TEXT PRIMARY KEY,
  target TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'phone')),
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS lost_items (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  is_anonymous INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  ai_generated_description TEXT,
  brand TEXT,
  color TEXT,
  model TEXT,
  identifying_features TEXT,
  private_identifying_details_enc TEXT,
  serial_number_enc TEXT,
  last_seen_at TEXT NOT NULL,
  latitude REAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  location_name TEXT,
  contact_preference TEXT NOT NULL DEFAULT 'in_app',
  reward_info TEXT,
  status TEXT NOT NULL DEFAULT 'Report Submitted',
  text_embedding TEXT DEFAULT '[]',
  vision_tags TEXT DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS found_items (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  is_anonymous INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  ai_generated_description TEXT,
  brand TEXT,
  color TEXT,
  model TEXT,
  public_summary TEXT,
  private_identifying_details_enc TEXT,
  found_at TEXT NOT NULL,
  latitude REAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  location_name TEXT,
  custody_status TEXT NOT NULL DEFAULT 'safely_stored' CHECK (custody_status IN ('safely_stored', 'handed_to_authority')),
  authority_details TEXT,
  status TEXT NOT NULL DEFAULT 'Report Submitted',
  text_embedding TEXT DEFAULT '[]',
  vision_tags TEXT DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS item_images (
  id TEXT PRIMARY KEY,
  item_type TEXT NOT NULL CHECK (item_type IN ('lost', 'found')),
  item_id TEXT NOT NULL,
  file_path TEXT NOT NULL,
  original_name TEXT,
  mime_type TEXT,
  width INTEGER,
  height INTEGER,
  dominant_colors TEXT DEFAULT '[]',
  perceptual_hash TEXT,
  visual_vector TEXT DEFAULT '[]',
  ai_labels TEXT DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ai_matches (
  id TEXT PRIMARY KEY,
  lost_item_id TEXT NOT NULL REFERENCES lost_items(id) ON DELETE CASCADE,
  found_item_id TEXT NOT NULL REFERENCES found_items(id) ON DELETE CASCADE,
  confidence_score REAL NOT NULL CHECK (confidence_score BETWEEN 0 AND 100),
  confidence_band TEXT NOT NULL,
  image_similarity REAL NOT NULL DEFAULT 0,
  text_similarity REAL NOT NULL DEFAULT 0,
  category_similarity REAL NOT NULL DEFAULT 0,
  location_similarity REAL NOT NULL DEFAULT 0,
  time_similarity REAL NOT NULL DEFAULT 0,
  distance_km REAL,
  explanation TEXT NOT NULL,
  ai_mode TEXT NOT NULL DEFAULT 'local-cv-nlp',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verification_started', 'verified', 'rejected', 'admin_review', 'closed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (lost_item_id, found_item_id)
);

CREATE TABLE IF NOT EXISTS verification_questions (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES ai_matches(id) ON DELETE CASCADE,
  question_text TEXT NOT NULL,
  question_type TEXT NOT NULL DEFAULT 'identifying_mark',
  expected_hint_enc TEXT NOT NULL,
  weight REAL NOT NULL DEFAULT 1.0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS verification_answers (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES ai_matches(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES verification_questions(id) ON DELETE CASCADE,
  claimant_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answer_enc TEXT NOT NULL,
  similarity_score REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'escalated', 'rejected')),
  reviewed_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app', 'email', 'sms')),
  type TEXT NOT NULL,
  related_match_id TEXT REFERENCES ai_matches(id) ON DELETE SET NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  delivery_status TEXT NOT NULL DEFAULT 'delivered',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS recovery_requests (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL UNIQUE REFERENCES ai_matches(id) ON DELETE CASCADE,
  claimant_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  finder_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Ownership Verification Pending',
  verification_confidence REAL DEFAULT 0,
  pickup_point_name TEXT,
  pickup_point_lat REAL,
  pickup_point_lng REAL,
  scheduled_at TEXT,
  qr_token TEXT UNIQUE,
  owner_confirmed INTEGER NOT NULL DEFAULT 0,
  finder_confirmed INTEGER NOT NULL DEFAULT 0,
  admin_approved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  recovery_id TEXT NOT NULL REFERENCES recovery_requests(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_alias TEXT NOT NULL,
  body_enc TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS recovery_history (
  id TEXT PRIMARY KEY,
  recovery_id TEXT NOT NULL REFERENCES recovery_requests(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fraud_reports (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL CHECK (target_type IN ('lost_item', 'found_item', 'claim', 'user')),
  target_id TEXT NOT NULL,
  reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  agent_confidence REAL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved', 'dismissed')),
  resolution_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_logs (
  id TEXT PRIMARY KEY,
  admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  details TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS agent_executions (
  id TEXT PRIMARY KEY,
  agent_name TEXT NOT NULL,
  trigger_event TEXT NOT NULL,
  target_id TEXT,
  status TEXT NOT NULL,
  requires_human_approval INTEGER NOT NULL DEFAULT 0,
  summary TEXT NOT NULL,
  metadata TEXT DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_lost_items_category ON lost_items(category);
CREATE INDEX IF NOT EXISTS idx_found_items_category ON found_items(category);
CREATE INDEX IF NOT EXISTS idx_item_images_item ON item_images(item_type, item_id);
CREATE INDEX IF NOT EXISTS idx_ai_matches_score ON ai_matches(confidence_score DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_messages_recovery ON messages(recovery_id, created_at);
CREATE INDEX IF NOT EXISTS idx_fraud_status ON fraud_reports(status, severity);
`;

function convertPgToSqlitePlaceholders(sql: string): string {
  return sql.replace(/\$(\d+)/g, '?');
}

function normalizeParams(params: any[] = []): any[] {
  return params.map((p) => {
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (p === undefined) return null;
    if (p !== null && typeof p === 'object' && !(p instanceof Buffer)) {
      return JSON.stringify(p);
    }
    return p;
  });
}

let singletonDb: DBAdapter | null = null;

export async function initDatabase(customSqlitePath?: string): Promise<DBAdapter> {
  if (singletonDb && !customSqlitePath) {
    return singletonDb;
  }

  const usePostgres =
    process.env.DATABASE_CLIENT === 'postgres' && Boolean(process.env.DATABASE_URL) && !customSqlitePath;

  if (usePostgres) {
    const pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
    });
    const schemaPath = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'schema.sql');
    if (fs.existsSync(schemaPath)) {
      const schemaSql = fs.readFileSync(schemaPath, 'utf8');
      await pool.query(schemaSql);
    }
    const adapter: DBAdapter = {
      client: 'postgres',
      async query<T>(sql: string, params: any[] = []): Promise<T[]> {
        const res = await pool.query(sql, params);
        return res.rows as T[];
      },
      async queryOne<T>(sql: string, params: any[] = []): Promise<T | null> {
        const res = await pool.query(sql, params);
        return (res.rows[0] as T) || null;
      },
      async execute(sql: string, params: any[] = []) {
        const res = await pool.query(sql, params);
        return { changes: res.rowCount ?? 0 };
      },
      async execRaw(sql: string) {
        await pool.query(sql);
      },
      async close() {
        await pool.end();
      },
    };
    singletonDb = adapter;
    return adapter;
  }

  const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
  const dbPath = customSqlitePath || process.env.SQLITE_PATH || './data/findit.db';
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }
  const sqlite = new DatabaseSync(dbPath === ':memory:' ? ':memory:' : path.resolve(dbPath));
  sqlite.exec(SQLITE_SCHEMA);

  const adapter: DBAdapter = {
    client: 'sqlite',
    async query<T>(sql: string, params: any[] = []): Promise<T[]> {
      const converted = convertPgToSqlitePlaceholders(sql);
      const stmt = sqlite.prepare(converted);
      return stmt.all(...normalizeParams(params)) as T[];
    },
    async queryOne<T>(sql: string, params: any[] = []): Promise<T | null> {
      const converted = convertPgToSqlitePlaceholders(sql);
      const stmt = sqlite.prepare(converted);
      const row = stmt.get(...normalizeParams(params)) as T | undefined;
      return row ?? null;
    },
    async execute(sql: string, params: any[] = []) {
      const converted = convertPgToSqlitePlaceholders(sql);
      const stmt = sqlite.prepare(converted);
      const info = stmt.run(...normalizeParams(params));
      return { changes: Number(info.changes ?? 0) };
    },
    async execRaw(sql: string) {
      sqlite.exec(sql);
    },
    async close() {
      sqlite.close();
      if (!customSqlitePath) {
        singletonDb = null;
      }
    },
  };

  singletonDb = adapter;
  return adapter;
}

export function getDb(): DBAdapter {
  if (!singletonDb) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return singletonDb;
}
