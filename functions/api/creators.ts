import { verifyAdminAuth } from '../../src/lib/server-auth';
import {
  generateSalt,
  hashCreatorPin,
  verifyCreatorPin,
  createCreatorToken,
  getAuthCreator
} from '../../src/lib/creator-auth';
import {
  ensureCreatorTables,
  getCreatorDefaultMarginPercent,
  setCreatorDefaultMarginPercent,
  maskOrderNumber,
  classifyCreatorEarningState,
  syncCreatorLinkedCoupon
} from '../../src/lib/creator-ledger';
import {
  applyCorsPolicy,
  isAllowedOrigin,
  readJsonBody,
  isRateLimited,
  clientIp
} from '../../src/lib/http';

function isRequestOriginOk(request: Request): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  return isAllowedOrigin(origin, request.url);
}

function jsonWithCors(
  request: Request,
  _env: any,
  payload: any,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  const res = new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...extraHeaders
    }
  });
  return applyCorsPolicy(request, res);
}

function summarizeCreatorCommissions(rows: any[]) {
  let totalOrders = 0;
  let totalPieces = 0;
  let totalFollowerSalesPaise = 0;
  let totalFollowerSavingsPaise = 0;
  let totalProfitPoolPaise = 0;
  let confirmedEarningsPaise = 0;
  let pendingEarningsPaise = 0;
  let paidOutPaise = 0;
  let cancelledOrders = 0;
  let hasEstimatedProfits = false;

  for (const row of rows) {
    const state = classifyCreatorEarningState(
      row.order_payment_status,
      row.order_fulfillment_status,
      row.payout_status
    );
    const commissionPaise = Number(row.commission_paise || 0);
    const payoutStatus = String(row.payout_status || 'PENDING').toUpperCase();

    if (state === 'CANCELLED') {
      cancelledOrders += 1;
      continue;
    }

    totalOrders += 1;
    totalPieces += Number(row.item_count || 0);
    totalFollowerSalesPaise += Number(row.net_order_paise || 0);
    totalFollowerSavingsPaise += Number(row.discount_paise || 0);
    totalProfitPoolPaise += Number(row.estimated_profit_paise || 0);
    if (Number(row.is_estimated) === 1) {
      hasEstimatedProfits = true;
    }

    if (state === 'CONFIRMED') {
      confirmedEarningsPaise += commissionPaise;
      if (payoutStatus === 'PAID') {
        paidOutPaise += commissionPaise;
      }
    } else {
      pendingEarningsPaise += commissionPaise;
    }
  }

  return {
    totalOrders,
    totalPieces,
    cancelledOrders,
    totalFollowerSalesPaise,
    totalFollowerSavingsPaise,
    totalProfitPoolPaise,
    confirmedEarningsPaise,
    pendingEarningsPaise,
    totalValidEarningsPaise: confirmedEarningsPaise + pendingEarningsPaise,
    paidOutPaise,
    balanceDuePaise: Math.max(0, confirmedEarningsPaise - paidOutPaise),
    hasEstimatedProfits
  };
}

export async function onRequestOptions({ request }: { request: Request; env: any }) {
  if (!isRequestOriginOk(request)) {
    return new Response(null, { status: 403 });
  }
  const res = new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    }
  });
  return applyCorsPolicy(request, res);
}

