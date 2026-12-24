// Cloudflare Pages Function: /api/coupons
// Manages coupon codes in Cloudflare D1
import { verifyAdminAuth } from '../../src/lib/server-auth';
import { ensureCreatorTables } from '../../src/lib/creator-ledger';

interface Env {
  DB: any;
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json'
};

const DEFAULT_COUPONS = [
  {
    id: 'coup-1',
    code: 'FIRSTBUY',
    flatDiscountPaise: 20000,
    minOrderPaise: 249900,
    isActive: true,
    description: 'Flat ₹200 OFF on orders above ₹2,499'
  },
  {
    id: 'coup-2',
    code: 'SATVA10',
    discountPercent: 10,
    minOrderPaise: 0,
    isActive: true,
    description: '10% OFF on all fine anti-tarnish jewellery'
  },
  {
    id: 'coup-3',
    code: 'FESTIVE15',
    discountPercent: 15,
    minOrderPaise: 299900,
    isActive: true,
    description: '15% Privilege savings on festive orders above ₹2,999'
  },
  {
    id: 'coup-welcome-15-free',
    code: 'WELCOME15FREE',
    discountPercent: 15,
    minOrderPaise: 0,
    freeShipping: true,
    firstOrderOnly: true,
    isActive: true,
    description: '15% OFF + Free Express Delivery on your first purchase'
  },
  {
    id: 'coup-stay-10',
    code: 'STAY10',
    discountPercent: 10,
    minOrderPaise: 0,
    isActive: true,
    description: 'Instant 10% OFF Checkout Save Privilege (Prepaid)'
  },
  {
    id: 'coup-stay-5',
    code: 'STAY5',
    discountPercent: 5,
    minOrderPaise: 0,
    isActive: true,
    description: '5% OFF Cart Recovery Offer (Max COD Abandonment Cap)'
  }
];

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

