// Cloudflare Worker endpoint:
//   GET  /api/tracking?awb=<AWB> | ?ref=<ORDER_OR_AWB> [&refresh=1]
//   POST /api/delhivery-webhook  (Delhivery One Push API webhook — 100% free)
//
// Uses Delhivery's official free Tracking API (https://track.delhivery.com/api/v1/packages/json/)
// authenticated with DELHIVERY_API_TOKEN (Cloudflare Worker secret or site_settings).
// Responses are cached in D1 (`shipment_tracking_cache`) to stay well within Delhivery's
// 750 req / 5 min limit and keep Cloudflare Free Tier usage minimal.
// No consignee PII (name, phone, email, street address) is ever exposed.
import { clientIp, isRateLimited, readJsonBody } from '../../src/lib/http';

interface Env {
  DB: any;
  DELHIVERY_API_TOKEN?: string;
  DELHIVERY_WEBHOOK_SECRET?: string;
  [key: string]: any;
}

export interface TrackingScan {
  timestamp: string;
  status: string;
  statusType: string;
  location: string;
  instructions: string;
}

export interface TrackingSnapshot {
  awb: string;
  orderNumber?: string;
  carrier: string;
  status: string;
  statusType: string;
  currentLocation: string;
  origin: string;
  destination: string;
  expectedDeliveryDate: string;
  deliveredDate: string;
  lastScanAt: string;
  scans: TrackingScan[];
  fetchedAt: string;
}

const jsonHeaders = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store'
};

const AWB_RE = /^[A-Za-z0-9\-]{6,32}$/;
const ACTIVE_CACHE_MS = 15 * 60 * 1000; // 15 min normal cache
const MANUAL_REFRESH_CACHE_MS = 2 * 60 * 1000; // 2 min cooldown on manual refresh button

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: jsonHeaders });
}

async function ensureTrackingCacheTable(db: any) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS shipment_tracking_cache (
        awb TEXT PRIMARY KEY,
        order_number TEXT,
        carrier TEXT DEFAULT 'Delhivery',
        status TEXT,
        status_type TEXT,
        current_location TEXT,
        origin TEXT,
        destination TEXT,
        expected_delivery_date TEXT,
        delivered_date TEXT,
        last_scan_at TEXT,
        scans_json TEXT,
        fetched_at TEXT
      )`
    )
    .run();
}

async function readDelhiveryConfig(db: any, env: Env): Promise<{ token: string; webhookSecret: string }> {
  let token = String(env.DELHIVERY_API_TOKEN || '').trim();
  let webhookSecret = String(env.DELHIVERY_WEBHOOK_SECRET || '').trim();
  if (!token || !webhookSecret) {
    try {
      const row: any = await db
        .prepare(`SELECT value_json FROM site_settings WHERE key = 'global_config' LIMIT 1`)
        .first();
      if (row?.value_json) {
        const parsed = JSON.parse(row.value_json);
        if (!token && parsed?.delhiveryApiToken) {
          token = String(parsed.delhiveryApiToken).trim();
        }
        if (!webhookSecret && parsed?.delhiveryWebhookSecret) {
          webhookSecret = String(parsed.delhiveryWebhookSecret).trim();
        }
      }
    } catch {
      /* ignore missing table */
    }
  }
  return { token, webhookSecret };
}

function buildTrackingUrl(carrier: string, awb: string): string {
  const c = String(carrier || '').toLowerCase();
  const encoded = encodeURIComponent(awb);
  if (!awb) return '';
  if (c.includes('bluedart') || c.includes('blue dart')) {
    return `https://www.bluedart.com/tracking?trackFor=0&trackNo=${encoded}`;
  }
  if (c.includes('xpressbees')) {
    return `https://www.xpressbees.com/shipment/tracking?awbNo=${encoded}`;
  }
  // Default to Delhivery official tracker
  return `https://www.delhivery.com/track-v2/package/${encoded}`;
}

function isDeliveredStatus(status: string, statusType: string): boolean {
  return String(statusType || '').toUpperCase() === 'DL' || /\bdelivered\b/i.test(String(status || ''));
}