export async function onRequestGet({ request, env }: { request: Request; env: any }) {
  try {
    const db = env.DB;
    if (!db) {
      return jsonWithCors(request, env, { error: 'D1 database binding missing' }, 500);
    }
    await ensureCreatorTables(db);

    const url = new URL(request.url);
    const wantAll = url.searchParams.get('all') === '1';

    if (wantAll) {
      if (!(await verifyAdminAuth(request, env))) {
        return jsonWithCors(request, env, { error: 'Unauthorized' }, 401);
      }

      const defaultMarginPercent = await getCreatorDefaultMarginPercent(db);
      const creatorsRes = await db.prepare(`SELECT * FROM creators ORDER BY created_at DESC`).all();
      const commissionsRes = await db.prepare(`SELECT * FROM creator_commissions ORDER BY order_created_at DESC, created_at DESC`).all();

      const creatorRows = creatorsRes?.results || [];
      const commissionRows = commissionsRes?.results || [];

      const byCreator = new Map<string, any[]>();
      for (const cRow of commissionRows) {
        const list = byCreator.get(cRow.creator_id) || [];
        list.push(cRow);
        byCreator.set(cRow.creator_id, list);
      }

      const creators = creatorRows.map((row: any) => {
        const rowsForCreator = byCreator.get(row.id) || [];
        const stats = summarizeCreatorCommissions(rowsForCreator);
        return {
          id: row.id,
          name: row.name,
          handle: row.handle || '',
          phone: row.phone || '',
          email: row.email || '',
          upiId: row.upi_id || '',
          couponCode: row.coupon_code,
          commissionPercent: Number(row.commission_percent ?? 20),
          discountPercent: Number(row.discount_percent ?? 10),
          minPieces: Number(row.min_pieces ?? 2),
          isActive: Number(row.is_active) === 1,
          notes: row.notes || '',
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          stats
        };
      });

      const commissions = commissionRows.map((row: any) => ({
        id: row.id,
        creatorId: row.creator_id,
        creatorCode: row.creator_code,
        orderId: row.order_id,
        orderNumber: row.order_number,
        maskedOrderNumber: maskOrderNumber(row.order_number),
        orderCreatedAt: row.order_created_at,
        customerCity: row.customer_city || '',
        itemCount: Number(row.item_count || 0),
        grossSubtotalPaise: Number(row.gross_subtotal_paise || 0),
        discountPaise: Number(row.discount_paise || 0),
        netOrderPaise: Number(row.net_order_paise || 0),
        estimatedCostPaise: Number(row.estimated_cost_paise || 0),
        estimatedProfitPaise: Number(row.estimated_profit_paise || 0),
        commissionPercent: Number(row.commission_percent ?? 20),
        commissionPaise: Number(row.commission_paise || 0),
        isEstimated: Number(row.is_estimated) === 1,
        marginPercentUsed: Number(row.margin_percent_used ?? defaultMarginPercent),
        orderPaymentStatus: row.order_payment_status,
        orderFulfillmentStatus: row.order_fulfillment_status,
        earningState: classifyCreatorEarningState(
          row.order_payment_status,
          row.order_fulfillment_status,
          row.payout_status
        ),
        payoutStatus: row.payout_status,
        payoutReference: row.payout_reference || '',
        paidAt: row.paid_at || ''
      }));

      const summary = summarizeCreatorCommissions(commissionRows);
      return jsonWithCors(request, env, { defaultMarginPercent, creators, commissions, summary });
    }

    // Creator self-service portal lookup
    const isProbe = url.searchParams.get('probe') === '1';
    const session = await getAuthCreator(request, env);
    if (!session?.valid || !session.creatorId) {
      if (isProbe) {
        return jsonWithCors(request, env, { authenticated: false }, 200);
      }
      return jsonWithCors(request, env, { error: 'Creator login required' }, 401);
    }

    const creator = await db.prepare(`SELECT * FROM creators WHERE id = ?`).bind(session.creatorId).first();
    if (!creator) {
      return jsonWithCors(request, env, { error: 'Creator account not found' }, 404);
    }
    if (Number(creator.is_active) !== 1) {
      return jsonWithCors(request, env, { error: 'Creator account is currently paused. Please contact Satvastones support.' }, 403);
    }

    const defaultMarginPercent = await getCreatorDefaultMarginPercent(db);
    const commRes = await db.prepare(`
      SELECT
        id,
        creator_id,
        creator_code,
        order_number,
        order_created_at,
        customer_city,
        item_count,
        gross_subtotal_paise,
        discount_paise,
        net_order_paise,
        estimated_profit_paise,
        commission_percent,
        commission_paise,
        is_estimated,
        margin_percent_used,
        order_payment_status,
        order_fulfillment_status,
        payout_status,
        payout_reference,
        paid_at
      FROM creator_commissions
      WHERE creator_id = ?
      ORDER BY order_created_at DESC, created_at DESC
    `).bind(creator.id).all();

    const rows = commRes?.results || [];
    const stats = summarizeCreatorCommissions(rows);

    // Privacy-safe ledger: never returns buyer name, email, phone, or street address
    const orders = rows.map((row: any) => ({
      id: row.id,
      maskedOrderNumber: maskOrderNumber(row.order_number),
      orderCreatedAt: row.order_created_at,
      city: row.customer_city || 'India',
      itemCount: Number(row.item_count || 0),
      grossSubtotalPaise: Number(row.gross_subtotal_paise || 0),
      discountPaise: Number(row.discount_paise || 0),
      netOrderPaise: Number(row.net_order_paise || 0),
      estimatedProfitPaise: Number(row.estimated_profit_paise || 0),
      commissionPercent: Number(row.commission_percent ?? creator.commission_percent ?? 20),
      commissionPaise: Number(row.commission_paise || 0),
      isEstimated: Number(row.is_estimated) === 1,
      marginPercentUsed: Number(row.margin_percent_used ?? defaultMarginPercent),
      orderPaymentStatus: row.order_payment_status,
      orderFulfillmentStatus: row.order_fulfillment_status,
      earningState: classifyCreatorEarningState(
        row.order_payment_status,
        row.order_fulfillment_status,
        row.payout_status
      ),
      payoutStatus: row.payout_status,
      payoutReference: row.payout_reference || '',
      paidAt: row.paid_at || ''
    }));

    return jsonWithCors(request, env, {
      defaultMarginPercent,
      creator: {
        id: creator.id,
        name: creator.name,
        handle: creator.handle || '',
        upiId: creator.upi_id || '',
        couponCode: creator.coupon_code,
        commissionPercent: Number(creator.commission_percent ?? 20),
        discountPercent: Number(creator.discount_percent ?? 10),
        minPieces: Number(creator.min_pieces ?? 2),
        isActive: Number(creator.is_active) === 1,
        createdAt: creator.created_at
      },
      stats,
      orders
    });
  } catch (err: any) {
    return jsonWithCors(request, env, { error: err?.message || 'Failed to load creator data' }, 500);
  }
}

