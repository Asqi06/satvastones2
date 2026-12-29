// Cloudflare Pages Function: /api/orders
// Connects directly to Cloudflare D1 (SQLite) binding: context.env.DB
import { verifyAdminAuth } from '../../src/lib/server-auth';
import {
  calculateCreatorCommissionBreakdown,
  ensureCreatorTables,
  getCreatorDefaultMarginPercent
} from '../../src/lib/creator-ledger';
import { clientIp, isRateLimited, readJsonBody } from '../../src/lib/http';
import {
  calculateOrderPricing,
  isDateWithinOneWeek,
  resolvePricingConfig,
  type OrderPricingCouponInput
} from '../../src/lib/pricing';
import {
  dispatchEmail,
  dispatchWhatsapp,
  ensureGrowthTables,
  formatRupees,
  loadGrowthConfig,
  notifyOwnerUrgent
} from '../../src/lib/growth-agent';
import { buildOrderConfirmedEmail } from '../../src/lib/email-templates';

interface Env {
  DB: any; // D1Database
  R2_BUCKET: any; // R2Bucket
  ADMIN_SECRET_KEY?: string;
  FREE_SHIPPING_THRESHOLD_PAISE?: string;
  [key: string]: any;
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json'
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

// GET /api/orders or /api/orders?ref=...
export async function onRequestGet(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;

  if (!db) {
    return new Response(
      JSON.stringify({ success: false, error: 'Cloudflare D1 Database binding "DB" is not available.' }),
      { status: 503, headers: corsHeaders }
    );
  }

  const url = new URL(request.url);
  const ref = url.searchParams.get('ref')?.trim();
  const contact = (url.searchParams.get('contact') || '').trim();

  try {
    if (ref) {
      const q = ref.toUpperCase();
      // Exact references only: order number or AWB. Email/phone are never used to
      // discover an order, which would allow enumeration of the customer list.
      const stmt = db.prepare(`
        SELECT * FROM orders
        WHERE UPPER(order_number) = ?
           OR UPPER(tracking_number) = ?
        LIMIT 1
      `).bind(q, q);

      const row = await stmt.first();

      if (!row) {
        return new Response(
          JSON.stringify({ success: false, message: 'No order found for that reference. Check your confirmation SMS or contact support.' }),
          { status: 404, headers: corsHeaders }
        );
      }

      const digits = (value: unknown) => String(value || '').replace(/\D/g, '');
      const contactDigits = digits(contact);
      const contactMatches =
        Boolean(contact) &&
        (String(row.email || '').toLowerCase() === contact.toLowerCase() ||
          (contactDigits.length >= 10 &&
            digits(row.phone).length >= 10 &&
            digits(row.phone).endsWith(contactDigits.slice(-10))));

      const order = formatOrderRow(row);
      if (!contactMatches) {
        // A reference alone reveals shipment status, never personal data.
        return new Response(
          JSON.stringify({
            success: true,
            redacted: true,
            order: {
              ...order,
              customerName: 'Verified patron',
              email: '',
              phone: '',
              address: '',
              city: '',
              state: '',
              pincode: '',
              items: [],
              giftPackaging: false,
              giftPackagingPaise: 0,
              giftNote: undefined
            },
            message: 'Add the email or phone used at checkout to see full order details.'
          }),
          { status: 200, headers: corsHeaders }
        );
      }

      return new Response(JSON.stringify({ success: true, redacted: false, order }), {
        status: 200,
        headers: corsHeaders
      });
    }

    // Admin List: Fetch latest 150 orders - Requires Admin Authentication
    const isAuth = await verifyAdminAuth(request, env);
    if (!isAuth) {
      return new Response(
        JSON.stringify({ success: false, error: 'Unauthorized: Admin authentication token required to view order history.' }),
        { status: 401, headers: corsHeaders }
      );
    }

    const { results } = await db.prepare(`
      SELECT * FROM orders 
      ORDER BY datetime(created_at) DESC 
      LIMIT 150
    `).all();

    const orders = (results || []).map(formatOrderRow);

    return new Response(JSON.stringify({ success: true, orders, count: orders.length }), {
      status: 200,
      headers: corsHeaders
    });
  } catch (err: any) {
    console.error('[api/orders GET]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Unable to retrieve order details.' }),
      { status: 500, headers: corsHeaders }
    );
  }
}

// Active promo codes used when the D1 coupons table has not been seeded yet.
const FALLBACK_COUPONS: Record<
  string,
  { discountPercent?: number; flatDiscountPaise?: number; minOrderPaise: number; freeShipping?: boolean; firstOrderOnly?: boolean }
> = {
  FIRSTBUY: { flatDiscountPaise: 20000, minOrderPaise: 249900 },
  SATVA10: { discountPercent: 10, minOrderPaise: 0 },
  FESTIVE15: { discountPercent: 15, minOrderPaise: 299900 },
  WELCOME15FREE: { discountPercent: 15, minOrderPaise: 0, freeShipping: true, firstOrderOnly: true },
  STAY10: { discountPercent: 10, minOrderPaise: 0 }
};

/** Owner-configured shipping and stack discount, with safe defaults. */
async function readGlobalSettings(db: any): Promise<Record<string, any>> {
  try {
    const row: any = await db
      .prepare(`SELECT value_json FROM site_settings WHERE key = 'global_config' LIMIT 1`)
      .first();
    if (row?.value_json) {
      const parsed = JSON.parse(row.value_json);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    /* settings table may not exist yet — defaults below apply */
  }
  return {};
}

/** Coupon terms are read from D1 (or the seeded defaults), never from the client. */
async function lookupCoupon(db: any, code: string) {
  const isWelcomeCode = code === 'WELCOME15FREE';
  try {
    const row: any = await db
      .prepare(`
        SELECT
          c.*,
          COALESCE(m.min_pieces, 1) AS min_pieces,
          COALESCE(m.is_creator_coupon, 0) AS is_creator_coupon,
          m.creator_id AS meta_creator_id,
          COALESCE(m.override_stack_discount, 0) AS override_stack_discount
        FROM coupons c
        LEFT JOIN coupon_meta m ON c.id = m.coupon_id
        WHERE UPPER(c.code) = ? AND c.is_active = 1
        LIMIT 1
      `)
      .bind(code)
      .first();
    if (row) {
      return {
        discountPercent: Number(row.discount_percent) || undefined,
        flatDiscountPaise: Number(row.flat_discount_paise) || undefined,
        minOrderPaise: Number(row.min_order_paise) || 0,
        minPieces: Math.max(1, Number(row.min_pieces || 1)),
        isCreatorCoupon: Boolean(row.is_creator_coupon),
        creatorId: row.meta_creator_id ? String(row.meta_creator_id) : undefined,
        overrideStackDiscount: Boolean(row.override_stack_discount),
        freeShipping: isWelcomeCode,
        firstOrderOnly: isWelcomeCode
      };
    }
  } catch {
    /* fall through to seeded defaults */
  }
  const fallback = FALLBACK_COUPONS[code];
  return fallback ? { ...fallback, minPieces: 1, isCreatorCoupon: false, overrideStackDiscount: false } : null;
}

// Shared D1 item & stock validator — never trusts client prices, names, or stock flags.
async function validateCartItemsFromD1(db: any, rawItems: any[]) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { ok: false as const, status: 400, error: 'An order must contain at least one item.' };
  }
  const limited = rawItems.slice(0, 50);
  const items: Array<Record<string, any>> = [];
  const stockUpdates: Array<{ productId: string; quantity: number }> = [];
  const productCostMap = new Map<string, number>();
  let subtotalPaise = 0;
  let totalQty = 0;

  for (const item of limited) {
    const productId = String(item?.productId || item?.id || '').trim();
    const quantity = Math.max(1, Math.min(20, Math.floor(Number(item?.quantity) || 1)));
    const variantId = String(item?.variantId || '').trim();

    if (!productId) {
      return { ok: false as const, status: 400, error: 'Invalid cart item.' };
    }

    const product: any = await db
      .prepare('SELECT id, name, slug, image_url, price_paise, in_stock FROM products WHERE id = ? LIMIT 1')
      .bind(productId)
      .first();

    if (!product || Number(product.in_stock) === 0 || Number(product.price_paise) <= 0) {
      return {
        ok: false as const,
        status: 409,
        error: 'One or more items in your bag are currently unavailable or out of stock.'
      };
    }

    try {
      const metaRow: any = await db
        .prepare('SELECT meta_json FROM product_meta WHERE product_id = ? LIMIT 1')
        .bind(productId)
        .first();
      if (metaRow?.meta_json) {
        const meta = JSON.parse(metaRow.meta_json);
        if (typeof meta?.costPaise === 'number' && meta.costPaise > 0) {
          productCostMap.set(product.id, Number(meta.costPaise));
        }
        if (typeof meta?.stockQuantity === 'number' && meta.stockQuantity < quantity) {
          return {
            ok: false as const,
            status: 409,
            error: `${product.name} does not have enough stock left.`
          };
        }
      }
    } catch {
      /* product_meta table optional */
    }

    const pricePaise = Number(product.price_paise);
    subtotalPaise += pricePaise * quantity;
    totalQty += quantity;
    stockUpdates.push({ productId: product.id, quantity });
    items.push({
      productId: product.id,
      name: String(product.name || ''),
      slug: String(product.slug || ''),
      image: String(product.image_url || ''),
      pricePaise,
      quantity,
      variantId: variantId || undefined
    });
  }

  return { ok: true as const, items, stockUpdates, productCostMap, subtotalPaise, totalQty };
}