export function mapDelhiveryToFulfillmentStatus(status: string, statusType: string): string | null {
  const st = String(status || '').trim();
  const type = String(statusType || '').trim().toUpperCase();
  if (!st && !type) return null;

  if (isDeliveredStatus(st, type)) return 'DELIVERED';
  if (/out\s*for\s*delivery|\bofd\b/i.test(st)) return 'OUT_FOR_DELIVERY';
  if (/in\s*transit|reached|departed|forwarded|pending|dispatched/i.test(st)) return 'IN_TRANSIT';
  if (type === 'PU' || /picked\s*up|pickup/i.test(st)) return 'DISPATCHED_FROM_VAPI';
  if (/manifested|not\s*picked/i.test(st)) return 'PACKING_AT_VAPI';
  return null;
}

function cleanScanText(value: unknown, maxLen = 180): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Normalizes Delhivery's Pull API (`ShipmentData[0].Shipment`) response.
 * Strips all consignee PII so only public hub/city scan events are ever returned.
 */
function parseDelhiveryPullResponse(payload: any, fallbackAwb: string): TrackingSnapshot | null {
  const shipment = payload?.ShipmentData?.[0]?.Shipment;
  if (!shipment || typeof shipment !== 'object') return null;

  const awb = cleanScanText(shipment.AWB || fallbackAwb, 40).toUpperCase();
  const statusObj = shipment.Status || {};
  const status = cleanScanText(statusObj.Status || statusObj.SubStatus || 'In Transit', 80);
  const statusType = cleanScanText(statusObj.StatusType || '', 16).toUpperCase();
  const currentLocation = cleanScanText(
    statusObj.StatusLocation || statusObj.Location || shipment.Destination || '',
    120
  );
  const origin = cleanScanText(shipment.Origin || 'Vapi, Gujarat', 120);
  const destination = cleanScanText(
    shipment.Destination || shipment.Consignee?.City || '',
    120
  );
  const expectedDeliveryDate = cleanScanText(
    shipment.ExpectedDeliveryDate || shipment.PromisedDeliveryDate || '',
    40
  );
  const deliveredDate = cleanScanText(shipment.DeliveredDate || '', 40);

  const rawScans: any[] = Array.isArray(shipment.Scans) ? shipment.Scans : [];
  const scans: TrackingScan[] = rawScans
    .map((entry) => {
      const d = entry?.ScanDetail || entry || {};
      return {
        timestamp: cleanScanText(d.ScanDateTime || d.StatusDateTime || '', 40),
        status: cleanScanText(d.Scan || d.Status || '', 80),
        statusType: cleanScanText(d.ScanType || d.StatusType || '', 16).toUpperCase(),
        location: cleanScanText(d.ScannedLocation || d.Location || d.StatusLocation || '', 120),
        instructions: cleanScanText(d.Instructions || d.Remarks || '', 180)
      };
    })
    .filter((s) => s.timestamp || s.status || s.location)
    .sort((a, b) => {
      const ta = Date.parse(a.timestamp) || 0;
      const tb = Date.parse(b.timestamp) || 0;
      return tb - ta;
    })
    .slice(0, 60);

  const lastScanAt = cleanScanText(
    scans[0]?.timestamp || statusObj.StatusDateTime || statusObj.UpdatedDate || '',
    40
  );

  // If Delhivery left currentLocation empty, pull from latest scan
  const resolvedLocation = currentLocation || scans[0]?.location || '';

  return {
    awb,
    orderNumber: cleanScanText(shipment.RefNo || shipment.ReferenceNo || '', 60) || undefined,
    carrier: 'Delhivery',
    status,
    statusType,
    currentLocation: resolvedLocation,
    origin,
    destination,
    expectedDeliveryDate,
    deliveredDate,
    lastScanAt,
    scans,
    fetchedAt: new Date().toISOString()
  };
}

