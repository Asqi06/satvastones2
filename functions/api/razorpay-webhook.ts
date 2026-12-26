// Cloudflare Worker endpoint: POST /api/razorpay-webhook
// Verifies X-Razorpay-Signature (HMAC-SHA256) and idempotently marks pending orders
// PAID even if the shopper closes their browser right after completing payment.
import { markOrderPaidIdempotent } from './orders';

interface Env {
  DB: any;
  RAZORPAY_WEBHOOK_SECRET?: string;
  [key: string]: any;
}

const jsonHeaders = { 'Content-Type': 'application/json' };

async function verifyRazorpayWebhookSignature(
  rawBody: string,
  signatureHex: string,
  secret: string
): Promise<boolean> {
  if (!rawBody || !signatureHex || !secret) return false;
  const cleanHex = signatureHex.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(cleanHex)) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const sigBytes = new Uint8Array(
    (cleanHex.match(/.{2}/g) || []).map((b) => parseInt(b, 16))
  );
  return crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes,
    new TextEncoder().encode(rawBody)
  );
}

export async function onRequestPost(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;

  if (!db) {
    return new Response(
      JSON.stringify({ success: false, error: 'Database unavailable.' }),
      { status: 503, headers: jsonHeaders }
    );
  }

  let webhookSecret = String(env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  if (!webhookSecret) {
    try {
      const row: any = await db
        .prepare(`SELECT value_json FROM site_settings WHERE key = 'global_config' LIMIT 1`)
        .first();
      if (row?.value_json) {
        const parsed = JSON.parse(row.value_json);
        if (parsed?.razorpayWebhookSecret) {
          webhookSecret = String(parsed.razorpayWebhookSecret).trim();
        }
      }
    } catch {
      /* ignore */
    }
  }

  if (!webhookSecret) {
    console.error('[razorpay-webhook] RAZORPAY_WEBHOOK_SECRET is not configured.');
    return new Response(
      JSON.stringify({ success: false, error: 'Webhook secret not configured.' }),
      { status: 503, headers: jsonHeaders }
    );
  }

  const signature = request.headers.get('X-Razorpay-Signature') || '';
  const rawBody = await request.text();

  const ok = await verifyRazorpayWebhookSignature(rawBody, signature, webhookSecret);
  if (!ok) {
    return new Response(
      JSON.stringify({ success: false, error: 'Invalid webhook signature.' }),
      { status: 401, headers: jsonHeaders }
    );
  }

  let event: any;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: 'Invalid JSON payload.' }),
      { status: 400, headers: jsonHeaders }
    );
  }

  const eventType = String(event?.event || '');
  const paymentEntity = event?.payload?.payment?.entity;
  const orderEntity = event?.payload?.order?.entity;

  const rzpOrderId = String(paymentEntity?.order_id || orderEntity?.id || '').trim();
  const rzpPaymentId = String(paymentEntity?.id || '').trim();
  const amountPaise = Number(paymentEntity?.amount ?? orderEntity?.amount_paid ?? 0);
  const notesOrderNumber = String(
    paymentEntity?.notes?.order_number || orderEntity?.notes?.order_number || ''
  ).trim();

  if (eventType === 'payment.captured' || eventType === 'order.paid') {
    if (!rzpOrderId && !notesOrderNumber) {
      return new Response(
        JSON.stringify({ success: true, ignored: true, reason: 'No order reference in webhook payload.' }),
        { status: 200, headers: jsonHeaders }
      );
    }

    let orderRow: any = null;
    if (rzpOrderId) {
      orderRow = await db
        .prepare('SELECT * FROM orders WHERE internal_notes LIKE ? LIMIT 1')
        .bind(`%rzp_order:${rzpOrderId}%`)
        .first();
    }
    if (!orderRow && notesOrderNumber) {
      orderRow = await db
        .prepare('SELECT * FROM orders WHERE order_number = ? LIMIT 1')
        .bind(notesOrderNumber)
        .first();
    }

    if (!orderRow) {
      return new Response(
        JSON.stringify({ success: true, ignored: true, reason: 'Order record not found.' }),
        { status: 200, headers: jsonHeaders }
      );
    }

    const expectedPaise = Number(orderRow.total_paise) || 0;
    if (amountPaise > 0 && amountPaise < expectedPaise) {
      console.error('[razorpay-webhook] Amount mismatch:', {
        orderNumber: orderRow.order_number,
        amountPaise,
        expectedPaise
      });
      return new Response(
        JSON.stringify({ success: false, error: 'Captured amount is less than order total.' }),
        { status: 400, headers: jsonHeaders }
      );
    }

    const res = await markOrderPaidIdempotent(db, env, {
      orderRow,
      razorpayPaymentId: rzpPaymentId || `webhook_${rzpOrderId}`,
      razorpayOrderId: rzpOrderId || undefined,
      source: 'webhook'
    });

    return new Response(
      JSON.stringify({ success: true, orderNumber: orderRow.order_number, alreadyPaid: res.alreadyPaid }),
      { status: 200, headers: jsonHeaders }
    );
  }

  if (eventType === 'payment.failed' && (rzpOrderId || notesOrderNumber)) {
    const orderRow: any = rzpOrderId
      ? await db
          .prepare('SELECT id, payment_status FROM orders WHERE internal_notes LIKE ? LIMIT 1')
          .bind(`%rzp_order:${rzpOrderId}%`)
          .first()
      : await db
          .prepare('SELECT id, payment_status FROM orders WHERE order_number = ? LIMIT 1')
          .bind(notesOrderNumber)
          .first();

    if (orderRow && String(orderRow.payment_status).toUpperCase() === 'PENDING') {
      await db
        .prepare(`UPDATE orders SET payment_status = 'PAYMENT_FAILED', updated_at = datetime('now', 'utc') WHERE id = ? AND payment_status = 'PENDING'`)
        .bind(orderRow.id)
        .run();
    }

    return new Response(JSON.stringify({ success: true, handled: 'payment.failed' }), {
      status: 200,
      headers: jsonHeaders
    });
  }

  return new Response(JSON.stringify({ success: true, ignored: true, event: eventType }), {
    status: 200,
    headers: jsonHeaders
  });
}