async function resolveCouponForOrder(
  db: any,
  rawCode: string,
  email: string,
  phone: string
): Promise<{ coupon: OrderPricingCouponInput | null; creatorId: string; firstOrderOnly: boolean }> {
  const couponCode = String(rawCode || '').trim().toUpperCase();
  if (!couponCode) return { coupon: null, creatorId: '', firstOrderOnly: false };

  const found = await lookupCoupon(db, couponCode);
  if (!found) return { coupon: null, creatorId: '', firstOrderOnly: false };

  if (found.firstOrderOnly) {
    const cleanOrderEmail = email.toLowerCase();
    const cleanOrderPhone = phone.replace(/[^0-9]/g, '').slice(-10);
    try {
      const priorOrder = await db
        .prepare(
          `SELECT id FROM orders
           WHERE payment_status IN ('PAID', 'PENDING_ON_DELIVERY')
             AND ((LOWER(email) = ? AND ? <> '')
               OR (length(?) = 10 AND substr(replace(replace(replace(phone, ' ', ''), '-', ''), '+91', ''), -10) = ?))
           LIMIT 1`
        )
        .bind(cleanOrderEmail, cleanOrderEmail, cleanOrderPhone, cleanOrderPhone)
        .first();
      if (priorOrder) return { coupon: null, creatorId: '', firstOrderOnly: false };
    } catch {
      /* ignore if orders query fails */
    }
  }

  return {
    coupon: {
      code: couponCode,
      discountPercent: found.discountPercent,
      flatDiscountPaise: found.flatDiscountPaise,
      minOrderPaise: found.minOrderPaise,
      minPieces: found.minPieces,
      freeShipping: found.freeShipping,
      overrideStackDiscount: found.overrideStackDiscount
    },
    creatorId: found.creatorId || '',
    firstOrderOnly: Boolean(found.firstOrderOnly)
  };
}

/**
 * Transitions a PENDING order to PAID atomically & idempotently so both
 * the browser verification handler and the Razorpay webhook can call it safely.
 */