export async function onRequestPost({ request, env }: { request: Request; env: any }) {
  try {
    if (!isRequestOriginOk(request)) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
    }

    const db = env.DB;
    if (!db) {
      return jsonWithCors(request, env, { error: 'D1 database binding missing' }, 500);
    }
    await ensureCreatorTables(db);

    const body = await readJsonBody<any>(request, 64 * 1024);

    if (body.action === 'logout') {
      const isHttps = new URL(request.url).protocol === 'https:';
      const cookie = `satva_creator_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps ? '; Secure' : ''}`;
      return jsonWithCors(request, env, { success: true }, 200, { 'Set-Cookie': cookie });
    }

    if (body.action === 'login') {
      const normalizedCode = String(body.code || body.couponCode || '').toUpperCase().trim();
      const pin = String(body.pin || '').trim();
      if (!normalizedCode || !pin) {
        return jsonWithCors(request, env, { error: 'Please enter your creator coupon code and PIN.' }, 400);
      }

      const ip = clientIp(request);
      if (isRateLimited(`creator-login:${ip}:${normalizedCode}`, 5, 15 * 60 * 1000)) {
        return jsonWithCors(request, env, { error: 'Too many incorrect PIN attempts. Please wait 15 minutes and try again.' }, 429);
      }

      const creator = await db.prepare(`SELECT * FROM creators WHERE UPPER(coupon_code) = ?`).bind(normalizedCode).first();
      if (!creator) {
        return jsonWithCors(request, env, { error: 'Invalid creator coupon code or PIN.' }, 401);
      }
      if (Number(creator.is_active) !== 1) {
        return jsonWithCors(request, env, { error: 'This creator code is currently paused. Contact Satvastones support.' }, 403);
      }

      const validPin = await verifyCreatorPin(pin, creator.access_pin_salt, creator.access_pin_hash);
      if (!validPin) {
        return jsonWithCors(request, env, { error: 'Invalid creator coupon code or PIN.' }, 401);
      }

      const token = await createCreatorToken(
        { id: creator.id, code: creator.coupon_code, name: creator.name },
        env
      );
      if (!token) {
        return jsonWithCors(request, env, { error: 'Creator session signing is unavailable on this server.' }, 503);
      }

      const isHttps = new URL(request.url).protocol === 'https:';
      const cookie = `satva_creator_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 60 * 60}${isHttps ? '; Secure' : ''}`;

      return jsonWithCors(
        request,
        env,
        {
          success: true,
          token,
          creator: {
            id: creator.id,
            name: creator.name,
            handle: creator.handle || '',
            couponCode: creator.coupon_code,
            commissionPercent: Number(creator.commission_percent ?? 20),
            discountPercent: Number(creator.discount_percent ?? 10),
            minPieces: Number(creator.min_pieces ?? 2)
          }
        },
        200,
        { 'Set-Cookie': cookie }
      );
    }

    // Admin create / update creator
    if (!(await verifyAdminAuth(request, env))) {
      return jsonWithCors(request, env, { error: 'Unauthorized' }, 401);
    }

    const name = String(body.name || '').trim();
    const normalizedCode = String(body.couponCode || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').trim();
    if (!name || normalizedCode.length < 3 || normalizedCode.length > 24) {
      return jsonWithCors(request, env, { error: 'Creator name and a valid 3-24 character coupon code (A-Z, 0-9, -, _) are required.' }, 400);
    }

    const creatorId = body.id ? String(body.id).trim() : `creator-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const commissionPercent = Math.max(1, Math.min(80, Number(body.commissionPercent ?? 20)));
    const discountPercent = Math.max(1, Math.min(80, Math.round(Number(body.discountPercent ?? 10))));
    const minPieces = Math.max(1, Math.round(Number(body.minPieces ?? 2)));
    const isActive = body.isActive === undefined ? true : Boolean(body.isActive);
    const pinInput = String(body.pin || '').trim();

    const existing = await db.prepare(`SELECT * FROM creators WHERE id = ?`).bind(creatorId).first();
    if (!existing && (pinInput.length < 4 || pinInput.length > 16)) {
      return jsonWithCors(request, env, { error: 'Access PIN (4-16 characters) is required for new creators.' }, 400);
    }

    const codeTakenByOtherCreator = await db.prepare(`
      SELECT id FROM creators WHERE UPPER(coupon_code) = ? AND id != ?
    `).bind(normalizedCode, creatorId).first();
    if (codeTakenByOtherCreator) {
      return jsonWithCors(request, env, { error: `Coupon code ${normalizedCode} is already assigned to another creator.` }, 409);
    }

    const existingCouponConflict = await db.prepare(`
      SELECT c.id, m.creator_id
      FROM coupons c
      LEFT JOIN coupon_meta m ON c.id = m.coupon_id
      WHERE UPPER(c.code) = ?
    `).bind(normalizedCode).first();
    if (existingCouponConflict && existingCouponConflict.creator_id && existingCouponConflict.creator_id !== creatorId) {
      return jsonWithCors(request, env, { error: `Coupon code ${normalizedCode} already belongs to another creator.` }, 409);
    }
    if (existingCouponConflict && !existingCouponConflict.creator_id && !existing) {
      return jsonWithCors(request, env, { error: `Coupon code ${normalizedCode} already exists as a store promo code. Choose a unique creator code.` }, 409);
    }

    let pinHash = existing?.access_pin_hash || '';
    let pinSalt = existing?.access_pin_salt || '';
    if (pinInput.length >= 4) {
      pinSalt = generateSalt();
      pinHash = await hashCreatorPin(pinInput, pinSalt);
    }

    await db.prepare(`
      INSERT INTO creators (
        id, name, handle, phone, email, upi_id, coupon_code,
        commission_percent, discount_percent, min_pieces,
        access_pin_hash, access_pin_salt, is_active, notes, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'utc'))
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        handle = excluded.handle,
        phone = excluded.phone,
        email = excluded.email,
        upi_id = excluded.upi_id,
        coupon_code = excluded.coupon_code,
        commission_percent = excluded.commission_percent,
        discount_percent = excluded.discount_percent,
        min_pieces = excluded.min_pieces,
        access_pin_hash = excluded.access_pin_hash,
        access_pin_salt = excluded.access_pin_salt,
        is_active = excluded.is_active,
        notes = excluded.notes,
        updated_at = datetime('now', 'utc')
    `).bind(
      creatorId,
      name,
      String(body.handle || '').trim(),
      String(body.phone || '').trim(),
      String(body.email || '').trim(),
      String(body.upiId || '').trim(),
      normalizedCode,
      commissionPercent,
      discountPercent,
      minPieces,
      pinHash,
      pinSalt,
      isActive ? 1 : 0,
      String(body.notes || '').trim()
    ).run();

    await syncCreatorLinkedCoupon(db, {
      id: creatorId,
      name,
      couponCode: normalizedCode,
      discountPercent,
      minPieces,
      isActive
    });

    return jsonWithCors(request, env, {
      success: true,
      creator: {
        id: creatorId,
        name,
        handle: String(body.handle || '').trim(),
        phone: String(body.phone || '').trim(),
        email: String(body.email || '').trim(),
        upiId: String(body.upiId || '').trim(),
        couponCode: normalizedCode,
        commissionPercent,
        discountPercent,
        minPieces,
        isActive,
        notes: String(body.notes || '').trim()
      }
    });
  } catch (err: any) {
    return jsonWithCors(request, env, { error: err?.message || 'Failed to process creator request' }, 500);
  }
}

export async function onRequestPut({ request, env }: { request: Request; env: any }) {
  try {
    if (!isRequestOriginOk(request)) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
    }
    if (!(await verifyAdminAuth(request, env))) {
      return jsonWithCors(request, env, { error: 'Unauthorized' }, 401);
    }

    const db = env.DB;
    if (!db) {
      return jsonWithCors(request, env, { error: 'D1 database binding missing' }, 500);
    }
    await ensureCreatorTables(db);

    const body = await readJsonBody<any>(request, 32 * 1024);

    if (body.action === 'update_settings') {
      const marginPercent = await setCreatorDefaultMarginPercent(db, body.defaultMarginPercent);
      return jsonWithCors(request, env, { success: true, defaultMarginPercent: marginPercent });
    }

    if (body.action === 'mark_creator_paid') {
      const creatorId = String(body.creatorId || '').trim();
      if (!creatorId) {
        return jsonWithCors(request, env, { error: 'Creator ID required' }, 400);
      }
      const payoutReference = String(body.payoutReference || '').trim();
      const rows = await db.prepare(`SELECT * FROM creator_commissions WHERE creator_id = ?`).bind(creatorId).all();
      let updatedCount = 0;

      for (const row of rows?.results || []) {
        const state = classifyCreatorEarningState(
          row.order_payment_status,
          row.order_fulfillment_status,
          row.payout_status
        );
        if (state === 'CONFIRMED' && String(row.payout_status || '').toUpperCase() !== 'PAID') {
          await db.prepare(`
            UPDATE creator_commissions
            SET payout_status = 'PAID',
                payout_reference = ?,
                paid_at = datetime('now', 'utc'),
                updated_at = datetime('now', 'utc')
            WHERE id = ?
          `).bind(payoutReference, row.id).run();
          updatedCount += 1;
        }
      }
      return jsonWithCors(request, env, { success: true, updatedCount });
    }

    const commissionId = String(body.id || body.commissionId || '').trim();
    const allowedStatuses = new Set(['PENDING', 'APPROVED', 'PAID', 'CANCELLED']);
    const nextStatus = String(body.payoutStatus || '').toUpperCase().trim();
    if (!commissionId || !allowedStatuses.has(nextStatus)) {
      return jsonWithCors(request, env, { error: 'Valid commission ID and payout status required' }, 400);
    }

    const payoutReference = String(body.payoutReference || '').trim();
    await db.prepare(`
      UPDATE creator_commissions
      SET payout_status = ?,
          payout_reference = CASE WHEN ? != '' THEN ? ELSE payout_reference END,
          paid_at = CASE WHEN ? = 'PAID' THEN COALESCE(paid_at, datetime('now', 'utc')) ELSE NULL END,
          updated_at = datetime('now', 'utc')
      WHERE id = ?
    `).bind(nextStatus, payoutReference, payoutReference, nextStatus, commissionId).run();

    return jsonWithCors(request, env, { success: true });
  } catch (err: any) {
    return jsonWithCors(request, env, { error: err?.message || 'Failed to update creator ledger' }, 500);
  }
}

export async function onRequestDelete({ request, env }: { request: Request; env: any }) {
  try {
    if (!isRequestOriginOk(request)) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
    }
    if (!(await verifyAdminAuth(request, env))) {
      return jsonWithCors(request, env, { error: 'Unauthorized' }, 401);
    }

    const db = env.DB;
    if (!db) {
      return jsonWithCors(request, env, { error: 'D1 database binding missing' }, 500);
    }
    await ensureCreatorTables(db);

    const url = new URL(request.url);
    const creatorId = url.searchParams.get('id');
    if (!creatorId) {
      return jsonWithCors(request, env, { error: 'Creator ID required' }, 400);
    }

    const creator = await db.prepare(`SELECT id, coupon_code FROM creators WHERE id = ?`).bind(creatorId).first();
    if (creator) {
      await db.prepare(`DELETE FROM creators WHERE id = ?`).bind(creatorId).run();
      await db.prepare(`DELETE FROM coupons WHERE UPPER(code) = ?`).bind(String(creator.coupon_code).toUpperCase()).run();
      await db.prepare(`DELETE FROM coupon_meta WHERE creator_id = ?`).bind(creatorId).run();
    }

    return jsonWithCors(request, env, { success: true });
  } catch (err: any) {
    return jsonWithCors(request, env, { error: err?.message || 'Failed to delete creator' }, 500);
  }
}
