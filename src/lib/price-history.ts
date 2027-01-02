/**
 * Statutory 30-Day Lowest Price Ledger & Compliant Discount Calculator
 * Implements India's Consumer Protection (E-Commerce) (Amendment) Rules, 2026
 * [G.S.R. 789(E), effective 1 January 2027]:
 *  - Maintains dated price logs (including flash sales) in Cloudflare D1 (`product_price_history`)
 *  - Computes the verified 30-day lowest price charged prior to any announced discount
 *  - Prevents misleading MRP-only discount percentages when an item sold for the same or lower price
 */

export interface PriceHistoryEntry {
  id: string;
  productId: string;
  pricePaise: number;
  compareAtPricePaise: number | null;
  changeReason: string;
  recordedAt: string;
}

export interface CompliantPriceSummary {
  pricePaise: number;
  compareAtPricePaise: number | null;
  lowestPrice30dPaise: number;
  hasMrp: boolean;
  hasReal30dDiscount: boolean;
  realSavePercent: number;
}

const ensuredPriceHistoryDbs = new WeakSet<object>();

export async function ensurePriceHistoryTable(db: any): Promise<void> {
  if (!db) return;
  if (typeof db === 'object' && ensuredPriceHistoryDbs.has(db)) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS product_price_history (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        price_paise INTEGER NOT NULL,
        compare_at_price_paise INTEGER,
        change_reason TEXT NOT NULL DEFAULT 'catalogue_update',
        recorded_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
      )`
    )
    .run();
  await db
    .prepare(
      `CREATE INDEX IF NOT EXISTS idx_pph_product_date
       ON product_price_history (product_id, recorded_at DESC)`
    )
    .run();
  if (typeof db === 'object') ensuredPriceHistoryDbs.add(db);
}

/**
 * Appends a dated price snapshot whenever a product is newly created or its selling/MRP price changes.
 * Deduplicates consecutive identical price snapshots so audit logs remain clean and exact.
 */
export async function recordProductPriceSnapshot(
  db: any,
  params: {
    productId: string;
    pricePaise: number;
    compareAtPricePaise?: number | null;
    reason?: string;
  }
): Promise<boolean> {
  if (!db || !params.productId || !Number.isFinite(params.pricePaise) || params.pricePaise <= 0) {
    return false;
  }
  await ensurePriceHistoryTable(db);

  const latest: any = await db
    .prepare(
      `SELECT price_paise, compare_at_price_paise
       FROM product_price_history
       WHERE product_id = ?
       ORDER BY recorded_at DESC, rowid DESC
       LIMIT 1`
    )
    .bind(params.productId)
    .first();

  const nextCompare = params.compareAtPricePaise ? Math.round(Number(params.compareAtPricePaise)) : null;
  const nextPrice = Math.round(Number(params.pricePaise));

  if (
    latest &&
    Number(latest.price_paise) === nextPrice &&
    (latest.compare_at_price_paise === null ? null : Number(latest.compare_at_price_paise)) === nextCompare
  ) {
    return false;
  }

  const id = `ph-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const reason = String(params.reason || (latest ? 'price_update' : 'initial_baseline')).slice(0, 64);

  await db
    .prepare(
      `INSERT INTO product_price_history (id, product_id, price_paise, compare_at_price_paise, change_reason, recorded_at)
       VALUES (?, ?, ?, ?, ?, datetime('now', 'utc'))`
    )
    .bind(id, params.productId, nextPrice, nextCompare, reason)
    .run();

  return true;
}

/**
 * Computes the 30-day lowest price charged for a product from dated D1 logs.
 * If the latest log matches the current reduced price and earlier 30-day logs exist,
 * the pre-sale 30-day lowest price is the minimum of those earlier 30-day logs.
 * Otherwise, returns the minimum of all 30-day logs (or the current baseline selling price).
 */
export function computeLowest30dFromEntries(
  entriesDesc: Array<{ price_paise: number }>,
  currentPricePaise: number
): number {
  const safeCurrent = Math.max(0, Math.round(Number(currentPricePaise) || 0));
  if (!entriesDesc.length) return safeCurrent;

  const prices = entriesDesc
    .map((e) => Math.round(Number(e.price_paise) || 0))
    .filter((v) => v > 0);

  if (!prices.length) return safeCurrent;

  // If the product was just discounted and has earlier 30-day entries, evaluate the 30 days prior to this reduction
  if (prices.length >= 2 && prices[0] === safeCurrent) {
    const priorPrices = prices.slice(1);
    const priorMin = Math.min(...priorPrices);
    if (priorMin > 0) return priorMin;
  }

  return Math.min(...prices, safeCurrent || prices[0]);
}