export async function markOrderPaidIdempotent(
  db: any,
  env: Env,
  params: {
    orderRow: any;
    razorpayPaymentId: string;
    razorpayOrderId?: string;
    source: 'checkout' | 'webhook';
  }
): Promise<{ alreadyPaid: boolean; orderRow: any }> {
  const { orderRow, razorpayPaymentId, razorpayOrderId, source } = params;
  const orderId = String(orderRow.id);
  const currentStatus = String(orderRow.payment_status || '').toUpperCase();
  if (currentStatus === 'PAID') {
    return { alreadyPaid: true, orderRow };
  }

  // Prevent replay of the same payment ID on a different order
  if (razorpayPaymentId && /^pay_[A-Za-z0-9]+$/.test(razorpayPaymentId)) {
    const paymentTag = `rzp:${razorpayPaymentId}`;
    const existingReplay = await db
      .prepare('SELECT id FROM orders WHERE id <> ? AND (internal_notes = ? OR internal_notes LIKE ?) LIMIT 1')
      .bind(orderId, paymentTag, `${paymentTag} |%`)
      .first();
    if (existingReplay) {
      throw new Error('PAYMENT_REPLAY');
    }
  }

  const prevNotes = String(orderRow.internal_notes || '').trim();
  const addTags: string[] = [];
  if (razorpayPaymentId && !prevNotes.includes(`rzp:${razorpayPaymentId}`)) {
    addTags.push(`rzp:${razorpayPaymentId}`);
  }
  if (razorpayOrderId && !prevNotes.includes(`rzp_order:${razorpayOrderId}`)) {
    addTags.push(`rzp_order:${razorpayOrderId}`);
  }
  addTags.push(`confirmed_via:${source}`);
  const nextNotes = [prevNotes, ...addTags].filter(Boolean).join(' | ');

  // Atomic guard: only the caller that transitions status from non-PAID -> PAID runs side-effects.
  const updRes: any = await db
    .prepare(
      `UPDATE orders
       SET payment_status = 'PAID',
           fulfillment_status = CASE
             WHEN UPPER(COALESCE(fulfillment_status, '')) = 'PENDING_PAYMENT' THEN 'VERIFIED'
             ELSE fulfillment_status
           END,
           payment_method = CASE WHEN payment_method LIKE '%Razorpay%' THEN payment_method ELSE 'Razorpay Online (' || ? || ')' END,
           internal_notes = ?,
           updated_at = datetime('now', 'utc')
       WHERE id = ? AND payment_status <> 'PAID'`
    )
    .bind(razorpayPaymentId, nextNotes, orderId)
    .run();

  const changes = Number(updRes?.meta?.changes ?? updRes?.changes ?? 1);
  if (changes === 0) {
    const refreshed = await db.prepare('SELECT * FROM orders WHERE id = ? LIMIT 1').bind(orderId).first();
    return { alreadyPaid: true, orderRow: refreshed || orderRow };
  }

  let items: any[] = [];
  try {
    items = JSON.parse(orderRow.items_json || '[]');
  } catch {
    items = [];
  }

  const orderNumber = String(orderRow.order_number || '');
  const appliedCouponCode = String(orderRow.coupon_code || '').trim().toUpperCase();
  const subtotalPaise = Number(orderRow.subtotal_paise) || 0;
  const discountPaise = Number(orderRow.discount_paise) || 0;
  const totalPaise = Number(orderRow.total_paise) || 0;
  const customerName = String(orderRow.customer_name || 'Valued Patron');
  const email = String(orderRow.email || '');
  const phone = String(orderRow.phone || '');
  const city = String(orderRow.city || '');
  const state = String(orderRow.state || '');
  const pincode = String(orderRow.pincode || '');
  const trackingNumber = String(orderRow.tracking_number || '');
  const courierPartner = String(orderRow.courier_partner || 'BlueDart Express (Vapi Hub)');

  // Decrement stockQuantity once
  const lowStockAlerts: string[] = [];
  for (const it of items) {
    const productId = String(it.productId || '');
    const quantity = Math.max(1, Number(it.quantity) || 1);
    if (!productId) continue;
    try {
      const metaRow: any = await db
        .prepare('SELECT meta_json FROM product_meta WHERE product_id = ? LIMIT 1')
        .bind(productId)
        .first();
      if (metaRow?.meta_json) {
        const meta = JSON.parse(metaRow.meta_json);
        if (typeof meta?.stockQuantity === 'number') {
          const nextStock = Math.max(0, meta.stockQuantity - quantity);
          meta.stockQuantity = nextStock;
          await db
            .prepare(`UPDATE product_meta SET meta_json = ?, updated_at = datetime('now', 'utc') WHERE product_id = ?`)
            .bind(JSON.stringify(meta), productId)
            .run();
          if (nextStock <= 3) {
            lowStockAlerts.push(`${it.name || productId} (${nextStock === 0 ? 'SOLD OUT' : `${nextStock} left`})`);
          }
          if (nextStock === 0) {
            await db
              .prepare(`UPDATE products SET in_stock = 0, updated_at = datetime('now', 'utc') WHERE id = ?`)
              .bind(productId)
              .run();
          }
        }
      }
    } catch {
      /* non-fatal */
    }
  }

  // Record creator commission if applicable
  if (appliedCouponCode) {
    try {
      await ensureCreatorTables(db);
      const creatorRow: any = await db
        .prepare(`SELECT * FROM creators WHERE UPPER(coupon_code) = ? AND is_active = 1 LIMIT 1`)
        .bind(appliedCouponCode)
        .first();
      if (creatorRow) {
        const existingComm = await db
          .prepare('SELECT id FROM creator_commissions WHERE order_id = ? LIMIT 1')
          .bind(orderId)
          .first();
        if (!existingComm) {
          const fallbackMargin = await getCreatorDefaultMarginPercent(db);
          const productCostMap = new Map<string, number>();
          for (const it of items) {
            try {
              const mr: any = await db
                .prepare('SELECT meta_json FROM product_meta WHERE product_id = ? LIMIT 1')
                .bind(String(it.productId || ''))
                .first();
              if (mr?.meta_json) {
                const m = JSON.parse(mr.meta_json);
                if (typeof m?.costPaise === 'number' && m.costPaise > 0) {
                  productCostMap.set(String(it.productId), Number(m.costPaise));
                }
              }
            } catch {}
          }
          const calc = calculateCreatorCommissionBreakdown({
            items: items.map((it) => ({
              productId: String(it.productId || ''),
              quantity: Number(it.quantity || 1),
              unitPricePaise: Number(it.pricePaise || 0)
            })),
            productCostMap,
            grossSubtotalPaise: subtotalPaise,
            discountPaise,
            commissionPercent: Number(creatorRow.commission_percent ?? 20),
            fallbackMarginPercent: fallbackMargin
          });
          await db
            .prepare(`
              INSERT INTO creator_commissions (
                id, creator_id, creator_code, order_id, order_number, order_created_at,
                customer_city, item_count, gross_subtotal_paise, discount_paise, net_order_paise,
                estimated_cost_paise, estimated_profit_paise, commission_percent, commission_paise,
                is_estimated, margin_percent_used, order_payment_status, order_fulfillment_status,
                payout_status
              ) VALUES (?, ?, ?, ?, ?, datetime('now', 'utc'), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PAID', 'VERIFIED', 'PENDING')
            `)
            .bind(
              `ccom-${crypto.randomUUID()}`,
              creatorRow.id,
              creatorRow.coupon_code,
              orderId,
              orderNumber,
              city,
              calc.totalQty,
              calc.grossSubtotalPaise,
              calc.discountPaise,
              calc.netOrderPaise,
              calc.estimatedCostPaise,
              calc.estimatedProfitPaise,
              calc.commissionPercent,
              calc.commissionPaise,
              calc.isEstimated,
              calc.marginPercentUsed
            )
            .run();
        }
      }
    } catch (commErr) {
      console.error('[api/orders creator commission]', commErr);
    }
  }

  // Stop abandoned cart recovery & mark welcome coupon redeemed
  try {
    const cleanOrderEmail = email.toLowerCase();
    const cleanOrderPhone = phone.replace(/[^0-9]/g, '').slice(-10);
    if (appliedCouponCode === 'WELCOME15FREE') {
      await db
        .prepare(
          `UPDATE whatsapp_leads
           SET first_order_used = 1, updated_at = datetime('now', 'utc')
           WHERE (LOWER(email) = ? AND ? <> '') OR (length(?) = 10 AND whatsapp_number = ?)`
        )
        .bind(cleanOrderEmail, cleanOrderEmail, cleanOrderPhone, cleanOrderPhone)
        .run();
    }
    await db
      .prepare(
        `UPDATE abandoned_carts
         SET stage = 'CONVERTED', recovered_order_id = ?, updated_at = datetime('now', 'utc')
         WHERE stage <> 'CONVERTED'
           AND ((LOWER(email) = ? AND ? <> '') OR (length(?) = 10 AND whatsapp_number = ?))`
      )
      .bind(orderNumber, cleanOrderEmail, cleanOrderEmail, cleanOrderPhone, cleanOrderPhone)
      .run();
  } catch {
    /* optional tables */
  }

  // Notify owner & send confirmation email / AiSensy WhatsApp if enabled
  try {
    const itemSummary = items.map((i) => `${i.name} × ${i.quantity}`).join(', ').slice(0, 220);
    const trackUrl = `https://www.satvastones.in/track-order?ref=${encodeURIComponent(orderNumber)}`;
    await notifyOwnerUrgent(db, env, {
      triggerType: 'new_order_confirmed',
      title: `New PAID Order ${orderNumber} — ${formatRupees(totalPaise)}`,
      summary: `${customerName} completed Razorpay payment (${source})${appliedCouponCode ? ` using ${appliedCouponCode}` : ''}.${lowStockAlerts.length ? ` Low stock: ${lowStockAlerts.join(', ')}.` : ''}`,
      priority: lowStockAlerts.length ? 'HIGH' : 'MEDIUM',
      details: {
        OrderNumber: orderNumber,
        Customer: customerName,
        Contact: `${phone} · ${email}`,
        City: `${city}, ${state} (${pincode})`,
        Items: itemSummary,
        Total: formatRupees(totalPaise),
        Payment: `Razorpay (${razorpayPaymentId}, ${source})`
      }
    });

    await ensureGrowthTables(db);
    const growthCfg = await loadGrowthConfig(db, env);

    if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      const emailTpl = buildOrderConfirmedEmail({
        name: customerName,
        orderNumber,
        items: items.map((i) => ({
          name: String(i.name || ''),
          pricePaise: Number(i.pricePaise || 0),
          quantity: Number(i.quantity || 1),
          image: String(i.image || ''),
          slug: String(i.slug || '')
        })),
        totalPaise,
        paymentMethod: `Razorpay Online (${razorpayPaymentId})`
      });
      await dispatchEmail(db, growthCfg, {
        to: email,
        recipientName: customerName,
        subject: emailTpl.subject,
        html: emailTpl.html,
        text: emailTpl.text,
        triggerType: 'order_confirmed'
      }).catch(() => {});
    }

    if (
      phone &&
      growthCfg.enabled &&
      growthCfg.whatsappProvider === 'aisensy' &&
      growthCfg.aisensyApiKey &&
      growthCfg.aisensyCampaigns?.orderConfirmed?.enabled
    ) {
      await dispatchWhatsapp(db, growthCfg, {
        phone10: phone,
        recipientName: customerName,
        message: `Thank you ${customerName} ✨ Your Satvastones order *${orderNumber}* (${formatRupees(totalPaise)}) for ${itemSummary} is confirmed! Track anytime: ${trackUrl}`,
        triggerType: 'order_confirmed',
        automationKey: 'orderConfirmed',
        skipIfDisabled: true,
        metadata: {
          items,
          itemSummary,
          subtotalPaise: totalPaise,
          totalFormatted: formatRupees(totalPaise),
          orderNumber,
          trackingNumber,
          courierPartner,
          link: trackUrl
        }
      });
    }
  } catch {
    /* non-fatal notifications */
  }

  const refreshed = await db.prepare('SELECT * FROM orders WHERE id = ? LIMIT 1').bind(orderId).first();
  return { alreadyPaid: false, orderRow: refreshed || orderRow };
}

async function verifyRazorpayHmac(orderId: string, paymentId: string, signatureHex: string, secret: string): Promise<boolean> {
  const cleanHex = String(signatureHex || '').trim().toLowerCase();
  if (!orderId || !paymentId || !secret || !/^[a-f0-9]{64}$/.test(cleanHex)) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const sigBytes = new Uint8Array((cleanHex.match(/.{2}/g) || []).map((b) => parseInt(b, 16)));
  return crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes,
    new TextEncoder().encode(`${orderId}|${paymentId}`)
  );
}

