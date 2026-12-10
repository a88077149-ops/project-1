import { v4 as uuidv4 } from 'uuid';
import nodemailer from 'nodemailer';
import { getDb } from '../db/index.js';
import { decryptSensitive } from '../utils/crypto.js';

type WebSocketBroadcaster = (userId: string, payload: unknown) => void;

let wsBroadcaster: WebSocketBroadcaster | null = null;

export function registerNotificationBroadcaster(fn: WebSocketBroadcaster) {
  wsBroadcaster = fn;
}

export interface NotificationPayload {
  userId: string;
  title: string;
  message: string;
  type:
    | 'match_found'
    | 'new_report_match'
    | 'verification_required'
    | 'party_responded'
    | 'meeting_arranged'
    | 'item_returned'
    | 'fraud_alert'
    | 'admin_notice';
  relatedMatchId?: string | null;
  sendEmail?: boolean;
  sendSms?: boolean;
}

export async function dispatchNotification(payload: NotificationPayload): Promise<void> {
  const db = getDb();
  const inAppId = uuidv4();

  await db.execute(
    `INSERT INTO notifications (id, user_id, title, message, channel, type, related_match_id, is_read, delivery_status)
     VALUES ($1, $2, $3, $4, 'in_app', $5, $6, 0, 'delivered')`,
    [inAppId, payload.userId, payload.title, payload.message, payload.type, payload.relatedMatchId ?? null]
  );

  if (wsBroadcaster) {
    wsBroadcaster(payload.userId, {
      event: 'notification',
      notification: {
        id: inAppId,
        title: payload.title,
        message: payload.message,
        type: payload.type,
        relatedMatchId: payload.relatedMatchId ?? null,
        createdAt: new Date().toISOString(),
      },
    });
  }

  const user = await db.queryOne<{ email: string | null; phone_enc: string | null }>(
    `SELECT email, phone_enc FROM users WHERE id = $1`,
    [payload.userId]
  );

  if (payload.sendEmail && user?.email) {
    let deliveryStatus = 'logged_unconfigured_smtp';
    if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
      try {
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT || 587),
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
        });
        await transporter.sendMail({
          from: process.env.SMTP_FROM || 'noreply@findit.ai',
          to: user.email,
          subject: `[FindIt AI] ${payload.title}`,
          text: payload.message,
        });
        deliveryStatus = 'sent_smtp';
      } catch {
        deliveryStatus = 'smtp_failed';
      }
    }
    await db.execute(
      `INSERT INTO notifications (id, user_id, title, message, channel, type, related_match_id, is_read, delivery_status)
       VALUES ($1, $2, $3, $4, 'email', $5, $6, 1, $7)`,
      [uuidv4(), payload.userId, payload.title, payload.message, payload.type, payload.relatedMatchId ?? null, deliveryStatus]
    );
  }

  if (payload.sendSms && user?.phone_enc) {
    const phone = decryptSensitive(user.phone_enc);
    let deliveryStatus = 'logged_unconfigured_sms';
    if (
      phone &&
      process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_PHONE_NUMBER
    ) {
      try {
        const auth = Buffer.from(
          `${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`
        ).toString('base64');
        const body = new URLSearchParams({
          To: phone,
          From: process.env.TWILIO_PHONE_NUMBER,
          Body: `FindIt AI: ${payload.title} - ${payload.message}`,
        });
        const resp = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${auth}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body,
          }
        );
        deliveryStatus = resp.ok ? 'sent_twilio' : 'twilio_failed';
      } catch {
        deliveryStatus = 'twilio_failed';
      }
    }
    await db.execute(
      `INSERT INTO notifications (id, user_id, title, message, channel, type, related_match_id, is_read, delivery_status)
       VALUES ($1, $2, $3, $4, 'sms', $5, $6, 1, $7)`,
      [uuidv4(), payload.userId, payload.title, payload.message, payload.type, payload.relatedMatchId ?? null, deliveryStatus]
    );
  }
}
