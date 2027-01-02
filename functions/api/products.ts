// Cloudflare Pages Function: /api/products
// Manages products catalog in Cloudflare D1
import { verifyAdminAuth } from '../../src/lib/server-auth';
import { PRODUCTS } from '../../src/data/products';
import {
  getLowest30DayPricesMap,
  getPriceHistoryLogs,
  recordProductPriceSnapshot
} from '../../src/lib/price-history';

interface Env {
  DB: any;
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json'
};

const META_FIELDS = [
  'collection',
  'dimensions',
  'weightGrams',
  'careInstructions',
  'warranty',
  'stockQuantity',
  'lowStockThreshold',
  'isNewArrival',
  'isPublished',
  'tags',
  'seoTitle',
  'seoDescription',
  'costPaise',
  'hsnCode',
  'gstRate',
  'sortOrder',
  'variants',
  'isDemo',
  'rating',
  'reviewCount',
  'brand',
  'productType',
  'color',
  'gender',
  'ageGroup',
  'gtin',
  'mpn',
  'condition',
  'merchantTitle',
  'productHighlights',
  'countryOfOrigin',
  'importerDetails'
] as const;

const ensuredMetaDbs = new WeakSet<object>();

async function ensureMetaTable(db: any): Promise<void> {
  if (!db) return;
  if (typeof db === 'object' && ensuredMetaDbs.has(db)) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS product_meta (
        product_id TEXT PRIMARY KEY,
        meta_json TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
      )`
    )
    .run();
  if (typeof db === 'object') ensuredMetaDbs.add(db);
}

async function loadProductMeta(db: any): Promise<Map<string, Record<string, any>>> {
  const map = new Map<string, Record<string, any>>();
  try {
    const { results } = await db.prepare('SELECT product_id, meta_json FROM product_meta').all();
    for (const row of results || []) {
      try {
        map.set(String(row.product_id), JSON.parse(row.meta_json));
      } catch {
        /* ignore malformed rows */
      }
    }
  } catch {
    /* metadata is optional; catalogue still works without it */
  }
  return map;
}

function pickMeta(p: Record<string, any>): Record<string, any> {
  const meta: Record<string, any> = {};
  for (const field of META_FIELDS) {
    if (p[field] !== undefined) meta[field] = p[field];
  }
  return meta;
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

// GET /api/products
export async function onRequestGet(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;
  const url = new URL(request.url);
  const slug = url.searchParams.get('slug');

  if (!db) {
    // If DB is offline, fallback to base products
    const filtered = slug ? PRODUCTS.filter((p) => p.slug === slug) : PRODUCTS;
    return new Response(JSON.stringify({ success: true, products: filtered, source: 'fallback' }), {
      status: 200,
      headers: corsHeaders
    });
  }

  try {
    const isAdmin = request.headers.get('Authorization')
      ? await verifyAdminAuth(request, env)
      : false;

    // Admin audit endpoint for dated price logs (Consumer Protection E-Commerce Amendment Rules 2026)
    if (url.searchParams.get('history') === '1') {
      if (!isAdmin) {
        return new Response(
          JSON.stringify({ success: false, error: 'Unauthorized: Admin authentication required to view price logs.' }),
          { status: 401, headers: corsHeaders }
        );
      }
      const productId = url.searchParams.get('productId') || undefined;
      const limit = Number(url.searchParams.get('limit') || 150);
      const history = await getPriceHistoryLogs(db, productId, limit);
      return new Response(JSON.stringify({ success: true, history }), {
        status: 200,
        headers: corsHeaders
      });
    }

    let rows: any[] = [];
    const metaPromise = loadProductMeta(db);
    if (slug) {
      const [row, metaMap] = await Promise.all([
        db.prepare('SELECT * FROM products WHERE slug = ? LIMIT 1').bind(slug).first(),
        metaPromise
      ]);
      if (row) rows = [row];
      var resolvedMetaMap = metaMap;
    } else {
      const [result, metaMap] = await Promise.all([
        db.prepare('SELECT * FROM products ORDER BY sort_order ASC, created_at DESC').all(),
        metaPromise
      ]);
      rows = result.results || [];
      var resolvedMetaMap = metaMap;
    }

    const metaMap = resolvedMetaMap;
    const lowest30dMap = await getLowest30DayPricesMap(
      db,
      rows.map((r: any) => ({ id: String(r.id), price_paise: Number(r.price_paise) }))
    );

    // When D1 is operational, return D1 rows as the single authoritative source of truth
    const mappedProducts = rows.map((r: any) => {
      const rawMeta = { ...(metaMap.get(String(r.id)) || {}) };
      if (!isAdmin) {
        delete rawMeta.costPaise;
        delete rawMeta.lowStockThreshold;
        delete rawMeta.isDemo;
      }
      const sellingPaise = Number(r.price_paise);
      const base = {
        id: r.id,
        name: r.name,
        slug: r.slug,
        sku: r.sku,
        category: r.category,
        headline: r.headline || '',
        description: r.description || '',
        pricePaise: sellingPaise,
        compareAtPricePaise: r.compare_at_price_paise ? Number(r.compare_at_price_paise) : undefined,
        lowestPrice30dPaise: lowest30dMap.get(String(r.id)) ?? sellingPaise,
        countryOfOrigin: rawMeta.countryOfOrigin || 'India',
        image: r.image_url,
        images: r.gallery_json
          ? JSON.parse(r.gallery_json)
          : [{ url: r.image_url, alt: r.name, isPrimary: true }],
        material: r.material || 'Everyday Fashion Metal',
        finish: r.finish || 'Polished Finish',
        inStock: Boolean(r.in_stock),
        isBestseller: Boolean(r.is_bestseller),
        createdAt: r.created_at || undefined,
        reviewCount: 0
      };
      return { ...base, ...rawMeta };
    });

    const d1Products = isAdmin
      ? mappedProducts
      : mappedProducts.filter((p: any) => p.isPublished !== false);

    return new Response(JSON.stringify({ success: true, products: d1Products, source: 'd1' }), {
      status: 200,
      headers: corsHeaders
    });
  } catch (err: any) {
    console.error('[api/products GET]', err);
    return new Response(
      JSON.stringify({ success: false, products: [], error: 'Unable to load products.' }),
      { status: 500, headers: corsHeaders }
    );
  }
}

// POST /api/products
export async function onRequestPost(context: { request: Request; env: Env }) {
  const { request, env } = context;
  const db = env.DB;

  const isAuth = await verifyAdminAuth(request, env);
  if (!isAuth) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthorized: Admin authentication required to manage products.' }),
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
    const body = await request.json();
    const p = body?.product || body;
    if (!p?.name || (p?.pricePaise === undefined && p?.price === undefined)) {
      return new Response(JSON.stringify({ success: false, error: 'Name and price are required.' }), {
        status: 400,
        headers: corsHeaders
      });
    }

    const id = p.id || `prod-${Date.now()}`;
    const name = String(p.name).trim();
    const slug = p.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
    const sku = p.sku || `SAT-${p.category?.toUpperCase()?.slice(0, 2) || 'JW'}-${Math.floor(100 + Math.random() * 900)}`;
    const category = p.category || 'necklaces';
    const headline = p.headline || name;
    const description = p.description || `${name}. Everyday fashion jewellery styled for daily wear and gifting.`;
    const pricePaise = Number(p.pricePaise) || (Number(p.price) ? Math.round(Number(p.price) * 100) : 0);
    const compareAtPricePaise = p.compareAtPricePaise ? Number(p.compareAtPricePaise) : (p.compareAtPrice ? Math.round(Number(p.compareAtPrice) * 100) : null);
    const DEFAULT_FALLBACK_IMAGE = '/images/promo/home-most-gifted.jpg';
    const isMockFallback = (url: string) => /images\.unsplash\.com|unsplash\.com/i.test(url);
    const rawGalleryUrls = Array.isArray(p.gallery)
      ? p.gallery.filter((url: unknown): url is string => typeof url === 'string' && url.trim().length > 0).map((u: string) => u.trim())
      : [];
    const rawImagesUrls = Array.isArray(p.images)
      ? p.images
          .map((img: any) => (typeof img === 'string' ? img : img?.url))
          .filter((url: unknown): url is string => typeof url === 'string' && url.trim().length > 0)
          .map((u: string) => u.trim())
      : [];
    const candidatePrimary = String(p.image || p.imageUrl || '').trim();
    const allCandidateUrls = [candidatePrimary, ...rawGalleryUrls, ...rawImagesUrls].filter(
      (url, index, all) => Boolean(url) && all.indexOf(url) === index
    );
    const realUrls = allCandidateUrls.filter((url) => !isMockFallback(url));
    const finalUrls = realUrls.length ? realUrls : allCandidateUrls.length ? allCandidateUrls : [DEFAULT_FALLBACK_IMAGE];
    const imageUrl = finalUrls[0];
    const galleryJson = JSON.stringify(
      finalUrls.map((url, index) => ({ url, alt: index === 0 ? name : `${name} detail ${index}`, isPrimary: index === 0 }))
    );
    const material = p.material || 'Everyday Fashion Metal';
    const finish = p.finish || 'Polished Finish';
    const inStock = p.inStock === false ? 0 : 1;
    const isBestseller = p.isBestseller ? 1 : 0;
    const meta = pickMeta(p);

    if (!/^[a-z0-9][a-z0-9-]{2,119}$/.test(String(slug))) {
      return new Response(
        JSON.stringify({ success: false, error: 'Slug must be lowercase letters, numbers and hyphens (3–120 characters).' }),
        { status: 400, headers: corsHeaders }
      );
    }

    if (!Number.isFinite(pricePaise) || pricePaise <= 0) {
      return new Response(JSON.stringify({ success: false, error: 'Price must be greater than zero.' }), {
        status: 400,
        headers: corsHeaders
      });
    }

    const allowedCategories = new Set([
      'rings',
      'necklaces',
      'bracelets',
      'earrings',
      'bangles',
      'gift-sets',
      'jewellery-set',
      'mystery-jewellery-jar'
    ]);
    if (!allowedCategories.has(String(category))) {
      return new Response(JSON.stringify({ success: false, error: 'Unknown product category.' }), {
        status: 400,
        headers: corsHeaders
      });
    }

    const slugClash = await db
      .prepare('SELECT id, name FROM products WHERE slug = ? AND id <> ? LIMIT 1')
      .bind(slug, id)
      .first();
    if (slugClash) {
      return new Response(
        JSON.stringify({ success: false, error: `Slug "${slug}" already belongs to ${slugClash.name}.` }),
        { status: 409, headers: corsHeaders }
      );
    }

    const existingProduct = await db
      .prepare('SELECT slug, category FROM products WHERE id = ? LIMIT 1')
      .bind(id)
      .first();

    await db.prepare(`
      INSERT INTO products (
        id, name, slug, sku, category, headline, description,
        price_paise, compare_at_price_paise, image_url, gallery_json,
        material, finish, in_stock, is_bestseller, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'utc'))
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        slug = excluded.slug,
        sku = excluded.sku,
        category = excluded.category,
        headline = excluded.headline,
        description = excluded.description,
        price_paise = excluded.price_paise,
        compare_at_price_paise = excluded.compare_at_price_paise,
        image_url = excluded.image_url,
        gallery_json = excluded.gallery_json,
        material = excluded.material,
        finish = excluded.finish,
        in_stock = excluded.in_stock,
        is_bestseller = excluded.is_bestseller,
        updated_at = datetime('now', 'utc')
    `).bind(
      id, name, slug, sku, category, headline, description,
      pricePaise, compareAtPricePaise, imageUrl, galleryJson,
      material, finish, inStock, isBestseller
    ).run();

    // Record dated price snapshot for 30-day lowest price compliance (G.S.R. 789(E))
    try {
      await recordProductPriceSnapshot(db, {
        productId: id,
        pricePaise,
        compareAtPricePaise,
        reason: String(p.priceChangeReason || (existingProduct ? 'admin_price_update' : 'initial_listing'))
      });
    } catch {
      /* non-fatal; product saved cleanly */
    }

    // Extended catalogue fields live in an additive side table so the live
    // `products` schema never needs a destructive migration.
    try {
      await ensureMetaTable(db);
      await db
        .prepare(
          `INSERT INTO product_meta (product_id, meta_json, updated_at)
           VALUES (?, ?, datetime('now', 'utc'))
           ON CONFLICT(product_id) DO UPDATE SET
             meta_json = excluded.meta_json,
             updated_at = datetime('now', 'utc')`
        )
        .bind(id, JSON.stringify(meta))
        .run();
    } catch {
      /* product saved; extended fields will retry on next save */
    }

    return new Response(JSON.stringify({
      success: true,
      message: 'Product saved to catalogue.',
      id,
      slug,
      previousSlug:
        existingProduct?.slug && String(existingProduct.slug) !== slug ? String(existingProduct.slug) : undefined,
      previousCategory:
        existingProduct?.category && String(existingProduct.category) !== category
          ? String(existingProduct.category)
          : undefined,
      product: {
        id, name, slug, sku, category, headline, description,
        pricePaise, compareAtPricePaise,
        image: imageUrl,
        material, finish, inStock: Boolean(inStock), isBestseller: Boolean(isBestseller),
        ...meta
      }
    }), {
      status: 200,
      headers: corsHeaders
    });
  } catch (err: any) {
    console.error('[api/products mutation]', err);
    return new Response(JSON.stringify({ success: false, error: 'Unable to process product request.' }), { status: 500, headers: corsHeaders });
  }
}

// DELETE /api/products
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

    // /api/products/demo removes only the catalogue that shipped with the build.
    if (/\/api\/products\/demo\/?$/.test(url.pathname)) {
      const demoIds = Array.from({ length: 10 }, (_, index) => `prod-${String(index + 1).padStart(3, '0')}`);
      const placeholders = demoIds.map(() => '?').join(',');
      const existingDemo = await db
        .prepare(`SELECT slug, category FROM products WHERE id IN (${placeholders})`)
        .bind(...demoIds)
        .all();
      const deletedSlugs = (existingDemo?.results || [])
        .map((r: any) => String(r.slug || '').trim())
        .filter(Boolean);
      const result: any = await db
        .prepare(`DELETE FROM products WHERE id IN (${placeholders})`)
        .bind(...demoIds)
        .run();
      try {
        await db
          .prepare(`DELETE FROM product_meta WHERE product_id IN (${placeholders})`)
          .bind(...demoIds)
          .run();
      } catch {
        /* side table may not exist yet */
      }
      return new Response(
        JSON.stringify({
          success: true,
          removed: Number(result?.meta?.changes) || 0,
          deletedSlugs,
          message: 'Seeded demo products removed. Owner-created products are untouched.'
        }),
        { status: 200, headers: corsHeaders }
      );
    }

    const id = url.searchParams.get('id');
    const slug = url.searchParams.get('slug');
    if (!id && !slug) {
      return new Response(JSON.stringify({ success: false, error: 'Product ID or slug is required.' }), {
        status: 400,
        headers: corsHeaders
      });
    }

    const existingRow = await db
      .prepare('SELECT id, slug, category FROM products WHERE id = ? OR slug = ? LIMIT 1')
      .bind(id || '', slug || id || '')
      .first();

    await db.prepare('DELETE FROM products WHERE id = ? OR slug = ?').bind(id || '', slug || id || '').run();
    try {
      await db.prepare('DELETE FROM product_meta WHERE product_id = ?').bind(existingRow?.id || id || slug || '').run();
    } catch {
      /* side table may not exist yet */
    }
    return new Response(
      JSON.stringify({
        success: true,
        deletedSlug: existingRow?.slug ? String(existingRow.slug) : slug || undefined,
        deletedCategory: existingRow?.category ? String(existingRow.category) : undefined,
        message: 'Product removed from catalogue.'
      }),
      {
        status: 200,
        headers: corsHeaders
      }
    );
  } catch (err: any) {
    console.error('[api/products mutation]', err);
    return new Response(JSON.stringify({ success: false, error: 'Unable to process product request.' }), { status: 500, headers: corsHeaders });
  }
}