// POST /api/orders (server-first validation, Razorpay order creation, payment verification, COD validation)
export async function onRequestPost(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;

  if (!db) {
    return new Response(
      JSON.stringify({ success: false, error: 'Cloudflare D1 Database binding "DB" is not available.' }),
      { status: 503, headers: corsHeaders }
    );
  }

  await ensureCreatorTables(db);

  try {
    if (isRateLimited(`order:${clientIp(request)}`, 12, 10 * 60 * 1000)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Too many order attempts. Please wait a few minutes and try again.' }),
        { status: 429, headers: corsHeaders }
      );
    }

    const data = await readJsonBody<Record<string, any>>(request, 64 * 1024);
    const action = String(data.action || '').trim().toLowerCase();

    // ACTION 0: Admin manual order creation (for WhatsApp / Instagram / walk-in / missed payments)
    if (action === 'admin_create_order') {
      const isAuth = await verifyAdminAuth(request, env);
      if (!isAuth) {
        return new Response(
          JSON.stringify({ success: false, error: 'Unauthorized: Admin authentication required.' }),
          { status: 401, headers: corsHeaders }
        );
      }
      const customerName = String(data.customerName || '').trim().slice(0, 120);
      const email = String(data.email || '').toLowerCase().trim().slice(0, 180);
      const rawPhone = String(data.phone || '').replace(/[^0-9]/g, '');
      const phone = rawPhone.length >= 10 ? rawPhone.slice(-10) : '';
      const address = String(data.address || '').trim().slice(0, 300);
      const city = String(data.city || '').trim().slice(0, 100);
      const state = String(data.state || '').trim().slice(0, 100);
      const pincode = String(data.pincode || '').replace(/[^0-9]/g, '').slice(0, 6);
      const rawItems = Array.isArray(data.items) ? data.items : [];
      const courierPartner = String(data.courierPartner || '').trim().slice(0, 100) || null;
      const trackingNumber = String(data.trackingNumber || '').trim().slice(0, 100) || null;
      const paymentMethod = String(data.paymentMethod || 'UPI / Manual').trim().slice(0, 60);
      const paymentStatus = String(data.paymentStatus || 'PAID').trim().toUpperCase().slice(0, 32);
      const fulfillmentStatus = String(data.fulfillmentStatus || 'VERIFIED').trim().toUpperCase().slice(0, 32);
      const shippingPaise = Math.max(0, Math.round(Number(data.shippingPaise) || 0));
      const discountPaise = Math.max(0, Math.round(Number(data.discountPaise) || 0));
      const internalNotes = String(data.internalNotes || 'Manual order added via Admin Panel').trim().slice(0, 500);
      const saveCustomer = Boolean(data.saveCustomer);

      if (!customerName || customerName.length < 2) {
        return new Response(JSON.stringify({ success: false, error: 'Customer name is required.' }), { status: 400, headers: corsHeaders });
      }
      if (!phone || phone.length !== 10) {
        return new Response(JSON.stringify({ success: false, error: 'Valid 10-digit customer mobile number is required.' }), { status: 400, headers: corsHeaders });
      }
      if (!email && !phone) {
        return new Response(JSON.stringify({ success: false, error: 'Email or phone is required.' }), { status: 400, headers: corsHeaders });
      }
      if (rawItems.length === 0) {
        return new Response(JSON.stringify({ success: false, error: 'Add at least one item to the order.' }), { status: 400, headers: corsHeaders });
      }

      const items = rawItems
        .map((it: any) => ({
          productId: String(it.productId || 'custom'),
          slug: String(it.slug || ''),
          name: String(it.name || '').trim().slice(0, 180),
          title: String(it.name || '').trim().slice(0, 180),
          quantity: Math.max(1, Math.min(99, Math.round(Number(it.quantity) || 1))),
          pricePaise: Math.max(0, Math.round(Number(it.pricePaise) || 0)),
          image: String(it.image || '').trim()
        }))
        .filter((it: any) => it.name && it.pricePaise > 0);

      if (items.length === 0) {
        return new Response(JSON.stringify({ success: false, error: 'Each item must have a valid name and price > ₹0.' }), { status: 400, headers: corsHeaders });
      }

      const subtotalPaise = items.reduce((sum: number, it: any) => sum + it.pricePaise * it.quantity, 0);
      const totalPaise = Math.max(0, subtotalPaise + shippingPaise - discountPaise);

      const customRef = String(data.orderNumber || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
      const year = new Date().getFullYear();
      const rand6 = String(Math.floor(100000 + Math.random() * 900000));
      const orderNumber = customRef || `SAT-${year}-${rand6}`;
      const orderId = `ord_manual_${crypto.randomUUID()}`;

      try {
        await db
          .prepare(`
            INSERT INTO orders (
              id, order_number, created_at, customer_name, email, phone,
              address, city, state, pincode, items_json,
              subtotal_paise, shipping_paise, discount_paise, total_paise,
              payment_method, payment_status, fulfillment_status,
              courier_partner, tracking_number, internal_notes, updated_at
            ) VALUES (?, ?, datetime('now', 'utc'), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'utc'))
          `)
          .bind(
            orderId,
            orderNumber,
            customerName,
            email,
            phone,
            address || 'Manual order',
            city || '',
            state || '',
            pincode || '',
            JSON.stringify(items),
            subtotalPaise,
            shippingPaise,
            discountPaise,
            totalPaise,
            paymentMethod,
            paymentStatus,
            fulfillmentStatus,
            courierPartner,
            trackingNumber,
            internalNotes
          )
          .run();

        let customerLinked = false;
        if (saveCustomer && email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          const existingCust: any = await db
            .prepare('SELECT id FROM customers WHERE LOWER(email) = ? OR phone = ? LIMIT 1')
            .bind(email, phone)
            .first();
          if (!existingCust) {
            await db
              .prepare(`
                INSERT INTO customers (id, full_name, email, phone, password_hash, salt, address, city, state, pincode, auth_provider, created_at, updated_at)
                VALUES (?, ?, ?, ?, '', '', ?, ?, ?, ?, 'admin', datetime('now', 'utc'), datetime('now', 'utc'))
              `)
              .bind('cust_' + crypto.randomUUID(), customerName, email, phone, address, city, state, pincode)
              .run();
            customerLinked = true;
          } else {
            customerLinked = true;
          }
        }

        const inserted: any = await db.prepare('SELECT * FROM orders WHERE id = ? LIMIT 1').bind(orderId).first();
        return new Response(
          JSON.stringify({
            success: true,
            order: formatOrderRow(inserted),
            customerLinked,
            message: `Manual order ${orderNumber} created${customerLinked ? ' & customer linked' : ''}.`
          }),
          { status: 201, headers: corsHeaders }
        );
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (/UNIQUE constraint/i.test(msg)) {
          return new Response(JSON.stringify({ success: false, error: `Order number ${orderNumber} already exists.` }), { status: 409, headers: corsHeaders });
        }
        console.error('[api/orders admin_create_order]', err);
        return new Response(JSON.stringify({ success: false, error: 'Failed to create manual order.' }), { status: 500, headers: corsHeaders });
      }
    }

    const settings = await readGlobalSettings(db);
    const pricingConfig = resolvePricingConfig(settings, env);

    const rzpKeyId = String(env?.RAZORPAY_KEY_ID || env?.PUBLIC_RAZORPAY_KEY_ID || settings.razorpayKeyId || '').trim();
    const rzpSecret = String(env?.RAZORPAY_KEY_SECRET || settings.razorpayKeySecret || '').trim();

    // ACTION 1: Verify completed Razorpay payment against stored pending server order
    if (action === 'verify_razorpay_payment') {
      const rzpOrderId = String(data.razorpayOrderId || '').trim();
      const rzpPaymentId = String(data.razorpayPaymentId || '').trim();
      const rzpSignature = String(data.razorpaySignature || '').trim();
      const orderNumber = String(data.orderNumber || '').trim();

      if (!rzpOrderId || !rzpPaymentId || !rzpSignature) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing Razorpay payment verification parameters.' }),
          { status: 400, headers: corsHeaders }
        );
      }
      if (!rzpSecret) {
        return new Response(
          JSON.stringify({ success: false, error: 'Razorpay verification secret is not configured.' }),
          { status: 503, headers: corsHeaders }
        );
      }

      const sigOk = await verifyRazorpayHmac(rzpOrderId, rzpPaymentId, rzpSignature, rzpSecret);
      if (!sigOk) {
        return new Response(
          JSON.stringify({ success: false, error: 'Payment signature verification failed.' }),
          { status: 403, headers: corsHeaders }
        );
      }

      let orderRow: any = await db
        .prepare('SELECT * FROM orders WHERE internal_notes LIKE ? LIMIT 1')
        .bind(`%rzp_order:${rzpOrderId}%`)
        .first();
      if (!orderRow && orderNumber) {
        orderRow = await db
          .prepare('SELECT * FROM orders WHERE order_number = ? LIMIT 1')
          .bind(orderNumber)
          .first();
      }
      if (!orderRow) {
        return new Response(
          JSON.stringify({ success: false, error: 'Pending order not found for this Razorpay order.' }),
          { status: 404, headers: corsHeaders }
        );
      }

      try {
        const res = await markOrderPaidIdempotent(db, env, {
          orderRow,
          razorpayPaymentId: rzpPaymentId,
          razorpayOrderId: rzpOrderId,
          source: 'checkout'
        });
        const formatted = formatOrderRow(res.orderRow);
        return new Response(
          JSON.stringify({
            success: true,
            alreadyPaid: res.alreadyPaid,
            orderId: formatted.id,
            orderNumber: formatted.orderNumber,
            trackingNumber: formatted.trackingNumber,
            courierPartner: formatted.courierPartner,
            paymentStatus: formatted.paymentStatus,
            subtotalPaise: formatted.subtotalPaise,
            shippingPaise: formatted.shippingPaise,
            discountPaise: formatted.discountPaise,
            couponCode: formatted.couponCode,
            giftPackaging: formatted.giftPackaging,
            giftPackagingPaise: formatted.giftPackagingPaise,
            totalPaise: formatted.totalPaise
          }),
          { status: 200, headers: corsHeaders }
        );
      } catch (err: any) {
        if (err?.message === 'PAYMENT_REPLAY') {
          return new Response(
            JSON.stringify({ success: false, error: 'This payment reference has already been used for another order.' }),
            { status: 409, headers: corsHeaders }
          );
        }
        throw err;
      }
    }

    // Shared customer & D1 item validation for COD, create_razorpay_order, and default POST
    const customerName = String(data.customerName || 'Valued Patron').trim().slice(0, 120);
    const email = String(data.email || '').trim().slice(0, 160);
    const phone = String(data.phone || '').trim().slice(0, 30);
    const address = String(data.address || '').trim().slice(0, 300);
    const city = String(data.city || '').trim().slice(0, 80);
    const state = String(data.state || '').trim().slice(0, 80);
    const pincode = String(data.pincode || '').replace(/[^0-9]/g, '').slice(0, 6);

    const validated = await validateCartItemsFromD1(db, data.items);
    if (!validated.ok) {
      return new Response(
        JSON.stringify({ success: false, error: validated.error }),
        { status: validated.status, headers: corsHeaders }
      );
    }

    const { items, stockUpdates, productCostMap, subtotalPaise, totalQty } = validated;
    const giftPackaging = Boolean(data.giftPackaging);
    const giftNote = String(data.giftNote || '').trim().slice(0, 240);

    // COD has been removed from storefront checkout — reject any new COD attempts cleanly
    if (action === 'validate_cod') {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Cash on Delivery is no longer available. Please pay via UPI or Razorpay.'
        }),
        { status: 400, headers: corsHeaders }
      );
    }

    const paymentMethod = String(data.paymentMethod || 'RAZORPAY').slice(0, 120);
    if (action !== 'create_razorpay_order' && /cod|cash on delivery/i.test(paymentMethod)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Cash on Delivery is no longer available. Please pay via UPI or Razorpay.'
        }),
        { status: 400, headers: corsHeaders }
      );
    }

    const rawExpectedDate = String(data.expectedDeliveryDate || '').trim();
    const expectedDeliveryDate = /^\d{4}-\d{2}-\d{2}$/.test(rawExpectedDate) ? rawExpectedDate : '';
    const dateIsWithinWeek = isDateWithinOneWeek(expectedDeliveryDate);
    const expressAirShipping = Boolean(data.expressAirShipping) && dateIsWithinWeek;

    const couponResolved = await resolveCouponForOrder(db, String(data.couponCode || ''), email, phone);

    const pricing = calculateOrderPricing({
      subtotalPaise,
      totalQty,
      config: pricingConfig,
      coupon: couponResolved.coupon,
      requestedPrepaidBonusPaise: Number(data.prepaidBonusPaise || 0),
      giftPackaging,
      expressAirShipping
    });

    const id = `ord-${crypto.randomUUID()}`;
    const orderNumber = `SAT-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
    const courierPartner = expressAirShipping
      ? 'Express Air Courier (Vapi Hub)'
      : 'Standard Air Dispatch (Vapi Hub)';
    const trackingNumber = '';
    const itemsJson = JSON.stringify(items);

    // ACTION 3: Create Razorpay server order FIRST & store a PENDING D1 order before client opens Razorpay
    if (action === 'create_razorpay_order') {
      if (!rzpKeyId || !rzpSecret) {
        return new Response(
          JSON.stringify({ success: false, error: 'Razorpay credentials are not configured on the server.' }),
          { status: 503, headers: corsHeaders }
        );
      }

      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${btoa(`${rzpKeyId}:${rzpSecret}`)}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: pricing.totalPaise,
          currency: 'INR',
          receipt: orderNumber,
          notes: {
            order_id: id,
            order_number: orderNumber,
            ...(expectedDeliveryDate ? { expected_delivery_date: expectedDeliveryDate } : {}),
            ...(expressAirShipping ? { express_air_courier: 'yes_69' } : {})
          }
        })
      });

      const rzpOrder: any = await rzpRes.json().catch(() => ({}));
      if (!rzpRes.ok || !rzpOrder?.id) {
        console.error('[api/orders create_razorpay_order]', rzpRes.status, rzpOrder);
        return new Response(
          JSON.stringify({ success: false, error: rzpOrder?.error?.description || 'Unable to create Razorpay payment order.' }),
          { status: 502, headers: corsHeaders }
        );
      }

      const rawBuyerGstin = String(data.buyerGstin || '').trim().toUpperCase();
      const buyerGstin = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(rawBuyerGstin)
        ? rawBuyerGstin
        : '';
      const preferredMode = String(data.paymentMode || '').toUpperCase() === 'UPI' ? 'UPI' : 'RAZORPAY';
      const noteParts: string[] = [`rzp_order:${rzpOrder.id}`];
      if (preferredMode === 'UPI') noteParts.push('Mode: UPI Only');
      if (expectedDeliveryDate) noteParts.push(`Expected Delivery: ${expectedDeliveryDate}`);
      if (expressAirShipping) noteParts.push(`Fast Air Courier (+₹${Math.round(pricingConfig.expressAirShippingPaise / 100)})`);
      if (pricing.appliedCouponCode) noteParts.push(`Coupon: ${pricing.appliedCouponCode}`);
      if (pricing.prepaidBonusPaise > 0) noteParts.push(`Prepaid UPI Bonus (-₹${Math.round(pricing.prepaidBonusPaise / 100)})`);
      if (giftPackaging) noteParts.push(`Gift Packaging (+₹${Math.round(pricing.giftPackagingPaise / 100)})`);
      if (buyerGstin) noteParts.push(`buyer_gstin:${buyerGstin}`);
      if (giftNote) noteParts.push(`Note: ${giftNote}`);

      await db.prepare(`
        INSERT INTO orders (
          id, order_number, customer_name, email, phone, address, city, state, pincode,
          items_json, subtotal_paise, shipping_paise, discount_paise, coupon_code, total_paise,
          payment_method, payment_status, fulfillment_status, courier_partner, tracking_number, internal_notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 'PENDING_PAYMENT', ?, ?, ?)
      `).bind(
        id, orderNumber, customerName, email, phone, address, city, state, pincode,
        itemsJson, pricing.subtotalPaise, pricing.shippingPaise, pricing.totalDiscountPaise,
        pricing.appliedCouponCode || null, pricing.totalPaise,
        preferredMode, courierPartner, trackingNumber, noteParts.join(' | ')
      ).run();

      return new Response(
        JSON.stringify({
          success: true,
          orderId: id,
          orderNumber,
          trackingNumber,
          courierPartner,
          razorpayOrderId: rzpOrder.id,
          amountPaise: pricing.totalPaise,
          currency: 'INR',
          keyId: rzpKeyId,
          subtotalPaise: pricing.subtotalPaise,
          shippingPaise: pricing.shippingPaise,
          discountPaise: pricing.totalDiscountPaise,
          expressAirShipping,
          expectedDeliveryDate: expectedDeliveryDate || undefined,
          couponCode: pricing.appliedCouponCode || undefined,
          giftPackaging,
          giftPackagingPaise: pricing.giftPackagingPaise,
          totalPaise: pricing.totalPaise
        }),
        { status: 201, headers: corsHeaders }
      );
    }

    // Backwards-compatible default POST (strict prepaid-only server pricing & signature verification)
    const isCod = false;
    const shippingPaise = pricing.shippingPaise;
    const discountPaise = pricing.totalDiscountPaise;
    const appliedCouponCode = pricing.appliedCouponCode;
    const prepaidDiscountPaise = pricing.prepaidBonusPaise;
    const giftPackagingFeePaise = pricing.giftPackagingPaise;
    const totalPaise = pricing.totalPaise;
    const matchedCreatorId = couponResolved.creatorId;
    const welcomeCouponRedeemed = couponResolved.firstOrderOnly && Boolean(appliedCouponCode);
    const expectedRazorpayAmountPaise = totalPaise;

    let paymentStatus: 'PENDING_ON_DELIVERY' | 'PAID' | 'PENDING' = isCod ? 'PENDING_ON_DELIVERY' : 'PENDING';
    let verifiedPaymentRef: string | null = null;
    if (!isCod) {
      const rzpOrderId = String(data.razorpayOrderId || '').trim();
      const rzpPaymentId = String(data.razorpayPaymentId || '').trim();
      const rzpSignature = String(data.razorpaySignature || '').trim();

      if (rzpPaymentId && /^pay_[A-Za-z0-9]+$/.test(rzpPaymentId)) {
        const paymentTag = `rzp:${rzpPaymentId}`;
        const existingReplay = await db
          .prepare('SELECT id FROM orders WHERE internal_notes = ? OR internal_notes LIKE ? LIMIT 1')
          .bind(paymentTag, `${paymentTag} |%`)
          .first();
        if (existingReplay) {
          return new Response(
            JSON.stringify({ success: false, error: 'This payment reference has already been used for an order.' }),
            { status: 409, headers: corsHeaders }
          );
        }
        verifiedPaymentRef = paymentTag;
      }

      if (rzpSecret && rzpOrderId && rzpPaymentId && rzpSignature) {
        const sigOk = await verifyRazorpayHmac(rzpOrderId, rzpPaymentId, rzpSignature, rzpSecret);
        if (!sigOk) {
          return new Response(
            JSON.stringify({ success: false, error: 'Payment signature verification failed.' }),
            { status: 403, headers: corsHeaders }
          );
        }
        paymentStatus = 'PAID';
      } else if (rzpKeyId && rzpSecret && /^pay_[A-Za-z0-9]+$/.test(rzpPaymentId)) {
        const verifyRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(rzpPaymentId)}`, {
          headers: { Authorization: `Basic ${btoa(`${rzpKeyId}:${rzpSecret}`)}` }
        });
        if (!verifyRes.ok) {
          return new Response(
            JSON.stringify({ success: false, error: 'Unable to verify Razorpay payment.' }),
            { status: 402, headers: corsHeaders }
          );
        }
        const paymentObj: any = await verifyRes.json();
        const validState = paymentObj?.status === 'captured' || paymentObj?.status === 'authorized';
        const validAmount = Number(paymentObj?.amount) >= expectedRazorpayAmountPaise;
        if (!validState || !validAmount) {
          return new Response(
            JSON.stringify({ success: false, error: 'Payment amount or status mismatch.' }),
            { status: 402, headers: corsHeaders }
          );
        }
        paymentStatus = 'PAID';
      } else {
        return new Response(
          JSON.stringify({ success: false, error: 'Verified Razorpay payment signature is required for prepaid orders.' }),
          { status: 402, headers: corsHeaders }
        );
      }
    }

    const fulfillmentStatus = 'VERIFIED';
    const noteParts: string[] = [];
    if (verifiedPaymentRef) noteParts.push(verifiedPaymentRef);
    if (isCod) {
      noteParts.push(`COD (Full Payment on Delivery): ₹${Math.round(totalPaise / 100)}`);
    }
    if (appliedCouponCode) noteParts.push(`Coupon: ${appliedCouponCode}`);
    if (prepaidDiscountPaise > 0) noteParts.push(`Prepaid UPI Bonus (-₹${Math.round(prepaidDiscountPaise / 100)})`);
    if (giftPackaging) noteParts.push(`Gift Packaging (+₹${Math.round(giftPackagingFeePaise / 100)})`);
    if (giftNote) noteParts.push(`Note: ${giftNote}`);
    const internalNotesValue = noteParts.length > 0 ? noteParts.join(' | ') : null;

    // Plain INSERT (never ON CONFLICT UPDATE) with payment replay tag & gift metadata in internal_notes
    await db.prepare(`
      INSERT INTO orders (
        id, order_number, customer_name, email, phone, address, city, state, pincode,
        items_json, subtotal_paise, shipping_paise, discount_paise, coupon_code, total_paise,
        payment_method, payment_status, fulfillment_status, courier_partner, tracking_number, internal_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id, orderNumber, customerName, email, phone, address, city, state, pincode,
      itemsJson, subtotalPaise, shippingPaise, discountPaise, appliedCouponCode || null, totalPaise,
      paymentMethod, paymentStatus, fulfillmentStatus, courierPartner, trackingNumber, internalNotesValue
    ).run();

    // Attribute 20% net-profit share to creator when order uses an active creator coupon
    if (appliedCouponCode) {
      try {
        const creatorRow: any = matchedCreatorId
          ? await db.prepare(`SELECT * FROM creators WHERE id = ? AND is_active = 1 LIMIT 1`).bind(matchedCreatorId).first()
          : await db.prepare(`SELECT * FROM creators WHERE UPPER(coupon_code) = ? AND is_active = 1 LIMIT 1`).bind(appliedCouponCode).first();
        if (creatorRow) {
          const fallbackMargin = await getCreatorDefaultMarginPercent(db);
          const calc = calculateCreatorCommissionBreakdown({
            items: items.map((it) => ({
              productId: String(it.productId || ''),
              quantity: Number(it.quantity || 1),
              unitPricePaise: Number(it.pricePaise || 0)
            })),
            productCostMap,
            grossSubtotalPaise: subtotalPaise,
            discountPaise,
            commissionPercent: Number(creatorRow.commission_percent ?? 20),
            fallbackMarginPercent: fallbackMargin
          });
          await db.prepare(`
            INSERT INTO creator_commissions (
              id, creator_id, creator_code, order_id, order_number, order_created_at,
              customer_city, item_count, gross_subtotal_paise, discount_paise, net_order_paise,
              estimated_cost_paise, estimated_profit_paise, commission_percent, commission_paise,
              is_estimated, margin_percent_used, order_payment_status, order_fulfillment_status,
              payout_status
            ) VALUES (?, ?, ?, ?, ?, datetime('now', 'utc'), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')
          `).bind(
            `ccom-${crypto.randomUUID()}`,
            creatorRow.id,
            creatorRow.coupon_code,
            id,
            orderNumber,
            city,
            calc.totalQty,
            calc.grossSubtotalPaise,
            calc.discountPaise,
            calc.netOrderPaise,
            calc.estimatedCostPaise,
            calc.estimatedProfitPaise,
            calc.commissionPercent,
            calc.commissionPaise,
            calc.isEstimated,
            calc.marginPercentUsed,
            paymentStatus,
            fulfillmentStatus
          ).run();
        }
      } catch (commErr) {
        console.error('[api/orders creator commission]', commErr);
      }
    }

    // Mark WhatsApp welcome offer as redeemed on first order
    if (welcomeCouponRedeemed) {
      try {
        const cleanOrderEmail = email.toLowerCase();
        const cleanOrderPhone = phone.replace(/[^0-9]/g, '').slice(-10);
        await db
          .prepare(
            `UPDATE whatsapp_leads
             SET first_order_used = 1, updated_at = datetime('now', 'utc')
             WHERE (LOWER(email) = ? AND ? <> '') OR (length(?) = 10 AND whatsapp_number = ?)`
          )
          .bind(cleanOrderEmail, cleanOrderEmail, cleanOrderPhone, cleanOrderPhone)
          .run();
      } catch {
        /* whatsapp_leads table may not exist yet */
      }
    }

    // Mark matching abandoned carts as CONVERTED so recovery stops immediately & track low stock
    const lowStockAlerts: string[] = [];
    try {
      const cleanOrderEmail = email.toLowerCase();
      const cleanOrderPhone = phone.replace(/[^0-9]/g, '').slice(-10);
      await db
        .prepare(
          `UPDATE abandoned_carts
           SET stage = 'CONVERTED', recovered_order_id = ?, updated_at = datetime('now', 'utc')
           WHERE stage <> 'CONVERTED'
             AND ((LOWER(email) = ? AND ? <> '') OR (length(?) = 10 AND whatsapp_number = ?))`
        )
        .bind(orderNumber, cleanOrderEmail, cleanOrderEmail, cleanOrderPhone, cleanOrderPhone)
        .run();
    } catch {
      /* abandoned_carts may not exist yet */
    }

    // Decrement product_meta stockQuantity & flip in_stock to 0 when depleted
    for (const upd of stockUpdates) {
      try {
        const metaRow: any = await db
          .prepare('SELECT meta_json FROM product_meta WHERE product_id = ? LIMIT 1')
          .bind(upd.productId)
          .first();
        if (metaRow?.meta_json) {
          const meta = JSON.parse(metaRow.meta_json);
          if (typeof meta?.stockQuantity === 'number') {
            const nextStock = Math.max(0, meta.stockQuantity - upd.quantity);
            meta.stockQuantity = nextStock;
            await db
              .prepare(`UPDATE product_meta SET meta_json = ?, updated_at = datetime('now', 'utc') WHERE product_id = ?`)
              .bind(JSON.stringify(meta), upd.productId)
              .run();
            if (nextStock <= 3) {
              const itemName = items.find((i) => i.productId === upd.productId)?.name || upd.productId;
              lowStockAlerts.push(`${itemName} (${nextStock === 0 ? 'SOLD OUT' : `${nextStock} left`})`);
            }
            if (nextStock === 0) {
              await db
                .prepare(`UPDATE products SET in_stock = 0, updated_at = datetime('now', 'utc') WHERE id = ?`)
                .bind(upd.productId)
                .run();
            }
          }
        }
      } catch {
        /* non-fatal if product_meta is absent */
      }
    }

    // Immediate Owner Informing Agent ping for new order (and low-stock warning if triggered)
    try {
      const itemSummary = items.map((i) => `${i.name} × ${i.quantity}`).join(', ').slice(0, 220);
      await notifyOwnerUrgent(db, env, {
        triggerType: 'new_order_confirmed',
        title: `New Order ${orderNumber} — ${formatRupees(totalPaise)}`,
        summary: `${customerName} placed an order via ${paymentMethod}${appliedCouponCode ? ` using coupon ${appliedCouponCode}` : ''}.${lowStockAlerts.length ? ` Low stock alert: ${lowStockAlerts.join(', ')}.` : ''}`,
        priority: lowStockAlerts.length ? 'HIGH' : 'MEDIUM',
        details: {
          OrderNumber: orderNumber,
          Customer: customerName,
          Contact: `${phone} · ${email}`,
          City: `${city}, ${state} (${pincode})`,
          Items: itemSummary,
          Total: formatRupees(totalPaise),
          Payment: `${paymentMethod} (${paymentStatus})`
        }
      });

      // Transactional AiSensy Order Confirmed WhatsApp (if enabled in Admin)
      if (phone) {
        await ensureGrowthTables(db);
        const growthCfg = await loadGrowthConfig(db, env);
        if (
          growthCfg.enabled &&
          growthCfg.whatsappProvider === 'aisensy' &&
          growthCfg.aisensyApiKey &&
          growthCfg.aisensyCampaigns?.orderConfirmed?.enabled
        ) {
          await dispatchWhatsapp(db, growthCfg, {
            phone10: phone,
            recipientName: customerName,
            message: `Thank you ${customerName} ✨ Your Satvastones order *${orderNumber}* (${formatRupees(totalPaise)}) for ${itemSummary} is confirmed! Track anytime: https://www.satvastones.in/track-order`,
            triggerType: 'order_confirmed',
            automationKey: 'orderConfirmed',
            skipIfDisabled: true,
            metadata: {
              items,
              itemSummary,
              subtotalPaise: totalPaise,
              totalFormatted: formatRupees(totalPaise),
              orderNumber,
              trackingNumber,
              courierPartner,
              link: 'https://www.satvastones.in/track-order'
            }
          });
        }
      }
    } catch {
      /* non-fatal owner / customer notification */
    }

    return new Response(
      JSON.stringify({
        success: true,
        orderId: id,
        orderNumber,
        trackingNumber,
        courierPartner,
        paymentStatus,
        subtotalPaise,
        shippingPaise,
        discountPaise,
        couponCode: appliedCouponCode || undefined,
        giftPackaging,
        giftPackagingPaise: giftPackagingFeePaise,
        totalPaise,
        message: 'Order recorded in Cloudflare D1 edge database.'
      }),
      { status: 201, headers: corsHeaders }
    );
  } catch (err: any) {
    console.error('[api/orders POST]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Unable to process order right now.' }),
      { status: 500, headers: corsHeaders }
    );
  }
}

