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
  dispatchWhatsapp,
  ensureGrowthTables,
  formatRupees,
  loadGrowthConfig,
  notifyOwnerUrgent
} from '../../src/lib/growth-agent';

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

// POST /api/orders (Checkout completion)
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
    if (isRateLimited(`order:${clientIp(request)}`, 6, 10 * 60 * 1000)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Too many order attempts. Please wait a few minutes and try again.' }),
        { status: 429, headers: corsHeaders }
      );
    }

    const data = await readJsonBody<Record<string, any>>(request, 64 * 1024);
    const settings = await readGlobalSettings(db);
    const stackDiscountPercent = Math.min(
      50,
      Math.max(0, Number(settings.stackDiscountPercent ?? env?.STACK_DISCOUNT_PERCENT) || 15)
    );

    // Server-owned immutable IDs — client cannot overwrite existing orders
    const id = `ord-${crypto.randomUUID()}`;
    const orderNumber = `SAT-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
    const customerName = String(data.customerName || 'Valued Patron').trim().slice(0, 120);
    const email = String(data.email || '').trim().slice(0, 160);
    const phone = String(data.phone || '').trim().slice(0, 30);
    const address = String(data.address || '').trim().slice(0, 300);
    const city = String(data.city || '').trim().slice(0, 80);
    const state = String(data.state || '').trim().slice(0, 80);
    const pincode = String(data.pincode || '').replace(/[^0-9]/g, '').slice(0, 6);

    const rawItems = Array.isArray(data.items) ? data.items.slice(0, 50) : [];
    if (rawItems.length === 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'An order must contain at least one item.' }),
        { status: 400, headers: corsHeaders }
      );
    }

    // Recompute all prices & verify stock strictly from D1 — never trust client prices.
    const totalQuantity = rawItems.reduce(
      (sum: number, it: any) => sum + Math.max(1, Math.min(20, Math.floor(Number(it?.quantity) || 1))),
      0
    );
    const eligibleForStack = totalQuantity >= 2;

    const items: Array<Record<string, any>> = [];
    const rawUnitPrices: number[] = [];
    const productCostMap = new Map<string, number>();
    const stockUpdates: Array<{ productId: string; quantity: number }> = [];
    let subtotalPaise = 0;
    let rawBaseSubtotalPaise = 0;
    let autoStackDiscountPaise = 0;

    for (const item of rawItems) {
      const productId = String(item?.productId || item?.id || '').trim();
      const quantity = Math.max(1, Math.min(20, Math.floor(Number(item?.quantity) || 1)));
      const variantId = String(item?.variantId || '').trim();

      if (!productId) {
        return new Response(
          JSON.stringify({ success: false, error: 'Invalid cart item.' }),
          { status: 400, headers: corsHeaders }
        );
      }

      const product: any = await db
        .prepare('SELECT id, name, slug, image_url, price_paise, in_stock FROM products WHERE id = ? LIMIT 1')
        .bind(productId)
        .first();

      if (!product || Number(product.in_stock) === 0 || Number(product.price_paise) <= 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'One or more items in your bag are currently unavailable.' }),
          { status: 409, headers: corsHeaders }
        );
      }

      // Check per-item stockQuantity & wholesale cost in product_meta if configured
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
            return new Response(
              JSON.stringify({ success: false, error: `${product.name} does not have enough stock left.` }),
              { status: 409, headers: corsHeaders }
            );
          }
        }
      } catch {
        /* product_meta table optional */
      }

      const basePricePaise = Number(product.price_paise);
      const pricePaise = basePricePaise;

      subtotalPaise += pricePaise * quantity;
      rawBaseSubtotalPaise += basePricePaise * quantity;
      rawUnitPrices.push(basePricePaise);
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

    if (eligibleForStack && stackDiscountPercent > 0) {
      autoStackDiscountPaise = Math.round((rawBaseSubtotalPaise * (stackDiscountPercent / 100)) / 100) * 100;
    }

    // Shipping follows the owner's settings (default ₹799 prepaid-only threshold).
    const freeShippingThreshold = Math.max(
      79900,
      Number(settings.freeShippingThresholdPaise ?? env?.FREE_SHIPPING_THRESHOLD_PAISE) || 79900
    );
    const shippingChargePaise = Math.max(
      0,
      Number(settings.shippingChargePaise ?? env?.SHIPPING_CHARGE_PAISE) || 4900
    );
    const postStackSubtotalPaise = Math.max(0, subtotalPaise - autoStackDiscountPaise);
    let shippingPaise = postStackSubtotalPaise >= freeShippingThreshold ? 0 : shippingChargePaise;

    // Coupon discounts (including min-piece Creator codes & WELCOME15FREE) are recomputed server-side.
    const couponCode = String(data.couponCode || '').trim().toUpperCase();
    let appliedCouponCode = '';
    let matchedCreatorId = '';
    let couponDiscountPaise = 0;
    let welcomeCouponRedeemed = false;

    if (couponCode) {
      const coupon = await lookupCoupon(db, couponCode);
      const effectiveSubtotalForCheck = rawBaseSubtotalPaise;
      const minPieces = Math.max(1, Number(coupon?.minPieces || 1));

      if (coupon && totalQuantity >= minPieces && effectiveSubtotalForCheck >= coupon.minOrderPaise) {
        let couponAllowed = true;
        if (coupon.firstOrderOnly) {
          const cleanOrderEmail = email.toLowerCase();
          const cleanOrderPhone = phone.replace(/[^0-9]/g, '').slice(-10);
          try {
            const priorOrder = await db
              .prepare(
                `SELECT id FROM orders
                 WHERE (LOWER(email) = ? AND ? <> '')
                    OR (length(?) = 10 AND substr(replace(replace(replace(phone, ' ', ''), '-', ''), '+91', ''), -10) = ?)
                 LIMIT 1`
              )
              .bind(cleanOrderEmail, cleanOrderEmail, cleanOrderPhone, cleanOrderPhone)
              .first();
            if (priorOrder) couponAllowed = false;
          } catch {
            /* ignore if orders query fails */
          }
        }
        if (couponAllowed) {
          if (coupon.overrideStackDiscount) {
            // Creator coupon replaces the automatic 15% stack discount cleanly on raw prices
            items.forEach((it, idx) => {
              it.pricePaise = rawUnitPrices[idx];
            });
            subtotalPaise = rawBaseSubtotalPaise;
            autoStackDiscountPaise = 0;
          }

          couponDiscountPaise = coupon.discountPercent
            ? Math.round(((subtotalPaise * Math.min(100, Math.max(0, coupon.discountPercent))) / 100) / 100) * 100
            : Math.min(subtotalPaise, Math.max(0, coupon.flatDiscountPaise || 0));

          if (coupon.overrideStackDiscount || couponDiscountPaise >= autoStackDiscountPaise || coupon.freeShipping) {
            appliedCouponCode = couponCode;
            if (coupon.creatorId) matchedCreatorId = coupon.creatorId;
          }

          if (coupon.freeShipping) {
            shippingPaise = 0;
          } else if (coupon.overrideStackDiscount) {
            const netAfterCreator = Math.max(0, subtotalPaise - couponDiscountPaise);
            shippingPaise = netAfterCreator >= freeShippingThreshold ? 0 : shippingChargePaise;
          }

          if (coupon.firstOrderOnly) {
            welcomeCouponRedeemed = true;
          }
        }
      }
    }

    const itemsJson = JSON.stringify(items);
    const rawBaseDiscountPaise = Math.max(autoStackDiscountPaise, couponDiscountPaise);

    const paymentMethod = String(data.paymentMethod || 'RAZORPAY').slice(0, 120);
    const isCod = /cod|cash on delivery/i.test(paymentMethod);

    // Partial COD Policy (configurable from Admin Settings; defaults: 30% advance, max 5% discount cap, no free shipping)
    const codMaxDiscountPct = Math.min(20, Math.max(0, Number(settings.codMaxDiscountPercent ?? 5)));
    const partialCodAdvancePct = Math.min(80, Math.max(10, Number(settings.partialCodAdvancePercent ?? 30)));
    const upiBonusEnabled = settings.prepaidUpiBonusEnabled !== false;
    const upiBonusMaxPaise = Math.min(20000, Math.max(0, Math.round(Number(settings.prepaidUpiBonusMaxRupees ?? 200)) * 100));

    const maxCodDiscountPaise = Math.round((subtotalPaise * (codMaxDiscountPct / 100)) / 100) * 100;
    const baseDiscountPaise = isCod ? Math.min(rawBaseDiscountPaise, maxCodDiscountPaise) : rawBaseDiscountPaise;
    if (isCod) {
      shippingPaise = shippingChargePaise;
    }

    const netOrderPaise = Math.max(0, subtotalPaise - baseDiscountPaise);

    // Random Prepaid UPI instant reward (strictly bounded server-side to <= 35% of net order & <= admin max)
    const requestedBonusPaise = Math.max(0, Math.round(Number(data.prepaidBonusPaise || 0) / 100) * 100);
    const maxAllowedBonusPaise = upiBonusEnabled
      ? Math.min(upiBonusMaxPaise, Math.floor((netOrderPaise * 0.35) / 100) * 100)
      : 0;
    const prepaidDiscountPaise = !isCod
      ? Math.min(requestedBonusPaise, maxAllowedBonusPaise)
      : 0;
    const discountPaise = baseDiscountPaise + prepaidDiscountPaise;

    const giftPackaging = Boolean(data.giftPackaging);
    const giftPackagingFeePaise = giftPackaging ? 2500 : 0; // Optional ₹25 gift packaging
    const giftNote = String(data.giftNote || '').trim().slice(0, 240);
    const totalPaise = Math.max(0, netOrderPaise - prepaidDiscountPaise + shippingPaise + giftPackagingFeePaise);

    // Partial COD requires configured % advance via Razorpay; remaining balance collected at doorstep
    const codAdvancePaise = isCod ? Math.max(100, Math.round((totalPaise * (partialCodAdvancePct / 100)) / 100) * 100) : 0;
    const codBalancePaise = isCod ? Math.max(0, totalPaise - codAdvancePaise) : 0;
    const expectedRazorpayAmountPaise = isCod ? codAdvancePaise : totalPaise;

    // Server-controlled payment verification + replay protection (both Full Prepaid and 30% Partial COD advance)
    let paymentStatus: 'PENDING_ON_DELIVERY' | 'PAID' | 'PENDING' = isCod ? 'PENDING_ON_DELIVERY' : 'PENDING';
    let verifiedPaymentRef: string | null = null;
    {
      const rzpKeyId = String(env?.RAZORPAY_KEY_ID || env?.PUBLIC_RAZORPAY_KEY_ID || settings.razorpayKeyId || '').trim();
      const rzpSecret = String(env?.RAZORPAY_KEY_SECRET || settings.razorpayKeySecret || '').trim();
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
        // Cryptographic HMAC-SHA256 verification
        const key = await crypto.subtle.importKey(
          'raw',
          new TextEncoder().encode(rzpSecret),
          { name: 'HMAC', hash: 'SHA-256' },
          false,
          ['verify']
        );
        const sigPairs = rzpSignature.match(/.{1,2}/g) || [];
        const sigBytes = new Uint8Array(sigPairs.map((b) => parseInt(b, 16)));
        const sigOk = await crypto.subtle.verify(
          'HMAC',
          key,
          sigBytes,
          new TextEncoder().encode(`${rzpOrderId}|${rzpPaymentId}`)
        );
        if (!sigOk) {
          return new Response(
            JSON.stringify({ success: false, error: 'Payment signature verification failed.' }),
            { status: 403, headers: corsHeaders }
          );
        }
        paymentStatus = isCod ? 'PENDING_ON_DELIVERY' : 'PAID';
      } else if (rzpKeyId && rzpSecret && /^pay_[A-Za-z0-9]+$/.test(rzpPaymentId)) {
        // Server-to-server Razorpay payment status & amount verification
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
        paymentStatus = isCod ? 'PENDING_ON_DELIVERY' : 'PAID';
      } else {
        paymentStatus = isCod ? 'PENDING_ON_DELIVERY' : 'PENDING';
      }
    }

    const fulfillmentStatus = 'VERIFIED';
    const courierPartner = 'BlueDart Express (Vapi Hub)';
    const trackingNumber = `VAP-${Math.floor(10000000 + Math.random() * 90000000)}`;

    const noteParts: string[] = [];
    if (verifiedPaymentRef) noteParts.push(verifiedPaymentRef);
    if (isCod) {
      noteParts.push(
        `Partial COD: 30% Advance ₹${Math.round(codAdvancePaise / 100)} via Razorpay · Balance on Delivery ₹${Math.round(codBalancePaise / 100)}`
      );
    }
    if (appliedCouponCode) noteParts.push(`Coupon: ${appliedCouponCode}${isCod ? ' (5% COD cap)' : ''}`);
    if (prepaidDiscountPaise > 0) noteParts.push(`Prepaid UPI Bonus (-₹${Math.round(prepaidDiscountPaise / 100)})`);
    if (giftPackaging) noteParts.push('Gift Packaging (+₹25)');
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
    courierPartner: row.courier_partner || 'BlueDart Air Express',
    trackingNumber: row.tracking_number || '',
    giftPackaging,
    giftPackagingPaise: giftPackaging ? 2500 : 0,
    ...(giftNote ? { giftNote } : {})
  };
}
