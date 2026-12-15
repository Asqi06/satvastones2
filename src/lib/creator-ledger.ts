/**
 * SATVASTONES CREATOR & AFFILIATE PROFIT-SHARE LEDGER ENGINE
 * Shared between Cloudflare Workers (/api/creators, /api/orders, /api/coupons)
 * for D1 schema evolution, masked creator summaries, and 20% net-profit math.
 */

export interface CreatorCommissionInputItem {
  productId: string;
  quantity: number;
  unitPricePaise: number;
}

export interface CreatorCommissionCalculation {
  totalQty: number;
  grossSubtotalPaise: number;
  discountPaise: number;
  netOrderPaise: number;
  estimatedCostPaise: number;
  estimatedProfitPaise: number;
  commissionPercent: number;
  commissionPaise: number;
  isEstimated: number;
  marginPercentUsed: number;
}

export interface CreatorCouponSyncInput {
  id: string;
  name: string;
  couponCode: string;
  discountPercent: number;
  minPieces: number;
  isActive: boolean;
}

const DEFAULT_MARGIN_PERCENT = 50;
const ensuredCreatorDbs = new WeakSet<object>();

export async function ensureCreatorTables(db: any): Promise<void> {
  if (!db) return;
  if (typeof db === 'object' && ensuredCreatorDbs.has(db)) return;

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS coupon_meta (
      coupon_id TEXT PRIMARY KEY,
      min_pieces INTEGER NOT NULL DEFAULT 1,
      is_creator_coupon INTEGER NOT NULL DEFAULT 0,
      creator_id TEXT,
      override_stack_discount INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    )
  `).run();

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS creators (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      handle TEXT,
      phone TEXT,
      email TEXT,
      upi_id TEXT,
      coupon_code TEXT UNIQUE NOT NULL,
      commission_percent REAL NOT NULL DEFAULT 20.0,
      discount_percent INTEGER NOT NULL DEFAULT 10,
      min_pieces INTEGER NOT NULL DEFAULT 2,
      access_pin_hash TEXT NOT NULL,
      access_pin_salt TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    )
  `).run();

  await db.prepare(`CREATE INDEX IF NOT EXISTS idx_creators_code ON creators(coupon_code)`).run();

  await db.prepare(`
    CREATE TABLE IF NOT EXISTS creator_commissions (
      id TEXT PRIMARY KEY,
      creator_id TEXT NOT NULL,
      creator_code TEXT NOT NULL,
      order_id TEXT NOT NULL,
      order_number TEXT UNIQUE NOT NULL,
      order_created_at TEXT NOT NULL,
      customer_city TEXT,
      item_count INTEGER NOT NULL,
      gross_subtotal_paise INTEGER NOT NULL,
      discount_paise INTEGER NOT NULL,
      net_order_paise INTEGER NOT NULL,
      estimated_cost_paise INTEGER NOT NULL DEFAULT 0,
      estimated_profit_paise INTEGER NOT NULL DEFAULT 0,
      commission_percent REAL NOT NULL DEFAULT 20.0,
      commission_paise INTEGER NOT NULL DEFAULT 0,
      is_estimated INTEGER NOT NULL DEFAULT 1,
      margin_percent_used REAL NOT NULL DEFAULT 50.0,
      order_payment_status TEXT NOT NULL DEFAULT 'PENDING',
      order_fulfillment_status TEXT NOT NULL DEFAULT 'VERIFIED',
      payout_status TEXT NOT NULL DEFAULT 'PENDING',
      payout_reference TEXT,
      paid_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
    )
  `).run();

  await db.prepare(`CREATE INDEX IF NOT EXISTS idx_creator_commissions_creator ON creator_commissions(creator_id, created_at)`).run();
  await db.prepare(`CREATE INDEX IF NOT EXISTS idx_creator_commissions_order ON creator_commissions(order_number)`).run();

  // Safely ensure orders.coupon_code column exists on live D1 deployments
  try {
    const colInfo = await db.prepare(`PRAGMA table_info(orders)`).all();
    const cols = Array.isArray(colInfo?.results) ? colInfo.results : [];
    const hasCouponCode = cols.some((col: any) => String(col?.name || '').toLowerCase() === 'coupon_code');
    if (cols.length > 0 && !hasCouponCode) {
      await db.prepare(`ALTER TABLE orders ADD COLUMN coupon_code TEXT`).run();
    }
  } catch {
    // Non-fatal if PRAGMA is restricted or orders table is yet uncreated
  }
  if (typeof db === 'object') ensuredCreatorDbs.add(db);
}