// PUT /api/orders (Admin fulfillment update)
export async function onRequestPut(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;

  const isAuth = await verifyAdminAuth(request, env);
  if (!isAuth) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthorized: Admin authentication token required to update orders.' }),
      { status: 401, headers: corsHeaders }
    );
  }

  if (!db) {
    return new Response(
      JSON.stringify({ success: false, error: 'Cloudflare D1 Database binding "DB" is not available.' }),
      { status: 503, headers: corsHeaders }
    );
  }

  try {
    const data = await request.json() as any;

    // Full invoice / order edit from Admin Panel (GSTInvoiceModal)
    if (String(data.action || '').trim().toLowerCase() === 'admin_update_invoice') {
      const targetOrderNumber = String(data.originalOrderNumber || data.orderNumber || '').trim();
      if (!targetOrderNumber) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing orderNumber to update.' }),
          { status: 400, headers: corsHeaders }
        );
      }

      const prevOrder: any = await db
        .prepare('SELECT * FROM orders WHERE order_number = ? LIMIT 1')
        .bind(targetOrderNumber)
        .first();
      if (!prevOrder) {
        return new Response(
          JSON.stringify({ success: false, error: `Order ${targetOrderNumber} not found.` }),
          { status: 404, headers: corsHeaders }
        );
      }

      const customerName = String(data.customerName !== undefined ? data.customerName : prevOrder.customer_name || '').trim().slice(0, 120);
      const email = String(data.email !== undefined ? data.email : prevOrder.email || '').toLowerCase().trim().slice(0, 180);
      const phone = String(data.phone !== undefined ? data.phone : prevOrder.phone || '').trim().slice(0, 20);
      const address = String(data.address !== undefined ? data.address : prevOrder.address || '').trim().slice(0, 300);
      const city = String(data.city !== undefined ? data.city : prevOrder.city || '').trim().slice(0, 100);
      const state = String(data.state !== undefined ? data.state : prevOrder.state || '').trim().slice(0, 100);
      const pincode = String(data.pincode !== undefined ? data.pincode : prevOrder.pincode || '').replace(/[^0-9]/g, '').slice(0, 6);
      const paymentMethod = String(data.paymentMethod !== undefined ? data.paymentMethod : prevOrder.payment_method || '').trim().slice(0, 80);
      const paymentStatus = String(data.paymentStatus !== undefined ? data.paymentStatus : prevOrder.payment_status || 'PAID').trim().toUpperCase().slice(0, 32);
      const fulfillmentStatus = String(data.fulfillmentStatus !== undefined ? data.fulfillmentStatus : prevOrder.fulfillment_status || 'VERIFIED').trim().toUpperCase().slice(0, 32);
      const courierPartner = data.courierPartner !== undefined ? (String(data.courierPartner).trim().slice(0, 100) || null) : prevOrder.courier_partner;
      const trackingNumber = data.trackingNumber !== undefined ? (String(data.trackingNumber).trim().slice(0, 100) || null) : prevOrder.tracking_number;
      const shippingPaise = data.shippingPaise !== undefined ? Math.max(0, Math.round(Number(data.shippingPaise) || 0)) : Number(prevOrder.shipping_paise || 0);
      const discountPaise = data.discountPaise !== undefined ? Math.max(0, Math.round(Number(data.discountPaise) || 0)) : Number(prevOrder.discount_paise || 0);
      const giftPackagingPaise = Math.max(0, Math.round(Number(data.giftPackagingPaise) || 0));
      const internalNotes = data.internalNotes !== undefined ? String(data.internalNotes).trim().slice(0, 800) : String(prevOrder.internal_notes || '');
      const createdAt = data.createdAt ? String(data.createdAt).trim() : String(prevOrder.created_at || '');

      let prevItems: any[] = [];
      try { prevItems = JSON.parse(prevOrder.items_json || '[]'); } catch {}
      const rawItems = Array.isArray(data.items) ? data.items : prevItems;
      const items = rawItems
        .map((it: any) => ({
          productId: String(it.productId || 'custom'),
          slug: String(it.slug || ''),
          name: String(it.name || it.title || '').trim().slice(0, 180),
          title: String(it.name || it.title || '').trim().slice(0, 180),
          hsn: String(it.hsn || '7117').replace(/[^0-9]/g, '').slice(0, 8) || '7117',
          quantity: Math.max(1, Math.min(999, Math.round(Number(it.quantity) || 1))),
          pricePaise: Math.max(0, Math.round(Number(it.pricePaise) || 0)),
          image: String(it.image || '').trim()
        }))
        .filter((it: any) => it.name);

      if (items.length === 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'Invoice must contain at least one line item.' }),
          { status: 400, headers: corsHeaders }
        );
      }

      const subtotalPaise = items.reduce((sum: number, it: any) => sum + it.pricePaise * it.quantity, 0);
      const totalPaise = Math.max(0, subtotalPaise + shippingPaise + giftPackagingPaise - discountPaise);

      // Preserve optional buyer GSTIN/custom invoice meta cleanly inside internal_notes
      let finalNotes = internalNotes;
      const cleanBuyerGstin = String(data.buyerGstin || '').trim().toUpperCase().slice(0, 20);
      finalNotes = finalNotes.replace(/\s*\|?\s*buyer_gstin:[^\s|]*/gi, '').trim();
      if (cleanBuyerGstin) {
        finalNotes = finalNotes ? `${finalNotes} | buyer_gstin:${cleanBuyerGstin}` : `buyer_gstin:${cleanBuyerGstin}`;
      }

      await db.prepare(`
        UPDATE orders
        SET customer_name = ?,
            email = ?,
            phone = ?,
            address = ?,
            city = ?,
            state = ?,
            pincode = ?,
            items_json = ?,
            subtotal_paise = ?,
            shipping_paise = ?,
            discount_paise = ?,
            total_paise = ?,
            payment_method = ?,
            payment_status = ?,
            fulfillment_status = ?,
            courier_partner = ?,
            tracking_number = ?,
            internal_notes = ?,
            created_at = COALESCE(NULLIF(?, ''), created_at),
            updated_at = datetime('now', 'utc')
        WHERE order_number = ?
      `).bind(
        customerName, email, phone, address, city, state, pincode,
        JSON.stringify(items), subtotalPaise, shippingPaise, discountPaise, totalPaise,
        paymentMethod, paymentStatus, fulfillmentStatus,
        courierPartner, trackingNumber, finalNotes, createdAt,
        targetOrderNumber
      ).run();

      const updatedRow: any = await db.prepare('SELECT * FROM orders WHERE order_number = ? LIMIT 1').bind(targetOrderNumber).first();
      return new Response(
        JSON.stringify({
          success: true,
          order: { ...formatOrderRow(updatedRow), buyerGstin: cleanBuyerGstin },
          message: `Invoice & order ${targetOrderNumber} updated.`
        }),
        { status: 200, headers: corsHeaders }
      );
    }

    const { orderNumber, fulfillmentStatus, courierPartner, trackingNumber } = data;

    if (!orderNumber || !fulfillmentStatus) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing orderNumber or fulfillmentStatus' }),
        { status: 400, headers: corsHeaders }
      );
    }

    const prevOrder: any = await db
      .prepare('SELECT * FROM orders WHERE order_number = ? LIMIT 1')
      .bind(orderNumber)
      .first();

    if (!prevOrder) {
      return new Response(
        JSON.stringify({ success: false, error: `Order ${orderNumber} not found.` }),
        { status: 404, headers: corsHeaders }
      );
    }

    await ensureCreatorTables(db);
    await db.prepare(`
      UPDATE orders
      SET fulfillment_status = ?,
          courier_partner = COALESCE(?, courier_partner),
          tracking_number = COALESCE(?, tracking_number),
          updated_at = datetime('now', 'utc')
      WHERE order_number = ?
    `).bind(fulfillmentStatus, courierPartner || null, trackingNumber || null, orderNumber).run();

    // Sync creator commission status with order fulfillment / cancellation
    try {
      const nextFulfillUpper = String(fulfillmentStatus || '').toUpperCase();
      const cancelSync = ['CANCELLED', 'REFUNDED', 'RETURNED', 'FAILED'].includes(nextFulfillUpper) ? 'CANCELLED' : null;
      await db.prepare(`
        UPDATE creator_commissions
        SET order_fulfillment_status = ?,
            payout_status = CASE WHEN ? IS NOT NULL AND payout_status != 'PAID' THEN ? ELSE payout_status END,
            updated_at = datetime('now', 'utc')
        WHERE order_number = ?
      `).bind(fulfillmentStatus, cancelSync, cancelSync, orderNumber).run();
    } catch {
      /* creator_commissions optional */
    }

    // Transactional AiSensy Order Dispatched / Shipped WhatsApp when marked DISPATCHED, SHIPPED or OUT_FOR_DELIVERY
    let whatsappShippingStatus: string | undefined;
    try {
      const nextStatusUpper = String(fulfillmentStatus || '').toUpperCase();
      const prevStatusUpper = String(prevOrder?.fulfillment_status || '').toUpperCase();
      const isShippingTransition =
        (nextStatusUpper === 'DISPATCHED' || nextStatusUpper === 'SHIPPED' || nextStatusUpper === 'OUT_FOR_DELIVERY') &&
        (prevStatusUpper !== nextStatusUpper ||
          (trackingNumber && trackingNumber !== prevOrder?.tracking_number));

      if (isShippingTransition && prevOrder?.phone) {
        await ensureGrowthTables(db);
        const growthCfg = await loadGrowthConfig(db, env);
        if (
          growthCfg.enabled &&
          growthCfg.whatsappProvider === 'aisensy' &&
          growthCfg.aisensyApiKey &&
          growthCfg.aisensyCampaigns?.orderShipped?.enabled
        ) {
          const finalCourier = String(courierPartner || prevOrder.courier_partner || 'BlueDart Air Express');
          const finalAwb = String(trackingNumber || prevOrder.tracking_number || 'Pending AWB');
          const customerName = String(prevOrder.customer_name || 'Valued Patron');
          let parsedItems: any[] = [];
          try {
            parsedItems = JSON.parse(prevOrder.items_json || '[]');
          } catch {}
          const itemSummary =
            parsedItems
              .map((i: any) => `${i.name} × ${i.quantity || 1}`)
              .join(', ')
              .slice(0, 120) || 'your Satvastones order';

          const waRes = await dispatchWhatsapp(db, growthCfg, {
            phone10: String(prevOrder.phone),
            recipientName: customerName,
            message: `Good news ${customerName} ✨ Your Satvastones order *${orderNumber}* has been dispatched via *${finalCourier}* (AWB: ${finalAwb}). Track live: https://www.satvastones.in/track-order`,
            triggerType: 'order_shipped',
            automationKey: 'orderShipped',
            skipIfDisabled: true,
            metadata: {
              items: parsedItems,
              itemSummary,
              subtotalPaise: Number(prevOrder.total_paise) || 0,
              totalFormatted: formatRupees(Number(prevOrder.total_paise) || 0),
              orderNumber,
              courierPartner: finalCourier,
              trackingNumber: finalAwb,
              link: 'https://www.satvastones.in/track-order'
            }
          });
          whatsappShippingStatus = waRes.status;
        }
      }
    } catch {
      /* non-fatal shipping WhatsApp notification */
    }

    return new Response(
      JSON.stringify({
        success: true,
        whatsappShippingStatus,
        message: `Order ${orderNumber} updated successfully in Cloudflare D1.`
      }),
      { status: 200, headers: corsHeaders }
    );
  } catch (err: any) {
    console.error('[api/orders PUT]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Failed to update order.' }),
      { status: 500, headers: corsHeaders }
    );
  }
}

