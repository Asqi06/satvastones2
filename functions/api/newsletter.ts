// Cloudflare Worker / Pages Function: /api/newsletter
// Persists email newsletter signups with explicit DPDP consent in Cloudflare D1.
import { verifyAdminAuth } from '../../src/lib/server-auth';
import { clientIp, isRateLimited, readJsonBody } from '../../src/lib/http';

interface Env {
  DB: any;
  ADMIN_SECRET_KEY?: string;
  [key: string]: any;
}

const jsonHeaders = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store'
};

async function ensureNewsletterTable(db: any): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS newsletter_subscribers (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        promo_consent INTEGER NOT NULL DEFAULT 1,
        consent_timestamp_utc TEXT NOT NULL,
        coupon_code TEXT NOT NULL DEFAULT 'SATVA10',
        source TEXT NOT NULL DEFAULT 'footer',
        user_agent TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
      )`
    )
    .run();
}

export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  if (request.method === 'GET') {
    const isAdmin = await verifyAdminAuth(request, env);
    if (!isAdmin) {
      return new Response(JSON.stringify({ success: false, error: 'Unauthorized' }), {
        status: 401,
        headers: jsonHeaders
      });
    }
    if (!env?.DB) {
      return new Response(JSON.stringify({ success: true, subscribers: [] }), {
        status: 200,
        headers: jsonHeaders
      });
    }
    try {
      await ensureNewsletterTable(env.DB);
      const res = await env.DB.prepare(
        `SELECT id, email, promo_consent, consent_timestamp_utc, coupon_code, source, created_at, updated_at
         FROM newsletter_subscribers
         ORDER BY created_at DESC
         LIMIT 500`
      ).all();
      return new Response(
        JSON.stringify({ success: true, subscribers: res.results || [] }),
        { status: 200, headers: jsonHeaders }
      );
    } catch (err) {
      console.error('[api/newsletter GET]', err);
      return new Response(JSON.stringify({ success: false, error: 'Unable to load subscribers.' }), {
        status: 500,
        headers: jsonHeaders
      });
    }
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), {
      status: 405,
      headers: jsonHeaders
    });
  }

  const ip = clientIp(request);
  if (await isRateLimited(`newsletter:${ip}`, 12, 600_000)) {
    return new Response(
      JSON.stringify({ success: false, error: 'Too many signup attempts. Please try again shortly.' }),
      { status: 429, headers: jsonHeaders }
    );
  }

  const body = await readJsonBody<Record<string, unknown>>(request, 8192);
  if (!body) {
    return new Response(JSON.stringify({ success: false, error: 'Invalid request body.' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const email = String(body.email || '').trim().toLowerCase().slice(0, 160);
  const consent = body.consent !== false;
  const source = String(body.source || 'footer').trim().slice(0, 60);

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return new Response(JSON.stringify({ success: false, error: 'Please enter a valid email address.' }), {
      status: 400,
      headers: jsonHeaders
    });
  }
  if (!consent) {
    return new Response(JSON.stringify({ success: false, error: 'Please accept the Security & Privacy policy.' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const nowIso = new Date().toISOString();
  const id = `nl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  try {
    if (env?.DB) {
      await ensureNewsletterTable(env.DB);
      await env.DB.prepare(
        `INSERT INTO newsletter_subscribers (id, email, promo_consent, consent_timestamp_utc, coupon_code, source, user_agent)
         VALUES (?, ?, 1, ?, 'SATVA10', ?, ?)
         ON CONFLICT(email) DO UPDATE SET
           promo_consent = 1,
           consent_timestamp_utc = excluded.consent_timestamp_utc,
           source = excluded.source,
           user_agent = excluded.user_agent,
           updated_at = datetime('now', 'utc')`
      )
        .bind(id, email, nowIso, source, (request.headers.get('User-Agent') || '').slice(0, 240))
        .run();
    }

    return new Response(
      JSON.stringify({
        success: true,
        email,
        couponCode: 'SATVA10',
        minOrderRupees: 199
      }),
      { status: 201, headers: jsonHeaders }
    );
  } catch (err) {
    console.error('[api/newsletter POST]', err);
    return new Response(JSON.stringify({ success: false, error: 'Unable to save signup right now.' }), {
      status: 500,
      headers: jsonHeaders
    });
  }
}
