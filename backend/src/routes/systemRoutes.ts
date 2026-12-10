import { Router } from 'express';
import { getDb } from '../db/index.js';

export const systemRouter = Router();

systemRouter.get('/stats', async (_req, res) => {
  try {
    const db = getDb();
    const [lost, found, matches, returned] = await Promise.all([
      db.queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM lost_items`),
      db.queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM found_items`),
      db.queryOne<{ cnt: number }>(`SELECT COUNT(*) as cnt FROM ai_matches`),
      db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*) as cnt FROM recovery_requests WHERE status IN ('Item Returned', 'Case Closed')`
      ),
    ]);
    res.json({
      lostReports: Number(lost?.cnt || 0),
      foundReports: Number(found?.cnt || 0),
      aiMatches: Number(matches?.cnt || 0),
      itemsRecovered: Number(returned?.cnt || 0),
      autonomousAgentsActive: 7,
    });
  } catch (err) {
    console.error('System stats error:', err);
    res.status(500).json({ error: 'Failed to load platform stats' });
  }
});

systemRouter.get('/ai-status', (_req, res) => {
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasSmtp = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
  const hasTwilio = Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
  const hasGoogleOAuth = Boolean(process.env.GOOGLE_CLIENT_ID);

  res.json({
    databaseClient: process.env.DATABASE_CLIENT === 'postgres' && process.env.DATABASE_URL ? 'postgres-postgis-pgvector' : 'sqlite-local',
    visionProvider: hasOpenAI ? 'openai-gpt4o-mini-vision' : 'local-sharp-cv-dhash-color-histogram',
    nlpEmbeddingProvider: hasOpenAI ? 'openai-hybrid' : 'local-128d-semantic-concept-embeddings',
    externalAiConfigured: hasOpenAI || hasGemini,
    emailDelivery: hasSmtp ? 'smtp-live' : 'in-app-outbox-log',
    smsDelivery: hasTwilio ? 'twilio-live' : 'in-app-outbox-log',
    googleOAuth: hasGoogleOAuth ? 'google-live' : 'dev-preview-only',
    demoModeEnabled: process.env.ENABLE_DEMO_SEED === 'true',
  });
});
