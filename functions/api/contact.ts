// Cloudflare Worker / Pages Function: /api/contact
// Stores customer contact form submissions securely in D1 (replacing broken mailto: flows).
import { clientIp, isRateLimited, readJsonBody } from '../../src/lib/http';

interface Env {
  DB: any;
  [key: string]: any;
}

const jsonHeaders = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store'
};

async function ensureContactTable(db: any): Promise<void> {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS contact_inquiries (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        order_ref TEXT,
        message TEXT NOT NULL,
        user_agent TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
      )`
    )
    .run();
}

export async function onRequest(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ success: false, error: 'Method not allowed' }), {
      status: 405,
      headers: jsonHeaders
    });
  }

  const ip = clientIp(request);
  if (await isRateLimited(`contact:${ip}`, 10, 600_000)) {
    return new Response(
      JSON.stringify({ success: false, error: 'Too many requests. Please message us on WhatsApp (+91 90167 03180).' }),
      { status: 429, headers: jsonHeaders }
    );
  }

  const body = await readJsonBody<Record<string, unknown>>(request, 16_384);
  if (!body) {
    return new Response(JSON.stringify({ success: false, error: 'Invalid JSON request body.' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const name = String(body.name || '').trim().slice(0, 120);
  const email = String(body.email || '').trim().slice(0, 160);
  const orderRef = String(body.order || '').trim().slice(0, 64);
  const message = String(body.message || '').trim().slice(0, 2000);

  if (!name) {
    return new Response(JSON.stringify({ success: false, error: 'Please add your name.' }), {
      status: 400,
      headers: jsonHeaders
    });
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return new Response(JSON.stringify({ success: false, error: 'Please enter a valid email address.' }), {
      status: 400,
      headers: jsonHeaders
    });
  }
  if (message.length < 5) {
    return new Response(JSON.stringify({ success: false, error: 'Please write a short message so we can help.' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const refId = `INQ-${Date.now().toString(36).toUpperCase()}`;

  try {
    if (env?.DB) {
      await ensureContactTable(env.DB);
      await env.DB.prepare(
        `INSERT INTO contact_inquiries (id, name, email, order_ref, message, user_agent)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(refId, name, email, orderRef || null, message, (request.headers.get('User-Agent') || '').slice(0, 240))
        .run();
    }
    return new Response(JSON.stringify({ success: true, referenceId: refId }), {
      status: 201,
      headers: jsonHeaders
    });
  } catch (err) {
    console.error('[api/contact]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Could not save message right now. Please WhatsApp +91 90167 03180.' }),
      { status: 500, headers: jsonHeaders }
    );
  }
}