export async function getLowest30DayPriceForProduct(
  db: any,
  productId: string,
  currentPricePaise: number
): Promise<number> {
  const safeCurrent = Math.max(0, Math.round(Number(currentPricePaise) || 0));
  if (!db || !productId) return safeCurrent;
  try {
    await ensurePriceHistoryTable(db);
    const { results } = await db
      .prepare(
        `SELECT price_paise
         FROM product_price_history
         WHERE product_id = ? AND recorded_at >= datetime('now', '-30 days')
         ORDER BY recorded_at DESC, rowid DESC
         LIMIT 100`
      )
      .bind(productId)
      .all();
    return computeLowest30dFromEntries((results || []) as Array<{ price_paise: number }>, safeCurrent);
  } catch {
    return safeCurrent;
  }
}

export async function getLowest30DayPricesMap(
  db: any,
  rows: Array<{ id: string; price_paise: number }>
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  for (const r of rows) {
    map.set(String(r.id), Math.max(0, Math.round(Number(r.price_paise) || 0)));
  }
  if (!db || !rows.length) return map;

  try {
    await ensurePriceHistoryTable(db);
    const { results } = await db
      .prepare(
        `SELECT product_id, price_paise
         FROM product_price_history
         WHERE recorded_at >= datetime('now', '-30 days')
         ORDER BY recorded_at DESC, rowid DESC`
      )
      .all();

    const grouped = new Map<string, Array<{ price_paise: number }>>();
    for (const row of results || []) {
      const pid = String(row.product_id);
      if (!grouped.has(pid)) grouped.set(pid, []);
      grouped.get(pid)!.push({ price_paise: Number(row.price_paise) });
    }

    for (const r of rows) {
      const pid = String(r.id);
      const entries = grouped.get(pid) || [];
      map.set(pid, computeLowest30dFromEntries(entries, Number(r.price_paise)));
    }
  } catch {
    /* non-fatal fallback to current selling price */
  }
  return map;
}

export async function getPriceHistoryLogs(
  db: any,
  productId?: string,
  limit = 100
): Promise<PriceHistoryEntry[]> {
  if (!db) return [];
  await ensurePriceHistoryTable(db);
  const safeLimit = Math.min(500, Math.max(1, Math.round(Number(limit) || 100)));
  const stmt = productId
    ? db
        .prepare(
          `SELECT id, product_id, price_paise, compare_at_price_paise, change_reason, recorded_at
           FROM product_price_history
           WHERE product_id = ?
           ORDER BY recorded_at DESC, rowid DESC
           LIMIT ?`
        )
        .bind(productId, safeLimit)
    : db
        .prepare(
          `SELECT id, product_id, price_paise, compare_at_price_paise, change_reason, recorded_at
           FROM product_price_history
           ORDER BY recorded_at DESC, rowid DESC
           LIMIT ?`
        )
        .bind(safeLimit);

  const { results } = await stmt.all();
  return (results || []).map((r: any) => ({
    id: String(r.id),
    productId: String(r.product_id),
    pricePaise: Number(r.price_paise),
    compareAtPricePaise: r.compare_at_price_paise === null ? null : Number(r.compare_at_price_paise),
    changeReason: String(r.change_reason || 'catalogue_update'),
    recordedAt: String(r.recorded_at || '')
  }));
}

/**
 * Resolves legally compliant price & savings display values for storefront UI.
 * Savings % badges are ONLY shown when current selling price is genuinely lower than
 * the verified 30-day lowest price (never inflated from MRP alone).
 */
export function resolveCompliantPricing(params: {
  pricePaise: number;
  compareAtPricePaise?: number | null;
  lowestPrice30dPaise?: number | null;
}): CompliantPriceSummary {
  const pricePaise = Math.max(0, Math.round(Number(params.pricePaise) || 0));
  const compareAtPricePaise =
    params.compareAtPricePaise && Number(params.compareAtPricePaise) > pricePaise
      ? Math.round(Number(params.compareAtPricePaise))
      : null;
  const lowestPrice30dPaise =
    params.lowestPrice30dPaise && Number(params.lowestPrice30dPaise) > 0
      ? Math.round(Number(params.lowestPrice30dPaise))
      : pricePaise;

  const hasMrp = Boolean(compareAtPricePaise && compareAtPricePaise > pricePaise);
  const hasReal30dDiscount = lowestPrice30dPaise > pricePaise;
  const realSavePercent = hasReal30dDiscount
    ? Math.round(((lowestPrice30dPaise - pricePaise) / lowestPrice30dPaise) * 100)
    : 0;

  return {
    pricePaise,
    compareAtPricePaise,
    lowestPrice30dPaise,
    hasMrp,
    hasReal30dDiscount,
    realSavePercent
  };
}