// GET /api/coupons
export async function onRequestGet(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;
  const url = new URL(request.url);
  const codeParam = url.searchParams.get('code');

  if (!db) {
    if (codeParam) {
      const match = DEFAULT_COUPONS.find((c) => c.code === codeParam.toUpperCase());
      return new Response(JSON.stringify({ success: true, coupon: match || null }), { status: 200, headers: corsHeaders });
    }
    return new Response(JSON.stringify({ success: true, coupons: DEFAULT_COUPONS }), { status: 200, headers: corsHeaders });
  }

  try {
    const querySingleCoupon = (withMeta: boolean) =>
      withMeta
        ? db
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
            .bind(codeParam!.toUpperCase())
            .first()
        : db
            .prepare(`SELECT * FROM coupons WHERE UPPER(code) = ? AND is_active = 1 LIMIT 1`)
            .bind(codeParam!.toUpperCase())
            .first();

    if (codeParam) {
      let row: any = null;
      try {
        row = await querySingleCoupon(true);
      } catch {
        row = await querySingleCoupon(false);
      }

      if (!row) {
        // Fallback check against default coupons
        const fallback = DEFAULT_COUPONS.find((c) => c.code === codeParam.toUpperCase());
        return new Response(JSON.stringify({ success: true, coupon: fallback || null }), { status: 200, headers: corsHeaders });
      }

      const coupon = {
        id: row.id,
        code: row.code,
        discountPercent: row.discount_percent || undefined,
        flatDiscountPaise: row.flat_discount_paise || undefined,
        minOrderPaise: Number(row.min_order_paise || 0),
        minPieces: Math.max(1, Number(row.min_pieces || 1)),
        isCreatorCoupon: Boolean(row.is_creator_coupon),
        creatorId: row.meta_creator_id || undefined,
        overrideStackDiscount: Boolean(row.override_stack_discount),
        freeShipping: String(row.code || '').toUpperCase() === 'WELCOME15FREE',
        firstOrderOnly: String(row.code || '').toUpperCase() === 'WELCOME15FREE',
        isActive: Boolean(row.is_active),
        description: row.description || ''
      };
      return new Response(JSON.stringify({ success: true, coupon }), { status: 200, headers: corsHeaders });
    }

    const isAdmin = request.headers.has('Authorization') ? await verifyAdminAuth(request, env) : false;
    const listQuery = (withMeta: boolean) => {
      if (withMeta) {
        return isAdmin
          ? db.prepare(`
              SELECT
                c.*,
                COALESCE(m.min_pieces, 1) AS min_pieces,
                COALESCE(m.is_creator_coupon, 0) AS is_creator_coupon,
                m.creator_id AS meta_creator_id,
                COALESCE(m.override_stack_discount, 0) AS override_stack_discount
              FROM coupons c
              LEFT JOIN coupon_meta m ON c.id = m.coupon_id
              ORDER BY c.created_at DESC
            `).all()
          : db.prepare(`
              SELECT
                c.*,
                COALESCE(m.min_pieces, 1) AS min_pieces,
                COALESCE(m.is_creator_coupon, 0) AS is_creator_coupon,
                m.creator_id AS meta_creator_id,
                COALESCE(m.override_stack_discount, 0) AS override_stack_discount
              FROM coupons c
              LEFT JOIN coupon_meta m ON c.id = m.coupon_id
              WHERE c.is_active = 1
              ORDER BY c.created_at DESC
            `).all();
      }
      return isAdmin
        ? db.prepare(`SELECT * FROM coupons ORDER BY created_at DESC`).all()
        : db.prepare(`SELECT * FROM coupons WHERE is_active = 1 ORDER BY created_at DESC`).all();
    };

    let result: any;
    try {
      result = await listQuery(true);
    } catch {
      result = await listQuery(false);
    }
    const rows = result.results || [];

    // A fresh deployment with no coupon rows still advertises the launch offers.
    if (rows.length === 0) {
      return new Response(JSON.stringify({ success: true, coupons: DEFAULT_COUPONS }), {
        status: 200,
        headers: corsHeaders
      });
    }

    const coupons = rows.map((r: any) => ({
      id: r.id,
      code: r.code,
      discountPercent: r.discount_percent || undefined,
      flatDiscountPaise: r.flat_discount_paise || undefined,
      minOrderPaise: Number(r.min_order_paise || 0),
      minPieces: Math.max(1, Number(r.min_pieces || 1)),
      isCreatorCoupon: Boolean(r.is_creator_coupon),
      creatorId: r.meta_creator_id || undefined,
      overrideStackDiscount: Boolean(r.override_stack_discount),
      freeShipping: String(r.code || '').toUpperCase() === 'WELCOME15FREE',
      firstOrderOnly: String(r.code || '').toUpperCase() === 'WELCOME15FREE',
      isActive: Boolean(r.is_active),
      description: r.description || ''
    }));
    for (const def of DEFAULT_COUPONS) {
      if (!coupons.some((c: any) => String(c.code || '').toUpperCase() === def.code)) {
        coupons.push(def);
      }
    }

    return new Response(JSON.stringify({ success: true, coupons }), { status: 200, headers: corsHeaders });
  } catch (err: any) {
    console.error('[api/coupons GET]', err);
    return new Response(JSON.stringify({ success: false, coupons: [], error: 'Unable to load coupons.' }), {
      status: 500,
      headers: corsHeaders
    });
  }
}