// DELETE /api/orders
export async function onRequestDelete(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;

  if (!db) {
    return new Response(
      JSON.stringify({ success: false, error: 'Cloudflare D1 Database binding "DB" is not available.' }),
      { status: 503, headers: corsHeaders }
    );
  }

  const isAuth = await verifyAdminAuth(request, env);
  if (!isAuth) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthorized: Admin authentication token required to delete orders.' }),
      { status: 401, headers: corsHeaders }
    );
  }

  try {
    const url = new URL(request.url);
    const orderNumber = url.searchParams.get('orderNumber') || url.searchParams.get('id');

    if (!orderNumber) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing orderNumber or id query param' }),
        { status: 400, headers: corsHeaders }
      );
    }

    await ensureCreatorTables(db);
    await db.prepare(`DELETE FROM orders WHERE order_number = ? OR id = ?`).bind(orderNumber, orderNumber).run();
    await db.prepare(`DELETE FROM creator_commissions WHERE order_number = ? OR order_id = ?`).bind(orderNumber, orderNumber).run();

    return new Response(
      JSON.stringify({ success: true, message: `Order ${orderNumber} deleted.` }),
      { status: 200, headers: corsHeaders }
    );
  } catch (err: any) {
    console.error('[api/orders DELETE]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Failed to delete order.' }),
      { status: 500, headers: corsHeaders }
    );
  }
}

