import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { decryptSensitive, encryptSensitive, hashIdentifier } from '../utils/crypto.js';
import { requireAuth, signAuthToken } from '../middleware/auth.js';

export const authRouter = Router();

const registerSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email().optional(),
  phone: z.string().min(7).max(20).optional(),
  password: z.string().min(6).max(100),
  role: z.enum(['owner', 'finder']).default('owner'),
  preferredLanguage: z.enum(['en', 'te', 'hi']).default('en'),
  consentAccepted: z.literal(true, {
    errorMap: () => ({ message: 'Privacy & data processing consent must be accepted.' }),
  }),
});

authRouter.post('/register', async (req, res) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data' });
      return;
    }
    const { name, email, phone, password, role, preferredLanguage } = parsed.data;
    if (!email && !phone) {
      res.status(400).json({ error: 'Either email or phone number is required.' });
      return;
    }

    const db = getDb();
    if (email) {
      const existing = await db.queryOne(`SELECT id FROM users WHERE LOWER(email) = LOWER($1)`, [email]);
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
    }
    const phoneHash = phone ? hashIdentifier(phone) : null;
    if (phoneHash) {
      const existingPhone = await db.queryOne(`SELECT id FROM users WHERE phone_hash = $1`, [phoneHash]);
      if (existingPhone) {
        res.status(409).json({ error: 'An account with this phone number already exists.' });
        return;
      }
    }

    const id = uuidv4();
    const passwordHash = await bcrypt.hash(password, 10);
    await db.execute(
      `INSERT INTO users (id, name, email, phone_hash, phone_enc, password_hash, role, auth_provider, is_verified, preferred_language, consent_accepted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, $9, $10)`,
      [
        id,
        name.trim(),
        email ? email.toLowerCase() : null,
        phoneHash,
        phone ? encryptSensitive(phone) : null,
        passwordHash,
        role,
        email ? 'email' : 'phone',
        preferredLanguage,
        new Date().toISOString(),
      ]
    );

    const token = signAuthToken({ id, role });
    res.status(201).json({
      token,
      user: {
        id,
        name: name.trim(),
        email: email ? email.toLowerCase() : null,
        role,
        preferredLanguage,
        isVerified: true,
      },
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Failed to register user' });
  }
});