export function clampMarginPercent(value: unknown, fallback = DEFAULT_MARGIN_PERCENT): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(5, Math.min(95, Math.round(num * 100) / 100));
}

export async function getCreatorDefaultMarginPercent(db: any): Promise<number> {
  try {
    const row = await db.prepare(`SELECT value_json FROM site_settings WHERE key = 'global_config'`).first();
    if (row?.value_json) {
      const parsed = JSON.parse(String(row.value_json));
      return clampMarginPercent(parsed?.creatorDefaultMarginPercent, DEFAULT_MARGIN_PERCENT);
    }
  } catch {
    // Fall back to default estimated margin
  }
  return DEFAULT_MARGIN_PERCENT;
}

export async function setCreatorDefaultMarginPercent(db: any, rawMargin: unknown): Promise<number> {
  const nextMargin = clampMarginPercent(rawMargin, DEFAULT_MARGIN_PERCENT);
  let current: Record<string, any> = {
    shippingChargePaise: 4900,
    freeShippingThresholdPaise: 49900,
    stackDiscountPercent: 15
  };

  try {
    const row = await db.prepare(`SELECT value_json FROM site_settings WHERE key = 'global_config'`).first();
    if (row?.value_json) {
      const parsed = JSON.parse(String(row.value_json));
      if (parsed && typeof parsed === 'object') {
        current = parsed;
      }
    }
  } catch {
    // Use baseline object if parsing fails
  }

  current.creatorDefaultMarginPercent = nextMargin;

  await db.prepare(`
    INSERT INTO site_settings (key, value_json, updated_at)
    VALUES ('global_config', ?, datetime('now', 'utc'))
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_at = datetime('now', 'utc')
  `).bind(JSON.stringify(current)).run();

  return nextMargin;
}

export function maskOrderNumber(orderNumber: string): string {
  const clean = String(orderNumber || '').trim();
  if (!clean) return 'SAT-••••';
  const last4 = clean.slice(-4);
  return `SAT-••••${last4}`;
}

export function classifyCreatorEarningState(
  paymentStatus: unknown,
  fulfillmentStatus: unknown,
  payoutStatus: unknown
): 'CONFIRMED' | 'PENDING' | 'CANCELLED' {
  const p = String(paymentStatus || '').toUpperCase();
  const f = String(fulfillmentStatus || '').toUpperCase();
  const payOut = String(payoutStatus || '').toUpperCase();

  if (
    payOut === 'CANCELLED' ||
    ['CANCELLED', 'REFUNDED', 'RETURNED', 'FAILED'].includes(f) ||
    ['FAILED', 'REFUNDED', 'CANCELLED'].includes(p)
  ) {
    return 'CANCELLED';
  }

  if (p === 'PAID' || f === 'DELIVERED') {
    return 'CONFIRMED';
  }

  return 'PENDING';
}