// POST /api/coupons
export async function onRequestPost(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;

  const isAuth = await verifyAdminAuth(request, env);
  if (!isAuth) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthorized: Admin authentication required.' }),
      { status: 401, headers: corsHeaders }
    );
  }

  if (!db) {
    return new Response(JSON.stringify({ success: false, error: 'D1 Database binding not available.' }), {
      status: 503,
      headers: corsHeaders
    });
  }

  try {
    await ensureCreatorTables(db);
    const c = await request.json();
    if (!c.code) {
      return new Response(JSON.stringify({ success: false, error: 'Coupon code is required.' }), {
        status: 400,
        headers: corsHeaders
      });
    }

    const id = c.id || `coup-${Date.now()}`;
    const code = c.code.trim().toUpperCase();
    const discountPercent = c.discountPercent ? Number(c.discountPercent) : null;
    const flatDiscountPaise = c.flatDiscountPaise ? Number(c.flatDiscountPaise) : null;
    const minOrderPaise = Number(c.minOrderPaise || 0);
    const minPieces = Math.max(1, Math.round(Number(c.minPieces || 1)));
    const isCreatorCoupon = c.isCreatorCoupon ? 1 : 0;
    const creatorId = c.creatorId ? String(c.creatorId) : null;
    const overrideStackDiscount = c.overrideStackDiscount ? 1 : 0;
    const isActive = c.isActive === false ? 0 : 1;
    const description = c.description || (discountPercent ? `${discountPercent}% OFF` : `₹${(flatDiscountPaise || 0) / 100} OFF`);

    await db.prepare(`
      INSERT INTO coupons (id, code, discount_percent, flat_discount_paise, min_order_paise, is_active, description)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        code = excluded.code,
        discount_percent = excluded.discount_percent,
        flat_discount_paise = excluded.flat_discount_paise,
        min_order_paise = excluded.min_order_paise,
        is_active = excluded.is_active,
        description = excluded.description
    `).bind(id, code, discountPercent, flatDiscountPaise, minOrderPaise, isActive, description).run();

    await db.prepare(`
      INSERT INTO coupon_meta (coupon_id, min_pieces, is_creator_coupon, creator_id, override_stack_discount, updated_at)
      VALUES (?, ?, ?, ?, ?, datetime('now', 'utc'))
      ON CONFLICT(coupon_id) DO UPDATE SET
        min_pieces = excluded.min_pieces,
        is_creator_coupon = excluded.is_creator_coupon,
        creator_id = excluded.creator_id,
        override_stack_discount = excluded.override_stack_discount,
        updated_at = datetime('now', 'utc')
    `).bind(id, minPieces, isCreatorCoupon, creatorId, overrideStackDiscount).run();

    return new Response(JSON.stringify({ success: true, message: 'Coupon saved successfully.', id, code, minPieces }), {
      status: 200,
      headers: corsHeaders
    });
  } catch (err: any) {
    console.error('[api/coupons POST]', err);
    return new Response(JSON.stringify({ success: false, error: 'Unable to save coupon.' }), { status: 500, headers: corsHeaders });
  }
}

// DELETE /api/coupons
export async function onRequestDelete(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;

  const isAuth = await verifyAdminAuth(request, env);
  if (!isAuth) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthorized: Admin authentication required.' }),
      { status: 401, headers: corsHeaders }
    );
  }

  if (!db) {
    return new Response(JSON.stringify({ success: false, error: 'D1 Database binding not available.' }), {
      status: 503,
      headers: corsHeaders
    });
  }

  try {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');
    if (!id) {
      return new Response(JSON.stringify({ success: false, error: 'Coupon ID is required.' }), {
        status: 400,
        headers: corsHeaders
      });
    }

    await ensureCreatorTables(db);
    const existing: any = await db.prepare('SELECT code FROM coupons WHERE id = ? LIMIT 1').bind(id).first();
    await db.prepare('DELETE FROM coupons WHERE id = ?').bind(id).run();
    await db.prepare('DELETE FROM coupon_meta WHERE coupon_id = ?').bind(id).run();
    return new Response(
      JSON.stringify({ success: true, message: 'Coupon deleted.', code: existing?.code || undefined }),
      {
        status: 200,
        headers: corsHeaders
      }
    );
  } catch (err: any) {
    console.error('[api/coupons POST]', err);
    return new Response(JSON.stringify({ success: false, error: 'Unable to save coupon.' }), { status: 500, headers: corsHeaders });
  }
}