function rowToSnapshot(row: any): TrackingSnapshot {
  let scans: TrackingScan[] = [];
  try {
    const parsed = JSON.parse(row.scans_json || '[]');
    if (Array.isArray(parsed)) scans = parsed;
  } catch {
    scans = [];
  }
  return {
    awb: String(row.awb || ''),
    orderNumber: row.order_number ? String(row.order_number) : undefined,
    carrier: String(row.carrier || 'Delhivery'),
    status: String(row.status || ''),
    statusType: String(row.status_type || ''),
    currentLocation: String(row.current_location || ''),
    origin: String(row.origin || ''),
    destination: String(row.destination || ''),
    expectedDeliveryDate: String(row.expected_delivery_date || ''),
    deliveredDate: String(row.delivered_date || ''),
    lastScanAt: String(row.last_scan_at || ''),
    scans,
    fetchedAt: String(row.fetched_at || '')
  };
}

async function saveSnapshot(db: any, snap: TrackingSnapshot) {
  await ensureTrackingCacheTable(db);
  await db
    .prepare(
      `INSERT INTO shipment_tracking_cache (
        awb, order_number, carrier, status, status_type, current_location,
        origin, destination, expected_delivery_date, delivered_date,
        last_scan_at, scans_json, fetched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(awb) DO UPDATE SET
        order_number = COALESCE(NULLIF(excluded.order_number, ''), shipment_tracking_cache.order_number),
        carrier = excluded.carrier,
        status = excluded.status,
        status_type = excluded.status_type,
        current_location = excluded.current_location,
        origin = COALESCE(NULLIF(excluded.origin, ''), shipment_tracking_cache.origin),
        destination = COALESCE(NULLIF(excluded.destination, ''), shipment_tracking_cache.destination),
        expected_delivery_date = COALESCE(NULLIF(excluded.expected_delivery_date, ''), shipment_tracking_cache.expected_delivery_date),
        delivered_date = COALESCE(NULLIF(excluded.delivered_date, ''), shipment_tracking_cache.delivered_date),
        last_scan_at = excluded.last_scan_at,
        scans_json = excluded.scans_json,
        fetched_at = excluded.fetched_at`
    )
    .bind(
      snap.awb,
      snap.orderNumber || null,
      snap.carrier || 'Delhivery',
      snap.status,
      snap.statusType,
      snap.currentLocation,
      snap.origin,
      snap.destination,
      snap.expectedDeliveryDate,
      snap.deliveredDate,
      snap.lastScanAt,
      JSON.stringify(snap.scans.slice(0, 60)),
      snap.fetchedAt
    )
    .run();
}

async function syncOrderFulfillmentStatus(db: any, awb: string, orderNumber: string | undefined, status: string, statusType: string) {
  const mapped = mapDelhiveryToFulfillmentStatus(status, statusType);
  if (!mapped) return;
  try {
    // Never overwrite CANCELLED / REFUNDED or downgrade an already DELIVERED order
    const protectedStatuses = mapped === 'DELIVERED'
      ? `('CANCELLED', 'REFUNDED')`
      : `('DELIVERED', 'CANCELLED', 'REFUNDED')`;
    if (orderNumber) {
      await db
        .prepare(
          `UPDATE orders
           SET fulfillment_status = ?
           WHERE (UPPER(tracking_number) = ? OR UPPER(order_number) = ?)
             AND UPPER(COALESCE(fulfillment_status, '')) NOT IN ${protectedStatuses}`
        )
        .bind(mapped, awb.toUpperCase(), orderNumber.toUpperCase())
        .run();
    } else {
      await db
        .prepare(
          `UPDATE orders
           SET fulfillment_status = ?
           WHERE UPPER(tracking_number) = ?
             AND UPPER(COALESCE(fulfillment_status, '')) NOT IN ${protectedStatuses}`
        )
        .bind(mapped, awb.toUpperCase())
        .run();
    }
  } catch (err) {
    console.warn('[tracking] Failed to sync order fulfillment_status:', err);
  }
}