authRouter.post('/login', async (req, res) => {
  try {
    const schema = z.object({
      identifier: z.string().min(3),
      password: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Email/phone and password are required.' });
      return;
    }

    const { identifier, password } = parsed.data;
    const db = getDb();
    const isEmail = identifier.includes('@');
    const user = isEmail
      ? await db.queryOne<Record<string, any>>(`SELECT * FROM users WHERE LOWER(email) = LOWER($1)`, [
          identifier.trim(),
        ])
      : await db.queryOne<Record<string, any>>(`SELECT * FROM users WHERE phone_hash = $1`, [
          hashIdentifier(identifier),
        ]);

    if (!user || !user.password_hash) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }
    if (user.is_suspended) {
      res.status(403).json({ error: 'Account suspended. Contact platform administrator.' });
      return;
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    const token = signAuthToken({ id: user.id, role: user.role });
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        preferredLanguage: user.preferred_language || 'en',
        isVerified: Boolean(user.is_verified),
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

authRouter.post('/otp/request', async (req, res) => {
  try {
    const schema = z.object({
      target: z.string().min(5),
      channel: z.enum(['email', 'phone']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid target and channel (email|phone) are required.' });
      return;
    }

    const { target, channel } = parsed.data;
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const db = getDb();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await db.execute(
      `INSERT INTO otp_codes (id, target, channel, code_hash, expires_at, consumed)
       VALUES ($1, $2, $3, $4, $5, 0)`,
      [uuidv4(), target.trim().toLowerCase(), channel, hashIdentifier(code), expiresAt]
    );

    const isDevMode = process.env.NODE_ENV !== 'production';
    res.json({
      message: `OTP generated for ${channel}. Valid for 10 minutes.`,
      deliveryMode:
        channel === 'email' && process.env.SMTP_HOST
          ? 'smtp'
          : channel === 'phone' && process.env.TWILIO_ACCOUNT_SID
          ? 'twilio'
          : 'dev_preview',
      ...(isDevMode ? { devPreviewOtp: code } : {}),
    });
  } catch (err) {
    console.error('OTP request error:', err);
    res.status(500).json({ error: 'Failed to generate OTP' });
  }
});

authRouter.post('/otp/verify', async (req, res) => {
  try {
    const schema = z.object({
      target: z.string().min(5),
      channel: z.enum(['email', 'phone']),
      code: z.string().length(6),
      name: z.string().min(2).optional(),
      role: z.enum(['owner', 'finder']).default('owner'),
      consentAccepted: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Target, channel, and 6-digit OTP code are required.' });
      return;
    }

    const { target, channel, code, name, role, consentAccepted } = parsed.data;
    const normalizedTarget = target.trim().toLowerCase();
    const db = getDb();

    const otpRow = await db.queryOne<Record<string, any>>(
      `SELECT * FROM otp_codes WHERE target = $1 AND channel = $2 AND consumed = 0 ORDER BY created_at DESC LIMIT 1`,
      [normalizedTarget, channel]
    );

    if (!otpRow || otpRow.code_hash !== hashIdentifier(code)) {
      res.status(401).json({ error: 'Invalid OTP code.' });
      return;
    }
    if (new Date(otpRow.expires_at).getTime() < Date.now()) {
      res.status(401).json({ error: 'OTP code expired. Please request a new one.' });
      return;
    }

    await db.execute(`UPDATE otp_codes SET consumed = 1 WHERE id = $1`, [otpRow.id]);

    let user =
      channel === 'email'
        ? await db.queryOne<Record<string, any>>(`SELECT * FROM users WHERE LOWER(email) = LOWER($1)`, [
            normalizedTarget,
          ])
        : await db.queryOne<Record<string, any>>(`SELECT * FROM users WHERE phone_hash = $1`, [
            hashIdentifier(target),
          ]);

    if (!user) {
      if (!consentAccepted) {
        res.status(400).json({ error: 'Accept privacy consent to create a new account.' });
        return;
      }
      const newId = uuidv4();
      await db.execute(
        `INSERT INTO users (id, name, email, phone_hash, phone_enc, role, auth_provider, is_verified, preferred_language, consent_accepted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 'en', $8)`,
        [
          newId,
          name?.trim() || (channel === 'email' ? normalizedTarget.split('@')[0] : 'Verified User'),
          channel === 'email' ? normalizedTarget : null,
          channel === 'phone' ? hashIdentifier(target) : null,
          channel === 'phone' ? encryptSensitive(target) : null,
          role,
          channel,
          new Date().toISOString(),
        ]
      );
      user = await db.queryOne<Record<string, any>>(`SELECT * FROM users WHERE id = $1`, [newId]);
    } else {
      await db.execute(`UPDATE users SET is_verified = 1, updated_at = $1 WHERE id = $2`, [
        new Date().toISOString(),
        user.id,
      ]);
    }

    if (!user) {
      res.status(500).json({ error: 'User retrieval failed' });
      return;
    }

    const token = signAuthToken({ id: user.id, role: user.role });
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        preferredLanguage: user.preferred_language || 'en',
        isVerified: true,
      },
    });
  } catch (err) {
    console.error('OTP verify error:', err);
    res.status(500).json({ error: 'OTP verification failed' });
  }
});

authRouter.post('/google', async (req, res) => {
  try {
    const schema = z.object({
      idToken: z.string().optional(),
      devEmail: z.string().email().optional(),
      devName: z.string().optional(),
      role: z.enum(['owner', 'finder']).default('owner'),
      consentAccepted: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid Google sign-in payload' });
      return;
    }

    let email: string | null = null;
    let name: string | null = null;
    let sub: string | null = null;

    if (parsed.data.idToken && process.env.GOOGLE_CLIENT_ID) {
      const resp = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(parsed.data.idToken)}`
      );
      if (!resp.ok) {
        res.status(401).json({ error: 'Invalid Google ID token' });
        return;
      }
      const info = (await resp.json()) as any;
      if (info.aud !== process.env.GOOGLE_CLIENT_ID) {
        res.status(401).json({ error: 'Google token audience mismatch' });
        return;
      }
      email = info.email;
      name = info.name || info.email?.split('@')[0];
      sub = info.sub;
    } else if (process.env.NODE_ENV !== 'production' && parsed.data.devEmail) {
      email = parsed.data.devEmail.toLowerCase();
      name = parsed.data.devName || email.split('@')[0];
      sub = `dev-google-${hashIdentifier(email).slice(0, 16)}`;
    } else {
      res.status(501).json({
        error: 'Google OAuth requires GOOGLE_CLIENT_ID in production configuration.',
      });
      return;
    }

    const db = getDb();
    let user = await db.queryOne<Record<string, any>>(
      `SELECT * FROM users WHERE google_sub = $1 OR LOWER(email) = LOWER($2)`,
      [sub, email]
    );

    if (!user) {
      const id = uuidv4();
      await db.execute(
        `INSERT INTO users (id, name, email, role, auth_provider, google_sub, is_verified, preferred_language, consent_accepted_at)
         VALUES ($1, $2, $3, $4, 'google', $5, 1, 'en', $6)`,
        [id, name, email, parsed.data.role, sub, new Date().toISOString()]
      );
      user = await db.queryOne<Record<string, any>>(`SELECT * FROM users WHERE id = $1`, [id]);
    }

    if (!user || user.is_suspended) {
      res.status(403).json({ error: 'Account unavailable' });
      return;
    }

    const token = signAuthToken({ id: user.id, role: user.role });
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        preferredLanguage: user.preferred_language || 'en',
        isVerified: true,
      },
    });
  } catch (err) {
    console.error('Google auth error:', err);
    res.status(500).json({ error: 'Google authentication failed' });
  }
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const db = getDb();
  const row = await db.queryOne<Record<string, any>>(
    `SELECT id, name, email, phone_enc, role, auth_provider, is_verified, preferred_language, consent_accepted_at, created_at
     FROM users WHERE id = $1`,
    [req.user!.id]
  );
  if (!row) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const phone = decryptSensitive(row.phone_enc);
  res.json({
    id: row.id,
    name: row.name,
    email: row.email,
    maskedPhone: phone ? `${phone.slice(0, 3)}****${phone.slice(-3)}` : null,
    role: row.role,
    authProvider: row.auth_provider,
    isVerified: Boolean(row.is_verified),
    preferredLanguage: row.preferred_language || 'en',
    consentAcceptedAt: row.consent_accepted_at,
    createdAt: row.created_at,
  });
});

authRouter.put('/me', requireAuth, async (req, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120).optional(),
    preferredLanguage: z.enum(['en', 'te', 'hi']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile update payload' });
    return;
  }
  const db = getDb();
  await db.execute(
    `UPDATE users SET name = COALESCE($1, name), preferred_language = COALESCE($2, preferred_language), updated_at = $3 WHERE id = $4`,
    [parsed.data.name ?? null, parsed.data.preferredLanguage ?? null, new Date().toISOString(), req.user!.id]
  );
  res.json({ message: 'Profile updated successfully' });
});

authRouter.delete('/me', requireAuth, async (req, res) => {
  const db = getDb();
  const userId = req.user!.id;
  // Anonymize reports and delete user account cleanly
  await db.execute(`UPDATE lost_items SET user_id = NULL, is_anonymous = 1 WHERE user_id = $1`, [userId]);
  await db.execute(`UPDATE found_items SET user_id = NULL, is_anonymous = 1 WHERE user_id = $1`, [userId]);
  await db.execute(`DELETE FROM users WHERE id = $1`, [userId]);
  res.json({ message: 'Account and personal identifiers permanently deleted.' });
});
