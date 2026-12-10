-- FindIt AI Production PostgreSQL Schema
-- Requires PostgreSQL 16+ with PostGIS and pgvector extensions

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "postgis";
CREATE EXTENSION IF NOT EXISTS "vector";

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(120) NOT NULL,
  email VARCHAR(255) UNIQUE,
  phone_hash VARCHAR(128) UNIQUE,
  phone_enc TEXT,
  password_hash TEXT,
  role VARCHAR(20) NOT NULL CHECK (role IN ('owner', 'finder', 'admin')),
  auth_provider VARCHAR(30) NOT NULL DEFAULT 'email' CHECK (auth_provider IN ('email', 'phone', 'google')),
  google_sub VARCHAR(255) UNIQUE,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  preferred_language VARCHAR(10) NOT NULL DEFAULT 'en',
  consent_accepted_at TIMESTAMPTZ,
  is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS otp_codes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  target VARCHAR(255) NOT NULL,
  channel VARCHAR(10) NOT NULL CHECK (channel IN ('email', 'phone')),
  code_hash VARCHAR(128) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lost_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
  title VARCHAR(180) NOT NULL,
  category VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  ai_generated_description TEXT,
  brand VARCHAR(100),
  color VARCHAR(80),
  model VARCHAR(120),
  identifying_features TEXT,
  private_identifying_details_enc TEXT,
  serial_number_enc TEXT,
  last_seen_at TIMESTAMPTZ NOT NULL,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  location_geo GEOGRAPHY(POINT, 4326),
  location_name VARCHAR(255),
  contact_preference VARCHAR(40) NOT NULL DEFAULT 'in_app',
  reward_info VARCHAR(180),
  status VARCHAR(40) NOT NULL DEFAULT 'Report Submitted',
  text_embedding vector(128),
  vision_tags JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS found_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
  title VARCHAR(180) NOT NULL,
  category VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  ai_generated_description TEXT,
  brand VARCHAR(100),
  color VARCHAR(80),
  model VARCHAR(120),
  public_summary TEXT,
  private_identifying_details_enc TEXT,
  found_at TIMESTAMPTZ NOT NULL,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  location_geo GEOGRAPHY(POINT, 4326),
  location_name VARCHAR(255),
  custody_status VARCHAR(40) NOT NULL DEFAULT 'safely_stored' CHECK (custody_status IN ('safely_stored', 'handed_to_authority')),
  authority_details VARCHAR(255),
  status VARCHAR(40) NOT NULL DEFAULT 'Report Submitted',
  text_embedding vector(128),
  vision_tags JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS item_images (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  item_type VARCHAR(10) NOT NULL CHECK (item_type IN ('lost', 'found')),
  item_id UUID NOT NULL,
  file_path TEXT NOT NULL,
  original_name VARCHAR(255),
  mime_type VARCHAR(80),
  width INTEGER,
  height INTEGER,
  dominant_colors JSONB DEFAULT '[]'::jsonb,
  perceptual_hash VARCHAR(128),
  visual_vector JSONB DEFAULT '[]'::jsonb,
  ai_labels JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_matches (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  lost_item_id UUID NOT NULL REFERENCES lost_items(id) ON DELETE CASCADE,
  found_item_id UUID NOT NULL REFERENCES found_items(id) ON DELETE CASCADE,
  confidence_score DOUBLE PRECISION NOT NULL CHECK (confidence_score BETWEEN 0 AND 100),
  confidence_band VARCHAR(40) NOT NULL,
  image_similarity DOUBLE PRECISION NOT NULL DEFAULT 0,
  text_similarity DOUBLE PRECISION NOT NULL DEFAULT 0,
  category_similarity DOUBLE PRECISION NOT NULL DEFAULT 0,
  location_similarity DOUBLE PRECISION NOT NULL DEFAULT 0,
  time_similarity DOUBLE PRECISION NOT NULL DEFAULT 0,
  distance_km DOUBLE PRECISION,
  explanation TEXT NOT NULL,
  ai_mode VARCHAR(40) NOT NULL DEFAULT 'local-cv-nlp',
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verification_started', 'verified', 'rejected', 'admin_review', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (lost_item_id, found_item_id)
);

CREATE TABLE IF NOT EXISTS verification_questions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  match_id UUID NOT NULL REFERENCES ai_matches(id) ON DELETE CASCADE,
  question_text TEXT NOT NULL,
  question_type VARCHAR(40) NOT NULL DEFAULT 'identifying_mark',
  expected_hint_enc TEXT NOT NULL,
  weight DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS verification_answers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  match_id UUID NOT NULL REFERENCES ai_matches(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES verification_questions(id) ON DELETE CASCADE,
  claimant_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answer_enc TEXT NOT NULL,
  similarity_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'escalated', 'rejected')),
  reviewed_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(180) NOT NULL,
  message TEXT NOT NULL,
  channel VARCHAR(20) NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app', 'email', 'sms')),
  type VARCHAR(40) NOT NULL,
  related_match_id UUID REFERENCES ai_matches(id) ON DELETE SET NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  delivery_status VARCHAR(30) NOT NULL DEFAULT 'delivered',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recovery_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  match_id UUID NOT NULL UNIQUE REFERENCES ai_matches(id) ON DELETE CASCADE,
  claimant_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  finder_id UUID REFERENCES users(id) ON DELETE SET NULL,
  status VARCHAR(50) NOT NULL DEFAULT 'Ownership Verification Pending',
  verification_confidence DOUBLE PRECISION DEFAULT 0,
  pickup_point_name VARCHAR(200),
  pickup_point_lat DOUBLE PRECISION,
  pickup_point_lng DOUBLE PRECISION,
  scheduled_at TIMESTAMPTZ,
  qr_token VARCHAR(128) UNIQUE,
  owner_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  finder_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  admin_approved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recovery_id UUID NOT NULL REFERENCES recovery_requests(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_alias VARCHAR(60) NOT NULL,
  body_enc TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recovery_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recovery_id UUID NOT NULL REFERENCES recovery_requests(id) ON DELETE CASCADE,
  status VARCHAR(50) NOT NULL,
  actor_role VARCHAR(30) NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fraud_reports (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  target_type VARCHAR(20) NOT NULL CHECK (target_type IN ('lost_item', 'found_item', 'claim', 'user')),
  target_id UUID NOT NULL,
  reporter_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  severity VARCHAR(20) NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  agent_confidence DOUBLE PRECISION DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved', 'dismissed')),
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  admin_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(100) NOT NULL,
  target_type VARCHAR(40),
  target_id UUID,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agent_executions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  agent_name VARCHAR(80) NOT NULL,
  trigger_event VARCHAR(80) NOT NULL,
  target_id UUID,
  status VARCHAR(20) NOT NULL,
  requires_human_approval BOOLEAN NOT NULL DEFAULT FALSE,
  summary TEXT NOT NULL,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lost_items_category ON lost_items(category);
CREATE INDEX IF NOT EXISTS idx_lost_items_geo ON lost_items USING GIST(location_geo);
CREATE INDEX IF NOT EXISTS idx_found_items_category ON found_items(category);
CREATE INDEX IF NOT EXISTS idx_found_items_geo ON found_items USING GIST(location_geo);
CREATE INDEX IF NOT EXISTS idx_ai_matches_score ON ai_matches(confidence_score DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_messages_recovery ON messages(recovery_id, created_at);
CREATE INDEX IF NOT EXISTS idx_fraud_status ON fraud_reports(status, severity);