async function fetchFromDelhivery(awb: string, token: string): Promise<{ ok: true; data: TrackingSnapshot } | { ok: false; error: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(
      `https://track.delhivery.com/api/v1/packages/json/?waybill=${encodeURIComponent(awb)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Token ${token}`,
          Accept: 'application/json'
        },
        signal: controller.signal
      }
    );
    if (!res.ok) {
      return { ok: false, error: `Courier returned HTTP ${res.status}.` };
    }
    const payload = await res.json();
    const parsed = parseDelhiveryPullResponse(payload, awb);
    if (!parsed) {
      return { ok: false, error: 'No scan updates found for this AWB yet. Delhivery usually updates within a few hours of pickup.' };
    }
    return { ok: true, data: parsed };
  } catch (err: any) {
    const isTimeout = err?.name === 'AbortError';
    return {
      ok: false,
      error: isTimeout ? 'Courier tracking timed out. Please try again in a moment.' : 'Unable to reach Delhivery right now.'
    };
  } finally {
    clearTimeout(timeout);
  }
}

// Constant-time string comparison for webhook secret checks
function timingSafeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// GET /api/tracking?awb=... or ?ref=... [&refresh=1]
export async function onRequestGet(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;

  if (!db) {
    return new Response(
      JSON.stringify({ success: false, error: 'Database unavailable.' }),
      { status: 503, headers: jsonHeaders }
    );
  }

  const ip = clientIp(request);
  if (isRateLimited(`tracking:${ip}`, 30, 60_000)) {
    return new Response(
      JSON.stringify({ success: false, error: 'Too many tracking requests. Please wait a minute and retry.' }),
      { status: 429, headers: jsonHeaders }
    );
  }

  const url = new URL(request.url);
  let awb = cleanScanText(url.searchParams.get('awb') || '', 40).toUpperCase();
  const ref = cleanScanText(url.searchParams.get('ref') || '', 60).toUpperCase();
  const forceRefresh = url.searchParams.get('refresh') === '1';

  let orderNumber: string | undefined;
  let carrier = 'Delhivery';
  let orderFulfillmentStatus = '';

  try {
    if (ref || awb) {
      const lookup = ref || awb;
      const orderRow: any = await db
        .prepare(
          `SELECT order_number, tracking_number, courier_partner, fulfillment_status
           FROM orders
           WHERE UPPER(order_number) = ? OR UPPER(tracking_number) = ?
           LIMIT 1`
        )
        .bind(lookup, lookup)
        .first();
      if (orderRow) {
        orderNumber = String(orderRow.order_number || '');
        if (!awb && orderRow.tracking_number) {
          awb = cleanScanText(orderRow.tracking_number, 40).toUpperCase();
        }
        if (orderRow.courier_partner) {
          carrier = String(orderRow.courier_partner);
        }
        orderFulfillmentStatus = String(orderRow.fulfillment_status || '');
      }
    }

    if (!awb) {
      return new Response(
        JSON.stringify({
          success: true,
          awb: '',
          orderNumber,
          carrier,
          orderFulfillmentStatus,
          liveConfigured: false,
          source: 'awaiting_awb',
          trackingUrl: '',
          message: 'AWB number will appear here once your parcel is handed over to Delhivery.'
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    if (!AWB_RE.test(awb)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Please enter a valid AWB tracking number.' }),
        { status: 400, headers: jsonHeaders }
      );
    }

    await ensureTrackingCacheTable(db);
    const cachedRow: any = await db
      .prepare(`SELECT * FROM shipment_tracking_cache WHERE UPPER(awb) = ? LIMIT 1`)
      .bind(awb)
      .first();
    const cached = cachedRow ? rowToSnapshot(cachedRow) : null;

    const { token } = await readDelhiveryConfig(db, env);
    const trackingUrl = buildTrackingUrl(carrier, awb);
    const isDelhiveryCarrier = !carrier || /delhivery/i.test(carrier);

    // Delivered shipments never change — always serve from D1 cache forever.
    if (cached && isDeliveredStatus(cached.status, cached.statusType)) {
      return new Response(
        JSON.stringify({
          success: true,
          liveConfigured: Boolean(token),
          source: 'cache_delivered',
          trackingUrl,
          mappedFulfillmentStatus: mapDelhiveryToFulfillmentStatus(cached.status, cached.statusType),
          tracking: cached
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    // Serve fresh cache within TTL (saves API quota & keeps responses instant).
    const cacheAgeMs = cached?.fetchedAt ? Date.now() - (Date.parse(cached.fetchedAt) || 0) : Infinity;
    const minTtl = forceRefresh ? MANUAL_REFRESH_CACHE_MS : ACTIVE_CACHE_MS;
    if (cached && cacheAgeMs >= 0 && cacheAgeMs < minTtl) {
      return new Response(
        JSON.stringify({
          success: true,
          liveConfigured: Boolean(token),
          source: 'cache',
          trackingUrl,
          mappedFulfillmentStatus: mapDelhiveryToFulfillmentStatus(cached.status, cached.statusType),
          tracking: cached
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    // If non-Delhivery courier (e.g. older BlueDart/Xpressbees order), return official link + any cached scans.
    if (!isDelhiveryCarrier) {
      return new Response(
        JSON.stringify({
          success: true,
          awb,
          orderNumber,
          carrier,
          liveConfigured: false,
          source: cached ? 'webhook_cache' : 'external_carrier',
          trackingUrl,
          ...(cached ? { tracking: cached } : {}),
          message: `Track this parcel directly on ${carrier}.`
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    // If DELHIVERY_API_TOKEN isn't configured yet, degrade gracefully (webhook cache or direct Delhivery link).
    if (!token) {
      return new Response(
        JSON.stringify({
          success: true,
          awb,
          orderNumber,
          carrier: 'Delhivery',
          liveConfigured: false,
          source: cached ? 'webhook_cache' : 'link_only',
          trackingUrl,
          ...(cached ? { tracking: cached } : {}),
          message: cached
            ? undefined
            : 'Click "Open on Delhivery" below for live location. Live in-site checkpoints activate as soon as the store connects its free Delhivery API token.'
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    // Fetch live from Delhivery's official free Tracking API
    const live = await fetchFromDelhivery(awb, token);
    if (live.ok) {
      const snap: TrackingSnapshot = {
        ...live.data,
        orderNumber: live.data.orderNumber || orderNumber
      };
      await saveSnapshot(db, snap);
      await syncOrderFulfillmentStatus(db, snap.awb, snap.orderNumber, snap.status, snap.statusType);
      return new Response(
        JSON.stringify({
          success: true,
          liveConfigured: true,
          source: 'delhivery_live',
          trackingUrl,
          mappedFulfillmentStatus: mapDelhiveryToFulfillmentStatus(snap.status, snap.statusType),
          tracking: snap
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    // If live call failed but we have older cached data, serve stale cache honestly.
    if (cached) {
      return new Response(
        JSON.stringify({
          success: true,
          liveConfigured: true,
          source: 'stale_cache',
          trackingUrl,
          warning: live.error,
          mappedFulfillmentStatus: mapDelhiveryToFulfillmentStatus(cached.status, cached.statusType),
          tracking: cached
        }),
        { status: 200, headers: jsonHeaders }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        awb,
        orderNumber,
        carrier: 'Delhivery',
        liveConfigured: true,
        source: 'not_found',
        trackingUrl,
        message: live.error
      }),
      { status: 200, headers: jsonHeaders }
    );
  } catch (err: any) {
    console.error('[api/tracking GET]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Unable to fetch shipment tracking right now.' }),
      { status: 500, headers: jsonHeaders }
    );
  }
}

// POST /api/delhivery-webhook  (Delhivery One Tracking Push API)
export async function onRequestDelhiveryWebhook(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;

  if (!db) {
    return new Response(JSON.stringify({ success: false, error: 'Database unavailable.' }), {
      status: 503,
      headers: jsonHeaders
    });
  }

  try {
    const { webhookSecret } = await readDelhiveryConfig(db, env);
    if (webhookSecret) {
      const url = new URL(request.url);
      const authHeader = request.headers.get('Authorization') || '';
      const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
      const provided =
        request.headers.get('X-Secret') ||
        request.headers.get('X-Delhivery-Secret') ||
        bearer ||
        url.searchParams.get('secret') ||
        '';
      if (!timingSafeEqual(provided.trim(), webhookSecret)) {
        return new Response(JSON.stringify({ success: false, error: 'Unauthorized webhook.' }), {
          status: 401,
          headers: jsonHeaders
        });
      }
    }

    const body = await readJsonBody<any>(request, 128 * 1024);
    const shipment = body?.Shipment || body?.ShipmentData?.[0]?.Shipment || null;
    if (!shipment || typeof shipment !== 'object') {
      // Return 200 OK for Delhivery empty ping/test checks so panel validation passes
      return new Response(JSON.stringify({ success: true, ignored: true }), {
        status: 200,
        headers: jsonHeaders
      });
    }

    const awb = cleanScanText(shipment.AWB || shipment.Waybill || '', 40).toUpperCase();
    if (!awb || !AWB_RE.test(awb)) {
      return new Response(JSON.stringify({ success: true, ignored: true }), {
        status: 200,
        headers: jsonHeaders
      });
    }

    const statusObj = shipment.Status || {};
    const status = cleanScanText(statusObj.Status || statusObj.SubStatus || '', 80);
    const statusType = cleanScanText(statusObj.StatusType || '', 16).toUpperCase();
    const location = cleanScanText(statusObj.StatusLocation || statusObj.Location || '', 120);
    const instructions = cleanScanText(statusObj.Instructions || statusObj.Remarks || '', 180);
    const timestamp = cleanScanText(statusObj.StatusDateTime || new Date().toISOString(), 40);
    const orderNumber = cleanScanText(shipment.ReferenceNo || shipment.RefNo || '', 60) || undefined;

    await ensureTrackingCacheTable(db);
    const existingRow: any = await db
      .prepare(`SELECT * FROM shipment_tracking_cache WHERE UPPER(awb) = ? LIMIT 1`)
      .bind(awb)
      .first();
    const existing = existingRow ? rowToSnapshot(existingRow) : null;

    const newScan: TrackingScan = { timestamp, status, statusType, location, instructions };
    const prevScans = existing?.scans || [];
    const dedupKey = (s: TrackingScan) => `${s.timestamp}|${s.status}|${s.location}`.toLowerCase();
    const seen = new Set(prevScans.map(dedupKey));
    const mergedScans = seen.has(dedupKey(newScan))
      ? prevScans
      : [newScan, ...prevScans]
          .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
          .slice(0, 60);

    const snap: TrackingSnapshot = {
      awb,
      orderNumber: orderNumber || existing?.orderNumber,
      carrier: 'Delhivery',
      status: status || existing?.status || '',
      statusType: statusType || existing?.statusType || '',
      currentLocation: location || existing?.currentLocation || '',
      origin: cleanScanText(shipment.Origin || existing?.origin || 'Vapi, Gujarat', 120),
      destination: cleanScanText(shipment.Destination || existing?.destination || '', 120),
      expectedDeliveryDate: cleanScanText(shipment.ExpectedDeliveryDate || existing?.expectedDeliveryDate || '', 40),
      deliveredDate: isDeliveredStatus(status, statusType) ? timestamp : existing?.deliveredDate || '',
      lastScanAt: timestamp,
      scans: mergedScans,
      fetchedAt: new Date().toISOString()
    };

    await saveSnapshot(db, snap);
    await syncOrderFulfillmentStatus(db, awb, snap.orderNumber, snap.status, snap.statusType);

    return new Response(JSON.stringify({ success: true, awb, status: snap.status }), {
      status: 200,
      headers: jsonHeaders
    });
  } catch (err: any) {
    console.error('[delhivery-webhook]', err);
    return new Response(JSON.stringify({ success: false, error: 'Webhook processing failed.' }), {
      status: 500,
      headers: jsonHeaders
    });
  }
}