export function calculateCreatorCommissionBreakdown(params: {
  items: CreatorCommissionInputItem[];
  productCostMap: Map<string, number>;
  grossSubtotalPaise: number;
  discountPaise: number;
  commissionPercent: number;
  fallbackMarginPercent: number;
}): CreatorCommissionCalculation {
  const { items, productCostMap, grossSubtotalPaise, discountPaise, commissionPercent, fallbackMarginPercent } = params;

  const safeGross = Math.max(0, Math.round(grossSubtotalPaise));
  const safeDiscount = Math.max(0, Math.min(safeGross, Math.round(discountPaise)));
  const netOrderPaise = Math.max(0, safeGross - safeDiscount);

  let totalQty = 0;
  let estimatedCostPaise = 0;
  let estimatedProfitPaise = 0;
  let anyEstimated = false;
  let distributedDiscount = 0;

  items.forEach((item, index) => {
    const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
    const unitPrice = Math.max(0, Math.round(Number(item.unitPricePaise) || 0));
    totalQty += qty;

    const lineGross = qty * unitPrice;
    const isLast = index === items.length - 1;
    const lineDiscount = isLast
      ? Math.max(0, safeDiscount - distributedDiscount)
      : safeGross > 0
        ? Math.round((safeDiscount * lineGross) / safeGross)
        : 0;
    distributedDiscount += lineDiscount;

    const lineNet = Math.max(0, lineGross - lineDiscount);
    const knownUnitCost = Number(productCostMap.get(item.productId) || 0);

    if (knownUnitCost > 0) {
      const lineCost = Math.round(knownUnitCost) * qty;
      const lineProfit = Math.max(0, lineNet - lineCost);
      estimatedCostPaise += lineCost;
      estimatedProfitPaise += lineProfit;
    } else {
      anyEstimated = true;
      const lineProfit = Math.round((lineNet * fallbackMarginPercent) / 100);
      const lineCost = Math.max(0, lineNet - lineProfit);
      estimatedCostPaise += lineCost;
      estimatedProfitPaise += lineProfit;
    }
  });

  const safeCommPercent = Math.max(0, Math.min(90, Number(commissionPercent) || 0));
  const commissionPaise = Math.max(0, Math.round((estimatedProfitPaise * safeCommPercent) / 100));

  return {
    totalQty,
    grossSubtotalPaise: safeGross,
    discountPaise: safeDiscount,
    netOrderPaise,
    estimatedCostPaise,
    estimatedProfitPaise,
    commissionPercent: safeCommPercent,
    commissionPaise,
    isEstimated: anyEstimated ? 1 : 0,
    marginPercentUsed: fallbackMarginPercent
  };
}

export async function syncCreatorLinkedCoupon(db: any, creator: CreatorCouponSyncInput): Promise<void> {
  const normalizedCode = String(creator.couponCode || '').toUpperCase().trim();
  const couponId = `coup-creator-${creator.id}`;
  const discountPercent = Math.max(1, Math.min(80, Math.round(Number(creator.discountPercent) || 10)));
  const minPieces = Math.max(1, Math.round(Number(creator.minPieces) || 2));
  const description = `${discountPercent}% OFF on min ${minPieces} ${minPieces === 1 ? 'piece' : 'pieces'} (Creator: ${creator.name})`;

  // Clear previous coupon_meta row(s) tied to this creator if code changed
  const oldMetaRows = await db.prepare(`SELECT coupon_id FROM coupon_meta WHERE creator_id = ?`).bind(creator.id).all();
  for (const meta of oldMetaRows?.results || []) {
    if (meta.coupon_id && meta.coupon_id !== couponId) {
      await db.prepare(`DELETE FROM coupons WHERE id = ?`).bind(meta.coupon_id).run();
      await db.prepare(`DELETE FROM coupon_meta WHERE coupon_id = ?`).bind(meta.coupon_id).run();
    }
  }

  // Prefer updating an existing coupon ID if same code already belonged to this creator
  const existingByCode = await db.prepare(`SELECT id FROM coupons WHERE UPPER(code) = ?`).bind(normalizedCode).first();
  const targetCouponId = existingByCode?.id ? String(existingByCode.id) : couponId;

  await db.prepare(`
    INSERT INTO coupons (id, code, discount_percent, flat_discount_paise, min_order_paise, is_active, description)
    VALUES (?, ?, ?, NULL, 0, ?, ?)
    ON CONFLICT(code) DO UPDATE SET
      discount_percent = excluded.discount_percent,
      flat_discount_paise = NULL,
      min_order_paise = 0,
      is_active = excluded.is_active,
      description = excluded.description
  `).bind(targetCouponId, normalizedCode, discountPercent, creator.isActive ? 1 : 0, description).run();

  await db.prepare(`
    INSERT INTO coupon_meta (coupon_id, min_pieces, is_creator_coupon, creator_id, override_stack_discount, updated_at)
    VALUES (?, ?, 1, ?, 1, datetime('now', 'utc'))
    ON CONFLICT(coupon_id) DO UPDATE SET
      min_pieces = excluded.min_pieces,
      is_creator_coupon = 1,
      creator_id = excluded.creator_id,
      override_stack_discount = 1,
      updated_at = datetime('now', 'utc')
  `).bind(targetCouponId, minPieces, creator.id).run();
}
