// Cloudflare Pages Function: /api/reviews
// Manages real customer reviews in Cloudflare D1
import { verifyAdminAuth } from '../../src/lib/server-auth';
import { clientIp, isRateLimited, readJsonBody } from '../../src/lib/http';

interface Env {
  DB: any;
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json'
};

/** Review text limits keep spam, storage abuse and layout breakage bounded. */
const REVIEW_LIMITS = {
  authorName: 60,
  city: 60,
  title: 120,
  content: 2000,
  productId: 120,
  productName: 160
} as const;

function cleanText(value: unknown, maxLength: number): string {
  return String(value ?? '')
    // Strip control characters, keeping ordinary punctuation.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

const MAX_REVIEW_PHOTO_CHARS = 160000;

function cleanPhotoUrl(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw || raw.length > MAX_REVIEW_PHOTO_CHARS) return '';
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(raw)) {
    return raw;
  }
  if (/^https:\/\/[^\s<>"']+$/i.test(raw) && raw.length <= 500) {
    return raw;
  }
  return '';
}

const ensuredReviewPhotoDbs = new WeakSet<object>();

async function ensureReviewPhotosTable(db: any): Promise<void> {
  if (!db) return;
  if (typeof db === 'object' && ensuredReviewPhotoDbs.has(db)) return;
  try {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS review_photos (
          review_id TEXT PRIMARY KEY,
          photo_url TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )`
      )
      .run();
    if (typeof db === 'object') ensuredReviewPhotoDbs.add(db);
  } catch {
    /* ignore if schema creation is restricted */
  }
}

async function syncProductReviewSummary(db: any, productId: string): Promise<string | null> {
  if (!db || !productId) return null;
  try {
    const agg: any = await db
      .prepare(
        `SELECT COUNT(*) AS cnt, AVG(rating) AS avg_rating
         FROM reviews
         WHERE product_id = ? AND status = 'APPROVED'`
      )
      .bind(productId)
      .first();
    const count = Number(agg?.cnt || 0);
    const avg = count > 0 ? Math.round(Number(agg?.avg_rating || 0) * 10) / 10 : 0;

    const metaRow: any = await db
      .prepare('SELECT meta_json FROM product_meta WHERE product_id = ? LIMIT 1')
      .bind(productId)
      .first();
    let meta: Record<string, any> = {};
    if (metaRow?.meta_json) {
      try {
        const parsed = JSON.parse(metaRow.meta_json);
        if (parsed && typeof parsed === 'object') meta = parsed;
      } catch {
        meta = {};
      }
    }
    meta.rating = avg;
    meta.reviewCount = count;

    await db
      .prepare(
        `INSERT INTO product_meta (product_id, meta_json, updated_at)
         VALUES (?, ?, datetime('now'))
         ON CONFLICT(product_id) DO UPDATE SET meta_json = excluded.meta_json, updated_at = datetime('now')`
      )
      .bind(productId, JSON.stringify(meta))
      .run();

    const prodRow: any = await db
      .prepare('SELECT slug FROM products WHERE id = ? LIMIT 1')
      .bind(productId)
      .first();
    return prodRow?.slug ? String(prodRow.slug) : null;
  } catch {
    return null;
  }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

// PUT /api/reviews (Admin moderation: approve / unpublish)
export async function onRequestPut(context: { request: Request; env: Env }) {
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
    const body = await readJsonBody<Record<string, any>>(request, 16 * 1024);
    const id = cleanText(body.id, 120);
    const nextStatus = String(body.status || '').toUpperCase();
    if (!id || !['PENDING', 'APPROVED', 'UNPUBLISHED', 'REJECTED'].includes(nextStatus)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Valid review id and status (PENDING/APPROVED/UNPUBLISHED/REJECTED) required.' }),
        { status: 400, headers: corsHeaders }
      );
    }

    const existing: any = await db.prepare('SELECT product_id FROM reviews WHERE id = ? LIMIT 1').bind(id).first();
    if (!existing) {
      return new Response(JSON.stringify({ success: false, error: 'Review not found.' }), {
        status: 404,
        headers: corsHeaders
      });
    }

    await db.prepare('UPDATE reviews SET status = ? WHERE id = ?').bind(nextStatus, id).run();
    const productSlug = existing.product_id
      ? await syncProductReviewSummary(db, String(existing.product_id))
      : null;

    return new Response(
      JSON.stringify({ success: true, id, status: nextStatus, productId: existing.product_id, productSlug }),
      { status: 200, headers: corsHeaders }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Unable to update review.' }), {
      status: 500,
      headers: corsHeaders
    });
  }
}

// GET /api/reviews?productId=...
export async function onRequestGet(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;
  const url = new URL(request.url);
  const productId = url.searchParams.get('productId');

  if (!db) {
    return new Response(JSON.stringify({ success: true, reviews: [] }), { status: 200, headers: corsHeaders });
  }

  try {
    const queryReviews = (withPhotos: boolean) => {
      if (withPhotos) {
        return productId
          ? db
              .prepare(`
                SELECT r.*, rp.photo_url AS photo_url
                FROM reviews r
                LEFT JOIN review_photos rp ON r.id = rp.review_id
                WHERE (r.product_id = ? OR r.product_id = '') AND r.status = 'APPROVED'
                ORDER BY r.created_at DESC
              `)
              .bind(productId)
              .all()
          : db
              .prepare(`
                SELECT r.*, rp.photo_url AS photo_url
                FROM reviews r
                LEFT JOIN review_photos rp ON r.id = rp.review_id
                WHERE r.status = 'APPROVED'
                ORDER BY r.created_at DESC
              `)
              .all();
      }
      return productId
        ? db
            .prepare(`
              SELECT * FROM reviews
              WHERE (product_id = ? OR product_id = '') AND status = 'APPROVED'
              ORDER BY created_at DESC
            `)
            .bind(productId)
            .all()
        : db
            .prepare(`
              SELECT * FROM reviews
              WHERE status = 'APPROVED'
              ORDER BY created_at DESC
            `)
            .all();
    };

    let result: any;
    try {
      result = await queryReviews(true);
    } catch {
      result = await queryReviews(false);
    }

    const rows = result.results || [];
    const reviews = rows.map((r: any) => ({
      id: r.id,
      productId: r.product_id,
      productName: r.product_name,
      authorName: r.author_name,
      city: r.city,
      rating: Number(r.rating),
      title: r.title,
      content: r.content,
      photoUrl: r.photo_url ? String(r.photo_url) : undefined,
      verifiedBuyer: Boolean(r.verified_buyer),
      createdAt: Number(r.created_at),
      date: new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(Number(r.created_at)))
    }));

    return new Response(JSON.stringify({ success: true, reviews }), { status: 200, headers: corsHeaders });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err.message, reviews: [] }), {
      status: 200,
      headers: corsHeaders
    });
  }
}

// POST /api/reviews
// Can be submitted by verified customer on product page, or by store admin
export async function onRequestPost(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;

  if (!db) {
    return new Response(JSON.stringify({ success: false, error: 'D1 Database binding not available.' }), {
      status: 503,
      headers: corsHeaders
    });
  }

  try {
    const body = await readJsonBody<Record<string, any>>(request, 256 * 1024);
    const isAdmin = await verifyAdminAuth(request, env);

    // Anonymous submissions are unverified and default to PENDING moderation.
    if (!isAdmin && isRateLimited(`review:${clientIp(request)}`, 3, 10 * 60 * 1000)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Too many reviews from this connection. Please try again later.' }),
        { status: 429, headers: corsHeaders }
      );
    }

    const authorName = cleanText(body.authorName, REVIEW_LIMITS.authorName);
    const content = cleanText(body.content, REVIEW_LIMITS.content);
    const ratingValue = Number(body.rating);

    if (!authorName || !content || !Number.isFinite(ratingValue)) {
      return new Response(JSON.stringify({ success: false, error: 'Author name, rating, and review text are required.' }), {
        status: 400,
        headers: corsHeaders
      });
    }
    if (authorName.length < 2) {
      return new Response(JSON.stringify({ success: false, error: 'Please enter your full name.' }), {
        status: 400,
        headers: corsHeaders
      });
    }
    if (content.length < 10) {
      return new Response(JSON.stringify({ success: false, error: 'Please write at least a sentence about the piece.' }), {
        status: 400,
        headers: corsHeaders
      });
    }

    // Ids and timestamps are server-owned so a visitor cannot overwrite an
    // existing review by reusing its id.
    const id = isAdmin && typeof body.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(body.id)
      ? body.id
      : `rev-${crypto.randomUUID()}`;
    const productId = cleanText(body.productId, REVIEW_LIMITS.productId);
    const productName = cleanText(body.productName, REVIEW_LIMITS.productName) || 'Satvastones Jewellery';
    const city = cleanText(body.city, REVIEW_LIMITS.city) || 'India';
    const rating = Math.min(5, Math.max(1, Math.round(ratingValue)));
    const title = cleanText(body.title, REVIEW_LIMITS.title) || 'Customer review';
    const orderNumber = cleanText(body.orderNumber, 64).toUpperCase();
    let verifiedBuyer = 0;

    // verified_buyer = 1 ONLY when linked to a DELIVERED order containing this product
    if (orderNumber && productId) {
      try {
        const orderRow: any = await db
          .prepare(
            `SELECT items_json, fulfillment_status
             FROM orders
             WHERE UPPER(order_number) = ?
               AND UPPER(fulfillment_status) = 'DELIVERED'
             LIMIT 1`
          )
          .bind(orderNumber)
          .first();
        if (orderRow?.items_json) {
          const orderItems = JSON.parse(String(orderRow.items_json));
          if (
            Array.isArray(orderItems) &&
            orderItems.some((it: any) => String(it?.productId || it?.id || '') === productId)
          ) {
            verifiedBuyer = 1;
          }
        }
      } catch {
        verifiedBuyer = 0;
      }
    }

    const createdAt = Date.now();
    // New reviews ALWAYS default to PENDING unless explicitly approved by an authenticated admin.
    const status = isAdmin && String(body.status || '').toUpperCase() === 'APPROVED' ? 'APPROVED' : 'PENDING';
    const photoUrl = cleanPhotoUrl(body.photoUrl);

    await db.prepare(`
      INSERT INTO reviews (
        id, product_id, product_name, author_name, city,
        rating, title, content, verified_buyer, created_at, status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        rating = excluded.rating,
        title = excluded.title,
        content = excluded.content,
        status = excluded.status
    `).bind(
      id, productId, productName, authorName, city,
      rating, title, content, verifiedBuyer, createdAt, status
    ).run();

    if (photoUrl) {
      await ensureReviewPhotosTable(db);
      await db
        .prepare(
          `INSERT INTO review_photos (review_id, photo_url, created_at)
           VALUES (?, ?, ?)
           ON CONFLICT(review_id) DO UPDATE SET photo_url = excluded.photo_url`
        )
        .bind(id, photoUrl, createdAt)
        .run();
    }

    const productSlug = await syncProductReviewSummary(db, productId);

    return new Response(
      JSON.stringify({
        success: true,
        message: status === 'APPROVED' ? 'Review published.' : 'Thank you! Your review is pending moderation.',
        status,
        verifiedBuyer: Boolean(verifiedBuyer),
        id,
        productId,
        productSlug
      }),
      {
        status: 200,
        headers: corsHeaders
      }
    );
  } catch (err: any) {
    const tooLarge = String(err?.message || '').includes('Payload too large');
    return new Response(JSON.stringify({ success: false, error: tooLarge ? 'Review is too long.' : 'Review could not be saved.' }), {
      status: tooLarge ? 413 : 500,
      headers: corsHeaders
    });
  }
}

// DELETE /api/reviews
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
      return new Response(JSON.stringify({ success: false, error: 'Review ID is required.' }), {
        status: 400,
        headers: corsHeaders
      });
    }

    const existing: any = await db.prepare('SELECT product_id FROM reviews WHERE id = ? LIMIT 1').bind(id).first();
    await db.prepare('DELETE FROM reviews WHERE id = ?').bind(id).run();
    try {
      await db.prepare('DELETE FROM review_photos WHERE review_id = ?').bind(id).run();
    } catch {
      /* optional table */
    }
    const productSlug = existing?.product_id
      ? await syncProductReviewSummary(db, String(existing.product_id))
      : null;
    return new Response(
      JSON.stringify({
        success: true,
        message: 'Review deleted.',
        productId: existing?.product_id ? String(existing.product_id) : undefined,
        productSlug
      }),
      {
        status: 200,
        headers: corsHeaders
      }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err.message }), { status: 500, headers: corsHeaders });
  }
}