// Helper to normalize SQLite rows to AdminOrder format
function formatOrderRow(row: any) {
  let items = [];
  try {
    items = JSON.parse(row.items_json || '[]');
  } catch {
    items = [];
  }

  const notes = String(row.internal_notes || '');
  const noteSegments = notes ? notes.split(' | ') : [];
  const giftPackaging = noteSegments.some((seg) => seg.startsWith('Gift Packaging'));
  const giftNoteSeg = noteSegments.find((seg) => seg.startsWith('Note: '));
  const giftNote = giftNoteSeg ? giftNoteSeg.slice(6).trim() : '';
  const gstinSeg = noteSegments.find((seg) => seg.toLowerCase().startsWith('buyer_gstin:'));
  const buyerGstin = gstinSeg ? gstinSeg.slice(12).trim().toUpperCase() : '';

  return {
    id: row.id,
    orderNumber: row.order_number,
    createdAt: row.created_at,
    customerName: row.customer_name,
    email: row.email,
    phone: row.phone,
    address: row.address,
    city: row.city,
    state: row.state,
    pincode: row.pincode,
    items,
    subtotalPaise: Number(row.subtotal_paise) || 0,
    shippingPaise: Number(row.shipping_paise) || 0,
    discountPaise: Number(row.discount_paise) || 0,
    couponCode: row.coupon_code || undefined,
    totalPaise: Number(row.total_paise) || 0,
    paymentMethod: row.payment_method || 'RAZORPAY',
    paymentStatus: row.payment_status || 'PAID',
    fulfillmentStatus: row.fulfillment_status || 'VERIFIED',
    courierPartner: row.courier_partner || 'Delhivery',
    trackingNumber: row.tracking_number || '',
    giftPackaging,
    giftPackagingPaise: giftPackaging ? 2500 : 0,
    ...(buyerGstin ? { buyerGstin } : {}),
    ...(giftNote ? { giftNote } : {})
  };
}
