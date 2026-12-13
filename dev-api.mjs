/**
 * Local API emulation for `astro dev`.
 *
 * Production runs the Cloudflare Worker in `src/worker.ts` (D1 + R2). `astro dev`
 * does not execute Workers, so every `/api/*` call 404s and the admin panel silently
 * falls back to per-browser localStorage. That is why the storefront kept showing the
 * build-time demo catalogue instead of the products saved in the admin panel.
 *
 * This plugin gives localhost the same endpoints, backed by `.data/dev-store.json`,
 * so admin writes are shared, persistent and visible to every visitor/browser exactly
 * like production. It only runs for `astro dev`; production code is untouched.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const API_PREFIX = '/api/';
const DEMO_TOKEN = 'dev-admin-token';
const DEV_CREATOR_SECRET = 'satvastones-local-dev-creator-session-key-v1';

function hashPinDev(pin, salt) {
  return crypto.pbkdf2Sync(String(pin || '').trim(), String(salt || ''), 100000, 32, 'sha256').toString('hex');
}

function signCreatorTokenDev(creator) {
  const payloadObj = {
    sub: creator.id,
    code: String(creator.couponCode || '').toUpperCase().trim(),
    name: creator.name,
    role: 'CREATOR',
    exp: Math.floor(Date.now() / 1000) + 7 * 86400
  };
  const data = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', DEV_CREATOR_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyCreatorTokenDev(req) {
  const auth = req.headers.authorization || '';
  let token = '';
  if (auth.startsWith('Bearer ')) token = auth.slice(7).trim();
  else {
    const m = (req.headers.cookie || '').match(/satva_creator_session=([^;]+)/);
    if (m) token = m[1].trim();
  }
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expectedSig = crypto.createHmac('sha256', DEV_CREATOR_SECRET).update(data).digest('base64url');
  if (sig !== expectedSig) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (payload.role !== 'CREATOR' || !payload.sub || (payload.exp && payload.exp < Math.floor(Date.now() / 1000))) {
      return null;
    }
    return { creatorId: String(payload.sub), code: String(payload.code || '') };
  } catch {
    return null;
  }
}

function classifyCreatorEarningDev(paymentStatus, fulfillmentStatus, payoutStatus) {
  const p = String(paymentStatus || '').toUpperCase();
  const f = String(fulfillmentStatus || '').toUpperCase();
  const pay = String(payoutStatus || '').toUpperCase();
  if (pay === 'CANCELLED' || ['CANCELLED', 'REFUNDED', 'RETURNED', 'FAILED'].includes(f) || ['FAILED', 'REFUNDED', 'CANCELLED'].includes(p)) {
    return 'CANCELLED';
  }
  if (p === 'PAID' || f === 'DELIVERED') return 'CONFIRMED';
  return 'PENDING';
}

function summarizeCommissionsDev(rows) {
  let totalOrders = 0;
  let totalPieces = 0;
  let cancelledOrders = 0;
  let totalFollowerSalesPaise = 0;
  let totalFollowerSavingsPaise = 0;
  let totalProfitPoolPaise = 0;
  let confirmedEarningsPaise = 0;
  let pendingEarningsPaise = 0;
  let paidOutPaise = 0;
  let hasEstimatedProfits = false;
  for (const r of rows) {
    const st = classifyCreatorEarningDev(r.orderPaymentStatus, r.orderFulfillmentStatus, r.payoutStatus);
    if (st === 'CANCELLED') {
      cancelledOrders += 1;
      continue;
    }
    totalOrders += 1;
    totalPieces += Number(r.itemCount || 0);
    totalFollowerSalesPaise += Number(r.netOrderPaise || 0);
    totalFollowerSavingsPaise += Number(r.discountPaise || 0);
    totalProfitPoolPaise += Number(r.estimatedProfitPaise || 0);
    if (r.isEstimated) hasEstimatedProfits = true;
    const comm = Number(r.commissionPaise || 0);
    if (st === 'CONFIRMED') {
      confirmedEarningsPaise += comm;
      if (String(r.payoutStatus || '').toUpperCase() === 'PAID') paidOutPaise += comm;
    } else {
      pendingEarningsPaise += comm;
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

// Launch offers mirrored from the production coupons endpoint.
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
  }
];

function json(status, body, extraHeaders = {}) {
  return {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders },
    body: JSON.stringify(body)
  };
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      resolve({ raw, text: raw.toString('utf8') });
    });
    req.on('error', () => resolve({ raw: Buffer.alloc(0), text: '' }));
  });
}

function parseJsonBody(text) {
  try {
    return JSON.parse(text || '{}');
  } catch {
    return {};
  }
}

function isAuthed(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ') && auth.slice(7).trim() === DEMO_TOKEN) return true;
  const cookie = req.headers.cookie || '';
  return /satva_admin_session=([^;]+)/.test(cookie);
}

function normalizeProduct(input) {
  const name = String(input.name || '').trim();
  const pricePaise = Number(input.pricePaise) || Math.round(Number(input.price) * 100) || 0;
  const compareAt = Number(input.compareAtPricePaise) || Math.round(Number(input.compareAtPrice) * 100) || null;
  const gallery = Array.isArray(input.images) && input.images.length
    ? input.images
        .map((img, index) =>
          typeof img === 'string'
            ? { url: img, alt: name, isPrimary: index === 0 }
            : { url: img.url, alt: img.alt || name, isPrimary: Boolean(img.isPrimary) || index === 0 }
        )
        .filter((img) => img.url)
    : [];
  const image = input.image || input.imageUrl || gallery[0]?.url || '';
  if (image && !gallery.some((img) => img.url === image)) {
    gallery.unshift({ url: image, alt: name, isPrimary: true });
  }
  // Mirror the production API: extra gallery shots arrive as `gallery`.
  if (Array.isArray(input.gallery)) {
    for (const url of input.gallery) {
      if (typeof url === 'string' && url && !gallery.some((img) => img.url === url)) {
        gallery.push({ url, alt: `${name} detail ${gallery.length}`, isPrimary: false });
      }
    }
  }
  if (gallery.length) gallery[0].isPrimary = true;

  return {
    id: input.id || `prod-${Date.now()}`,
    name,
    slug: input.slug || slugify(name),
    sku: input.sku || `SAT-${(input.category || 'JW').toString().slice(0, 2).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`,
    category: input.category || 'necklaces',
    collection: input.collection || '',
    headline: input.headline || name,
    description: input.description || `${name}, anti-tarnish waterproof stainless steel jewellery.`,
    pricePaise,
    compareAtPricePaise: compareAt && compareAt > pricePaise ? compareAt : null,
    image,
    images: gallery,
    material: input.material || 'Stainless Steel + 18K Gold Plated (Anti-Tarnish)',
    finish: input.finish || '18K Gold Plated (Anti-Tarnish)',
    dimensions: input.dimensions || '',
    weightGrams: input.weightGrams ? Number(input.weightGrams) : null,
    careInstructions: Array.isArray(input.careInstructions) ? input.careInstructions : [],
    warranty: input.warranty || 'Free Transit Replacement & 7-Day Size Exchange',
    inStock: input.inStock !== false,
    stockQuantity: Number.isFinite(Number(input.stockQuantity)) ? Number(input.stockQuantity) : null,
    lowStockThreshold: Number.isFinite(Number(input.lowStockThreshold)) ? Number(input.lowStockThreshold) : 3,
    isBestseller: Boolean(input.isBestseller),
    isNewArrival: Boolean(input.isNewArrival),
    isPublished: input.isPublished !== false,
    tags: Array.isArray(input.tags) ? input.tags : String(input.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
    seoTitle: input.seoTitle || '',
    seoDescription: input.seoDescription || '',
    costPaise: Number(input.costPaise) || 0,
    hsnCode: input.hsnCode || '',
    gstRate: Number.isFinite(Number(input.gstRate)) ? Number(input.gstRate) : 3,
    sortOrder: Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : 0,
    variants: Array.isArray(input.variants) ? input.variants : [],
    isDemo: Boolean(input.isDemo),
    rating: Number(input.rating) || 4.9,
    reviewCount: Number(input.reviewCount) || 0,
    createdAt: input.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function seedProduct(product) {
  return normalizeProduct({
    ...product,
    image: product.images?.[0]?.url || '',
    isDemo: true,
    stockQuantity: 25,
    isPublished: true
  });
}

export function devApi() {
  /** @type {import('vite').Plugin} */
  const plugin = {
    name: 'satvastones-dev-api',
    apply: 'serve',
    configureServer(server) {
      const root = server.config.root;
      const storeDir = path.join(root, '.data');
      const storeFile = path.join(storeDir, 'dev-store.json');
      let store = null;
      let writeTimer = null;

      async function loadSeed() {
        try {
          const mod = await server.ssrLoadModule('/src/data/products.ts');
          return Array.isArray(mod.PRODUCTS) ? mod.PRODUCTS : [];
        } catch (err) {
          server.config.logger.warn(`[dev-api] could not load demo catalogue: ${err.message}`);
          return [];
        }
      }

      async function persist() {
        if (writeTimer) clearTimeout(writeTimer);
        writeTimer = setTimeout(async () => {
          try {
            await fs.mkdir(storeDir, { recursive: true });
            const tmp = `${storeFile}.${process.pid}.tmp`;
            await fs.writeFile(tmp, JSON.stringify(store, null, 2), 'utf8');
            await fs.rename(tmp, storeFile);
          } catch (err) {
            server.config.logger.error(`[dev-api] failed to persist store: ${err.message}`);
          }
        }, 40);
      }

      async function getStore() {
        if (store) return store;
        try {
          store = JSON.parse(await fs.readFile(storeFile, 'utf8'));
        } catch {
          const seed = await loadSeed();
          store = {
            version: 1,
            products: seed.map(seedProduct),
            coupons: DEFAULT_COUPONS.map((c) => ({ ...c })),
            creators: [],
            creatorCommissions: [],
            orders: [],
            reviews: [],
            claims: [],
            settings: null,
            consent: [],
            privacyRequests: []
          };
          await persist();
        }
        store.products ||= [];
        if (!Array.isArray(store.coupons) || store.coupons.length === 0) {
          store.coupons = DEFAULT_COUPONS.map((c) => ({ ...c }));
        }
        store.creators ||= [];
        store.creatorCommissions ||= [];
        if (store.settings && store.settings.creatorDefaultMarginPercent === undefined) {
          store.settings.creatorDefaultMarginPercent = 50;
        }
        store.orders ||= [];
        store.reviews ||= [];
        store.claims ||= [];
        store.consent ||= [];
        store.privacyRequests ||= [];
        store.blogs ||= [];
        store.whatsappLeads ||= [];
        store.funnelEvents ||= [];
        store.abandonedCarts ||= [];
        store.outreachLogs ||= [];
        store.growthConfig ||= {
          enabled: true,
          whatsappProvider: 'aisensy',
          aisensyApiKey: '',
          aisensyCampaignName: 'satva_cart_recovery',
          aisensySource: 'satvastones-store',
          aisensyCampaigns: {
            cartRecovery: { enabled: true, campaignName: 'satva_cart_recovery', paramMapping: 'name, item, total, coupon', mediaUrl: '' },
            welcomeOffer: { enabled: false, campaignName: 'satva_welcome_offer', paramMapping: 'name, coupon', mediaUrl: '' },
            browseRecovery: { enabled: false, campaignName: 'satva_browse_recovery', paramMapping: 'name, item, coupon', mediaUrl: '' },
            orderConfirmed: { enabled: false, campaignName: 'satva_order_confirmed', paramMapping: 'name, orderNumber, total, item', mediaUrl: '' },
            orderShipped: { enabled: false, campaignName: 'satva_order_shipped', paramMapping: 'name, orderNumber, courier, trackingNumber', mediaUrl: '' }
          },
          metaPhoneNumberId: '',
          metaAccessToken: '',
          metaTemplateName: 'hello_world',
          metaTemplateLang: 'en_US',
          metaWebhookVerifyToken: 'satvastones_wa_verify_2026',
          wahaBaseUrl: '',
          wahaApiKey: '',
          wahaSession: 'default',
          webhookUrl: '',
          webhookSecret: '',
          emailProvider: 'off',
          emailApiKey: '',
          emailFrom: 'Satvastones Jewellery <hello@satvastones.in>',
          ownerEmail: 'support@satvastones.in',
          ownerUrgentAlertsEnabled: true,
          urgentCartThresholdPaise: 79900,
          dailyReportEnabled: true,
          dailyReportHourIst: 21,
          maxDailyWhatsapp: 30,
          quietHoursEnabled: true,
          checkoutAbandonDelayMins: 12,
          exitOfferCouponCode: 'STAY10',
          lastDailyReportDateIst: ''
        };
        return store;
      }

      async function handle(req, res, next) {
        const reqPath = (req.url || '').split('?')[0];
        if (reqPath.startsWith('/journal/') && reqPath !== '/journal/' && reqPath !== '/journal/_template') {
          req.url = '/journal/_template';
          return next();
        }
        if (reqPath === '/sitemap.xml' || reqPath === '/feeds/google-merchant.xml' || reqPath === '/google-merchant.xml') {
          try {
            const db = await getStore();
            const published = (db.products || []).filter((p) => p.isPublished !== false && p.slug);
            const blogs = (db.blogs || []).filter((b) => b.status !== 'draft' && b.slug);
            const esc = (v) =>
              String(v ?? '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&apos;');
            const absUrl = (u) => (!u ? 'https://www.satvastones.in/satvastones-logo.png' : u.startsWith('http') ? u : `https://www.satvastones.in${u.startsWith('/') ? '' : '/'}${u}`);

            if (reqPath === '/sitemap.xml') {
              const today = new Date().toISOString().slice(0, 10);
              const urls = [
                '/', '/shop', '/journal', '/stack-builder', '/about', '/materials', '/jewellery-care', '/faqs', '/contact',
                ...published.map((p) => `/products/${p.slug}`),
                ...blogs.map((b) => `/journal/${b.slug}`)
              ];
              const xml =
                `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
                urls.map((u) => `  <url><loc>https://www.satvastones.in${esc(u)}</loc><lastmod>${today}</lastmod></url>`).join('\n') +
                `\n</urlset>\n`;
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/xml; charset=utf-8');
              res.end(xml);
              return;
            }

            const items = published
              .map((p) => {
                const price = (Number(p.pricePaise || 0) / 100).toFixed(2);
                const img = absUrl(p.image || p.images?.[0]?.url);
                return `    <item>\n      <g:id>${esc(p.sku || p.id)}</g:id>\n      <g:title>${esc(p.seoTitle || p.name)}</g:title>\n      <g:description>${esc(p.description || p.headline || p.name)}</g:description>\n      <g:link>https://www.satvastones.in/products/${esc(p.slug)}</g:link>\n      <g:image_link>${esc(img)}</g:image_link>\n      <g:availability>${p.inStock === false ? 'out_of_stock' : 'in_stock'}</g:availability>\n      <g:price>${price} INR</g:price>\n      <g:brand>Satvastones</g:brand>\n      <g:condition>new</g:condition>\n      <g:identifier_exists>no</g:identifier_exists>\n    </item>`;
              })
              .join('\n');
            const feedXml = `<?xml version="1.0" encoding="UTF-8"?>\n<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">\n  <channel>\n    <title>Satvastones Jewellery — Live Product Catalog</title>\n    <link>https://www.satvastones.in</link>\n${items}\n  </channel>\n</rss>\n`;
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/xml; charset=utf-8');
            res.end(feedXml);
            return;
          } catch {
            return next();
          }
        }

        if (!req.url?.startsWith(API_PREFIX)) return next();
        const url = new URL(req.url, 'http://localhost');
        const route = url.pathname.replace(/\/+$/, '');
        const method = (req.method || 'GET').toUpperCase();
        const db = await getStore();
        const rawBody = method === 'GET' || method === 'HEAD' ? Buffer.alloc(0) : (await readBody(req)).raw;
        const bodyText = rawBody.toString('utf8');

        const send = (payload) => {
          res.statusCode = payload.status;
          for (const [key, value] of Object.entries(payload.headers || {})) res.setHeader(key, value);
          res.end(payload.body);
        };

        try {
          if (method === 'OPTIONS') return send(json(204, {}));

          // ---- Auth -------------------------------------------------------
          if (route === '/api/admin/auth') {
            if (method === 'GET') {
              return send(
                isAuthed(req)
                  ? json(200, { success: true, authenticated: true, user: '@dmin', mode: 'dev' })
                  : json(401, { success: false, authenticated: false })
              );
            }
            if (method === 'POST') {
              const { username, password } = parseJsonBody(bodyText);
              const expectedUser = process.env.ADMIN_USERNAME || '@dmin';
              const expectedPass = process.env.ADMIN_PASSWORD || '@dmin060409';
              if (username === expectedUser && password === expectedPass) {
                return send(
                  json(200, { success: true, token: DEMO_TOKEN, user: username, mode: 'dev' }, {
                    'Set-Cookie': `satva_admin_session=${DEMO_TOKEN}; Path=/; SameSite=Lax; Max-Age=43200`
                  })
                );
              }
              return send(json(401, { success: false, error: 'Invalid dev credentials. Use the values from ADMIN_USERNAME / ADMIN_PASSWORD.' }));
            }
          }

          // ---- Products ---------------------------------------------------
          if (route === '/api/products') {
            if (method === 'GET') {
              const slug = url.searchParams.get('slug');
              const id = url.searchParams.get('id');
              let rows = db.products;
              if (slug) rows = rows.filter((p) => p.slug === slug);
              else if (id) rows = rows.filter((p) => p.id === id);
              return send(json(200, { success: true, products: rows, source: 'dev' }));
            }
            if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
            if (method === 'POST') {
              const payload = parseJsonBody(bodyText);
              const input = payload.product || payload;
              const product = normalizeProduct(input);
              const clash = db.products.find((p) => p.slug === product.slug && p.id !== product.id);
              if (clash) return send(json(409, { success: false, error: `Slug "${product.slug}" already belongs to ${clash.name}.` }));
              const index = db.products.findIndex((p) => p.id === product.id);
              if (index >= 0) db.products[index] = { ...db.products[index], ...product, isDemo: false };
              else db.products.unshift({ ...product, isDemo: false });
              await persist();
              return send(json(200, { success: true, product, message: 'Saved to local dev catalogue.' }));
            }
            if (method === 'DELETE') {
              const id = url.searchParams.get('id');
              const slug = url.searchParams.get('slug');
              const before = db.products.length;
              db.products = db.products.filter((p) => p.id !== id && p.slug !== slug);
              await persist();
              return send(json(200, { success: true, removed: before - db.products.length }));
            }
          }

          // ---- Catalogue housekeeping ------------------------------------
          if (route === '/api/products/demo' && method === 'DELETE') {
            if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
            const before = db.products.length;
            db.products = db.products.filter((p) => !p.isDemo);
            await persist();
            return send(json(200, { success: true, removed: before - db.products.length }));
          }

          // ---- Coupons -----------------------------------------------------
          if (route === '/api/coupons') {
            if (method === 'GET') {
              const code = url.searchParams.get('code');
              const coupons = code
                ? db.coupons.filter((c) => String(c.code).toUpperCase() === code.toUpperCase() && c.isActive)
                : db.coupons;
              return send(json(200, code ? { success: true, coupon: coupons[0] || null } : { success: true, coupons }));
            }
            if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
            if (method === 'POST') {
              const input = parseJsonBody(bodyText);
              const coupon = {
                ...input,
                id: input.id || `coup-${Date.now()}`,
                code: String(input.code || '').trim().toUpperCase(),
                minPieces: Math.max(1, Math.round(Number(input.minPieces || 1))),
                isCreatorCoupon: Boolean(input.isCreatorCoupon),
                overrideStackDiscount: Boolean(input.overrideStackDiscount)
              };
              const index = db.coupons.findIndex((c) => c.id === coupon.id);
              if (index >= 0) db.coupons[index] = coupon;
              else db.coupons.unshift(coupon);
              await persist();
              return send(json(200, { success: true, coupon }));
            }
            if (method === 'DELETE') {
              const id = url.searchParams.get('id');
              db.coupons = db.coupons.filter((c) => c.id !== id);
              await persist();
              return send(json(200, { success: true }));
            }
          }

          // ---- Creators & Profit Commissions -------------------------------
          if (route === '/api/creators') {
            if (method === 'GET') {
              const wantAll = url.searchParams.get('all') === '1';
              const defaultMarginPercent = Math.max(5, Math.min(95, Number(db.settings?.creatorDefaultMarginPercent ?? 50)));
              if (wantAll) {
                if (!isAuthed(req)) return send(json(401, { error: 'Unauthorized' }));
                const creators = db.creators.map((c) => {
                  const rows = db.creatorCommissions.filter((r) => r.creatorId === c.id);
                  const { accessPinHash, accessPinSalt, ...safe } = c;
                  return { ...safe, stats: summarizeCommissionsDev(rows) };
                });
                const commissions = db.creatorCommissions.map((r) => ({
                  ...r,
                  maskedOrderNumber: `SAT-••••${String(r.orderNumber || '').slice(-4)}`,
                  earningState: classifyCreatorEarningDev(r.orderPaymentStatus, r.orderFulfillmentStatus, r.payoutStatus)
                }));
                return send(json(200, {
                  defaultMarginPercent,
                  creators,
                  commissions,
                  summary: summarizeCommissionsDev(db.creatorCommissions)
                }));
              }

              const isProbe = url.searchParams.get('probe') === '1';
              const session = verifyCreatorTokenDev(req);
              if (!session) {
                if (isProbe) return send(json(200, { authenticated: false }));
                return send(json(401, { error: 'Creator login required' }));
              }
              const creator = db.creators.find((c) => c.id === session.creatorId);
              if (!creator) return send(json(404, { error: 'Creator account not found' }));
              if (!creator.isActive) return send(json(403, { error: 'Creator account is currently paused.' }));

              const rows = db.creatorCommissions.filter((r) => r.creatorId === creator.id);
              const { accessPinHash, accessPinSalt, ...safeCreator } = creator;
              const orders = rows.map((r) => ({
                id: r.id,
                maskedOrderNumber: `SAT-••••${String(r.orderNumber || '').slice(-4)}`,
                orderCreatedAt: r.orderCreatedAt,
                city: r.customerCity || 'India',
                itemCount: r.itemCount,
                grossSubtotalPaise: r.grossSubtotalPaise,
                discountPaise: r.discountPaise,
                netOrderPaise: r.netOrderPaise,
                estimatedProfitPaise: r.estimatedProfitPaise,
                commissionPercent: r.commissionPercent,
                commissionPaise: r.commissionPaise,
                isEstimated: Boolean(r.isEstimated),
                marginPercentUsed: r.marginPercentUsed,
                orderPaymentStatus: r.orderPaymentStatus,
                orderFulfillmentStatus: r.orderFulfillmentStatus,
                earningState: classifyCreatorEarningDev(r.orderPaymentStatus, r.orderFulfillmentStatus, r.payoutStatus),
                payoutStatus: r.payoutStatus,
                payoutReference: r.payoutReference || '',
                paidAt: r.paidAt || ''
              }));
              return send(json(200, {
                defaultMarginPercent,
                creator: safeCreator,
                stats: summarizeCommissionsDev(rows),
                orders
              }));
            }

            if (method === 'POST') {
              const input = parseJsonBody(bodyText);
              if (input.action === 'logout') {
                return send(json(200, { success: true }, { 'Set-Cookie': 'satva_creator_session=; Path=/; Max-Age=0' }));
              }
              if (input.action === 'login') {
                const code = String(input.code || input.couponCode || '').toUpperCase().trim();
                const pin = String(input.pin || '').trim();
                const creator = db.creators.find((c) => String(c.couponCode).toUpperCase() === code);
                if (!creator) return send(json(401, { error: 'Invalid creator coupon code or PIN.' }));
                if (!creator.isActive) return send(json(403, { error: 'This creator code is currently paused.' }));
                if (hashPinDev(pin, creator.accessPinSalt) !== creator.accessPinHash) {
                  return send(json(401, { error: 'Invalid creator coupon code or PIN.' }));
                }
                const token = signCreatorTokenDev(creator);
                const { accessPinHash, accessPinSalt, ...safeCreator } = creator;
                return send(json(200, { success: true, token, creator: safeCreator }, {
                  'Set-Cookie': `satva_creator_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 86400}`
                }));
              }

              if (!isAuthed(req)) return send(json(401, { error: 'Unauthorized' }));
              const name = String(input.name || '').trim();
              const normalizedCode = String(input.couponCode || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').trim();
              if (!name || normalizedCode.length < 3 || normalizedCode.length > 24) {
                return send(json(400, { error: 'Creator name and valid 3-24 char coupon code required.' }));
              }
              const creatorId = input.id ? String(input.id).trim() : `creator-${Date.now()}`;
              const existing = db.creators.find((c) => c.id === creatorId);
              const pinInput = String(input.pin || '').trim();
              if (!existing && pinInput.length < 4) {
                return send(json(400, { error: 'Access PIN (4+ chars) required for new creator.' }));
              }
              if (db.creators.some((c) => String(c.couponCode).toUpperCase() === normalizedCode && c.id !== creatorId)) {
                return send(json(409, { error: `Coupon code ${normalizedCode} already belongs to another creator.` }));
              }
              let accessPinSalt = existing?.accessPinSalt || crypto.randomBytes(16).toString('hex');
              let accessPinHash = existing?.accessPinHash || '';
              if (pinInput.length >= 4) {
                accessPinSalt = crypto.randomBytes(16).toString('hex');
                accessPinHash = hashPinDev(pinInput, accessPinSalt);
              }
              const nextCreator = {
                id: creatorId,
                name,
                handle: String(input.handle || '').trim(),
                phone: String(input.phone || '').trim(),
                email: String(input.email || '').trim(),
                upiId: String(input.upiId || '').trim(),
                couponCode: normalizedCode,
                commissionPercent: Math.max(1, Math.min(80, Number(input.commissionPercent ?? 20))),
                discountPercent: Math.max(1, Math.min(80, Math.round(Number(input.discountPercent ?? 10)))),
                minPieces: Math.max(1, Math.round(Number(input.minPieces ?? 2))),
                isActive: input.isActive === undefined ? true : Boolean(input.isActive),
                notes: String(input.notes || '').trim(),
                accessPinHash,
                accessPinSalt,
                createdAt: existing?.createdAt || new Date().toISOString(),
                updatedAt: new Date().toISOString()
              };
              if (existing) {
                const idx = db.creators.findIndex((c) => c.id === creatorId);
                db.creators[idx] = nextCreator;
              } else {
                db.creators.unshift(nextCreator);
              }
              // Sync linked coupon
              const linkedCouponId = `coup-creator-${creatorId}`;
              db.coupons = db.coupons.filter((c) => c.id !== linkedCouponId && c.creatorId !== creatorId);
              db.coupons.unshift({
                id: linkedCouponId,
                code: normalizedCode,
                discountPercent: nextCreator.discountPercent,
                minOrderPaise: 0,
                minPieces: nextCreator.minPieces,
                isCreatorCoupon: true,
                creatorId,
                overrideStackDiscount: true,
                isActive: nextCreator.isActive,
                description: `${nextCreator.discountPercent}% OFF on min ${nextCreator.minPieces} pieces (Creator: ${name})`
              });
              await persist();
              const { accessPinHash: _h, accessPinSalt: _s, ...safe } = nextCreator;
              return send(json(200, { success: true, creator: safe }));
            }

            if (method === 'PUT') {
              if (!isAuthed(req)) return send(json(401, { error: 'Unauthorized' }));
              const input = parseJsonBody(bodyText);
              if (input.action === 'update_settings') {
                const margin = Math.max(5, Math.min(95, Number(input.defaultMarginPercent ?? 50)));
                db.settings = { ...(db.settings || {}), creatorDefaultMarginPercent: margin };
                await persist();
                return send(json(200, { success: true, defaultMarginPercent: margin }));
              }
              if (input.action === 'mark_creator_paid') {
                const ref = String(input.payoutReference || '').trim();
                let updatedCount = 0;
                for (const r of db.creatorCommissions) {
                  const st = classifyCreatorEarningDev(r.orderPaymentStatus, r.orderFulfillmentStatus, r.payoutStatus);
                  if (r.creatorId === input.creatorId && st === 'CONFIRMED' && String(r.payoutStatus).toUpperCase() !== 'PAID') {
                    r.payoutStatus = 'PAID';
                    r.payoutReference = ref;
                    r.paidAt = new Date().toISOString();
                    updatedCount += 1;
                  }
                }
                await persist();
                return send(json(200, { success: true, updatedCount }));
              }
              const row = db.creatorCommissions.find((r) => r.id === (input.id || input.commissionId));
              if (!row) return send(json(404, { error: 'Commission row not found' }));
              row.payoutStatus = String(input.payoutStatus || 'PAID').toUpperCase();
              if (input.payoutReference) row.payoutReference = String(input.payoutReference).trim();
              if (row.payoutStatus === 'PAID') row.paidAt = row.paidAt || new Date().toISOString();
              await persist();
              return send(json(200, { success: true }));
            }

            if (method === 'DELETE') {
              if (!isAuthed(req)) return send(json(401, { error: 'Unauthorized' }));
              const id = url.searchParams.get('id');
              const creator = db.creators.find((c) => c.id === id);
              db.creators = db.creators.filter((c) => c.id !== id);
              if (creator) {
                db.coupons = db.coupons.filter((c) => c.creatorId !== id && String(c.code).toUpperCase() !== String(creator.couponCode).toUpperCase());
              }
              await persist();
              return send(json(200, { success: true }));
            }
          }

          // ---- Settings ----------------------------------------------------
          if (route === '/api/settings') {
            if (method === 'GET') {
              const settings = { ...(db.settings || {}) };
              if (!isAuthed(req) && settings.razorpayKeySecret) settings.razorpayKeySecret = '••••••••••••••••';
              return send(json(200, { success: true, settings }));
            }
            if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
            if (method === 'POST') {
              const input = parseJsonBody(bodyText);
              if (input.razorpayKeySecret && /^[•*]+$/.test(String(input.razorpayKeySecret))) {
                input.razorpayKeySecret = db.settings?.razorpayKeySecret || '';
              }
              db.settings = { ...(db.settings || {}), ...input };
              await persist();
              return send(json(200, { success: true, settings: db.settings }));
            }
          }

          // ---- Orders ------------------------------------------------------
          if (route === '/api/orders') {
            if (method === 'GET') {
              const ref = url.searchParams.get('ref');
              const contact = (url.searchParams.get('contact') || '').trim();
              if (ref) {
                const q = ref.trim().toUpperCase();
                const order = db.orders.find(
                  (o) =>
                    String(o.orderNumber).toUpperCase() === q ||
                    String(o.trackingNumber || '').toUpperCase() === q
                );
                if (!order) return send(json(404, { success: false, message: 'No order found.' }));
                const digits = (value) => String(value || '').replace(/\D/g, '');
                const contactMatches =
                  Boolean(contact) &&
                  (String(order.email || '').toLowerCase() === contact.toLowerCase() ||
                    (digits(contact).length >= 10 && digits(order.phone).length >= 10 && digits(order.phone).endsWith(digits(contact).slice(-10))));
                if (!contactMatches) {
                  return send(
                    json(200, {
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
                        items: []
                      },
                      message: 'Add the email or phone used at checkout to see full order details.'
                    })
                  );
                }
                return send(json(200, { success: true, redacted: false, order }));
              }
              if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
              return send(json(200, { success: true, orders: db.orders, count: db.orders.length }));
            }
            if (method === 'POST') {
              const input = parseJsonBody(bodyText);
              const settings = db.settings || {};
              const stackDiscount = Math.min(
                50,
                Math.max(0, Number(settings.stackDiscountPercent ?? 15) || 15)
              );
              const rawItems = Array.isArray(input.items) ? input.items.slice(0, 50) : [];
              const totalQuantity = rawItems.reduce(
                (sum, it) => sum + Math.max(1, Math.min(99, Math.floor(Number(it?.quantity) || 1))),
                0
              );
              const eligibleForStack = totalQuantity >= 2;
              let subtotalPaise = 0;
              let rawBaseSubtotalPaise = 0;
              let autoStackDiscountPaise = 0;
              const rawUnitPrices = [];
              const costMap = new Map();

              const items = rawItems.map((item) => {
                const quantity = Math.max(1, Math.min(99, Math.floor(Number(item?.quantity) || 1)));
                const productId = String(item?.productId || item?.id || '');
                const product = db.products.find((p) => p.id === productId);
                if (product?.costPaise && Number(product.costPaise) > 0) {
                  costMap.set(productId, Number(product.costPaise));
                }
                const basePricePaise = product?.pricePaise
                  ? Number(product.pricePaise)
                  : Math.max(0, Math.round(Number(item?.basePricePaise || item?.pricePaise) || 0));
                let pricePaise = basePricePaise;
                const variantId = String(item?.variantId || '');
                const isPreBundled = /^(stack|bundle)-\d+off$/.test(variantId);
                if (eligibleForStack && isPreBundled) {
                  pricePaise = Math.round(pricePaise * (1 - stackDiscount / 100));
                } else if (eligibleForStack && stackDiscount > 0) {
                  autoStackDiscountPaise += Math.round(pricePaise * (stackDiscount / 100)) * quantity;
                }
                subtotalPaise += pricePaise * quantity;
                rawBaseSubtotalPaise += basePricePaise * quantity;
                rawUnitPrices.push(basePricePaise);
                return {
                  productId,
                  name: String(item?.name || ''),
                  slug: String(item?.slug || ''),
                  image: String(item?.image || ''),
                  pricePaise,
                  quantity,
                  variantId: variantId || undefined
                };
              });

              const freeShippingThreshold = Number(settings.freeShippingThresholdPaise ?? 49900) || 49900;
              const shippingCharge = Number(settings.shippingChargePaise ?? 4900) || 4900;
              const postStackSubtotalPaise = Math.max(0, subtotalPaise - autoStackDiscountPaise);
              let shippingPaise = postStackSubtotalPaise >= freeShippingThreshold ? 0 : shippingCharge;

              const couponCode = String(input.couponCode || '').trim().toUpperCase();
              let appliedCouponCode = '';
              let couponDiscountPaise = 0;
              let matchedCreator = null;
              if (couponCode) {
                const coupon = db.coupons.find(
                  (c) => String(c.code).toUpperCase() === couponCode && c.isActive
                );
                const minPieces = Math.max(1, Number(coupon?.minPieces || 1));
                const checkSubtotal = coupon?.overrideStackDiscount ? rawBaseSubtotalPaise : subtotalPaise;
                if (coupon && totalQuantity >= minPieces && checkSubtotal >= Number(coupon.minOrderPaise || 0)) {
                  if (coupon.overrideStackDiscount) {
                    items.forEach((it, idx) => {
                      it.pricePaise = rawUnitPrices[idx];
                    });
                    subtotalPaise = rawBaseSubtotalPaise;
                    autoStackDiscountPaise = 0;
                  }
                  couponDiscountPaise = coupon.discountPercent
                    ? Math.round((subtotalPaise * Math.min(100, Math.max(0, Number(coupon.discountPercent)))) / 100)
                    : Math.min(subtotalPaise, Math.max(0, Number(coupon.flatDiscountPaise) || 0));
                  if (coupon.overrideStackDiscount || couponDiscountPaise >= autoStackDiscountPaise || coupon.freeShipping) {
                    appliedCouponCode = couponCode;
                  }
                  if (coupon.freeShipping) shippingPaise = 0;
                  else if (coupon.overrideStackDiscount) {
                    shippingPaise = Math.max(0, subtotalPaise - couponDiscountPaise) >= freeShippingThreshold ? 0 : shippingCharge;
                  }
                }
              }

              const discountPaise = Math.max(autoStackDiscountPaise, couponDiscountPaise);
              const paymentMethod = input.paymentMethod || 'RAZORPAY';
              const isCod = /cod|cash on delivery/i.test(paymentMethod);
              const netOrderPaise = Math.max(0, subtotalPaise - discountPaise);
              if (isCod && netOrderPaise < 34900) {
                return send(json(400, { success: false, error: 'Cash on Delivery is available on orders of ₹349 or more. Please choose UPI or online payment.' }));
              }
              const giftPackagingFeePaise = input.giftPackaging ? 2500 : 0;
              const order = {
                ...input,
                id: input.id || `ord-${Date.now()}`,
                orderNumber: input.orderNumber || `SAT-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`,
                createdAt: input.createdAt || new Date().toISOString(),
                items,
                subtotalPaise,
                shippingPaise,
                discountPaise,
                giftPackaging: Boolean(input.giftPackaging),
                giftPackagingPaise: giftPackagingFeePaise,
                giftNote: String(input.giftNote || '').trim().slice(0, 240) || undefined,
                couponCode: appliedCouponCode || undefined,
                totalPaise: Math.max(0, netOrderPaise + shippingPaise + giftPackagingFeePaise)
              };
              const index = db.orders.findIndex((o) => o.id === order.id || o.orderNumber === order.orderNumber);
              if (index >= 0) db.orders[index] = order;
              else db.orders.unshift(order);

              if (appliedCouponCode) {
                matchedCreator = db.creators.find(
                  (c) => String(c.couponCode).toUpperCase() === appliedCouponCode && c.isActive
                );
                if (matchedCreator) {
                  const fallbackMargin = Math.max(5, Math.min(95, Number(settings.creatorDefaultMarginPercent ?? 50)));
                  let estCost = 0;
                  let estProfit = 0;
                  let anyEst = false;
                  let distDisc = 0;
                  items.forEach((it, idx) => {
                    const lineGross = it.pricePaise * it.quantity;
                    const lineDisc = idx === items.length - 1
                      ? Math.max(0, discountPaise - distDisc)
                      : subtotalPaise > 0
                        ? Math.round((discountPaise * lineGross) / subtotalPaise)
                        : 0;
                    distDisc += lineDisc;
                    const lineNet = Math.max(0, lineGross - lineDisc);
                    const unitCost = Number(costMap.get(it.productId) || 0);
                    if (unitCost > 0) {
                      const lc = unitCost * it.quantity;
                      estCost += lc;
                      estProfit += Math.max(0, lineNet - lc);
                    } else {
                      anyEst = true;
                      const lp = Math.round((lineNet * fallbackMargin) / 100);
                      estProfit += lp;
                      estCost += Math.max(0, lineNet - lp);
                    }
                  });
                  const commPct = Number(matchedCreator.commissionPercent ?? 20);
                  db.creatorCommissions.unshift({
                    id: `ccom-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    creatorId: matchedCreator.id,
                    creatorCode: matchedCreator.couponCode,
                    orderId: order.id,
                    orderNumber: order.orderNumber,
                    orderCreatedAt: order.createdAt,
                    customerCity: order.city || 'India',
                    itemCount: totalQuantity,
                    grossSubtotalPaise: subtotalPaise,
                    discountPaise,
                    netOrderPaise,
                    estimatedCostPaise: estCost,
                    estimatedProfitPaise: estProfit,
                    commissionPercent: commPct,
                    commissionPaise: Math.round((estProfit * commPct) / 100),
                    isEstimated: anyEst,
                    marginPercentUsed: fallbackMargin,
                    orderPaymentStatus: order.paymentStatus || (isCod ? 'PENDING_ON_DELIVERY' : 'PAID'),
                    orderFulfillmentStatus: order.fulfillmentStatus || 'VERIFIED',
                    payoutStatus: 'PENDING',
                    payoutReference: '',
                    paidAt: ''
                  });
                }
              }

              await persist();
              return send(json(200, { success: true, order }));
            }
            if (method === 'PUT') {
              if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
              const input = parseJsonBody(bodyText);
              const { orderNumber, fulfillmentStatus, courierPartner, trackingNumber } = input;
              if (!orderNumber || !fulfillmentStatus) {
                return send(json(400, { success: false, error: 'Missing orderNumber or fulfillmentStatus' }));
              }
              const target = db.orders.find((o) => o.orderNumber === orderNumber);
              if (!target) {
                return send(json(404, { success: false, error: `Order ${orderNumber} not found.` }));
              }
              target.fulfillmentStatus = fulfillmentStatus;
              if (courierPartner) target.courierPartner = courierPartner;
              if (trackingNumber) target.trackingNumber = trackingNumber;
              for (const comm of db.creatorCommissions) {
                if (comm.orderNumber === orderNumber) {
                  comm.orderFulfillmentStatus = fulfillmentStatus;
                  if (['CANCELLED', 'REFUNDED', 'RETURNED', 'FAILED'].includes(String(fulfillmentStatus).toUpperCase()) && comm.payoutStatus !== 'PAID') {
                    comm.payoutStatus = 'CANCELLED';
                  }
                }
              }
              await persist();
              return send(json(200, { success: true, order: target }));
            }
            if (method === 'DELETE') {
              const ref = url.searchParams.get('orderNumber') || url.searchParams.get('id');
              db.orders = db.orders.filter((o) => o.orderNumber !== ref && o.id !== ref);
              db.creatorCommissions = db.creatorCommissions.filter((c) => c.orderNumber !== ref && c.orderId !== ref);
              await persist();
              return send(json(200, { success: true }));
            }
          }

          // ---- Blogs / Journal --------------------------------------------
          if (route === '/api/blogs') {
            if (method === 'GET') {
              const slug = url.searchParams.get('slug');
              const id = url.searchParams.get('id');
              const includeAll = url.searchParams.get('all') === '1' || url.searchParams.get('all') === 'true';
              const isAdmin = includeAll && isAuthed(req);
              let rows = isAdmin ? db.blogs : db.blogs.filter((b) => b.status !== 'draft');
              if (slug || id) {
                const found = rows.find((b) => (slug ? b.slug === slug : b.id === id));
                if (!found) return send(json(404, { success: false, error: 'Article not found.' }));
                return send(json(200, { success: true, blog: found }));
              }
              return send(json(200, { success: true, blogs: rows, source: 'dev' }));
            }
            if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
            if (method === 'POST' || method === 'PUT') {
              const payload = parseJsonBody(bodyText);
              const b = payload.blog || payload;
              const title = String(b?.title || '').trim();
              const content = String(b?.content || '').trim();
              if (!title || title.length < 3) return send(json(400, { success: false, error: 'Article title is required.' }));
              if (!content || content.length < 20) return send(json(400, { success: false, error: 'Article content is required.' }));
              const id = String(b.id || `blog-${Date.now()}`).trim();
              const slug = slugify(b.slug || title) || `article-${Date.now()}`;
              const clash = db.blogs.find((item) => item.slug === slug && item.id !== id);
              if (clash) return send(json(409, { success: false, error: `Slug "${slug}" already belongs to "${clash.title}".` }));
              const nowIso = new Date().toISOString();
              const words = content.split(/\s+/).filter(Boolean).length;
              const blog = {
                id,
                title,
                slug,
                excerpt: String(b.excerpt || '').trim() || content.replace(/[#*_`>\-\[\]()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180),
                content,
                coverImage: String(b.coverImage || '').trim(),
                category: String(b.category || 'Styling Guide').trim() || 'Styling Guide',
                tags: Array.isArray(b.tags)
                  ? b.tags.map((t) => String(t).trim()).filter(Boolean)
                  : String(b.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
                author: String(b.author || 'Satvastones Editorial').trim() || 'Satvastones Editorial',
                status: b.status === 'draft' ? 'draft' : 'published',
                isFeatured: Boolean(b.isFeatured),
                seoTitle: String(b.seoTitle || '').trim(),
                seoDescription: String(b.seoDescription || '').trim(),
                readTimeMinutes: Math.max(1, Math.ceil(words / 200)),
                publishedAt: b.publishedAt || nowIso,
                createdAt: b.createdAt || nowIso,
                updatedAt: nowIso
              };
              const idx = db.blogs.findIndex((item) => item.id === id);
              if (idx >= 0) db.blogs[idx] = { ...db.blogs[idx], ...blog };
              else db.blogs.unshift(blog);
              await persist();
              return send(json(200, { success: true, blog, message: 'Article saved.' }));
            }
            if (method === 'DELETE') {
              const id = url.searchParams.get('id');
              const slug = url.searchParams.get('slug');
              db.blogs = db.blogs.filter((b) => b.id !== id && b.slug !== slug);
              await persist();
              return send(json(200, { success: true, message: 'Article deleted.' }));
            }
          }

          // ---- Reviews -----------------------------------------------------
          if (route === '/api/reviews') {
            if (method === 'GET') {
              const productId = url.searchParams.get('productId');
              const rows = productId ? db.reviews.filter((r) => r.productId === productId) : db.reviews;
              return send(json(200, { success: true, reviews: rows }));
            }
            if (method === 'POST') {
              const input = parseJsonBody(bodyText);
              const review = {
                ...input,
                id: input.id || `rev-${Date.now()}`,
                createdAt: input.createdAt || new Date().toISOString()
              };
              db.reviews.unshift(review);
              await persist();
              return send(json(201, { success: true, review }));
            }
            if (method === 'DELETE') {
              if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
              const id = url.searchParams.get('id');
              db.reviews = db.reviews.filter((r) => r.id !== id);
              await persist();
              return send(json(200, { success: true }));
            }
          }

          // ---- Damage claims ----------------------------------------------
          if (route === '/api/claims') {
            if (method === 'GET') {
              if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
              return send(json(200, { success: true, claims: db.claims }));
            }
            if (method === 'POST') {
              const input = parseJsonBody(bodyText);
              const claim = { ...input, id: input.id || `claim-${Date.now()}` };
              db.claims.unshift(claim);
              await persist();
              return send(json(201, { success: true, claim }));
            }
          }

          // ---- Consent & privacy requests ----------------------------------
          if (route === '/api/consent' && method === 'POST') {
            db.consent.unshift({ ...parseJsonBody(bodyText), id: `consent-${Date.now()}`, createdAt: new Date().toISOString() });
            await persist();
            return send(json(201, { success: true }));
          }

          if (route === '/api/privacy-requests') {
            if (method === 'GET') {
              if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
              return send(json(200, { success: true, requests: db.privacyRequests }));
            }
            if (method === 'POST') {
              const input = parseJsonBody(bodyText);
              const ticket = `DPDP-${Date.now().toString().slice(-6)}`;
              db.privacyRequests.unshift({ ...input, ticket_number: ticket, status: 'RECEIVED', created_at: new Date().toISOString() });
              await persist();
              return send(json(201, { success: true, ticket_number: ticket }));
            }
          }

          // ---- Media upload (dev) ------------------------------------------
          if (route === '/api/upload') {
            if (method === 'GET') {
              const key = url.searchParams.get('key');
              const file = path.join(root, 'public', 'uploads', path.basename(key || ''));
              try {
                const data = await fs.readFile(file);
                res.statusCode = 200;
                res.setHeader('Content-Type', 'application/octet-stream');
                res.end(data);
                return;
              } catch {
                return send(json(404, { success: false, error: 'Not found' }));
              }
            }
            if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
            if (method === 'POST') {
              const contentType = req.headers['content-type'] || '';
              let key = `asset-${Date.now()}.bin`;
              let payload = rawBody;
              if (contentType.includes('multipart/form-data')) {
                const boundary = '--' + contentType.split('boundary=')[1];
                const text = raw.toString('latin1');
                const parts = text.split(boundary).filter((p) => p.includes('filename='));
                if (!parts.length) return send(json(400, { success: false, error: 'No file in form data' }));
                const part = parts[0];
                const nameMatch = part.match(/filename="([^"]+)"/);
                const headerEnd = part.indexOf('\r\n\r\n');
                const body = part.slice(headerEnd + 4, part.lastIndexOf('\r\n'));
                key = `${Date.now()}-${path.basename(nameMatch?.[1] || 'upload.bin').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
                payload = Buffer.from(body, 'latin1');
              }
              const dir = path.join(root, 'public', 'uploads');
              await fs.mkdir(dir, { recursive: true });
              await fs.writeFile(path.join(dir, key), payload);
              return send(json(201, { success: true, key, url: `/uploads/${key}` }));
            }
          }

          // ---- Funnel events (dev) -----------------------------------------
          if (route === '/api/funnel-events' && method === 'POST') {
            const ev = parseJsonBody(bodyText);
            db.funnelEvents.unshift({
              id: `ev-${Date.now()}`,
              sessionId: String(ev.sessionId || 'dev-session').slice(0, 10),
              contact: ev.email || ev.whatsappNumber || 'Guest visitor',
              eventType: String(ev.eventType || 'page_view'),
              pagePath: String(ev.pagePath || '/'),
              productName: String(ev.productName || ''),
              valuePaise: Number(ev.valuePaise) || 0,
              createdAt: new Date().toISOString()
            });
            db.funnelEvents = db.funnelEvents.slice(0, 200);
            await persist();
            return send(json(200, { success: true }));
          }

          // ---- WhatsApp leads (dev) ----------------------------------------
          if (route === '/api/whatsapp-leads') {
            if (method === 'GET') {
              if (url.searchParams.get('me') === '1') {
                return send(json(200, { success: true, authenticated: false, lead: null }));
              }
              if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
              const leads = db.whatsappLeads || [];
              return send(json(200, {
                success: true,
                leads,
                stats: {
                  total: leads.length,
                  consented: leads.filter((l) => l.promoConsent).length,
                  declined: leads.filter((l) => !l.promoConsent).length,
                  redeemed: leads.filter((l) => l.firstOrderUsed).length
                }
              }));
            }
            if (method === 'PUT') {
              if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
              const body = parseJsonBody(bodyText);
              const lead = (db.whatsappLeads || []).find((l) => l.id === body.id);
              if (lead) {
                lead.promoConsent = Boolean(body.promoConsent);
                lead.consentTimestampUtc = new Date().toISOString();
                await persist();
              }
              return send(json(200, { success: true }));
            }
            if (method === 'DELETE') {
              if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
              const id = url.searchParams.get('id');
              db.whatsappLeads = (db.whatsappLeads || []).filter((l) => l.id !== id);
              await persist();
              return send(json(200, { success: true }));
            }
          }

          // ---- Growth Agent & AiSensy config/test (dev) --------------------
          if (route === '/api/growth-agent') {
            if (!isAuthed(req)) return send(json(401, { success: false, error: 'Unauthorized' }));
            const maskConfig = (cfg) => ({
              ...cfg,
              aisensyApiKeySet: Boolean(cfg.aisensyApiKey),
              metaAccessTokenSet: Boolean(cfg.metaAccessToken),
              wahaApiKeySet: Boolean(cfg.wahaApiKey),
              webhookSecretSet: Boolean(cfg.webhookSecret),
              emailApiKeySet: Boolean(cfg.emailApiKey),
              aisensyApiKey: cfg.aisensyApiKey ? '••••••••' : '',
              metaAccessToken: cfg.metaAccessToken ? '••••••••' : '',
              wahaApiKey: cfg.wahaApiKey ? '••••••••' : '',
              webhookSecret: cfg.webhookSecret ? '••••••••' : '',
              emailApiKey: cfg.emailApiKey ? '••••••••' : ''
            });
            if (method === 'GET') {
              const events = db.funnelEvents || [];
              const logs = db.outreachLogs || [];
              const stats = logs.reduce((acc, o) => {
                acc[o.status] = (acc[o.status] || 0) + 1;
                return acc;
              }, {});
              return send(json(200, {
                success: true,
                config: maskConfig(db.growthConfig),
                analytics: {
                  days: Number(url.searchParams.get('days')) || 7,
                  funnel: {
                    pageViews: events.filter((e) => e.eventType === 'page_view').length,
                    productViews: events.filter((e) => e.eventType === 'product_view').length,
                    addToCarts: events.filter((e) => e.eventType === 'add_to_cart').length,
                    checkoutStarts: events.filter((e) => e.eventType === 'checkout_started').length,
                    exitOffersShown: events.filter((e) => e.eventType === 'exit_offer_shown').length,
                    exitOffersAccepted: events.filter((e) => e.eventType === 'exit_offer_accepted').length,
                    ordersCompleted: (db.orders || []).length,
                    revenuePaise: (db.orders || []).reduce((s, o) => s + (Number(o.totalPaise) || 0), 0),
                    recoveredCount: 0,
                    recoveredValuePaise: 0
                  },
                  productIntent: [],
                  abandonedCarts: db.abandonedCarts || [],
                  recentEvents: events.slice(0, 35),
                  outreachLogs: logs.slice(0, 50),
                  outreachStats: stats,
                  managerInsights: ['Local dev mode active — AiSensy configuration & live test pings work end-to-end.']
                }
              }));
            }
            if (method === 'PUT') {
              const body = parseJsonBody(bodyText);
              const keep = (val, prev) => {
                const s = String(val ?? '').trim();
                return !s || s === '••••••••' ? prev : s;
              };
              const prev = db.growthConfig;
              db.growthConfig = {
                ...prev,
                ...body,
                aisensyApiKey: body.clearAisensyApiKey ? '' : keep(body.aisensyApiKey, prev.aisensyApiKey),
                metaAccessToken: keep(body.metaAccessToken, prev.metaAccessToken),
                wahaApiKey: keep(body.wahaApiKey, prev.wahaApiKey),
                webhookSecret: keep(body.webhookSecret, prev.webhookSecret),
                emailApiKey: keep(body.emailApiKey, prev.emailApiKey),
                aisensyCampaigns: body.aisensyCampaigns
                  ? { ...prev.aisensyCampaigns, ...body.aisensyCampaigns }
                  : prev.aisensyCampaigns
              };
              if (db.growthConfig.aisensyCampaigns?.cartRecovery?.campaignName) {
                db.growthConfig.aisensyCampaignName = db.growthConfig.aisensyCampaigns.cartRecovery.campaignName;
              }
              await persist();
              return send(json(200, {
                success: true,
                message: 'Growth Manager & AiSensy configuration saved (local dev store).',
                config: maskConfig(db.growthConfig)
              }));
            }
            if (method === 'POST') {
              const body = parseJsonBody(bodyText);
              const cfg = db.growthConfig;
              if (body.action === 'test_whatsapp') {
                const digits = String(body.phone || '').replace(/[^0-9]/g, '').slice(-10);
                if (!/^[6-9]\d{9}$/.test(digits)) {
                  return send(json(400, { success: false, result: { ok: false, status: 'FAILED', error: 'Invalid 10-digit Indian mobile number.' } }));
                }
                const autoKey = body.automationKey || 'cartRecovery';
                const rule = cfg.aisensyCampaigns?.[autoKey] || {};
                const apiKey = body.apiKey && body.apiKey !== '••••••••' ? String(body.apiKey).trim() : cfg.aisensyApiKey;
                const campaignName = String(body.campaignName ?? rule.campaignName ?? cfg.aisensyCampaignName ?? '').trim();
                const mapping = String(body.paramMapping ?? rule.paramMapping ?? '').trim();
                const activeProvider = body.whatsappProvider || cfg.whatsappProvider;
                if (activeProvider === 'aisensy') {
                  if (!apiKey) {
                    return send(json(502, { success: false, result: { ok: false, status: 'FAILED', error: 'AiSensy API Key is empty.' } }));
                  }
                  if (!campaignName) {
                    return send(json(502, { success: false, result: { ok: false, status: 'FAILED', error: `Campaign Name is empty for ${autoKey}.` } }));
                  }
                  const ctx = {
                    name: 'Anirudh',
                    item: 'Elysian Croissant Ring',
                    total: '₹899',
                    coupon: autoKey === 'welcomeOffer' ? 'WELCOME15FREE' : cfg.exitOfferCouponCode || 'STAY10',
                    ordernumber: 'SAT-2026-1042',
                    trackingnumber: 'BD78451290IN',
                    courier: 'BlueDart Air Express',
                    link: 'https://www.satvastones.in/checkout'
                  };
                  const templateParams = mapping
                    ? mapping.split(',').map((s) => s.trim()).filter(Boolean).map((tok) => {
                        const k = tok.replace(/^\{\{|\}\}$/g, '').replace(/^\$/, '').trim().toLowerCase();
                        return ctx[k] || tok;
                      })
                    : [];
                  const mediaUrl = String(body.mediaUrl ?? rule.mediaUrl ?? '').trim();
                  const media = mediaUrl && /^https?:\/\//i.test(mediaUrl)
                    ? { url: mediaUrl, filename: mediaUrl.split('?')[0].split('/').filter(Boolean).pop() || 'satvastones.jpg' }
                    : {};
                  const r = await fetch('https://backend.aisensy.com/campaign/t1/api/v2', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      apiKey,
                      campaignName,
                      destination: `+91${digits}`,
                      userName: 'Anirudh',
                      source: cfg.aisensySource || 'satvastones-store',
                      media,
                      templateParams,
                      tags: ['satvastones', autoKey, 'admin_test'],
                      paramsFallbackValue: { FirstName: 'Anirudh' }
                    })
                  });
                  const rawText = await r.text().catch(() => '');
                  let parsed = null;
                  try { parsed = rawText ? JSON.parse(rawText) : null; } catch {}
                  const ok = r.ok && parsed?.success !== false;
                  const errMsg = ok ? null : `AiSensy HTTP ${r.status}: ${String(parsed?.message || rawText).slice(0, 240)}`;
                  db.outreachLogs.unshift({
                    id: `out-${Date.now()}`,
                    channel: 'whatsapp',
                    provider: 'aisensy',
                    triggerType: `admin_test_${autoKey}`,
                    recipientName: 'Anirudh',
                    recipientContact: digits,
                    messageBody: `[AiSensy: ${campaignName} | Params: ${templateParams.length ? templateParams.join(' · ') : 'none'}] Admin test ping`,
                    status: ok ? 'SENT' : 'FAILED',
                    errorMessage: errMsg,
                    createdAt: new Date().toISOString()
                  });
                  await persist();
                  return send(json(ok ? 200 : 502, {
                    success: ok,
                    result: { ok, status: ok ? 'SENT' : 'FAILED', error: errMsg || undefined, campaignName, templateParams }
                  }));
                }
                return send(json(200, { success: true, result: { ok: true, status: 'COPILOT_DRAFT' } }));
              }
              return send(json(200, { success: true, summary: { cartsChecked: 0, whatsappSentOrDrafted: 0, emailsSentOrDrafted: 0, urgentOwnerAlerts: 0 }, report: { status: 'DEV_OK', subject: 'Local Dev Preview' } }));
            }
          }

          return send(json(404, { success: false, error: `No dev handler for ${method} ${route}` }));
        } catch (err) {
          return send(json(500, { success: false, error: err?.message || 'Dev API error' }));
        }
      }

      server.middlewares.use(handle);
      server.config.logger.info('[dev-api] /api/* is served locally from .data/dev-store.json');
    }
  };
  return plugin;
}

export default devApi;
