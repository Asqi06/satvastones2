// Cloudflare Worker entrypoint with Static Assets & D1 Database API routing
import * as ordersHandler from '../functions/api/orders';
import * as claimsHandler from '../functions/api/claims';
import * as consentHandler from '../functions/api/consent';
import * as privacyHandler from '../functions/api/privacy-requests';
import * as settingsHandler from '../functions/api/settings';
import * as adminAuthHandler from '../functions/api/admin-auth';
import * as customerHandler from '../functions/api/customer';
import * as adminCustomersHandler from '../functions/api/admin-customers';
import * as productsHandler from '../functions/api/products';
import * as couponsHandler from '../functions/api/coupons';
import * as creatorsHandler from '../functions/api/creators';
import * as reviewsHandler from '../functions/api/reviews';
import * as uploadHandler from '../functions/api/upload';
import * as blogsHandler from '../functions/api/blogs';
import * as whatsappLeadsHandler from '../functions/api/whatsapp-leads';
import * as funnelEventsHandler from '../functions/api/funnel-events';
import * as growthAgentHandler from '../functions/api/growth-agent';
import * as whatsappWebhookHandler from '../functions/api/whatsapp-webhook';
import * as razorpayWebhookHandler from '../functions/api/razorpay-webhook';
import * as trackingHandler from '../functions/api/tracking';
import { resolvePricingConfig, calculateSingleProductShippingPaise } from './lib/pricing';
import * as contactHandler from '../functions/api/contact';
import * as newsletterHandler from '../functions/api/newsletter';
import * as grievancesHandler from '../functions/api/grievances';
import * as instagramReelsHandler from '../functions/api/instagram-reels';
import { getLowest30DayPriceForProduct, resolveCompliantPricing } from './lib/price-history';
import { runAutonomousGrowthCycle } from './lib/growth-agent';
import { applyCorsPolicy, escapeHtml, isAllowedOrigin, safeHttpUrl } from './lib/http';
import { MYSTERY_JAR_SOCIAL_VIDEO, renderMysteryJarVideoHtml } from './data/socialVideo';
import {
  computeLatestContentDate,
  filterCollectionProducts,
  generateGoogleMerchantFeedXml,
  generateLlmsFullTxt,
  generateLlmsTxt,
  generateSitemapXml,
  inferProductColor,
  type FeedBlog,
  type FeedProduct
} from './lib/feeds';
import {
  inferGmcProductType,
  normalizeGmcAgeGroup,
  normalizeGmcCondition,
  normalizeGmcGender
} from './lib/merchant';
import { notifyIndexNow } from './lib/indexnow';
import { estimateReadTimeMinutes, renderEditorialMarkdown } from './lib/markdown';
import { buildProductSeoMeta, resolveProductMaterialSpec } from './lib/seo-meta';
import { STATIC_JOURNAL_GUIDES, getJournalGuideFaqs } from './data/journalGuides';

export interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  DB: any;
  R2_BUCKET?: any;
  CF_VERSION_METADATA?: { id?: string; tag?: string };
  ENVIRONMENT?: string;
  INDEXNOW_KEY?: string;
  BRAND_NAME?: string;
  PROPRIETOR_NAME?: string;
  GSTIN?: string;
  STORE_LOCATION?: string;
  FREE_SHIPPING_THRESHOLD_PAISE?: string;
  SUPPORT_EMAIL?: string;
  [key: string]: any;
}

const SITE_URL = 'https://www.satvastones.in';
const ALLOWED_CATEGORIES = new Set([
  'rings',
  'necklaces',
  'bracelets',
  'earrings',
  'bangles',
  'gift-sets',
  'jewellery-set',
  'mystery-jewellery-jar'
]);
const FALLBACK_IMAGE = `${SITE_URL}/satvastones-logo.png`;

function getHonestProductDescription(name: string, headline: string, description: string): string {
  const unsafeClaim = /\b(?:waterproof|water[\s-]?(?:resistant|safe)|sweatproof|sweat[\s-]?(?:proof|safe)|shower[\s-]?safe|anti[\s-]?tarnish|tarnish[\s-]?(?:proof|resistant)|resists?\s+(?:water|sweat|tarnishing)|316l|18k\s*(?:gold\s*)?(?:pvd|plated)|pvd\s*coated|nickel[\s-]?free|lead[\s-]?free|hypoallergenic|cash\s+on\s+delivery|\bcod\b|zero\s+green\s+(?:marks|fingers)|green\s+(?:marks|fingers)|₹\s*89\s+shipping)\b|daily\s+handwashing|handles\s+(?:water|sweat)|(?:sweat|water).{0,30}(?:will not|won't|never).{0,20}(?:stain|tarnish|mark)/i;
  const cleanDescription = String(description || '').replace(/\s+/g, ' ').trim();
  if (cleanDescription && !unsafeClaim.test(cleanDescription)) return cleanDescription;

  const cleanHeadline = String(headline || '').replace(/\s+/g, ' ').trim();
  const productDetail = cleanHeadline && cleanHeadline.toLowerCase() !== name.toLowerCase() ? `${cleanHeadline}. ` : '';
  return `${name}. ${productDetail}Everyday fashion jewellery styled for daily wear and gifting. Keep away from water, sweat, and perfume; wipe dry after wear. No material, colour, or shine guarantee.`;
}

// SEO-safe Cloudflare Workers Edge Cache (caches.default) helpers
// - Only caches 200 OK public GET responses (never 404/5xx, never auth/admin/checkout/cart)
// - Automatically purges affected edge keys on admin product/blog writes
const HTML_CACHE_CONTROL = 'public, max-age=0, s-maxage=300';
const FEED_CACHE_CONTROL = 'public, max-age=300, s-maxage=300, stale-while-revalidate=600';
const API_PUBLIC_CACHE_CONTROL = 'public, max-age=30, s-maxage=120, stale-while-revalidate=300';

function getDefaultCache(): Cache | null {
  try {
    return ((globalThis as any).caches?.default as Cache) || null;
  } catch {
    return null;
  }
}

const EDGE_CACHE_VERSION = 'v54';
let activeEdgeCacheVersion = EDGE_CACHE_VERSION;

function applyNoStoreHtmlHeaders(headers: Headers): void {
  headers.set('Cache-Control', 'no-cache, no-store, max-age=0, must-revalidate');
  headers.set('Pragma', 'no-cache');
  headers.set('Expires', '0');
  headers.set('CDN-Cache-Control', 'no-store');
  headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
  headers.set('Vary', 'Accept-Encoding');
  headers.set('X-Satva-Version', activeEdgeCacheVersion);
}

function applyRevalidateApiHeaders(headers: Headers): void {
  headers.set('Cache-Control', 'no-cache, must-revalidate');
  headers.set('CDN-Cache-Control', 'no-store');
  headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
  headers.set('X-Satva-Version', activeEdgeCacheVersion);
}

const OLD_PRODUCT_SLUG_REDIRECTS: Record<string, string> = {
  'the-mystery-jewellery-jar': 'anti-tarnish-mystery-jewellery-jar-gift-set',
  'satvastones-women-gold-crescent-moon-rabbit-necklace-304-stainless-steel': '/collections/necklaces',
  'satvastones-women-gold-tennis-bracelet-multi-color-rhinestone-stainless-steel-free-size': 'rainbow-crystal-gold-tennis-bracelet',
  'satvastones-women-gold-signet-ring-304-stainless-steel-adjustable': 'minimalist-gold-signet-adjustable-ring',
  'satvastones-women-botanical-resin-oval-stud-earrings-gold-304-stainless-steel': 'pressed-botanical-resin-oval-gold-stud-earrings',
  'satvastones-women-convertible-clover-heart-necklace-304-stainless-steel-gold': 'convertible-clover-heart-gold-necklace',
  'satvastones-women-gold-open-ring-304-stainless-steel-textured-band': 'molten-textured-gold-open-adjustable-ring',
  'satvastones-women-oxidized-silver-jhumka-earrings-with-crystal-stones': 'oxidized-silver-crystal-jhumka-earrings',
  'satvastones-women-green-floral-drop-earrings-304-stainless-steel-gold': 'green-enamel-floral-gold-drop-earrings',
  'satvastones-women-heart-ring-gold-304-stainless-steel-adjustable': 'textured-gold-heart-adjustable-ring',
  'satvastones-women-gold-snake-ring-304-stainless-steel-adjustable': 'gold-snake-head-adjustable-ring',
  'satvastones-women-gold-snake-ring-304-stainless-steel-free-size': 'coiled-gold-snake-wrap-ring',
  'satvastones-women-gold-open-ring-304-stainless-steel-crater-texture': 'crater-textured-gold-open-adjustable-ring',
  'satvastones-women-gold-teardrop-ring-304-stainless-steel-adjustable': 'gold-teardrop-bypass-adjustable-ring',
  'satvastones-women-gold-wavy-ring-304-stainless-steel-organic-band': 'liquid-wave-gold-open-band-ring',
  'satvastones-women-gold-chain-link-ring-304-stainless-steel-band': 'interlocking-gold-chain-link-ring',
  'satvastones-women-gold-multi-band-ring-304-stainless-steel-stackable': 'stacked-gold-multi-band-statement-ring',
  'satvastones-women-gold-leaf-ring-304-stainless-steel-botanical-band': 'gold-laurel-leaf-botanical-ring',
  'satvastones-women-gold-heart-ring-304-stainless-steel-adjustable-band': 'cutout-gold-heart-adjustable-ring',
  'satvastones-women-s-gold-feather-ring-304-stainless-steel-open-band': 'sculpted-gold-feather-adjustable-ring',
  'satvastones-unisex-gold-hugging-hands-ring-304-stainless-steel-adjustable': 'gold-hugging-hands-adjustable-ring',
  'satvastones-women-gold-seashell-ring-304-stainless-steel-band': 'ocean-seashell-gold-band-ring',
  'satvastones-women-gold-flower-ring-304-stainless-steel-adjustable': 'dainty-gold-flower-adjustable-ring',
  'satvastones-women-silver-stainless-steel-red-stone-vine-bracelet': 'red-stone-leaf-vine-silver-bracelet',
  'satvastones-women-gold-bangle-bracelet-white-pink-marbled-enamel-304-stainless-steel': 'white-pink-marbled-enamel-gold-hinged-bangle',
  'generic-women-gold-heart-bangle-black-enamel-hinged-bracelet': 'black-enamel-heart-gold-hinged-bangle',
  'gold-tone-cable-wire-heart-bangle-bracelet-with-black-enamel-and-crystal': 'cable-wire-black-heart-crystal-gold-bangle',
  'satvastones-women-multicolor-gemstone-vine-bracelet-gold-finish': 'multicolor-gemstone-vine-gold-bracelet',
  'satvastones-women-butterfly-bangle-304-stainless-steel-gold-finish': 'black-white-enamel-butterfly-gold-bangle',
  'satvastones-women-flower-bangle-gold-stainless-steel-crystal-cuff': 'floral-cutout-crystal-charm-gold-cuff-bangle',
  'satvastones-women-golden-304-stainless-steel-openable-bangle-bracelet': 'classic-polished-gold-openable-kada-bangle',
  'satvastones-women-golden-stainless-steel-greek-key-crystal-cuff-bracelet': 'greek-key-crystal-gold-cuff-bangle',
  'satvastones-women-enamel-hinged-bangle-304-stainless-steel-gold-white-black': 'black-white-enamel-striped-gold-hinged-bangle',
  'satvastones-women-s-clover-cable-bangle-304-stainless-steel-gold-black-free-size': 'black-clover-cable-wire-gold-bangle',
  'satvastones-women-stethoscope-heart-bangle-304-stainless-steel-gold-crystal-bracelet-free-size': 'stethoscope-crystal-heart-gold-bangle-doctors',
  'satvastones-unisex-rudraksha-bead-bracelet-304-stainless-steel-silver-finish-free-size': '/collections/bracelets',
  'satvastones-women-heart-mosaic-pendant-304-stainless-steel-gold-finish-necklace': 'pink-purple-mosaic-heart-snake-chain-necklace',
  'satvastones-women-gold-medusa-emblem-304-stainless-steel-crystal-cuff-bracelet': 'medusa-greek-key-crystal-gold-cuff-bangle',
  'satvastones-women-s-bangle-watch-gold-finish-304-stainless-steel-square-crystal-face': 'gold-crystal-square-dial-cuff-bangle-watch',
  'satvastones-women-s-flower-teardrop-earrings-blue-enamel-stainless-steel': 'blue-enamel-flower-teardrop-crystal-gold-earrings',
  'satvastones-women-s-double-flower-drop-earrings-white-304-stainless-steel': 'korean-white-double-flower-drop-earrings',
  'satvastones-women-s-butterfly-stud-earrings-304-stainless-steel-diamond-finish': 'diamond-cut-gold-butterfly-stud-earrings',
  'satvastones-women-s-turquoise-and-white-stone-drop-earrings-304-stainless-steel-blue': '/collections/earrings',
  'satvastones-women-pink-floral-cluster-stud-earrings-304-stainless-steel': 'pink-floral-cluster-gold-stud-earrings',
  'satvastones-women-yellow-double-flower-earrings-304-stainless-steel-matte-floral-studs': 'matte-yellow-double-flower-stud-earrings',
  'satvastones-women-s-cat-and-daisy-stud-earrings-304-stainless-steel-gold-finish': 'cute-cat-daisy-gold-stud-earrings',
  'satvastones-women-gold-teardrop-stud-earrings-304-stainless-steel-hypoallergenic': 'mirror-gold-teardrop-statement-stud-earrings',
  'satvastones-women-s-clover-bangle-304-stainless-steel-gold-openable-free-size': 'black-white-clover-openable-gold-bangle',
  'satvastones-women-s-feather-bangle-304-stainless-steel-gold-free-size': 'crystal-feather-open-cuff-gold-bangle',
  'satvastones-women-s-woven-knot-square-stud-earrings-304-stainless-steel-gold': 'gold-woven-knot-square-stud-earrings',
  'satvastones-women-white-pearl-stud-earrings-304-stainless-steel-free-size': 'classic-white-pearl-stud-earrings',
  'satvastones-puffed-square-stud-earrings-gold-finish-stainless-steel': 'puffed-gold-square-dome-stud-earrings',
  'satvastones-gold-geometric-hoop-earrings-stainless-steel-pvd-coated': 'v-shaped-gold-geometric-hoop-earrings',
  'satvastones-gold-crown-adjustable-ring-pvd-coated-stainless-steel': 'korean-gold-crown-crystal-adjustable-ring',
  'gold-ribbed-heart-stud-earrings-textured-croissant-style-heart-jewelry-for-women': 'ribbed-croissant-heart-gold-stud-earrings',
  'silver-double-layer-heart-charm-bracelet-paperclip-and-curb-chain-jewelry-for-women': '/collections/bracelets',
  'gold-olive-branch-wrap-ring-adjustable-laurel-leaf-greek-goddess-jewelry-for-women': 'korean-gold-olive-leaf-adjustable-wrap-ring',
  'gold-heart-necklace-with-white-enamel-and-crystal-border-dainty-heart-pendant-for-women': 'korean-white-enamel-heart-gold-pendant-necklace',
  'silver-flower-band-ring-textured-plumeria-floral-wide-ring-for-women-nature-inspired-jewelry': 'silver-plumeria-flower-textured-band-ring',
  'silver-flower-open-ring-adjustable-minimalist-floral-band-for-women': 'korean-silver-open-flower-adjustable-ring',
  'silver-butterfly-statement-ring-chunky-openwork-butterfly-wing-jewelry-for-women-modernist-abstract-ring': 'korean-silver-butterfly-openwork-statement-ring',
  'gold-triple-band-marquise-black-stone-ring-boho-statement-jewelry-for-women': 'triple-band-black-stone-gold-statement-ring',
  'gold-adjustable-heart-ring-with-white-marbled-enamel-dainty-open-band-jewelry-for-women': 'korean-white-marbled-enamel-heart-gold-ring',
  'mystery-jewellery-jar-gift-for-girlfriends-under-800': 'anti-tarnish-mystery-jewellery-jar-gift-set',
  'light-blue-flower-drop-earrings-with-clear-teardrop-crystal-dangles-floral-enamel-jewelry-for-spring': '/collections/earrings',
  'gold-heart-sunburst-stud-earrings-with-green-stones-sacred-heart-inspired-celestial-jewelry': 'gold-sacred-heart-sunburst-green-stone-studs',
  'elegant-gold-toned-swan-stud-earrings-with-pave-crystals-and-purple-gemstone-pendants': 'korean-gold-pave-swan-amethyst-crystal-drop-earrings',
  'aurelia-daisy-solitaire-cuff-bangle-bracelet': '/collections/bracelets',
  'celestial-pink-heart-star-tassel-drop-earrings': 'korean-celestial-pink-heart-star-crystal-drop-earrings',
  'gold-swan-stud-earrings-with-purple-crystal-drop-crystal-pave-bird-jewelry-for-weddings-and-formal-events':
    'korean-gold-pave-swan-amethyst-crystal-drop-earrings',
  'elegant-gold-toned-swan-stud-earrings-with-purple-crystal-drops':
    'korean-gold-pave-swan-amethyst-crystal-drop-earrings',
  'satvastones-floral-stud-earrings-pink-enamel-gold-trim-drop-waterproof':
    'pink-floral-cluster-gold-stud-earrings',
  'minimalist-gold-signet-adjustable-ring-crater-textured-open-ring': 'minimalist-gold-signet-adjustable-ring',
  'vintage-textured-gold-heart-ring-with-pave-crystals-adjustable-open-band':
    'textured-gold-heart-adjustable-ring'
};

function buildEdgeCacheKey(requestUrl: string, preserveSearch = false): Request {
  const u = new URL(requestUrl);
  const canonicalPath = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : u.pathname;
  const sep = preserveSearch && u.search ? '&' : '?';
  const keyUrl = preserveSearch
    ? `${u.origin}${canonicalPath}${u.search}${sep}__cv=${activeEdgeCacheVersion}`
    : `${u.origin}${canonicalPath}?__cv=${activeEdgeCacheVersion}`;
  return new Request(keyUrl, { method: 'GET' });
}

async function computeStrongEtag(body: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', body);
  const bytes = new Uint8Array(hashBuffer);
  let hex = '';
  for (let i = 0; i < 12; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `"${hex}"`;
}

function toHttpDate(value?: string | Date | null): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toUTCString();
}

function normalizeEtagValue(tag: string): string {
  return tag.trim().replace(/^W\//i, '');
}

function isConditionalNotModified(
  request: Request,
  etag: string | null,
  lastModified: string | null
): boolean {
  const ifNoneMatch = request.headers.get('If-None-Match');
  if (ifNoneMatch) {
    if (!etag) return false;
    const normalizedTarget = normalizeEtagValue(etag);
    return ifNoneMatch
      .split(',')
      .some((candidate) => candidate.trim() === '*' || normalizeEtagValue(candidate) === normalizedTarget);
  }

  const ifModifiedSince = request.headers.get('If-Modified-Since');
  if (ifModifiedSince && lastModified) {
    const imsMs = Date.parse(ifModifiedSince);
    const lmMs = Date.parse(lastModified);
    if (!Number.isNaN(imsMs) && !Number.isNaN(lmMs)) {
      return Math.floor(lmMs / 1000) <= Math.floor(imsMs / 1000);
    }
  }

  return false;
}

function buildNotModifiedResponse(sourceHeaders: Headers, cacheStatus: string): Response {
  const headers = new Headers();
  const preserved = ['ETag', 'Last-Modified', 'Cache-Control', 'Vary'];
  for (const name of preserved) {
    const val = sourceHeaders.get(name);
    if (val) headers.set(name, val);
  }
  headers.set('X-Satva-Cache', cacheStatus);
  return new Response(null, { status: 304, headers });
}

async function withEdgeCache(
  request: Request,
  ctx: any,
  cacheControl: string,
  preserveSearch: boolean,
  producer: () => Promise<Response>
): Promise<Response> {
  if (request.method !== 'GET' || request.headers.get('Authorization')) {
    return producer();
  }

  const cache = getDefaultCache();
  const cacheKey = buildEdgeCacheKey(request.url, preserveSearch);

  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        if (
          cacheControl !== HTML_CACHE_CONTROL &&
          isConditionalNotModified(
            request,
            cached.headers.get('ETag'),
            cached.headers.get('Last-Modified')
          )
        ) {
          const notModHeaders = new Headers(cached.headers);
          if (cacheControl === API_PUBLIC_CACHE_CONTROL) applyRevalidateApiHeaders(notModHeaders);
          return buildNotModifiedResponse(notModHeaders, 'HIT');
        }
        const hitHeaders = new Headers(cached.headers);
        hitHeaders.set('X-Satva-Cache', 'HIT');
        if (cacheControl === HTML_CACHE_CONTROL) {
          applyNoStoreHtmlHeaders(hitHeaders);
        } else if (cacheControl === API_PUBLIC_CACHE_CONTROL) {
          applyRevalidateApiHeaders(hitHeaders);
        }
        return new Response(cached.body, {
          status: cached.status,
          statusText: cached.statusText,
          headers: hitHeaders
        });
      }
    } catch {
      /* fall through to origin render */
    }
  }

  const fresh = await producer();
  if (fresh.status !== 200) {
    return fresh;
  }

  const bodyBuf = await fresh.arrayBuffer();
  const headers = new Headers(fresh.headers);
  headers.set('Cache-Control', cacheControl);
  headers.delete('Cloudflare-CDN-Cache-Control');
  if (!headers.has('ETag')) {
    try {
      headers.set('ETag', await computeStrongEtag(bodyBuf));
    } catch {
      /* ignore hashing failure */
    }
  }
  headers.set('X-Satva-Cache', 'MISS');

  if (cache) {
    try {
      const storeHeaders = new Headers(headers);
      const toStore = new Response(bodyBuf, {
        status: fresh.status,
        statusText: fresh.statusText,
        headers: storeHeaders
      });
      const putPromise = cache.put(cacheKey, toStore).catch(() => {});
      if (ctx?.waitUntil) ctx.waitUntil(putPromise);
      else await putPromise;
    } catch {
      /* ignore cache write failure */
    }
  }

  if (cacheControl === HTML_CACHE_CONTROL) {
    applyNoStoreHtmlHeaders(headers);
  } else if (cacheControl === API_PUBLIC_CACHE_CONTROL) {
    applyRevalidateApiHeaders(headers);
  }

  if (
    cacheControl !== HTML_CACHE_CONTROL &&
    isConditionalNotModified(request, headers.get('ETag'), headers.get('Last-Modified'))
  ) {
    return buildNotModifiedResponse(headers, 'MISS');
  }

  return new Response(bodyBuf, {
    status: fresh.status,
    statusText: fresh.statusText,
    headers
  });
}

async function purgeEdgePaths(origin: string, paths: string[]): Promise<void> {
  const cache = getDefaultCache();
  if (!cache) return;
  const unique = Array.from(new Set(paths.filter(Boolean)));
  await Promise.all(
    unique.flatMap((p) => {
      const normalized = p.startsWith('/') ? p : `/${p}`;
      const fullUrl = `${origin}${normalized}`;
      return [
        cache.delete(new Request(fullUrl, { method: 'GET' })).catch(() => false),
        cache.delete(buildEdgeCacheKey(fullUrl, normalized.includes('?'))).catch(() => false)
      ];
    })
  );
}

function jsonError(message: string, status = 500): Response {
  return new Response(JSON.stringify({ success: false, error: message }), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

async function render404Response(request: Request, env: Env): Promise<Response> {
  try {
    const notFoundUrl = new URL('/404.html', request.url);
    const res = await env.ASSETS.fetch(notFoundUrl);
    if (res.ok) {
      return new Response(res.body, {
        status: 404,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Cloudflare-CDN-Cache-Control': 'no-cache',
          'X-Robots-Tag': 'noindex, nofollow',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }
  } catch {
    /* fallback below */
  }
  return new Response('Not Found', {
    status: 404,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'X-Robots-Tag': 'noindex, nofollow'
    }
  });
}

function updateJsonLdNodes(
  html: string,
  targetType: string,
  update: (node: Record<string, any>) => void
): string {
  return html.replace(
    /(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/g,
    (match, open: string, json: string, close: string) => {
      try {
        const data = JSON.parse(json);
        const visit = (node: any): void => {
          if (!node || typeof node !== 'object') return;
          if (Array.isArray(node)) {
            node.forEach(visit);
            return;
          }
          const nodeType = node['@type'];
          if (nodeType === targetType || (Array.isArray(nodeType) && nodeType.includes(targetType))) {
            update(node);
          }
          for (const key of Object.keys(node)) {
            if (key !== '@type') visit(node[key]);
          }
        };
        visit(data);
        return `${open}${JSON.stringify(data).replace(/</g, '\\u003c')}${close}`;
      } catch {
        return match;
      }
    }
  );
}

async function loadLivePublishedProducts(db: any): Promise<FeedProduct[]> {
  if (!db) return [];
  try {
    const prodRes = await db
      .prepare('SELECT * FROM products ORDER BY sort_order ASC, created_at DESC')
      .all();
    const rows = prodRes.results || [];
    const metaMap = new Map<string, Record<string, any>>();
    try {
      const metaRes = await db.prepare('SELECT product_id, meta_json FROM product_meta').all();
      for (const m of metaRes.results || []) {
        try {
          metaMap.set(String(m.product_id), JSON.parse(m.meta_json));
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* product_meta table may not exist yet */
    }

    const list: FeedProduct[] = [];
    for (const r of rows) {
      const meta = metaMap.get(String(r.id)) || {};
      if (meta.isPublished === false) continue;

      let gallery: Array<{ url: string; alt?: string }> = [];
      try {
        const parsed = Array.isArray(r.gallery_json) ? r.gallery_json : JSON.parse(r.gallery_json || '[]');
        if (Array.isArray(parsed)) {
          gallery = parsed
            .filter((g: any) => g && typeof g.url === 'string' && g.url)
            .map((g: any) => ({ url: safeHttpUrl(g.url, FALLBACK_IMAGE), alt: String(g.alt || r.name) }));
        }
      } catch {
        /* ignore */
      }

      list.push({
        id: String(r.id),
        name: String(r.name || ''),
        slug: String(r.slug || ''),
        sku: String(r.sku || `SAT-${r.id}`),
        category: String(r.category || 'necklaces'),
        headline: String(r.headline || ''),
        description: String(r.description || ''),
        pricePaise: Number(r.price_paise) || 0,
        compareAtPricePaise: r.compare_at_price_paise ? Number(r.compare_at_price_paise) : null,
        imageUrl: safeHttpUrl(r.image_url, FALLBACK_IMAGE),
        gallery,
        material: String(r.material || ''),
        finish: String(r.finish || 'Polished Finish'),
        dimensions: typeof meta.dimensions === 'string' ? meta.dimensions : undefined,
        inStock: Number(r.in_stock) !== 0,
        isBestseller: Boolean(r.is_bestseller),
        isNewArrival: Boolean(meta.isNewArrival),
        isPublished: true,
        weightGrams: Number(meta.weightGrams) > 0 ? Number(meta.weightGrams) : undefined,
        seoTitle: typeof meta.seoTitle === 'string' ? meta.seoTitle : undefined,
        seoDescription: typeof meta.seoDescription === 'string' ? meta.seoDescription : undefined,
        brand: typeof meta.brand === 'string' ? meta.brand : 'Satvastones',
        productType: typeof meta.productType === 'string' ? meta.productType : undefined,
        color: typeof meta.color === 'string' ? meta.color : undefined,
        gender: typeof meta.gender === 'string' ? (meta.gender as any) : undefined,
        ageGroup: typeof meta.ageGroup === 'string' ? (meta.ageGroup as any) : undefined,
        gtin: typeof meta.gtin === 'string' ? meta.gtin : undefined,
        mpn: typeof meta.mpn === 'string' ? meta.mpn : undefined,
        condition: typeof meta.condition === 'string' ? (meta.condition as any) : undefined,
        merchantTitle: typeof meta.merchantTitle === 'string' ? meta.merchantTitle : undefined,
        productHighlights: Array.isArray(meta.productHighlights) ? meta.productHighlights : undefined,
        createdAt: r.created_at ? String(r.created_at) : undefined,
        updatedAt: r.updated_at || r.created_at
      });
    }
    return list;
  } catch {
    return [];
  }
}

async function loadLivePublishedBlogs(db: any): Promise<FeedBlog[]> {
  const d1Blogs: FeedBlog[] = [];
  if (db) {
    try {
      const res = await db
        .prepare(
          "SELECT id, title, slug, excerpt, cover_image, category, status, published_at, updated_at, created_at FROM blogs WHERE status = 'published' ORDER BY is_featured DESC, COALESCE(published_at, created_at) DESC"
        )
        .all();
      for (const b of res.results || []) {
        const rawCover = String(b.cover_image || '').trim();
        const fallbackBlogOg = `${SITE_URL}/images/og/og-home.jpg`;
        const resolvedCover =
          rawCover && !rawCover.includes('images.unsplash.com')
            ? safeHttpUrl(rawCover, fallbackBlogOg)
            : fallbackBlogOg;
        d1Blogs.push({
          id: String(b.id),
          title: String(b.title || ''),
          slug: String(b.slug || ''),
          excerpt: String(b.excerpt || ''),
          coverImage: resolvedCover,
          category: String(b.category || 'Styling Guide'),
          status: 'published',
          publishedAt: b.published_at || b.created_at,
          updatedAt: b.updated_at || b.published_at || b.created_at
        });
      }
    } catch {
      /* fall through to static editorial guides */
    }
  }
  const seen = new Set(d1Blogs.map((b) => b.slug));
  const staticFallbacks: FeedBlog[] = STATIC_JOURNAL_GUIDES.filter((g) => !seen.has(g.slug)).map((g) => ({
    id: g.id,
    title: g.title,
    slug: g.slug,
    excerpt: g.excerpt,
    coverImage: g.coverImage ? safeHttpUrl(g.coverImage, '') : '',
    category: g.category,
    status: 'published',
    publishedAt: g.publishedAt,
    updatedAt: g.updatedAt || g.publishedAt
  }));
  return [...d1Blogs, ...staticFallbacks];
}

async function loadLivePricingConfig(db: any, env: Env) {
  let settings: Record<string, any> = {};
  if (db) {
    try {
      const row: any = await db
        .prepare(`SELECT value_json FROM site_settings WHERE key = 'global_config' LIMIT 1`)
        .first();
      if (row?.value_json) {
        const parsed = JSON.parse(row.value_json);
        if (parsed && typeof parsed === 'object') settings = parsed;
      }
    } catch {
      /* fall back to defaults/env */
    }
  }
  return resolvePricingConfig(settings, env);
}

async function loadLiveCategoryImageMap(db: any): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  if (!db) return map;
  try {
    const row: any = await db
      .prepare(`SELECT value_json FROM site_settings WHERE key = 'global_config' LIMIT 1`)
      .first();
    if (!row?.value_json) return map;
    const settings = JSON.parse(row.value_json);
    const isMockUnsplash = (u: string) => /images\.unsplash\.com|unsplash\.com/i.test(u);
    if (settings?.categoryImages && typeof settings.categoryImages === 'object') {
      for (const [slug, url] of Object.entries(settings.categoryImages)) {
        if (typeof url === 'string' && url.trim() && !isMockUnsplash(url)) {
          const safe = safeHttpUrl(url.trim());
          if (safe) map[slug] = safe;
        }
      }
    }
    if (Array.isArray(settings?.categories)) {
      for (const cat of settings.categories) {
        if (cat?.slug && typeof cat.image === 'string' && cat.image.trim() && !isMockUnsplash(cat.image)) {
          const safe = safeHttpUrl(cat.image.trim());
          if (safe) map[String(cat.slug)] = safe;
        }
      }
    }
  } catch {
    /* ignore malformed settings */
  }
  return map;
}

async function routeApi(request: Request, env: Env, ctx: any): Promise<Response | null> {
  const url = new URL(request.url);
  const context = {
    request,
    env,
    params: {},
    waitUntil: (promise: Promise<any>) => ctx?.waitUntil?.(promise),
    next: () => env.ASSETS.fetch(request),
    data: {}
  };

  if (url.pathname.startsWith('/api/customer/')) {
    if (request.method === 'OPTIONS') return customerHandler.onRequestOptions();
    return customerHandler.handleCustomerRequest(request, env);
  }

  if (url.pathname === '/api/admin/customers') {
    return adminCustomersHandler.handleAdminCustomersRequest(request, env);
  }

  if (url.pathname === '/api/admin/auth') {
    if (request.method === 'OPTIONS') return adminAuthHandler.onRequestOptions();
    if (request.method === 'GET') return adminAuthHandler.onRequestGet(context as any);
    if (request.method === 'POST') return adminAuthHandler.onRequestPost(context as any);
    if (request.method === 'DELETE') return adminAuthHandler.onRequestDelete();
  }

  if (url.pathname === '/api/orders' || url.pathname.startsWith('/api/orders/')) {
    if (request.method === 'OPTIONS') return ordersHandler.onRequestOptions();
    if (request.method === 'GET') return ordersHandler.onRequestGet(context as any);
    if (request.method === 'POST') return ordersHandler.onRequestPost(context as any);
    if (request.method === 'PUT') {
      return (ordersHandler as any).onRequestPut
        ? (ordersHandler as any).onRequestPut(context as any)
        : jsonError('Method Not Allowed', 405);
    }
    if (request.method === 'DELETE') return ordersHandler.onRequestDelete(context as any);
  }

  if (url.pathname === '/api/claims' || url.pathname.startsWith('/api/claims/')) {
    if (request.method === 'OPTIONS') return claimsHandler.onRequestOptions();
    if (request.method === 'GET') return claimsHandler.onRequestGet(context as any);
    if (request.method === 'POST') return claimsHandler.onRequestPost(context as any);
  }

  if (url.pathname === '/api/consent') {
    if (request.method === 'OPTIONS') return consentHandler.onRequestOptions();
    if (request.method === 'POST') return consentHandler.onRequestPost(context as any);
  }

  if (url.pathname === '/api/privacy-requests') {
    if (request.method === 'OPTIONS') return privacyHandler.onRequestOptions();
    if (request.method === 'GET') return privacyHandler.onRequestGet(context as any);
    if (request.method === 'POST') return privacyHandler.onRequestPost(context as any);
  }

  if (url.pathname === '/api/settings') {
    if (request.method === 'OPTIONS') return settingsHandler.onRequestOptions();
    if (request.method === 'GET') return settingsHandler.onRequestGet(context as any);
    if (request.method === 'POST') return settingsHandler.onRequestPost(context as any);
  }

  if (url.pathname === '/api/products' || url.pathname.startsWith('/api/products/')) {
    if (request.method === 'OPTIONS') return productsHandler.onRequestOptions();
    if (request.method === 'GET') return productsHandler.onRequestGet(context as any);
    if (request.method === 'POST') return productsHandler.onRequestPost(context as any);
    if (request.method === 'DELETE') return productsHandler.onRequestDelete(context as any);
  }

  if (url.pathname === '/api/blogs' || url.pathname.startsWith('/api/blogs/')) {
    if (request.method === 'OPTIONS') return blogsHandler.onRequestOptions();
    if (request.method === 'GET') return blogsHandler.onRequestGet(context as any);
    if (request.method === 'POST') return blogsHandler.onRequestPost(context as any);
    if (request.method === 'PUT') return blogsHandler.onRequestPut(context as any);
    if (request.method === 'DELETE') return blogsHandler.onRequestDelete(context as any);
  }

  if (url.pathname === '/api/coupons' || url.pathname.startsWith('/api/coupons/')) {
    if (request.method === 'OPTIONS') return couponsHandler.onRequestOptions();
    if (request.method === 'GET') return couponsHandler.onRequestGet(context as any);
    if (request.method === 'POST') return couponsHandler.onRequestPost(context as any);
    if (request.method === 'DELETE') return couponsHandler.onRequestDelete(context as any);
  }

  if (url.pathname === '/api/creators' || url.pathname.startsWith('/api/creators/')) {
    if (request.method === 'OPTIONS') return creatorsHandler.onRequestOptions(context as any);
    if (request.method === 'GET') return creatorsHandler.onRequestGet(context as any);
    if (request.method === 'POST') return creatorsHandler.onRequestPost(context as any);
    if (request.method === 'PUT') return creatorsHandler.onRequestPut(context as any);
    if (request.method === 'DELETE') return creatorsHandler.onRequestDelete(context as any);
  }

  if (url.pathname === '/api/reviews' || url.pathname.startsWith('/api/reviews/')) {
    if (request.method === 'OPTIONS') return reviewsHandler.onRequestOptions();
    if (request.method === 'GET') return reviewsHandler.onRequestGet(context as any);
    if (request.method === 'POST') return reviewsHandler.onRequestPost(context as any);
    if (request.method === 'PUT') return reviewsHandler.onRequestPut(context as any);
    if (request.method === 'DELETE') return reviewsHandler.onRequestDelete(context as any);
  }

  if (url.pathname === '/api/upload') {
    if (request.method === 'OPTIONS') return uploadHandler.onRequestOptions();
    if (request.method === 'GET') return uploadHandler.onRequestGet(context as any);
    if (request.method === 'POST') return uploadHandler.onRequestPost(context as any);
  }

  if (url.pathname === '/api/whatsapp-leads' || url.pathname.startsWith('/api/whatsapp-leads/')) {
    if (request.method === 'OPTIONS') return whatsappLeadsHandler.onRequestOptions();
    if (request.method === 'GET') return whatsappLeadsHandler.onRequestGet(context as any);
    if (request.method === 'POST') return whatsappLeadsHandler.onRequestPost(context as any);
    if (request.method === 'PUT') return whatsappLeadsHandler.onRequestPut(context as any);
    if (request.method === 'DELETE') return whatsappLeadsHandler.onRequestDelete(context as any);
  }

  if (url.pathname === '/api/funnel-events') {
    if (request.method === 'OPTIONS') return funnelEventsHandler.onRequestOptions();
    if (request.method === 'POST') return funnelEventsHandler.onRequestPost(context as any);
  }

  if (url.pathname === '/api/growth-agent') {
    if (request.method === 'OPTIONS') return growthAgentHandler.onRequestOptions();
    if (request.method === 'GET') return growthAgentHandler.onRequestGet(context as any);
    if (request.method === 'POST') return growthAgentHandler.onRequestPost(context as any);
    if (request.method === 'PUT') return growthAgentHandler.onRequestPut(context as any);
  }

  if (url.pathname === '/api/whatsapp-webhook') {
    if (request.method === 'GET') return whatsappWebhookHandler.onRequestGet(context as any);
    if (request.method === 'POST') return whatsappWebhookHandler.onRequestPost(context as any);
  }

  if (url.pathname === '/api/razorpay-webhook') {
    if (request.method === 'POST') return razorpayWebhookHandler.onRequestPost(context as any);
  }

  if (url.pathname === '/api/tracking') {
    if (request.method === 'OPTIONS') return trackingHandler.onRequestOptions();
    if (request.method === 'GET') return trackingHandler.onRequestGet(context as any);
  }

  if (url.pathname === '/api/delhivery-webhook') {
    if (request.method === 'POST') return trackingHandler.onRequestDelhiveryWebhook(context as any);
  }

  if (url.pathname === '/api/contact') {
    return contactHandler.onRequest(context as any);
  }

  if (url.pathname === '/api/newsletter') {
    return newsletterHandler.onRequest(context as any);
  }

  if (url.pathname === '/api/grievances') {
    if (request.method === 'OPTIONS') return grievancesHandler.onRequestOptions();
    if (request.method === 'GET') return grievancesHandler.onRequestGet(context as any);
    if (request.method === 'POST') return grievancesHandler.onRequestPost(context as any);
  }

  if (url.pathname === '/api/instagram-reels') {
    if (request.method === 'OPTIONS') return instagramReelsHandler.onRequestOptions();
    if (request.method === 'GET') return instagramReelsHandler.onRequestGet(context as any);
    if (request.method === 'POST') return instagramReelsHandler.onRequestPost(context as any);
  }

  return null;
}

function clampMetaText(value: string, maxLen: number): string {
  const clean = String(value || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = lastSpace > Math.floor(maxLen * 0.6) ? sliced.slice(0, lastSpace) : sliced;
  return `${trimmed.replace(/[,;:\-–—]+$/, '').trim()}…`;
}

function buildBrandedTitle(primary: string, suffix = ' | Satvastones', maxLen = 60): string {
  const clean = String(primary || '').replace(/\s+/g, ' ').trim();
  if (`${clean}${suffix}`.length <= maxLen) return `${clean}${suffix}`;
  const budget = Math.max(18, maxLen - suffix.length);
  const sliced = clean.slice(0, budget);
  const lastSpace = sliced.lastIndexOf(' ');
  const base = (lastSpace > Math.floor(budget * 0.55) ? sliced.slice(0, lastSpace) : sliced)
    .replace(/[,;:\-–—]+$/, '')
    .trim();
  return `${base}${suffix}`;
}

function formatReadableDate(value?: string): string {
  try {
    const d = value ? new Date(value) : new Date();
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch {
    return '';
  }
}

const HTML_CSP =
  "default-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; script-src 'self' 'unsafe-inline' https://checkout.razorpay.com https://cdn.razorpay.com https://*.cloudinary.com https://www.googletagmanager.com https://*.clarity.ms https://accounts.google.com https://apis.google.com https://static.cloudflareinsights.com; frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://*.cloudinary.com https://api.razorpay.com https://checkout.razorpay.com https://accounts.google.com https://apis.google.com https://www.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://fonts.gstatic.com https://*.cloudinary.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self' blob: https:; connect-src 'self' https://api.postalpincode.in https://api.razorpay.com https://lumberjack.razorpay.com https://cdn.razorpay.com https://*.cloudinary.com https://*.google-analytics.com https://*.analytics.google.com https://analytics.google.com https://stats.g.doubleclick.net https://googleads.g.doubleclick.net https://www.googleadservices.com https://www.googletagmanager.com https://www.merchant-center-analytics.goog https://*.clarity.ms https://c.bing.com https://accounts.google.com https://apis.google.com https://www.google.com https://*.google.co.in https://cloudflareinsights.com; child-src 'self' blob: https://www.youtube.com https://www.youtube-nocookie.com https://*.cloudinary.com https://apis.google.com https://www.google.com;";

function optimizeSsrImage(url: string, width = 450): string {
  if (!url) return url;
  if (url.includes('res.cloudinary.com') && url.includes('/image/upload/')) {
    const parts = url.split('/image/upload/');
    if (parts.length === 2) {
      const rest = parts[1].replace(/^(?:(?:[a-z]{1,3}_[^/]+)(?:\/|$))+/i, '');
      return `${parts[0]}/image/upload/f_auto,q_auto,w_${width},c_limit/${rest}`;
    }
  }
  return url;
}

function replaceBalancedDiv(html: string, openTagRegex: RegExp, newInnerHtml: string, addAttr?: string): string {
  const match = openTagRegex.exec(html);
  if (!match) return html;
  const openStart = match.index;
  const openEnd = openStart + match[0].length;
  let depth = 1;
  const tagRegex = /<\/?div\b[^>]*>/gi;
  tagRegex.lastIndex = openEnd;
  let closeStart = -1;
  let m: RegExpExecArray | null;
  while ((m = tagRegex.exec(html)) !== null) {
    if (m[0].startsWith('</')) {
      depth -= 1;
      if (depth === 0) {
        closeStart = m.index;
        break;
      }
    } else if (!m[0].endsWith('/>')) {
      depth += 1;
    }
  }
  if (closeStart === -1) return html;
  const openTag = addAttr && !match[0].includes(addAttr) ? match[0].replace(/>$/, ` ${addAttr}>`) : match[0];
  return html.slice(0, openStart) + openTag + newInnerHtml + html.slice(closeStart);
}

function isSilverOnlyProduct(p: FeedProduct): boolean {
  const haystack = `${p.name || ''} ${p.material || ''} ${p.color || ''}`.toLowerCase();
  return haystack.includes('silver') && !haystack.includes('gold');
}

function renderSsrProductCard(p: FeedProduct, badgeText = '', _includeQuickAdd = false, eager = false): string {
  const priceRupees = Math.round(p.pricePaise / 100);
  const compareRupees = p.compareAtPricePaise ? Math.round(p.compareAtPricePaise / 100) : null;
  const discountPercent =
    p.compareAtPricePaise && p.compareAtPricePaise > p.pricePaise
      ? Math.round(((p.compareAtPricePaise - p.pricePaise) / p.compareAtPricePaise) * 100)
      : 0;
  const isOutOfStock = p.inStock === false;
  const badgeLabel = isOutOfStock
    ? 'Sold Out'
    : discountPercent > 0
      ? `Save ${discountPercent}%`
      : badgeText || (p.pricePaise <= 9900 ? '₹99 Pick' : '');
  const singleBadgeHtml = badgeLabel
    ? `<span class="absolute left-2.5 top-2.5 z-10 rounded-[2px] ${isOutOfStock ? 'bg-[#111110] text-white' : 'bg-white/92 text-[#111110] backdrop-blur-[2px]'} px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.12em]">${escapeHtml(badgeLabel)}</span>`
    : '';
  const cardMaterial = resolveProductMaterialSpec({
    name: p.name,
    description: p.description,
    material: p.material,
    finish: p.finish
  });
  const finishHaystack = `${p.name || ''} ${p.finish || ''} ${p.material || ''}`.toLowerCase();
  const isRoseGold = finishHaystack.includes('rose gold') || finishHaystack.includes('rose-gold');
  const isAdjustable = /\badjustable\b|\bflexible\b|\bfree size\b|\bopen cuff\b/i.test(
    `${p.name || ''} ${p.dimensions || ''}`
  );
  const fitCue = isAdjustable
    ? 'Adjustable Fit'
    : p.dimensions
      ? String(p.dimensions).split(';')[0].trim()
      : 'Everyday Wear';
  const shortMaterial = `${cardMaterial.badgeLabel} · ${fitCue}`;
  const swatchColor = cardMaterial.isSilverOnly ? '#cfd3d8' : isRoseGold ? '#d9a594' : '#e2cc8c';
  const finishGroup = cardMaterial.isSilverOnly ? 'silver' : 'gold';
  const facetHaystack = `${p.name || ''} ${p.slug || ''} ${p.category || ''} ${p.finish || ''} ${p.dimensions || ''} ${p.headline || ''}`.toLowerCase();
  const isKoreanFacet = /\b(korean|dainty|minimal|floral|flower|heart|clover|enamel|butterfly|swan)\b/.test(facetHaystack);
  const giftOccasionsList: string[] = [];
  if (/\b(birthday|teddy|fairy|light|kitkat|bunting)\b/.test(facetHaystack)) giftOccasionsList.push('birthday');
  if (/\b(best friend|bestie|friendship|bff)\b/.test(facetHaystack)) giftOccasionsList.push('best-friend');
  if (/\b(luxury|lavender|perfume|bella vita|parfum|date woman)\b/.test(facetHaystack)) giftOccasionsList.push('luxury');
  if (/\b(jhumka|scrunchie|claw|aesthetic|hair|bow|hamper)\b/.test(facetHaystack)) giftOccasionsList.push('aesthetic');
  if (p.category === 'mystery-jewellery-jar' || /\b(mystery|jar)\b/.test(facetHaystack)) giftOccasionsList.push('jar');
  const giftOccasionsAttr = giftOccasionsList.join(',');
  const createdMs = Date.parse(String(p.createdAt || p.updatedAt || '')) || 0;
  const img360 = escapeHtml(optimizeSsrImage(p.imageUrl, 360));
  const srcset = `${escapeHtml(optimizeSsrImage(p.imageUrl, 240))} 240w, ${img360} 360w, ${escapeHtml(optimizeSsrImage(p.imageUrl, 540))} 540w`;
  const rawSecondaryUrl =
    p.gallery?.find((g) => g?.url && g.url !== p.imageUrl)?.url || p.imageUrl;
  const sec360 = escapeHtml(optimizeSsrImage(rawSecondaryUrl, 360));
  const secSrcset = `${escapeHtml(optimizeSsrImage(rawSecondaryUrl, 240))} 240w, ${sec360} 360w, ${escapeHtml(optimizeSsrImage(rawSecondaryUrl, 540))} 540w`;
  const hasDistinctSecondary = rawSecondaryUrl !== p.imageUrl;
  return `
    <div class="shop-item" data-price="${p.pricePaise}" data-name="${escapeHtml(p.name)}" data-category="${escapeHtml(p.category || '')}" data-collection="" data-finish-group="${finishGroup}" data-adjustable="${isAdjustable}" data-korean="${isKoreanFacet}" data-gift-occasions="${giftOccasionsAttr}" data-bestseller="${p.isBestseller ? 'true' : 'false'}" data-new-arrival="${p.isNewArrival ? 'true' : 'false'}" data-created="${createdMs}" data-in-stock="${isOutOfStock ? 'false' : 'true'}">
      <div class="product-card group relative flex flex-col" data-product-card>
        <div class="relative aspect-[4/5] overflow-hidden rounded-[2px] bg-[#f5f2ed]">
          <a href="/products/${encodeURIComponent(p.slug)}" class="block h-full w-full" aria-label="${escapeHtml(p.name)}">
            ${singleBadgeHtml}
            <img src="${img360}" srcset="${srcset}" sizes="(max-width: 640px) 46vw, (max-width: 1024px) 30vw, 300px" alt="${escapeHtml(p.name)}" width="400" height="500" loading="${eager ? 'eager' : 'lazy'}"${eager ? ' fetchpriority="high"' : ''} decoding="async" class="product-card-image absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${hasDistinctSecondary ? 'group-hover:opacity-0' : 'group-hover:scale-105'}" />
            ${
              hasDistinctSecondary
                ? `<img src="${sec360}" srcset="${secSrcset}" sizes="(max-width: 640px) 46vw, (max-width: 1024px) 30vw, 300px" alt="${escapeHtml(p.name)} worn view" width="400" height="500" loading="lazy" decoding="async" class="product-card-image absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-500 group-hover:opacity-100" />`
                : ''
            }
          </a>
          <button
            type="button"
            data-wishlist-id="${escapeHtml(p.id)}"
            data-wishlist-name="${escapeHtml(p.name)}"
            data-wishlist-slug="${escapeHtml(p.slug)}"
            data-wishlist-price="${p.pricePaise}"
            data-wishlist-image="${img360}"
            class="card-wishlist-btn absolute bottom-2 right-2 z-10 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-[#111110]/10 bg-white/92 text-[#111110] transition-colors duration-200 hover:border-[#4a090c] hover:bg-white hover:text-[#4a090c] active:scale-95"
            title="Save to wishlist"
            aria-label="Save ${escapeHtml(p.name)} to wishlist"
            aria-pressed="false"
          >
            <svg class="h-[16px] w-[16px] stroke-[1.4]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z" />
            </svg>
          </button>
        </div>
        <div class="flex flex-1 flex-col gap-1 pt-3">
          <h3 class="line-clamp-2 min-h-[2.6em] text-[13.5px] font-medium leading-snug text-[#111110]">
            <a href="/products/${encodeURIComponent(p.slug)}" class="hover:underline hover:underline-offset-4">${escapeHtml(p.name)}</a>
          </h3>
          <p class="truncate text-[11.5px] leading-snug text-[#6b6760]">${escapeHtml(shortMaterial)}</p>
          <div class="mt-0.5 flex items-baseline gap-2">
            <span class="tabular-price text-[14px] font-semibold text-[#111110]">₹${priceRupees.toLocaleString('en-IN')}</span>
            ${compareRupees && compareRupees > priceRupees ? `<span class="tabular-price text-[12px] text-[#8a857e] line-through">₹${compareRupees.toLocaleString('en-IN')}</span>` : ''}
          </div>
          <div class="mt-0.5 flex items-center justify-between gap-2">
            <span class="flex h-[16px] w-[16px] items-center justify-center rounded-full border border-[#111110]/35 p-[2px]" aria-hidden="true">
              <span class="h-full w-full rounded-full" style="background:${swatchColor}"></span>
            </span>
            <button
              type="button"
              data-quick-view-slug="${escapeHtml(p.slug)}"
              data-quick-view-id="${escapeHtml(p.id)}"
              aria-label="Quick view ${escapeHtml(p.name)}"
              class="quick-view-btn min-h-[44px] cursor-pointer px-2 -mr-2 text-[11px] font-medium uppercase tracking-[0.1em] text-[#474440] underline underline-offset-4 transition-colors hover:text-[#111110]"
            >
              Quick view
            </button>
          </div>
          ${
            isOutOfStock
              ? `<button type="button" disabled aria-label="${escapeHtml(p.name)} is out of stock" class="mt-1 flex min-h-[44px] w-full cursor-not-allowed items-center justify-center rounded-[2px] border border-[#e2ddd6] bg-[#f5f2ed] px-3 text-[11px] font-medium uppercase tracking-[0.13em] text-[#6b6760]">Out of Stock</button>`
              : `<button
            type="button"
            data-add-to-bag="${escapeHtml(p.id)}"
            data-name="${escapeHtml(p.name)}"
            data-slug="${escapeHtml(p.slug)}"
            data-price="${p.pricePaise}"
            data-image="${img360}"
            class="custom-add-to-bag mt-1 flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[2px] border border-[#111110]/25 bg-white px-3 text-[11px] font-medium uppercase tracking-[0.13em] text-[#111110] transition-colors duration-200 hover:border-[#111110] hover:bg-[#111110] hover:text-white active:scale-[0.985]"
          >
            + Add to Bag
          </button>`
          }
        </div>
      </div>
    </div>`;
}

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has('Strict-Transport-Security')) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  }
  if (!headers.has('X-Frame-Options')) {
    headers.set('X-Frame-Options', 'SAMEORIGIN');
  }
  if (!headers.has('X-Content-Type-Options')) {
    headers.set('X-Content-Type-Options', 'nosniff');
  }
  if (!headers.has('Referrer-Policy')) {
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  }
  if (!headers.has('Permissions-Policy')) {
    headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), interest-cohort=()');
  }
  if (!headers.has('Cross-Origin-Opener-Policy')) {
    headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  }
  const contentType = headers.get('Content-Type') || '';
  if (contentType.includes('text/html')) {
    if (!headers.has('Content-Security-Policy')) {
      headers.set('Content-Security-Policy', HTML_CSP);
    }
    applyNoStoreHtmlHeaders(headers);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: any): Promise<Response> {
    const res = await this.handleRequest(request, env, ctx);
    return withSecurityHeaders(res);
  },

  async scheduled(_event: any, env: Env, ctx: any): Promise<void> {
    if (!env.DB) return;
    const job = runAutonomousGrowthCycle(env.DB, env).catch((err) => {
      console.error('[cron growth-agent]', err);
    });
    if (ctx?.waitUntil) ctx.waitUntil(job);
    else await job;
  },

  async handleRequest(request: Request, env: Env, ctx: any): Promise<Response> {
    if (env.CF_VERSION_METADATA?.id) {
      activeEdgeCacheVersion = `${EDGE_CACHE_VERSION}_${String(env.CF_VERSION_METADATA.id).slice(0, 12)}`;
    }
    const url = new URL(request.url);

    // Helper: recover link equity ONLY for known discontinued slugs and legacy Mongo ObjectIds.
    // Made-up slugs (even if they contain words like "ring" or "chain") return null -> real 404.
    const resolveDiscontinuedProductRedirect = async (
      rawSlug: string,
      forceRedirect: boolean
    ): Promise<string | null> => {
      const slug = rawSlug.toLowerCase().trim();
      if (!slug || /\.(php|asp|aspx|jsp|env|git|xml|txt|json|js|css|map|ico|png|jpg|webp)$/i.test(slug)) {
        return null;
      }

      const isMongoObjectId = /^[a-f0-9]{24}$/.test(slug);
      const exactLegacyTarget = OLD_PRODUCT_SLUG_REDIRECTS[slug];
      if (exactLegacyTarget) {
        return exactLegacyTarget.startsWith('/')
          ? `${SITE_URL}${exactLegacyTarget}`
          : `${SITE_URL}/products/${exactLegacyTarget}`;
      }

      // Exact live replacement product matches for known high-impression historical URLs
      const directReplacementMap: Array<{ match: RegExp; targetSlug: string }> = [
        {
          match: /(mini-glass-jar|gift-hamper-red-ribbon|mystery-jewellery-jar|hexagonal-glass-gift-jar)/,
          targetSlug: 'anti-tarnish-mystery-jewellery-jar-gift-set'
        },
        {
          match: /(laurel|olive-leaf|wreath-ring|olive-branch-wrap-ring)/,
          targetSlug: 'korean-gold-olive-leaf-adjustable-wrap-ring'
        },
        {
          match: /(open-hollow-heart-adjustable-ring|adjustable-gold-open-heart-ring|adjustable-heart-ring-with-white-marbled)/,
          targetSlug: 'korean-white-marbled-enamel-heart-gold-ring'
        }
      ];
      const matchedReplacement = directReplacementMap.find((entry) => entry.match.test(slug));

      if (!forceRedirect && !isMongoObjectId && !matchedReplacement) {
        return null;
      }

      const liveProducts = env.DB ? await loadLivePublishedProducts(env.DB) : [];
      const liveSlugSet = new Set(liveProducts.map((p) => p.slug.toLowerCase()));

      if (matchedReplacement && liveSlugSet.has(matchedReplacement.targetSlug)) {
        return `${SITE_URL}/products/${matchedReplacement.targetSlug}`;
      }

      // Only legacy /product/* (forceRedirect) or Mongo ObjectIds fall back to a collection.
      if (!forceRedirect && !isMongoObjectId) {
        return null;
      }

      let candidateCol = 'anti-tarnish-jewellery';
      if (/(jar|mystery)/.test(slug)) candidateCol = 'mystery-jewellery-jar';
      else if (/hamper/.test(slug)) candidateCol = 'gift-hampers';
      else if (/(gift|mothers|combo)/.test(slug)) candidateCol = 'gifts';
      else if (/(earring|hoop|stud|jhumka|bali)/.test(slug)) candidateCol = 'earrings';
      else if (/(bangle|kada)/.test(slug)) candidateCol = 'bangles';
      else if (/(bracelet|cuff|watch)/.test(slug)) candidateCol = 'bracelets';
      else if (/(necklace|pendant|chain|choker|amulet)/.test(slug)) candidateCol = 'necklaces';
      else if (/(ring|band|solitaire)/.test(slug)) candidateCol = 'rings';

      const targetItems = filterCollectionProducts(liveProducts, candidateCol);
      const finalCol = targetItems.length > 0 ? candidateCol : 'anti-tarnish-jewellery';
      return `${SITE_URL}/collections/${finalCol}`;
    };

    // 0. Canonical SEO & Legacy Migration Single-Hop 301 Redirects
    if ((request.method === 'GET' || request.method === 'HEAD') && !url.pathname.startsWith('/api/')) {
      const lowerHost = url.hostname.toLowerCase();
      const isNonCanonicalHost =
        lowerHost === 'satvastones.in' ||
        lowerHost === 'app.satvastones.in' ||
        lowerHost === 'satvastonesjewellery.in' ||
        lowerHost === 'www.satvastonesjewellery.in';

      const policyAliasMap: Record<string, string> = {
        '/saved': '/wishlist',
        '/saved-items': '/wishlist',
        '/returns': '/refund-policy',
        '/return-policy': '/refund-policy',
        '/collections': '/shop',
        '/collections/all': '/shop',
        '/products': '/shop',
        '/product': '/shop',
        '/policies': '/terms-and-conditions',
        '/policies/privacy': '/privacy-policy',
        '/policies/privacy-policy': '/privacy-policy',
        '/policies/returns': '/refund-policy',
        '/policies/refund-policy': '/refund-policy',
        '/policies/shipping': '/shipping-policy',
        '/policies/shipping-policy': '/shipping-policy',
        '/policies/terms': '/terms-and-conditions',
        '/policies/terms-of-service': '/terms-and-conditions',
        '/policies/terms-and-conditions': '/terms-and-conditions',
        '/gifts-for-girlfriend-under-500': '/collections/gifts-for-girlfriend-under-500',
        '/blog': '/journal',
        '/blogs': '/journal',
        '/blog/best-jewelry-gifts-for-girlfriend-under-500':
          '/journal/best-anti-tarnish-jewellery-gifts-for-girlfriend-under-500-india',
        '/blog/top-raksha-bandhan-gifts-for-sister-jewellery-edition':
          '/collections/gifts-for-girlfriend-under-500',
        '/journal/best-affordable-anti-tarnish-waterproof-jewellery-brand-in-india-complete-2026-buyer-s-guide':
          '/affordable-anti-tarnish-jewellery-india',
        '/products/mystery-jewellery-jar': '/collections/mystery-jewellery-jar'
      };

      const hasDuplicateSlash = /\/{2,}/.test(url.pathname);
      const collapsedPath = url.pathname.replace(/\/{2,}/g, '/');
      const cleanPath =
        collapsedPath.length > 1 && collapsedPath.endsWith('/') ? collapsedPath.slice(0, -1) : collapsedPath;
      const lowerCleanPath = cleanPath.toLowerCase();
      const hasTrailingSlash = collapsedPath.length > 1 && collapsedPath.endsWith('/');

      let legacyTarget: string | null = policyAliasMap[lowerCleanPath] || null;
      let stripSearch = false;

      // Legacy /blogs/* or /blog/* -> matching /journal/<slug> or /journal (prevents redirect-to-404 chains)
      if (!legacyTarget && lowerCleanPath.startsWith('/blogs/')) {
        legacyTarget = '/journal';
        stripSearch = true;
      } else if (!legacyTarget && lowerCleanPath.startsWith('/blog/')) {
        const blogSlug = cleanPath.slice('/blog/'.length).trim().toLowerCase();
        const matchesStaticGuide = STATIC_JOURNAL_GUIDES.some((g) => g.slug === blogSlug);
        if (matchesStaticGuide) {
          legacyTarget = `/journal/${blogSlug}`;
        } else if (/(girlfriend|raksha|sister|gift).*500|gift-for-girlfriend|raksha-bandhan-gifts/.test(blogSlug)) {
          legacyTarget = '/journal/best-anti-tarnish-jewellery-gifts-for-girlfriend-under-500-india';
        } else {
          legacyTarget = '/journal';
        }
        stripSearch = true;
      }

      // Legacy old product slugs -> clean new search-friendly slugs (single-hop 301)
      if (!legacyTarget && (lowerCleanPath.startsWith('/products/') || lowerCleanPath.startsWith('/product/'))) {
        const candidateSlug = lowerCleanPath.replace(/^\/products?\//, '').trim();
        const mappedSlug = OLD_PRODUCT_SLUG_REDIRECTS[candidateSlug];
        if (mappedSlug) {
          legacyTarget = mappedSlug.startsWith('/') ? mappedSlug : `/products/${mappedSlug}`;
          stripSearch = true;
        }
      }

      // Legacy /shop?category=..., /shop?style=..., /shop?page=... and /shop/<subpath>
      const mapLegacyCategory = (raw: string): string => {
        const key = raw.toLowerCase().trim();
        if (key.includes('necklace') || key.includes('pendant') || key.includes('chain')) return '/collections/necklaces';
        if (key.includes('earring') || key.includes('hoop') || key.includes('stud') || key.includes('jhumka')) return '/collections/earrings';
        if (key.includes('ring')) return '/collections/rings';
        if (key.includes('bracelet') || key.includes('cuff')) return '/collections/bracelets';
        if (key.includes('bangle') || key.includes('kada')) return '/collections/anti-tarnish-jewellery';
        if (key.includes('hamper')) return '/collections/gift-hampers';
  if (key.includes('gift')) return '/collections/gifts';
        if (key.includes('jar') || key.includes('mystery')) return '/collections/mystery-jewellery-jar';
        return '/collections/anti-tarnish-jewellery';
      };

      if (!legacyTarget && lowerCleanPath === '/shop') {
        const catParam = url.searchParams.get('category');
        const styleParam = url.searchParams.get('style');
        const pageParam = url.searchParams.get('page');
        if (catParam) {
          legacyTarget = mapLegacyCategory(catParam);
          stripSearch = true;
        } else if (styleParam) {
          legacyTarget = '/collections/anti-tarnish-jewellery';
          stripSearch = true;
        } else if (pageParam) {
          legacyTarget = '/shop';
          stripSearch = true;
        }
      } else if (!legacyTarget && lowerCleanPath.startsWith('/shop/')) {
        const sub = lowerCleanPath.slice('/shop/'.length);
        legacyTarget = mapLegacyCategory(sub);
        stripSearch = true;
      }

      if (isNonCanonicalHost || legacyTarget || hasTrailingSlash || hasDuplicateSlash) {
        const targetHost = isNonCanonicalHost ? 'www.satvastones.in' : url.host;
        const targetPath = legacyTarget || cleanPath;
        // Resolve legacy /product/* AND discontinued /products/* (host + trailing slash + slug) in ONE hop
        if (!legacyTarget && (lowerCleanPath.startsWith('/product/') || lowerCleanPath.startsWith('/products/'))) {
          const isSingular = lowerCleanPath.startsWith('/product/');
          const prodSlug = cleanPath.replace(/^\/products?\//i, '').replace(/\/$/, '').trim();
          if (prodSlug) {
            if (isSingular && env.DB) {
              try {
                const exactRow: any = await env.DB.prepare(
                  'SELECT slug FROM products WHERE slug = ? OR id = ? LIMIT 1'
                )
                  .bind(prodSlug, prodSlug)
                  .first();
                if (exactRow?.slug) {
                  return Response.redirect(`${SITE_URL}/products/${exactRow.slug}`, 301);
                }
              } catch {
                /* fall through to known discontinued replacement check */
              }
            }
            const recovered = await resolveDiscontinuedProductRedirect(prodSlug, isSingular);
            if (recovered) {
              return Response.redirect(recovered, 301);
            }
          }
        }
        const targetSearch = stripSearch ? '' : url.search;
        const targetUrl = `https://${targetHost}${targetPath}${targetSearch}`;
        return Response.redirect(targetUrl, 301);
      }
    }

    // Helper: fetch static Astro HTML page directly via /<path>/index.html to avoid Cloudflare Assets 307 redirects
    const fetchStaticAssetClean = async (req: Request): Promise<Response> => {
      const reqUrl = new URL(req.url);
      const hasExtension = /\.[a-z0-9]{1,8}$/i.test(reqUrl.pathname);
      if (!hasExtension && reqUrl.pathname !== '/' && !reqUrl.pathname.endsWith('/')) {
        const indexRes = await env.ASSETS.fetch(new URL(`${reqUrl.pathname}/index.html`, req.url));
        if (indexRes.ok) return indexRes;
      }
      return env.ASSETS.fetch(req);
    };

    // Route /api/* requests to serverless D1 handlers, then normalise CORS.
    if (url.pathname.startsWith('/api/')) {
      // CSRF Defense: reject state-changing browser requests from untrusted origins
      if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(request.method)) {
        const origin = request.headers.get('Origin');
        if (origin && !isAllowedOrigin(origin, request.url)) {
          return jsonError('Forbidden origin.', 403);
        }
      }

      try {
        const isPublicReadCatalog =
          request.method === 'GET' &&
          !request.headers.get('Authorization') &&
          (url.pathname === '/api/products' ||
            url.pathname === '/api/coupons' ||
            url.pathname === '/api/reviews' ||
            (url.pathname === '/api/settings' && url.searchParams.get('scope') === 'categories') ||
            (url.pathname === '/api/blogs' &&
              url.searchParams.get('all') !== '1' &&
              url.searchParams.get('all') !== 'true'));

        if (isPublicReadCatalog) {
          const cachedApiRes = await withEdgeCache(request, ctx, API_PUBLIC_CACHE_CONTROL, true, async () => {
            const apiResponse = await routeApi(request, env, ctx);
            return apiResponse || jsonError('Not Found', 404);
          });
          return applyCorsPolicy(request, cachedApiRes);
        }

        const apiResponse = await routeApi(request, env, ctx);
        if (apiResponse) {
          // Automatically purge edge cache & stream IndexNow pings whenever an admin mutates products or blogs
          if (
            apiResponse.status < 400 &&
            (request.method === 'POST' || request.method === 'PUT' || request.method === 'DELETE')
          ) {
            if (url.pathname === '/api/products' || url.pathname.startsWith('/api/products/')) {
              const slugParam = url.searchParams.get('slug');
              const purgeTargets = [
                '/',
                '/api/products',
                '/shop',
                '/stack-builder',
                '/llms.txt',
                '/llms-full.txt',
                '/anti-tarnish-jewellery-vapi',
                '/anti-tarnish-jewellery-gujarat',
                '/affordable-anti-tarnish-jewellery-india',
                '/sitemap.xml',
                '/feeds/google-merchant.xml',
                '/google-merchant.xml',
                '/feed.xml',
                '/collections/anti-tarnish-jewellery',
                '/collections/anti-tarnish-jewellery-under-250',
                '/collections/daily-wear-anti-tarnish-jewellery',
                '/collections/rings',
                '/collections/necklaces',
                '/collections/bracelets',
                '/collections/earrings',
                '/collections/bangles',
                '/collections/gift-sets',
                '/collections/jewellery-set',
                '/collections/mystery-jewellery-jar',
                '/collections/korean-jewellery',
                '/collections/rings-under-100',
                '/collections/gifts',
              '/collections/gift-hampers',
              '/collections/birthday-gift-hampers',
              '/collections/best-friend-gift-hampers',
              '/collections/gifts-for-girlfriend-under-500',
                '/collections/anti-tarnish-minimal-rings',
                '/collections/bestsellers',
                '/collections/new-arrivals',
                ...(slugParam ? [`/products/${slugParam}`] : [])
              ];
              const indexNowTargets: string[] = ['/', '/shop', '/collections/anti-tarnish-jewellery'];
              if (slugParam) indexNowTargets.push(`/products/${slugParam}`);
              try {
                const cloned = apiResponse.clone();
                const data: any = await cloned.json().catch(() => null);
                const slugsToTouch = [
                  data?.slug,
                  data?.product?.slug,
                  data?.previousSlug,
                  data?.deletedSlug,
                  ...(Array.isArray(data?.deletedSlugs) ? data.deletedSlugs : [])
                ].filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0);
                for (const s of slugsToTouch) {
                  purgeTargets.push(`/products/${s}`);
                  indexNowTargets.push(`/products/${s}`);
                }
                const categoriesToTouch = [
                  data?.product?.category,
                  data?.previousCategory,
                  data?.deletedCategory
                ].filter((c: unknown): c is string => typeof c === 'string' && ALLOWED_CATEGORIES.has(c));
                for (const cat of categoriesToTouch) {
                  indexNowTargets.push(`/collections/${cat}`);
                  if (cat === 'rings') {
                    indexNowTargets.push('/collections/anti-tarnish-minimal-rings', '/collections/rings-under-100');
                  }
                }
                if (Number(data?.product?.pricePaise) > 0 && Number(data?.product?.pricePaise) <= 49900) {
                  indexNowTargets.push('/collections/gifts-for-girlfriend-under-500');
                }
              } catch {
                /* ignore */
              }
              const backgroundJob = Promise.all([
                purgeEdgePaths(url.origin, purgeTargets),
                notifyIndexNow(env, request.url, indexNowTargets)
              ]);
              if (ctx?.waitUntil) ctx.waitUntil(backgroundJob);
            } else if (url.pathname === '/api/blogs' || url.pathname.startsWith('/api/blogs/')) {
              const slugParam = url.searchParams.get('slug');
              const purgeTargets = [
                '/api/blogs',
                '/journal',
                '/sitemap.xml',
                '/llms.txt',
                '/llms-full.txt',
                ...(slugParam ? [`/journal/${slugParam}`] : [])
              ];
              const indexNowTargets: string[] = [];
              try {
                const cloned = apiResponse.clone();
                const data: any = await cloned.json().catch(() => null);
                const currentSlug = typeof data?.blog?.slug === 'string' ? data.blog.slug.trim() : '';
                const currentStatus = String(data?.blog?.status || '');
                const prevSlug = typeof data?.previousSlug === 'string' ? data.previousSlug.trim() : '';
                const prevStatus = String(data?.previousStatus || '');
                const deletedSlug = typeof data?.deletedSlug === 'string' ? data.deletedSlug.trim() : '';
                const deletedStatus = String(data?.deletedStatus || '');

                if (currentSlug) purgeTargets.push(`/journal/${currentSlug}`);
                if (prevSlug) purgeTargets.push(`/journal/${prevSlug}`);
                if (deletedSlug) purgeTargets.push(`/journal/${deletedSlug}`);

                if (request.method === 'DELETE') {
                  const removedSlug = deletedSlug || slugParam || '';
                  if (removedSlug && deletedStatus !== 'draft') {
                    indexNowTargets.push(`/journal/${removedSlug}`, '/journal');
                  }
                } else {
                  if (currentSlug && currentStatus === 'published') {
                    indexNowTargets.push(`/journal/${currentSlug}`, '/journal');
                  }
                  if (prevStatus === 'published' && currentStatus === 'draft') {
                    const unpublishedSlug = prevSlug || currentSlug;
                    if (unpublishedSlug) indexNowTargets.push(`/journal/${unpublishedSlug}`, '/journal');
                  }
                  if (prevSlug && prevStatus === 'published') {
                    indexNowTargets.push(`/journal/${prevSlug}`);
                  }
                }
              } catch {
                /* ignore */
              }
              const backgroundJob = Promise.all([
                purgeEdgePaths(url.origin, purgeTargets),
                notifyIndexNow(env, request.url, indexNowTargets)
              ]);
              if (ctx?.waitUntil) ctx.waitUntil(backgroundJob);
            } else if (url.pathname === '/api/reviews' || url.pathname.startsWith('/api/reviews/')) {
              const reviewPurgeTargets: string[] = ['/api/products', '/api/reviews'];
              try {
                const cloned = apiResponse.clone();
                const data: any = await cloned.json().catch(() => null);
                if (typeof data?.productSlug === 'string' && data.productSlug.trim()) {
                  reviewPurgeTargets.push(`/products/${data.productSlug.trim()}`);
                }
                if (typeof data?.productId === 'string' && data.productId.trim()) {
                  reviewPurgeTargets.push(`/api/reviews?productId=${encodeURIComponent(data.productId.trim())}`);
                }
              } catch {
                /* ignore */
              }
              const purgeJob = purgeEdgePaths(url.origin, reviewPurgeTargets);
              if (ctx?.waitUntil) ctx.waitUntil(purgeJob);
            } else if (url.pathname === '/api/coupons' || url.pathname === '/api/creators') {
              const couponPurgeTargets: string[] = [
                '/api/coupons',
                '/api/coupons?code=SATVA10',
                '/api/coupons?code=STAY10',
                '/api/coupons?code=WELCOME15FREE',
                '/api/coupons?code=FIRSTBUY',
                '/api/coupons?code=FESTIVE15',
                '/api/coupons?code=KHUSH10'
              ];
              try {
                const cloned = apiResponse.clone();
                const data: any = await cloned.json().catch(() => null);
                const cCode = String(data?.code || data?.creator?.couponCode || '').trim();
                if (cCode) {
                  couponPurgeTargets.push(
                    `/api/coupons?code=${encodeURIComponent(cCode.toUpperCase())}`,
                    `/api/coupons?code=${encodeURIComponent(cCode.toLowerCase())}`
                  );
                }
              } catch {
                /* ignore */
              }
              const purgeJob = purgeEdgePaths(url.origin, couponPurgeTargets);
              if (ctx?.waitUntil) ctx.waitUntil(purgeJob);
            } else if (url.pathname === '/api/settings') {
              const settingsPurgeTargets = [
                '/',
                '/shop',
                '/api/settings?scope=categories',
                '/collections/anti-tarnish-jewellery',
                '/collections/anti-tarnish-jewellery-under-250',
                '/collections/daily-wear-anti-tarnish-jewellery',
                '/collections/rings',
                '/collections/necklaces',
                '/collections/bracelets',
                '/collections/earrings',
                '/collections/bangles',
                '/collections/gift-sets',
                '/collections/jewellery-set',
                '/collections/mystery-jewellery-jar',
                '/collections/korean-jewellery',
                '/collections/rings-under-100',
                '/collections/gifts',
              '/collections/gift-hampers',
              '/collections/birthday-gift-hampers',
              '/collections/best-friend-gift-hampers',
              '/collections/gifts-for-girlfriend-under-500',
                '/collections/anti-tarnish-minimal-rings',
                '/collections/bestsellers',
                '/collections/new-arrivals'
              ];
              const purgeJob = purgeEdgePaths(url.origin, settingsPurgeTargets);
              if (ctx?.waitUntil) ctx.waitUntil(purgeJob);
            }
          }
          return applyCorsPolicy(request, apiResponse);
        }
        return applyCorsPolicy(request, jsonError('Not Found', 404));
      } catch {
        return applyCorsPolicy(request, jsonError('Request failed', 500));
      }
    }

    // Redirect legacy /blog to /journal
    if (url.pathname === '/blog' || url.pathname === '/blog/') {
      return Response.redirect(`${SITE_URL}/journal`, 301);
    }

    // 1. Dynamic XML Sitemap directly from live Cloudflare D1 products & blogs (Edge Cached)
    if (url.pathname === '/sitemap.xml' && env.DB) {
      return withEdgeCache(request, ctx, FEED_CACHE_CONTROL, false, async () => {
        const [products, blogs] = await Promise.all([
          loadLivePublishedProducts(env.DB),
          loadLivePublishedBlogs(env.DB)
        ]);
        const xml = generateSitemapXml(products, blogs);
        const lastMod = toHttpDate(computeLatestContentDate(products, blogs));
        const headers: Record<string, string> = {
          'Content-Type': 'application/xml; charset=utf-8',
          'X-Content-Type-Options': 'nosniff'
        };
        if (lastMod) headers['Last-Modified'] = lastMod;
        return new Response(xml, {
          status: 200,
          headers
        });
      });
    }

    // 2. Dynamic Google Merchant Center XML Product Feed directly from live Cloudflare D1 (Edge Cached)
    if (
      url.pathname === '/feeds/google-merchant.xml' ||
      url.pathname === '/google-merchant.xml' ||
      url.pathname === '/feed.xml'
    ) {
      return withEdgeCache(request, ctx, FEED_CACHE_CONTROL, false, async () => {
        const [products, pricingConfig] = await Promise.all([
          env.DB ? loadLivePublishedProducts(env.DB) : Promise.resolve([]),
          loadLivePricingConfig(env.DB, env)
        ]);
        const xml = generateGoogleMerchantFeedXml(products, pricingConfig);
        return new Response(xml, {
          status: 200,
          headers: {
            'Content-Type': 'application/xml; charset=utf-8',
            'X-Content-Type-Options': 'nosniff'
          }
        });
      });
    }

    // 2b. Dynamic /llms.txt & /llms-full.txt directly from live Cloudflare D1 (GEO for ChatGPT, Perplexity, Claude, Gemini)
    if ((url.pathname === '/llms.txt' || url.pathname === '/llms-full.txt') && env.DB) {
      return withEdgeCache(request, ctx, FEED_CACHE_CONTROL, false, async () => {
        const [products, blogs] = await Promise.all([
          loadLivePublishedProducts(env.DB),
          loadLivePublishedBlogs(env.DB)
        ]);
        const body =
          url.pathname === '/llms-full.txt'
            ? generateLlmsFullTxt(products, blogs)
            : generateLlmsTxt(products, blogs);
        return new Response(body, {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'X-Content-Type-Options': 'nosniff'
          }
        });
      });
    }

    // 2.5 Legacy singular /product/* URLs (MongoDB IDs & old slugs from previous storefront) -> Single-hop 301
    if (url.pathname.startsWith('/product/')) {
      const slug = url.pathname.replace('/product/', '').replace(/\/$/, '').trim();
      if (!slug) {
        return Response.redirect(`${SITE_URL}/collections/anti-tarnish-jewellery`, 301);
      }
      if (env.DB) {
        try {
          const exactRow: any = await env.DB.prepare(
            'SELECT slug FROM products WHERE slug = ? OR id = ? LIMIT 1'
          )
            .bind(slug, slug)
            .first();
          if (exactRow?.slug) {
            return Response.redirect(`${SITE_URL}/products/${exactRow.slug}`, 301);
          }
        } catch {
          /* fall through to smart category redirect */
        }
      }
      const recovered = await resolveDiscontinuedProductRedirect(slug, true);
      if (recovered) {
        return Response.redirect(recovered, 301);
      }
      return render404Response(request, env);
    }

    // 3. Dynamic Product Detail Page (PDP) resolution from Cloudflare D1 (Edge Cached for 200 OK only)
    // If a discontinued/legacy jewellery product slug is requested, 301 redirect to its live replacement or
    // closest populated collection to recover PageRank instead of accumulating 404s.
    if (url.pathname.startsWith('/products/')) {
      const slug = url.pathname.replace('/products/', '').replace(/\/$/, '').trim();
      if (slug && env.DB) {
        return withEdgeCache(request, ctx, HTML_CACHE_CONTROL, false, async () => {
        try {
          const row: any = await env.DB.prepare(
            'SELECT * FROM products WHERE slug = ? OR id = ? LIMIT 1'
          )
            .bind(slug, slug)
            .first();

          if (!row) {
            const recovered = await resolveDiscontinuedProductRedirect(slug, false);
            if (recovered) {
              return Response.redirect(recovered, 301);
            }
            return render404Response(request, env);
          }

          let meta: Record<string, any> = {};
          try {
            const metaRow: any = await env.DB.prepare(
              'SELECT meta_json FROM product_meta WHERE product_id = ? LIMIT 1'
            )
              .bind(row.id)
              .first();
            if (metaRow?.meta_json) {
              const parsed = JSON.parse(metaRow.meta_json);
              if (parsed && typeof parsed === 'object') meta = parsed;
            }
          } catch {
            /* product_meta is optional */
          }

          if (meta.isPublished === false) {
            const recovered = await resolveDiscontinuedProductRedirect(slug, false);
            if (recovered) {
              return Response.redirect(recovered, 301);
            }
            return render404Response(request, env);
          }

          const templateReqUrl = new URL('/products/aura-herringbone-snake-chain/index.html', request.url);
          const templateRes = await env.ASSETS.fetch(templateReqUrl);

          if (!templateRes.ok) {
            return new Response('Product template unavailable.', { status: 502 });
          }

          let html = await templateRes.text();

          const name = escapeHtml(row.name || 'Satvastones Piece');
          const rawName = String(row.name || 'Satvastones Piece');
          const rawSku = String(row.sku || `SAT-${row.id}`);
          const rawDescription = getHonestProductDescription(
            rawName,
            String(row.headline || ''),
            String(row.description || '')
          );
          const pricePaise = Number(row.price_paise) || 0;
          const compareAtPricePaise = row.compare_at_price_paise ? Number(row.compare_at_price_paise) : null;
          const lowestPrice30dPaise = await getLowest30DayPriceForProduct(env.DB, String(row.id), pricePaise);
          const compliantPricing = resolveCompliantPricing({
            pricePaise,
            compareAtPricePaise,
            lowestPrice30dPaise
          });
          const priceRupees = Math.round(pricePaise / 100);
          const compareRupees = compliantPricing.compareAtPricePaise ? Math.round(compliantPricing.compareAtPricePaise / 100) : null;
          const lowest30dRupees = Math.round(compliantPricing.lowestPrice30dPaise / 100);
          const discountPercent = compliantPricing.hasReal30dDiscount ? compliantPricing.realSavePercent : 0;
          const rawImageUrl = safeHttpUrl(row.image_url, FALLBACK_IMAGE);
          const imageUrl = escapeHtml(rawImageUrl);
          const headline = escapeHtml(row.headline || rawName);
          const description = escapeHtml(rawDescription);
          const sku = escapeHtml(rawSku);
          const slugValue = escapeHtml(row.slug || '');
          const idValue = escapeHtml(row.id || '');
          const category =
            typeof row.category === 'string' && ALLOWED_CATEGORIES.has(row.category) ? row.category : 'necklaces';
          const safeSlug =
            String(row.slug || slug || '')
              .toLowerCase()
              .replace(/[^a-z0-9-]/g, '') || slugValue;

          const seoResult = buildProductSeoMeta({
            name: rawName,
            description: rawDescription,
            category,
            pricePaise,
            material: String(row.material || ''),
            finish: String(row.finish || ''),
            customSeoTitle: typeof meta.seoTitle === 'string' ? meta.seoTitle : '',
            customSeoDescription: typeof meta.seoDescription === 'string' ? meta.seoDescription : ''
          });
          const materialSpec = seoResult.materialSpec;
          const materialRaw = materialSpec.displayMaterial;
          const finishRaw = String(
            row.finish ||
              (materialSpec.isOxidized
                ? 'Oxidized Silver-Tone Finish'
                : materialSpec.isSilverOnly
                  ? 'Silver-Tone Finish'
                  : 'Gold-Tone Finish')
          );
          const material = escapeHtml(materialRaw);
          const finish = escapeHtml(finishRaw);
          const dimensions = typeof meta.dimensions === 'string' ? escapeHtml(meta.dimensions.trim()) : '';
          const weightGrams = Number(meta.weightGrams) > 0 ? Number(meta.weightGrams) : 0;
          const warranty = typeof meta.warranty === 'string' ? escapeHtml(meta.warranty.trim()) : '';
          const careInstructions = Array.isArray(meta.careInstructions)
            ? meta.careInstructions
                .filter((tip: unknown) => typeof tip === 'string' && tip.trim())
                .slice(0, 12)
                .map((tip: string) => escapeHtml(tip.trim()))
            : [];

          let gallery: Array<{ url: string; alt: string }> = [];
          try {
            const parsedGallery = Array.isArray(row.gallery_json)
              ? row.gallery_json
              : JSON.parse(row.gallery_json || '[]');
            gallery = (Array.isArray(parsedGallery) ? parsedGallery : [])
              .filter((img: any) => img && typeof img.url === 'string' && img.url)
              .slice(0, 8)
              .map((img: any, index: number) => ({
                url: safeHttpUrl(img.url, FALLBACK_IMAGE),
                alt: String(img.alt || `${rawName} image ${index + 1}`)
              }));
          } catch {
            /* malformed gallery_json falls back to the hero shot */
          }
          // Never keep the mock Unsplash fallback alongside real uploaded images.
          const realGallery = gallery.filter((img) => !img.url.includes('photo-1599643478518-a784e5dc4c8f'));
          if (realGallery.length) {
            gallery = realGallery;
          }
          if (!gallery.length) {
            gallery = [{ url: rawImageUrl, alt: rawName }];
          }
          // If row.image_url is the mock fallback but gallery has a real image, promote the real image.
          const effectiveRawImageUrl =
            rawImageUrl.includes('photo-1599643478518-a784e5dc4c8f') && realGallery.length
              ? realGallery[0].url
              : rawImageUrl;
          const effectiveImageUrl = escapeHtml(effectiveRawImageUrl);

          const lowerNameDesc = `${rawName} ${rawDescription}`.toLowerCase();
          const isHoopOrBali =
            category === 'earrings' &&
            (lowerNameDesc.includes('hoop') ||
              lowerNameDesc.includes('bali') ||
              lowerNameDesc.includes('huggie') ||
              lowerNameDesc.includes('ring') ||
              lowerNameDesc.includes('cuff'));

          const priceText = `₹${priceRupees.toLocaleString('en-IN')}`;
          const isSilverFinish = materialSpec.isSilverOnly;
          const finalRawTitle = seoResult.title;
          const title = escapeHtml(finalRawTitle);
          const finalRawDesc = seoResult.description;
          const seoDescription = escapeHtml(finalRawDesc);

          html = html.replace(/<title>.*?<\/title>/, () => `<title>${title}</title>`);
          html = html.replace(/<meta name="title" content=".*?">/, () => `<meta name="title" content="${title}">`);
          html = html.replace(
            /<meta name="description" content=".*?">/,
            () => `<meta name="description" content="${seoDescription}">`
          );
          html = html.replace(/<meta name="thumbnail" content=".*?">/, () => `<meta name="thumbnail" content="${effectiveImageUrl}">`);
          html = html.replace(/<meta property="og:type" content=".*?">/, () => `<meta property="og:type" content="product">`);
          html = html.replace(/<meta property="og:title" content=".*?">/, () => `<meta property="og:title" content="${title}">`);
          html = html.replace(/<meta property="twitter:title" content=".*?">/, () => `<meta property="twitter:title" content="${title}">`);
          html = html.replace(
            /<meta property="og:description" content=".*?">/,
            () => `<meta property="og:description" content="${seoDescription}">`
          );
          html = html.replace(
            /<meta property="twitter:description" content=".*?">/,
            () => `<meta property="twitter:description" content="${seoDescription}">`
          );
          html = html.replace(
            /<meta property="og:image" content=".*?">/,
            () => `<meta property="og:image" content="${effectiveImageUrl}">`
          );
          html = html.replace(
            /<meta property="og:image:secure_url" content=".*?">/,
            () => `<meta property="og:image:secure_url" content="${effectiveImageUrl}">`
          );
          html = html.replace(
            /<meta property="og:image:alt" content=".*?">/,
            () => `<meta property="og:image:alt" content="${title}">`
          );
          html = html.replace(
            /<meta property="twitter:image" content=".*?">/,
            () => `<meta property="twitter:image" content="${effectiveImageUrl}">`
          );
          html = html.replace(
            /<meta property="twitter:image:alt" content=".*?">/,
            () => `<meta property="twitter:image:alt" content="${title}">`
          );

          // Product title, live price, matching discount math & shipping note in DOM
          html = html.replace(/Aura Herringbone Snake Chain/g, () => name);
          html = html.replace(/SAT-NK-001/g, () => sku);
          html = html.replace(
            /(<span[^>]*data-pdp-price[^>]*>)[\s\S]*?(<\/span>)/,
            (_m, o: string, c: string) => `${o}₹${priceRupees.toLocaleString('en-IN')}${c}`
          );
          if (compareRupees && compareRupees > priceRupees) {
            html = html.replace(
              /(<span[^>]*data-pdp-compare-wrap[^>]*>)[\s\S]*?(<\/span>)/,
              (_m, o: string, c: string) => `${o}MRP <del data-pdp-compare>₹${compareRupees.toLocaleString('en-IN')}</del>${c}`
            );
          } else {
            html = html.replace(/<span[^>]*data-pdp-compare-wrap[^>]*>[\s\S]*?<\/span>/g, '');
          }
          if (compliantPricing.hasMrp || compliantPricing.hasReal30dDiscount) {
            html = html.replace(
              /(<p[^>]*data-pdp-lowest-30d[^>]*>)[\s\S]*?(<\/p>)/,
              (_m, o: string, c: string) =>
                `${o.replace(/\bhidden\b/g, '')}Lowest price in last 30 days: <strong class="font-semibold text-[#1B1C1B]">₹${lowest30dRupees.toLocaleString('en-IN')}</strong> <span class="text-[#6E6067]">(verified from dated price records)</span>${c}`
            );
          } else {
            html = html.replace(/<p[^>]*data-pdp-lowest-30d[^>]*>[\s\S]*?<\/p>/g, '');
          }
          if (discountPercent > 0) {
            html = html.replace(
              /(<span[^>]*data-pdp-discount[^>]*>)[\s\S]*?(<\/span>)/,
              (_m, o: string, c: string) => `${o}Save ${discountPercent}% vs 30-day low${c}`
            );
            html = html.replace(
              /(<span[^>]*data-pdp-img-discount[^>]*>)[\s\S]*?(<\/span>)/,
              (_m, o: string, c: string) => `${o}Save ${discountPercent}%${c}`
            );
          } else {
            html = html.replace(/<span[^>]*data-pdp-discount[^>]*>[\s\S]*?<\/span>/g, '');
            html = html.replace(/<span[^>]*data-pdp-img-discount[^>]*>[\s\S]*?<\/span>/g, '');
          }
          html = html.replace(
            /(<p[^>]*data-pdp-sticky-price[^>]*>)[\s\S]*?(<\/p>)/,
            (_m, o: string, c: string) => `${o}₹${priceRupees.toLocaleString('en-IN')}${c}`
          );
          const pdpShipMsg =
            pricePaise >= 79900
              ? 'Free prepaid express shipping included'
              : `Free prepaid shipping ₹799+ (add ₹${Math.round((79900 - pricePaise) / 100).toLocaleString('en-IN')})`;
          html = html.replace(
            /(<p[^>]*data-pdp-shipping-note[^>]*>)[\s\S]*?(<\/p>)/,
            (_m, o: string, c: string) => `${o}${pdpShipMsg} · 7-day size exchange · Drawstring pouch included${c}`
          );
          const pdpSwatchHex = materialSpec.isSilverOnly
            ? '#cfd3d8'
            : /\brose[- ]?gold\b/i.test(`${rawName} ${finishRaw}`)
              ? '#d9a594'
              : '#e2cc8c';
          const pdpFitText =
            category === 'rings' && /\badjustable|open|wrap\b/i.test(`${rawName} ${dimensions}`)
              ? 'Adjustable · Fits Indian sizes 6–12'
              : dimensions
                ? dimensions.split(';')[0].trim()
                : 'Comfort Free Size';
          html = replaceBalancedDiv(
            html,
            /<div[^>]*data-pdp-finish-fit[^>]*>/,
            `<div class="flex items-center gap-2.5"><span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[#121212]/45 p-[2px]" aria-hidden="true"><span class="h-full w-full rounded-full" style="background:${pdpSwatchHex}"></span></span><span><strong class="font-semibold">Finish:</strong> <span>${finish}</span></span></div><span class="rounded-full border border-[#dcdcdc] bg-white px-2.5 py-0.5 text-[12px] font-medium text-[#121212]">${pdpFitText}</span>`
          );

          // Replace primary hero image & any template Unsplash URLs (matching both & and &amp;)
          const heroImgUrl = escapeHtml(gallery[0]?.url || effectiveRawImageUrl);
          const heroImgAlt = escapeHtml(gallery[0]?.alt || rawName);
          html = html.replace(
            /<img([^>]*id="pdp-main-image"[^>]*)>/,
            (_match, attrs: string) => {
              const updated = attrs
                .replace(/\bsrc="[^"]*"/, `src="${heroImgUrl}"`)
                .replace(/\balt="[^"]*"/, `alt="${heroImgAlt}"`);
              return `<img${updated}>`;
            }
          );
          html = html.replace(
            /https:\/\/images\.unsplash\.com\/photo-1599643478518-a784e5dc4c8f\?auto=format(?:&amp;|&)fit=crop(?:&amp;|&)w=1000(?:&amp;|&)q=80/g,
            () => heroImgUrl
          );
          html = html.replace(
            /https:\/\/images\.unsplash\.com\/photo-1599643478518-a784e5dc4c8f\?auto=format(?:&amp;|&)fit=crop(?:&amp;|&)w=800(?:&amp;|&)q=80/g,
            () => heroImgUrl
          );
          html = html.replace(
            /https:\/\/images\.unsplash\.com\/photo-1602173574767-37ac01994b2a\?auto=format(?:&amp;|&)fit=crop(?:&amp;|&)w=1000(?:&amp;|&)q=80/g,
            () => heroImgUrl
          );

          // Headline & description
          html = html.replace(
            /Silky smooth liquid gold finish that lays flush against your collarbone/g,
            () => headline
          );
          html = html.replace(
            /(<p[^>]*data-pdp-description[^>]*>)[\s\S]*?(<\/p>)/,
            (_m, open: string, close: string) => `${open}${description}${close}`
          );

          // PDP add-to-bag dataset
          html = html.replace(/data-product-id="[^"]*"/g, () => `data-product-id="${idValue}"`);
          html = html.replace(/data-product-name="[^"]*"/g, () => `data-product-name="${name}"`);
          html = html.replace(/data-product-slug="[^"]*"/g, () => `data-product-slug="${slugValue}"`);
          html = html.replace(/data-product-price="[^"]*"/g, () => `data-product-price="${pricePaise}"`);
          html = html.replace(/data-product-image="[^"]*"/g, () => `data-product-image="${heroImgUrl}"`);
          if (Number(row.in_stock) === 0) {
            html = html.replace(
              /<button[^>]*id="pdp-add-to-cart"[^>]*>[\s\S]*?<\/button>/,
              `<button id="pdp-add-to-cart" type="button" data-product-id="${idValue}" data-product-name="${name}" data-product-slug="${slugValue}" data-product-price="${pricePaise}" data-product-image="${heroImgUrl}" data-in-stock="false" disabled class="flex h-12 flex-1 cursor-not-allowed items-center justify-center rounded-lg border border-[#d8d8d8] bg-[#e6e6e6] px-5 text-[14px] font-semibold text-[#3a3a3a]">Out of Stock</button>`
            );
            html = html.replace(
              /<a[^>]*id="pdp-buy-now"[^>]*>[\s\S]*?<\/a>/,
              '<button id="pdp-buy-now" type="button" disabled class="mt-2.5 flex h-12 w-full cursor-not-allowed items-center justify-center rounded-lg border border-[#d8d8d8] bg-[#f4f4f4] px-5 text-[14px] font-semibold text-[#4a4a4a]">Currently Out of Stock</button>'
            );
            html = html.replace(
              /<button[^>]*id="sticky-add-btn"[^>]*>[\s\S]*?<\/button>/,
              '<button id="sticky-add-btn" type="button" disabled class="flex h-11 cursor-not-allowed items-center justify-center rounded-lg border border-[#d8d8d8] bg-[#e6e6e6] text-[13px] font-semibold text-[#3a3a3a]">Out of Stock</button>'
            );
            html = html.replace(
              /<a[^>]*id="pdp-sticky-buy-btn"[^>]*>[\s\S]*?<\/a>/,
              '<button id="pdp-sticky-buy-btn" type="button" disabled class="flex h-11 cursor-not-allowed items-center justify-center rounded-lg border border-[#d8d8d8] bg-[#f4f4f4] text-[13px] font-semibold text-[#4a4a4a]">Unavailable</button>'
            );
          }

          // Category breadcrumb & View All link (without mutating header/footer navigation links)
          const catDisplay = category
            .split('-')
            .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
            .join(' ');
          html = html.replace(
            /(<a[^>]*data-pdp-category-crumb[^>]*>)[\s\S]*?(<\/a>)/,
            (_m, o: string, c: string) =>
              `${o.replace(/\/collections\/[^"]+/, `/collections/${category}`)}${escapeHtml(catDisplay)}${c}`
          );
          html = html.replace(
            /(<a[^>]*data-pdp-related-all[^>]*>)[\s\S]*?(<\/a>)/,
            (_m, o: string, c: string) => `${o.replace(/\/collections\/[^"]+/, `/collections/${category}`)}${c}`
          );
          html = html.replace(/\/products\/aura-herringbone-snake-chain/g, () => `/products/${safeSlug}`);

          // Material & craftsmanship
          const originDisplay = escapeHtml(String(meta.countryOfOrigin || 'India'));
          const specRows = [
            `<li><strong class="font-medium text-[#14110f]">Core metal:</strong> ${material}</li>`,
            `<li><strong class="font-medium text-[#14110f]">Finish:</strong> ${finish}</li>`,
            dimensions
              ? `<li><strong class="font-medium text-[#14110f]">Dimensions:</strong> ${dimensions}</li>`
              : '',
            weightGrams
              ? `<li><strong class="font-medium text-[#121212]">Weight:</strong> ${weightGrams} grams</li>`
              : '',
            warranty
              ? `<li><strong class="font-medium text-[#121212]">Warranty:</strong> ${warranty}</li>`
              : '',
            `<li><strong class="font-medium text-[#121212]">Guarantee:</strong> No material, colour, or shine guarantee (keep away from water, sweat &amp; perfume)</li>`,
            `<li><strong class="font-medium text-[#121212]">Country of origin:</strong> ${originDisplay} (100% India-sourced; no imported items)</li>`,
            `<li><strong class="font-medium text-[#121212]">Expiry / Best before:</strong> Not Applicable (Non-perishable fashion jewellery)</li>`,
            `<li><strong class="font-medium text-[#121212]">Packed &amp; marketed by:</strong> Satvastones Jewellery (Anirudh A Verma), Chala, Vapi, Gujarat 396191</li>`
          ].join('');
          html = html.replace(
            /(<ul[^>]*data-pdp-specs[^>]*>)[\s\S]*?(<\/ul>)/,
            (_m, open: string, close: string) => `${open}${specRows}${close}`
          );

          const quickSpecRows = [
            `<tr><th scope="row" class="w-[40%] bg-[#faf7f4] px-3.5 py-2.5 font-medium text-[#121212]">Material &amp; Finish</th><td class="px-3.5 py-2.5 text-[#555555]">${material} · ${finish}</td></tr>`,
            `<tr><th scope="row" class="bg-[#faf7f4] px-3.5 py-2.5 font-medium text-[#121212]">Country of Origin</th><td class="px-3.5 py-2.5 text-[#555555]">${originDisplay} (Sourced &amp; packed in India; no imported items)</td></tr>`,
            `<tr><th scope="row" class="bg-[#faf7f4] px-3.5 py-2.5 font-medium text-[#121212]">Expiry / Best Before</th><td class="px-3.5 py-2.5 text-[#555555]">Not Applicable (Non-perishable fashion jewellery)</td></tr>`,
            `<tr><th scope="row" class="bg-[#faf7f4] px-3.5 py-2.5 font-medium text-[#121212]">Return &amp; Refund</th><td class="px-3.5 py-2.5 text-[#555555]">7-day size exchange on unused pieces; 48h transit damage replacement with unboxing video; no cash refund after dispatch (<a href="/refund-policy" class="underline">Policy</a>)</td></tr>`,
            `<tr><th scope="row" class="bg-[#faf7f4] px-3.5 py-2.5 font-medium text-[#121212]">Warranty / Care</th><td class="px-3.5 py-2.5 text-[#555555]">No material, colour, or shine warranty. Keep away from water, sweat &amp; perfume (<a href="/policies/warranty" class="underline">Terms</a>)</td></tr>`,
            `<tr><th scope="row" class="bg-[#faf7f4] px-3.5 py-2.5 font-medium text-[#121212]">Delivery &amp; Charges</th><td class="px-3.5 py-2.5 text-[#555555]">Ships in 24 to 48 hours from Vapi (2–4 days Pan-India); ${pricePaise >= 79900 ? 'Free Prepaid Express Included' : 'Free Prepaid ₹799+ (₹49 below ₹799)'}; optional ₹69 Fast Air (<a href="/shipping-policy" class="underline">Shipping</a>)</td></tr>`,
            `<tr><th scope="row" class="bg-[#faf7f4] px-3.5 py-2.5 font-medium text-[#121212]">Payment Methods</th><td class="px-3.5 py-2.5 text-[#555555]">100% Prepaid: UPI (GPay, PhonePe, Paytm, BHIM), Cards, NetBanking &amp; Wallets via Razorpay</td></tr>`,
            `<tr><th scope="row" class="bg-[#faf7f4] px-3.5 py-2.5 font-medium text-[#121212]">Seller &amp; GSTIN</th><td class="px-3.5 py-2.5 text-[#121212]">Satvastones Jewellery (Proprietor: Anirudh A Verma), Chala, Vapi, Gujarat 396191 · <span class="font-code">24DDAPV4074H1ZF</span></td></tr>`
          ].join('');
          html = html.replace(
            /(<tbody[^>]*data-pdp-quick-specs[^>]*>)[\s\S]*?(<\/tbody>)/,
            (_m, open: string, close: string) => `${open}${quickSpecRows}${close}`
          );

          if (careInstructions.length) {
            const careRows = careInstructions.map((tip) => `<li>${tip}</li>`).join('');
            html = html.replace(
              /(<ul[^>]*data-pdp-care[^>]*>)[\s\S]*?(<\/ul>)/,
              (_m, open: string, close: string) => `${open}${careRows}${close}`
            );
          }

          // Gallery thumbnails and counter
          const thumbTag = html.match(/<div[^>]*data-pdp-thumbs[^>]*>/)?.[0] || '';
          const thumbCid = (thumbTag.match(/data-astro-cid-[a-z0-9]+/) || [''])[0];
          const cidAttr = thumbCid ? ` ${thumbCid}` : '';
          const thumbMarkup = gallery
            .map(
              (img, index) =>
                `<button type="button" data-img-src="${escapeHtml(img.url)}" data-img-alt="${escapeHtml(
                  img.alt
                )}" data-active="${index === 0 ? 'true' : 'false'}" class="pdp-thumb aspect-[4/5] cursor-pointer overflow-hidden rounded-lg border border-transparent bg-[#f6f6f6] transition-opacity hover:opacity-80" aria-label="View image ${index + 1} of ${name}"${cidAttr}><img src="${escapeHtml(
                  img.url
                )}" alt="${escapeHtml(img.alt)}" width="200" height="250" loading="lazy" decoding="async" class="h-full w-full object-cover" /></button>`
            )
            .join('');
          html = html.replace(
            /(<div[^>]*data-pdp-thumbs[^>]*>)[\s\S]*?(<\/div>)/,
            (_m, open: string, close: string) => `${open}${thumbMarkup}${close}`
          );
          html = html.replace(
            /(<span[^>]*data-pdp-counter[^>]*>)[\s\S]*?(<\/span>)/,
            (_m, open: string, close: string) =>
              `${open}01 / ${String(gallery.length).padStart(2, '0')}${close}`
          );
          html = html.replace(
            /(<span[^>]*id="pdp-lb-counter"[^>]*>)[\s\S]*?(<\/span>)/,
            (_m, open: string, close: string) =>
              `${open}01 / ${String(gallery.length).padStart(2, '0')}${close}`
          );
          html = html.replace(
            /<img([^>]*id="pdp-lb-img"[^>]*)>/,
            (_match, attrs: string) => {
              const updated = attrs
                .replace(/\bsrc="[^"]*"/, `src="${heroImgUrl}"`)
                .replace(/\balt="[^"]*"/, `alt="${heroImgAlt}"`);
              return `<img${updated}>`;
            }
          );
          const lbThumbMarkup = gallery
            .map(
              (img, index) =>
                `<button type="button" data-lb-thumb-idx="${index}" data-lb-src="${escapeHtml(
                  img.url
                )}" data-lb-alt="${escapeHtml(
                  img.alt || rawName
                )}" aria-label="View photo ${index + 1} of ${gallery.length}" class="lb-thumb h-14 w-12 shrink-0 cursor-pointer overflow-hidden rounded-lg border-2 border-transparent opacity-65 transition-opacity hover:opacity-100"><img src="${escapeHtml(
                  img.url
                )}" alt="${escapeHtml(
                  img.alt || `${rawName} preview ${index + 1}`
                )}" width="80" height="100" class="h-full w-full object-cover" /></button>`
            )
            .join('');
          html = replaceBalancedDiv(html, /<div[^>]*data-pdp-lb-thumbs[^>]*>/, lbThumbMarkup);

          // Structured data & live D1 reviews + related/bundle hydration: zero mock 404 links & zero fake reviews
          let liveProductReviews: Array<{
            id: string;
            authorName: string;
            city: string;
            rating: number;
            title: string;
            content: string;
            verifiedBuyer: boolean;
            date: string;
            createdAt: number;
          }> = [];
          try {
            const revRes = await env.DB.prepare(
              `SELECT id, author_name, city, rating, title, content, verified_buyer, created_at
               FROM reviews
               WHERE product_id = ? AND status = 'APPROVED'
               ORDER BY created_at DESC
               LIMIT 25`
            )
              .bind(String(row.id))
              .all();
            liveProductReviews = (revRes.results || []).map((r: any) => {
              const createdAt = Number(r.created_at) || Date.now();
              return {
                id: String(r.id),
                authorName: String(r.author_name || 'Verified Customer'),
                city: String(r.city || 'India'),
                rating: Math.min(5, Math.max(1, Number(r.rating) || 5)),
                title: String(r.title || 'Customer review'),
                content: String(r.content || ''),
                verifiedBuyer: Boolean(r.verified_buyer),
                date: new Intl.DateTimeFormat('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric'
                }).format(new Date(createdAt)),
                createdAt
              };
            });
          } catch {
            /* reviews table optional */
          }

          // Strict honesty rule: ONLY emit rating / reviewCount when real APPROVED rows exist in D1.
          // Never fall back to stale product_meta rating/reviewCount.
          let ratingValue = 0;
          let reviewCount = 0;
          if (liveProductReviews.length > 0) {
            const sum = liveProductReviews.reduce((acc, r) => acc + r.rating, 0);
            ratingValue = Math.round((sum / liveProductReviews.length) * 10) / 10;
            reviewCount = liveProductReviews.length;
          }

          // Do NOT mutate <astro-island props> for ProductReviews without rewriting its
          // pre-rendered inner HTML (mismatch triggers React #418 hydration error and breaks
          // the "Write a Review" button). ProductReviews fetches live D1 reviews in useEffect,
          // and JSON-LD above already serves live reviews & aggregateRating to search engines.

          const nextYearDate = new Date();
          nextYearDate.setFullYear(nextYearDate.getFullYear() + 1);
          const priceValidUntil = nextYearDate.toISOString().slice(0, 10);

          // Hydrate category-specific badges & key feature bullets honestly (no unproven claims)
          const metalFinishLabel = materialSpec.badgeLabel;
          const pdpBadgesHtml =
            category === 'earrings'
              ? `<span class="rounded-full bg-[#faf7f4] px-3 py-1 text-[10px] font-medium uppercase tracking-[0.12em] text-[#4a090c]">${escapeHtml(metalFinishLabel)}</span><span class="rounded-full border border-[#e6e6e6] bg-white px-3 py-1 text-[10px] font-medium uppercase tracking-[0.12em] text-[#121212]">${isHoopOrBali ? 'Everyday Hoop' : `Daily Wear · ₹${priceRupees.toLocaleString('en-IN')}`}</span>`
              : category === 'rings'
                ? `<span class="rounded-full bg-[#faf7f4] px-3 py-1 text-[10px] font-medium uppercase tracking-[0.12em] text-[#4a090c]">${escapeHtml(metalFinishLabel)}</span><span class="rounded-full border border-[#e6e6e6] bg-white px-3 py-1 text-[10px] font-medium uppercase tracking-[0.12em] text-[#121212]">Daily Wear · ₹${priceRupees.toLocaleString('en-IN')}</span>`
                : `<span class="rounded-full bg-[#faf7f4] px-3 py-1 text-[10px] font-medium uppercase tracking-[0.12em] text-[#4a090c]">${escapeHtml(metalFinishLabel)}</span><span class="rounded-full border border-[#e6e6e6] bg-white px-3 py-1 text-[10px] font-medium uppercase tracking-[0.12em] text-[#121212]">Everyday Finish</span>`;
          html = replaceBalancedDiv(html, /<div[^>]*data-pdp-badges[^>]*>/, pdpBadgesHtml);

          if (category === 'mystery-jewellery-jar' || /hamper|gift|jar|box/i.test(`${category} ${safeSlug} ${name}`)) {
            html = html.replace(
              /(id="hamper-customizer-box"[^>]*\bclass=")\s*hidden\s+/g,
              '$1'
            );
          }

          if (category === 'earrings') {
            const earringHighlights = `<li class="flex gap-2.5"><span class="mt-0.5 font-semibold text-[#4a090c]" aria-hidden="true">✓</span><span><strong class="block font-medium text-[#121212]">Polished Everyday Finish</strong>Good quality, neat look — never dull out of the box</span></li><li class="flex gap-2.5"><span class="mt-0.5 font-semibold text-[#4a090c]" aria-hidden="true">✓</span><span><strong class="block font-medium text-[#121212]">${isHoopOrBali ? 'Everyday Hoops' : `${escapeHtml(metalFinishLabel)}`}</strong>Value pricing at ₹${priceRupees.toLocaleString('en-IN')}</span></li><li class="flex gap-2.5"><span class="mt-0.5 font-semibold text-[#4a090c]" aria-hidden="true">✓</span><span><strong class="block font-medium text-[#121212]">No Material or Colour Guarantee</strong>Keep away from water, sweat &amp; perfume</span></li><li class="flex gap-2.5"><span class="mt-0.5 font-semibold text-[#4a090c]" aria-hidden="true">✓</span><span><strong class="block font-medium text-[#121212]">15% Off 2+ (Prepaid)</strong>Free shipping ₹799+ after discounts · UPI & Razorpay</span></li>`;
            html = html.replace(
              /(<ul[^>]*data-pdp-highlights[^>]*>)[\s\S]*?(<\/ul>)/,
              (_m, o: string, c: string) => `${o}${earringHighlights}${c}`
            );
          } else if (category === 'rings') {
            const ringHighlights = `<li class="flex gap-2.5"><span class="mt-0.5 font-semibold text-[#4a090c]" aria-hidden="true">✓</span><span><strong class="block font-medium text-[#121212]">${escapeHtml(metalFinishLabel)}</strong>Polished everyday look at ₹${priceRupees.toLocaleString('en-IN')}</span></li><li class="flex gap-2.5"><span class="mt-0.5 font-semibold text-[#4a090c]" aria-hidden="true">✓</span><span><strong class="block font-medium text-[#121212]">No Material or Colour Guarantee</strong>Keep away from water, sweat &amp; perfume</span></li><li class="flex gap-2.5"><span class="mt-0.5 font-semibold text-[#4a090c]" aria-hidden="true">✓</span><span><strong class="block font-medium text-[#121212]">15% Off 2+ (Prepaid)</strong>Free shipping ₹799+ after discounts · UPI & Razorpay</span></li><li class="flex gap-2.5"><span class="mt-0.5 font-semibold text-[#4a090c]" aria-hidden="true">✓</span><span><strong class="block font-medium text-[#121212]">7-Day Size Exchange</strong>Sheer drawstring pouch included</span></li>`;
            html = html.replace(
              /(<ul[^>]*data-pdp-highlights[^>]*>)[\s\S]*?(<\/ul>)/,
              (_m, o: string, c: string) => `${o}${ringHighlights}${c}`
            );
          }

          // Hydrate Buy Box rating block honestly (only display stars when verified reviews exist)
          const ratingMarkup =
            Number.isFinite(ratingValue) && ratingValue > 0 && reviewCount > 0
              ? `<a href="#reviews" class="flex items-center gap-1.5" aria-label="Read verified customer reviews"><span class="font-medium text-[#121212]">★ ${ratingValue.toFixed(1)}</span><span class="underline decoration-[#d4d4d4] underline-offset-2">(${reviewCount} reviews)</span></a>`
              : `<a href="#reviews" class="text-[11px] font-medium text-[#555555] underline decoration-[#d4d4d4] underline-offset-4 hover:text-[#121212]">Be the first to review</a>`;
          html = replaceBalancedDiv(html, /<div[^>]*data-pdp-rating[^>]*>/, ratingMarkup);

          // Hydrate stack partner, bundle checkboxes, and related products from live D1 (eliminating 404 mock links)
          const [allLiveProducts, livePricingConfig] = await Promise.all([
            loadLivePublishedProducts(env.DB),
            loadLivePricingConfig(env.DB, env)
          ]);
          const otherLive = allLiveProducts.filter((p) => p.id !== String(row.id) && p.slug !== safeSlug && p.inStock);
          const sameCatLive = otherLive.filter((p) => p.category === category);
          const relatedLive = (sameCatLive.length >= 2 ? sameCatLive : otherLive).slice(0, 4);
          // Smart price-matched upsell: never pair a ₹99 ring with a ₹799–₹1,299 birthday hamper.
          const isGiftOrJarCat = ['gift-sets', 'mystery-jewellery-jar', 'gift-hampers', 'birthday-gift-hampers', 'best-friend-gift-hampers'].includes(category);
          const smartPool = otherLive.filter((p) => {
            const pIsGift = ['gift-sets', 'mystery-jewellery-jar', 'gift-hampers', 'birthday-gift-hampers', 'best-friend-gift-hampers'].includes(p.category) || /hamper|mystery|jar|kitkat|perfume|mist/i.test(p.name);
            if (!isGiftOrJarCat && pricePaise <= 40000) {
              return !pIsGift && p.pricePaise > 0 && p.pricePaise <= 30000;
            }
            return p.pricePaise > 0;
          });
          const orderedSmartPool = [...smartPool].sort((a, b) => {
            const aDiffCat = a.category !== category ? 0 : 1;
            const bDiffCat = b.category !== category ? 0 : 1;
            if (aDiffCat !== bDiffCat) return aDiffCat - bDiffCat;
            const aBest = a.isBestseller ? 0 : 1;
            const bBest = b.isBestseller ? 0 : 1;
            if (aBest !== bBest) return aBest - bBest;
            return a.pricePaise - b.pricePaise;
          });
          const bundleComp = (orderedSmartPool.length >= 2 ? orderedSmartPool : otherLive).slice(0, 2);

          const stackPartnerMarkup = bundleComp[0]
            ? `<a href="#complete-the-stack" class="group mt-5 flex items-center gap-3.5 rounded-xl border border-[#e6e6e6] bg-[#faf7f4] p-3 transition-colors hover:border-[#121212]"><img src="${escapeHtml(optimizeSsrImage(bundleComp[0].imageUrl, 160))}" alt="${escapeHtml(bundleComp[0].name)}" width="64" height="80" loading="lazy" class="h-16 w-14 shrink-0 rounded-lg bg-[#f6f6f6] object-cover" /><div class="min-w-0 flex-1"><p class="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#4a090c]">Save With Sets</p><p class="mt-0.5 truncate text-[13px] font-medium text-[#121212]">Pair with ${escapeHtml(bundleComp[0].name)}</p><p class="text-[11px] text-[#555555]">Add any 2+ pieces and save 15% automatically</p></div><span class="text-[#121212] transition-transform group-hover:translate-x-1" aria-hidden="true">→</span></a>`
            : '';
          html = replaceBalancedDiv(html, /<div[^>]*data-pdp-stack-partner[^>]*>/, stackPartnerMarkup);

          const gmcBrand = typeof meta.brand === 'string' && meta.brand.trim() ? meta.brand.trim() : 'Satvastones';
          const gmcGender = normalizeGmcGender(meta.gender, { name: rawName, headline: String(row.headline || ''), description: rawDescription });
          const gmcAgeGroup = normalizeGmcAgeGroup(meta.ageGroup);
          const gmcCondition = normalizeGmcCondition(meta.condition);
          const gmcGtin = typeof meta.gtin === 'string' ? meta.gtin.replace(/[^0-9]/g, '').trim() : '';
          const gmcMpn = typeof meta.mpn === 'string' && meta.mpn.trim() ? meta.mpn.trim() : rawSku;

          const currentAsFeed: FeedProduct = {
            id: String(row.id),
            name: rawName,
            slug: safeSlug,
            sku: rawSku,
            category,
            headline: String(row.headline || ''),
            description: rawDescription,
            pricePaise,
            imageUrl: effectiveRawImageUrl,
            material: materialRaw,
            finish: finishRaw,
            dimensions: typeof meta.dimensions === 'string' ? meta.dimensions : undefined,
            brand: gmcBrand,
            productType: typeof meta.productType === 'string' ? meta.productType : undefined,
            color: typeof meta.color === 'string' ? meta.color : undefined,
            gender: gmcGender,
            ageGroup: gmcAgeGroup,
            gtin: gmcGtin || undefined,
            mpn: gmcMpn,
            condition: gmcCondition,
            inStock: Number(row.in_stock) !== 0
          };
          const liveBundleItems = [currentAsFeed, ...bundleComp];
          const bundleGridMarkup = liveBundleItems
            .map((item, idx) => {
              const itemImg = escapeHtml(optimizeSsrImage(item.imageUrl, 200));
              const itemRupees = Math.round(item.pricePaise / 100).toLocaleString('en-IN');
              const soldOut = item.inStock === false;
              return `<label class="group relative flex ${soldOut ? 'cursor-not-allowed opacity-65' : 'cursor-pointer'} items-center gap-4 rounded-xl border border-[#e6e6e6] bg-white p-3 transition-colors has-[:checked]:border-[#121212] has-[:checked]:bg-[#faf7f4]"><input type="checkbox" ${soldOut ? '' : 'checked'} ${idx === 0 || soldOut ? 'disabled' : ''} class="bundle-item-check h-4 w-4 shrink-0 accent-[#121212]" data-item-id="${escapeHtml(item.id)}" data-item-name="${escapeHtml(item.name)}" data-item-slug="${escapeHtml(item.slug)}" data-item-price="${item.pricePaise}" data-item-image="${itemImg}" data-item-in-stock="${soldOut ? 'false' : 'true'}" aria-label="Include ${escapeHtml(item.name)} in the set" /><img src="${itemImg}" alt="${escapeHtml(item.name)}" width="80" height="100" decoding="async" class="h-[84px] w-[68px] shrink-0 rounded-lg bg-[#f6f6f6] object-cover" /><div class="min-w-0 flex-1"><p class="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#4a090c]">${soldOut ? 'Out of stock' : idx === 0 ? 'This piece' : 'Pairs with'}</p><p class="mt-0.5 line-clamp-2 text-[12.5px] font-medium leading-snug text-[#121212]">${escapeHtml(item.name)}</p><p class="mt-1 text-[12.5px] font-semibold text-[#121212]">₹${itemRupees}</p></div></label>`;
            })
            .join('');
          html = replaceBalancedDiv(html, /<div[^>]*data-pdp-bundle-grid[^>]*>/, bundleGridMarkup);

          const inStockBundleItems = liveBundleItems.filter((it) => it.inStock !== false);
          const rawBundleSum = inStockBundleItems.reduce((sum, it) => sum + it.pricePaise, 0);
          const bundleDisc = inStockBundleItems.length >= 2 ? Math.round((rawBundleSum * 0.15) / 100) * 100 : 0;
          const bundleFinal = rawBundleSum - bundleDisc;
          html = html.replace(
            /(<span[^>]*id="bundle-raw-val"[^>]*>)[\s\S]*?(<\/span>)/,
            (_m, o: string, c: string) => `${o}₹${Math.round(rawBundleSum / 100).toLocaleString('en-IN')}${c}`
          );
          html = html.replace(
            /(<span[^>]*id="bundle-savings-val"[^>]*>)[\s\S]*?(<\/span>)/,
            (_m, o: string, c: string) => `${o}− ₹${Math.round(bundleDisc / 100).toLocaleString('en-IN')}${c}`
          );
          html = html.replace(
            /(<span[^>]*id="bundle-final-val"[^>]*>)[\s\S]*?(<\/span>)/,
            (_m, o: string, c: string) => `${o}₹${Math.round(bundleFinal / 100).toLocaleString('en-IN')}${c}`
          );

          html = html.replace(/data-catalog-exclude="[^"]*"/, `data-catalog-exclude="${idValue}"`);
          html = html.replace(/data-catalog-grid="[^"]*"/, `data-catalog-grid="${escapeHtml(category)}"`);
          html = replaceBalancedDiv(
            html,
            /<div[^>]*data-pdp-related-grid[^>]*>/,
            relatedLive.map((p) => renderSsrProductCard(p)).join(''),
            'data-ssr-hydrated="true"'
          );

          const canonicalPdpUrl = `${SITE_URL}/products/${safeSlug}`;

          html = updateJsonLdNodes(html, 'Product', (node) => {
            node.name = rawName;
            node.description = rawDescription;
            node.sku = rawSku;
            node.mpn = gmcMpn;
            if (gmcGtin) node.gtin = gmcGtin;
            else delete node.gtin;
            node.brand = { '@type': 'Brand', name: gmcBrand };
            node.category = inferGmcProductType(currentAsFeed);
            node.color = inferProductColor(currentAsFeed);
            node.image = gallery.map((img) => img.url);
            node.material = materialSpec.schemaMaterial;
            node.audience = {
              '@type': 'PeopleAudience',
              suggestedGender: gmcGender,
              suggestedMinAge: gmcAgeGroup === 'adult' ? 13 : gmcAgeGroup === 'kids' ? 5 : 1
            };
            node.offers = node.offers && typeof node.offers === 'object' ? node.offers : {};
            const hasRealCreatedAt = Boolean(toHttpDate(row.created_at));
            node.offers['@type'] = 'Offer';
            node.offers.url = canonicalPdpUrl;
            node.offers.priceCurrency = 'INR';
            node.offers.price = (pricePaise / 100).toFixed(2);
            if (hasRealCreatedAt) {
              node.offers.validFrom = new Date(row.created_at).toISOString().slice(0, 10);
            } else {
              delete node.offers.validFrom;
            }
            node.offers.priceValidUntil = priceValidUntil;
            node.offers.itemCondition =
              gmcCondition === 'refurbished'
                ? 'https://schema.org/RefurbishedCondition'
                : gmcCondition === 'used'
                  ? 'https://schema.org/UsedCondition'
                  : 'https://schema.org/NewCondition';
            node.offers.availability =
              Number(row.in_stock) === 0
                ? 'https://schema.org/OutOfStock'
                : 'https://schema.org/InStock';
            node.offers.shippingDetails = {
              '@type': 'OfferShippingDetails',
              shippingRate: {
                '@type': 'MonetaryAmount',
                value: (calculateSingleProductShippingPaise(pricePaise, livePricingConfig) / 100).toFixed(2),
                currency: 'INR'
              },
              shippingDestination: {
                '@type': 'DefinedRegion',
                addressCountry: 'IN'
              },
              deliveryTime: {
                '@type': 'ShippingDeliveryTime',
                handlingTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 2, unitCode: 'DAY' },
                transitTime: { '@type': 'QuantitativeValue', minValue: 2, maxValue: 4, unitCode: 'DAY' }
              }
            };
            node.offers.hasMerchantReturnPolicy = {
              '@type': 'MerchantReturnPolicy',
              applicableCountry: 'IN',
              returnPolicyCountry: 'IN',
              returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
              merchantReturnDays: 7,
              returnMethod: 'https://schema.org/ReturnByMail',
              returnFees: 'https://schema.org/FreeReturn'
            };
            if (Number.isFinite(ratingValue) && ratingValue > 0 && reviewCount > 0) {
              node.aggregateRating = {
                '@type': 'AggregateRating',
                ratingValue: Math.min(5, ratingValue),
                reviewCount,
                bestRating: '5',
                worstRating: '1'
              };
            } else {
              delete node.aggregateRating;
            }
            if (liveProductReviews.length > 0) {
              node.review = liveProductReviews.slice(0, 10).map((r) => ({
                '@type': 'Review',
                author: { '@type': 'Person', name: r.authorName },
                datePublished: new Date(r.createdAt).toISOString().slice(0, 10),
                name: r.title,
                reviewBody: r.content,
                reviewRating: {
                  '@type': 'Rating',
                  ratingValue: r.rating,
                  bestRating: '5',
                  worstRating: '1'
                }
              }));
            } else {
              delete node.review;
            }
          });

          html = updateJsonLdNodes(html, 'WebPage', (node) => {
            node['@id'] = `${canonicalPdpUrl}#webpage`;
            node.url = canonicalPdpUrl;
            node.name = finalRawTitle;
            node.description = finalRawDesc;
            node.image = effectiveRawImageUrl;
            node.thumbnailUrl = effectiveRawImageUrl;
            node.primaryImageOfPage = {
              '@type': 'ImageObject',
              '@id': `${canonicalPdpUrl}#primaryimage`,
              url: effectiveRawImageUrl,
              contentUrl: effectiveRawImageUrl,
              caption: finalRawTitle
            };
          });

          html = updateJsonLdNodes(html, 'BreadcrumbList', (node) => {
            node.name = 'Breadcrumb';
            node.itemListElement = [
              { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
              { '@type': 'ListItem', position: 2, name: 'Everyday Jewellery', item: `${SITE_URL}/collections/anti-tarnish-jewellery` },
              { '@type': 'ListItem', position: 3, name: category.replace(/-/g, ' '), item: `${SITE_URL}/collections/${category}` },
              { '@type': 'ListItem', position: 4, name: rawName, item: `${SITE_URL}/products/${safeSlug}` }
            ];
          });

          const pdpHeaders: Record<string, string> = {
            'Content-Type': 'text/html; charset=utf-8',
            'X-Content-Type-Options': 'nosniff'
          };
          const pdpLastMod = toHttpDate(row.updated_at || row.created_at);
          if (pdpLastMod) pdpHeaders['Last-Modified'] = pdpLastMod;

          return new Response(html, {
            status: 200,
            headers: pdpHeaders
          });
        } catch {
          return render404Response(request, env);
        }
        });
      }
    }

    // 4. Dynamic Journal Article SSR (/journal/<slug>) from Cloudflare D1 (Edge Cached for 200 OK only)
    if (url.pathname.startsWith('/journal/') && url.pathname !== '/journal/') {
      const slug = url.pathname.replace('/journal/', '').replace(/\/$/, '').trim();
      if (slug === '_template') {
        return render404Response(request, env);
      }
      if (slug && env.DB) {
        return withEdgeCache(request, ctx, HTML_CACHE_CONTROL, false, async () => {
        try {
          let row: any = await env.DB.prepare(
            "SELECT * FROM blogs WHERE slug = ? AND status = 'published' LIMIT 1"
          )
            .bind(slug)
            .first();

          if (!row) {
            const staticGuide = STATIC_JOURNAL_GUIDES.find((g) => g.slug === slug);
            if (staticGuide) {
              row = {
                id: staticGuide.id,
                title: staticGuide.title,
                slug: staticGuide.slug,
                excerpt: staticGuide.excerpt,
                content: staticGuide.content,
                cover_image: staticGuide.coverImage,
                category: staticGuide.category,
                tags_json: JSON.stringify(staticGuide.tags || []),
                author: staticGuide.author,
                seo_title: staticGuide.seoTitle || '',
                seo_description: staticGuide.seoDescription || '',
                read_time_minutes: staticGuide.readTimeMinutes,
                published_at: staticGuide.publishedAt,
                updated_at: staticGuide.updatedAt || staticGuide.publishedAt,
                created_at: staticGuide.publishedAt
              };
            }
          }

          if (!row) {
            return render404Response(request, env);
          }

          const templateReqUrl = new URL('/journal/_template/index.html', request.url);
          const templateRes = await env.ASSETS.fetch(templateReqUrl);
          if (!templateRes.ok) {
            return new Response('Journal template unavailable.', { status: 502 });
          }

          let html = await templateRes.text();

          const rawTitle = String(row.title || 'Satvastones Journal');
          const rawExcerpt = String(row.excerpt || '').trim() || rawTitle;
          const customBlogTitle = String(row.seo_title || '')
            .replace(/\s*\|\s*satvastones.*$/i, '')
            .trim();
          const rawSeoTitle = buildBrandedTitle(customBlogTitle || rawTitle, ' | Satvastones', 60);
          const customBlogDesc = String(row.seo_description || '').trim();
          const baseBlogDesc = customBlogDesc || rawExcerpt;
          const rawSeoDesc = clampMetaText(
            baseBlogDesc.length < 55
              ? `${baseBlogDesc} — Read the full everyday jewellery care and styling guide from Satvastones India.`
              : baseBlogDesc,
            155
          );
          const rawAuthor = String(row.author || 'Satvastones Editorial');
          const rawCategory = String(row.category || 'Styling Guide');
          const pickBrandJournalOg = (s: string) => {
            const low = s.toLowerCase();
            if (low.includes('mystery') || low.includes('jar')) return `${SITE_URL}/images/og/og-mystery-jar.jpg`;
            if (low.includes('korean')) return `${SITE_URL}/images/og/og-korean.jpg`;
            if (low.includes('ring')) return `${SITE_URL}/images/og/og-rings.jpg`;
            if (low.includes('earring') || low.includes('sensitive')) return `${SITE_URL}/images/og/og-earrings.jpg`;
            if (low.includes('bracelet') || low.includes('bangle')) return `${SITE_URL}/images/og/og-bracelets.jpg`;
            if (low.includes('gift') || low.includes('gujarat')) return `${SITE_URL}/images/og/og-gifts.jpg`;
            return `${SITE_URL}/images/og/og-home.jpg`;
          };
          const rawCoverInput = String(row.cover_image || '').trim();
          const rawCover =
            rawCoverInput && !rawCoverInput.includes('images.unsplash.com')
              ? safeHttpUrl(rawCoverInput, pickBrandJournalOg(slug))
              : pickBrandJournalOg(slug);
          const readTime = Number(row.read_time_minutes) || estimateReadTimeMinutes(row.content || '');
          const publishedIso = toHttpDate(row.published_at || row.created_at)
            ? new Date(row.published_at || row.created_at).toISOString()
            : '';
          const modifiedIso = toHttpDate(row.updated_at)
            ? new Date(row.updated_at).toISOString()
            : publishedIso;
          const publishedDisplay = publishedIso ? formatReadableDate(publishedIso) : '';
          const canonical = `${SITE_URL}/journal/${encodeURIComponent(slug)}`;

          let tags: string[] = [];
          try {
            const parsed = JSON.parse(row.tags_json || '[]');
            if (Array.isArray(parsed)) tags = parsed.filter((t) => typeof t === 'string' && t.trim());
          } catch {
            tags = [];
          }

          const renderedContentHtml = renderEditorialMarkdown(String(row.content || ''));
          const safeTitle = escapeHtml(rawSeoTitle);
          const safeDesc = escapeHtml(rawSeoDesc);
          const safeCover = escapeHtml(rawCover);

          html = html.replace(/<title>.*?<\/title>/, () => `<title>${safeTitle}</title>`);
          html = html.replace(/<meta name="title" content=".*?">/, () => `<meta name="title" content="${safeTitle}">`);
          html = html.replace(/<meta name="description" content=".*?">/, () => `<meta name="description" content="${safeDesc}">`);
          html = html.replace(/<link rel="canonical" href=".*?">/, () => `<link rel="canonical" href="${escapeHtml(canonical)}">`);
          html = html.replace(/<meta property="og:type" content=".*?">/, () => `<meta property="og:type" content="article">`);
          html = html.replace(/<meta property="og:url" content=".*?">/, () => `<meta property="og:url" content="${escapeHtml(canonical)}">`);
          html = html.replace(/<meta property="og:title" content=".*?">/, () => `<meta property="og:title" content="${safeTitle}">`);
          html = html.replace(/<meta property="og:description" content=".*?">/, () => `<meta property="og:description" content="${safeDesc}">`);
          html = html.replace(/<meta name="thumbnail" content=".*?">/, () => `<meta name="thumbnail" content="${safeCover}">`);
          html = html.replace(/<meta property="og:image" content=".*?">/, () => `<meta property="og:image" content="${safeCover}">`);
          html = html.replace(/<meta property="og:image:secure_url" content=".*?">/, () => `<meta property="og:image:secure_url" content="${safeCover}">`);
          html = html.replace(/<meta property="og:image:alt" content=".*?">/, () => `<meta property="og:image:alt" content="${safeTitle}">`);
          html = html.replace(/<meta property="twitter:url" content=".*?">/, () => `<meta property="twitter:url" content="${escapeHtml(canonical)}">`);
          html = html.replace(/<meta property="twitter:title" content=".*?">/, () => `<meta property="twitter:title" content="${safeTitle}">`);
          html = html.replace(/<meta property="twitter:description" content=".*?">/, () => `<meta property="twitter:description" content="${safeDesc}">`);
          html = html.replace(/<meta property="twitter:image" content=".*?">/, () => `<meta property="twitter:image" content="${safeCover}">`);
          html = html.replace(/<meta property="twitter:image:alt" content=".*?">/, () => `<meta property="twitter:image:alt" content="${safeTitle}">`);

          // Hydrate DOM placeholders
          html = html.replace(
            /(<span[^>]*data-blog-category[^>]*>)[\s\S]*?(<\/span>)/,
            (_m, open: string, close: string) => `${open}${escapeHtml(rawCategory)}${close}`
          );
          html = html.replace(
            /(<li[^>]*data-blog-breadcrumb-title[^>]*>)[\s\S]*?(<\/li>)/,
            (_m, open: string, close: string) => `${open}${escapeHtml(rawTitle)}${close}`
          );
          html = html.replace(
            /(<h1[^>]*data-blog-title[^>]*>)[\s\S]*?(<\/h1>)/,
            (_m, open: string, close: string) => `${open}${escapeHtml(rawTitle)}${close}`
          );
          html = html.replace(
            /(<p[^>]*data-blog-excerpt[^>]*>)[\s\S]*?(<\/p>)/,
            (_m, open: string, close: string) => `${open}${escapeHtml(rawExcerpt)}${close}`
          );
          html = html.replace(
            /(<span[^>]*data-blog-author[^>]*>)[\s\S]*?(<\/span>)/,
            (_m, open: string, close: string) => `${open}${escapeHtml(rawAuthor)}${close}`
          );
          html = html.replace(
            /(<time[^>]*data-blog-date[^>]*>)[\s\S]*?(<\/time>)/,
            (_m, open: string, close: string) => `${open}${escapeHtml(publishedDisplay)}${close}`
          );
          html = html.replace(
            /(<span[^>]*data-blog-readtime[^>]*>)[\s\S]*?(<\/span>)/,
            (_m, open: string, close: string) => `${open}${readTime} min read${close}`
          );
          if (row.cover_image) {
            html = html.replace(
              /(<div[^>]*data-blog-cover-wrap[^>]*>)[\s\S]*?(<\/div>)/,
              (_m, open: string, close: string) =>
                `${open}<img src="${safeCover}" alt="${escapeHtml(rawTitle)}" class="h-full w-full object-cover" loading="eager" decoding="async" />${close}`
            );
          } else {
            html = html.replace(/<figure[^>]*data-blog-cover-figure[^>]*>[\s\S]*?<\/figure>/, '');
          }
          html = html.replace(
            /(<div[^>]*data-blog-body[^>]*>)[\s\S]*?(<\/div>)/,
            (_m, open: string, close: string) => `${open}${renderedContentHtml}${close}`
          );
          const tagsMarkup = tags
            .map(
              (tag) =>
                `<span class="rounded-full border border-[#e6e6e6] bg-[#f6f6f6] px-3 py-1 text-[10px] font-medium uppercase tracking-[0.12em] text-[#555555]">#${escapeHtml(tag)}</span>`
            )
            .join('');
          html = html.replace(
            /(<div[^>]*data-blog-tags[^>]*>)[\s\S]*?(<\/div>)/,
            (_m, open: string, close: string) => `${open}${tagsMarkup}${close}`
          );

          // SSR-inject live topic-matched shoppable product cards & quick-buy bars into the journal guide
          const liveJournalProducts = (await loadLivePublishedProducts(env.DB)).filter((p) => p.inStock);
          const slugLower = slug.toLowerCase();
          if (slugLower.includes('mystery') && slugLower.includes('jar')) {
            html = replaceBalancedDiv(html, /<div[^>]*data-journal-video-slot[^>]*>/, renderMysteryJarVideoHtml());
          }
          let guideCtaHref = '/collections/rings';
          let guideCtaLabel = 'View All Rings';
          let guideSectionHeading = 'Everyday pieces from ₹99, ready to ship today.';
          let matchedGuideProducts: FeedProduct[] = [];
          if (slugLower.includes('mystery') || slugLower.includes('jar')) {
            const jarItems = liveJournalProducts.filter((p) => p.category === 'mystery-jewellery-jar');
            const giftAddons = liveJournalProducts.filter((p) => p.category !== 'mystery-jewellery-jar' && p.pricePaise <= 29900);
            matchedGuideProducts = [...jarItems, ...giftAddons].slice(0, 4);
            guideCtaHref = '/collections/mystery-jewellery-jar';
            guideCtaLabel = 'Shop Mystery Jars';
            guideSectionHeading = 'Mystery Jewellery Jars (₹599 & ₹799) + Under-₹500 Add-Ons.';

            const liveClassicJar =
              jarItems.find((p) => p.pricePaise <= 65000) ||
              jarItems[0];
            const jarId = escapeHtml(liveClassicJar?.id || MYSTERY_JAR_SOCIAL_VIDEO.classicJarId);
            const jarName = escapeHtml(liveClassicJar?.name || MYSTERY_JAR_SOCIAL_VIDEO.classicJarName);
            const jarSlug = escapeHtml(liveClassicJar?.slug || MYSTERY_JAR_SOCIAL_VIDEO.classicJarSlug);
            const jarPricePaise = liveClassicJar?.pricePaise || 59900;
            const jarPriceRupees = Math.round(jarPricePaise / 100);
            const jarImg = escapeHtml(optimizeSsrImage(liveClassicJar?.imageUrl || MYSTERY_JAR_SOCIAL_VIDEO.classicJarImage, 400));

            const quickBarHtml = `<p class="leading-snug"><strong class="font-semibold text-[#4a090c]">Mystery Jar ₹${jarPriceRupees}:</strong> 5+ curated pieces (Deluxe ₹799: 7+ pieces) in a keepsake glass jar. Free standard delivery ₹799+ after discounts (₹49 below; Fast Air ₹69).</p><div class="flex flex-wrap items-center gap-2"><button type="button" data-add-to-bag="${jarId}" data-name="${jarName}" data-slug="${jarSlug}" data-price="${jarPricePaise}" data-image="${jarImg}" class="custom-add-to-bag min-h-[44px] cursor-pointer rounded-lg bg-[#000000] px-4 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-[#2a2a2a]">+ Add Classic Jar · ₹${jarPriceRupees}</button><a href="/collections/gifts-for-girlfriend-under-500" class="inline-flex min-h-[44px] items-center rounded-lg border border-[#121212] bg-white px-3.5 py-2 text-[12px] font-semibold text-[#121212] transition-colors hover:bg-[#f6f6f6]">Sets Under ₹500</a></div>`;
            html = replaceBalancedDiv(html, /<div[^>]*data-journal-quick-bar[^>]*>/, quickBarHtml);
          } else if (slugLower.includes('korean')) {
            matchedGuideProducts = filterCollectionProducts(liveJournalProducts, 'korean-jewellery').slice(0, 4);
            guideCtaHref = '/collections/korean-jewellery';
            guideCtaLabel = 'Shop Korean Edit';
            guideSectionHeading = 'Korean aesthetic everyday pieces from ₹99.';
          } else if (slugLower.includes('ring')) {
            matchedGuideProducts = liveJournalProducts.filter((p) => p.category === 'rings').slice(0, 4);
            guideCtaHref = '/collections/rings-under-100';
            guideCtaLabel = 'Shop Rings Under ₹100';
            guideSectionHeading = 'Everyday rings from ₹99.';
          } else if (slugLower.includes('earring')) {
            matchedGuideProducts = liveJournalProducts.filter((p) => p.category === 'earrings').slice(0, 4);
            guideCtaHref = '/collections/earrings';
            guideCtaLabel = 'Shop Everyday Earrings';
            guideSectionHeading = 'Lightweight everyday earrings from ₹99.';
          } else if (slugLower.includes('bracelet')) {
            const br = liveJournalProducts.filter((p) => p.category === 'bracelets' || p.category === 'bangles');
            const extra = liveJournalProducts.filter((p) => p.category === 'rings');
            matchedGuideProducts = [...br, ...extra].slice(0, 4);
            guideCtaHref = '/collections/bracelets-for-women-under-300';
            guideCtaLabel = 'Shop Bracelets Under ₹300';
            guideSectionHeading = 'Everyday bracelets & cuffs from ₹179.';
          } else if (slugLower.includes('gift')) {
            const under500 = liveJournalProducts.filter((p) => p.pricePaise <= 49900);
            const jar = liveJournalProducts.filter((p) => p.category === 'mystery-jewellery-jar');
            matchedGuideProducts = [...under500.slice(0, 3), ...jar].slice(0, 4);
            guideCtaHref = '/collections/gifts-for-girlfriend-under-500';
            guideCtaLabel = 'Shop Gifts Under ₹500';
            guideSectionHeading = 'Giftable everyday pieces under ₹500.';
          } else {
            // Mix best rings, earrings, bracelet, mystery jar for broad comparison/brand guides
            const rings = liveJournalProducts.filter((p) => p.category === 'rings').slice(0, 2);
            const earrings = liveJournalProducts.filter((p) => p.category === 'earrings').slice(0, 1);
            const jarOrOther = liveJournalProducts.filter((p) => p.category === 'mystery-jewellery-jar' || p.category === 'bracelets').slice(0, 1);
            matchedGuideProducts = [...rings, ...earrings, ...jarOrOther].slice(0, 4);
            guideCtaHref = '/collections/bestsellers';
            guideCtaLabel = 'Shop Best Sellers';
            guideSectionHeading = 'Everyday bestsellers from ₹99, ready to ship.';
          }
          html = html.replace(
            /(<h2[^>]*id="journal-shop-heading"[^>]*>)[\s\S]*?(<\/h2>)/,
            (_m, o: string, c: string) => `${o}${escapeHtml(guideSectionHeading)}${c}`
          );
          html = html.replace(
            /<a([^>]*data-journal-shop-cta[^>]*)>[\s\S]*?<\/a>/,
            (_m, attrs: string) =>
              `<a${attrs.replace(/\bhref="[^"]*"/, `href="${escapeHtml(guideCtaHref)}"`)}>${escapeHtml(guideCtaLabel)}</a>`
          );
          if (matchedGuideProducts.length < 4) {
            const seen = new Set(matchedGuideProducts.map((p) => p.id));
            for (const p of liveJournalProducts) {
              if (matchedGuideProducts.length >= 4) break;
              if (!seen.has(p.id)) {
                seen.add(p.id);
                matchedGuideProducts.push(p);
              }
            }
          }
          if (matchedGuideProducts.length > 0) {
            const guideCardsHtml = matchedGuideProducts
              .map((p) => renderSsrProductCard(p, p.pricePaise <= 10000 ? '₹99 Pick' : 'Everyday', true))
              .join('');
            html = replaceBalancedDiv(
              html,
              /<div[^>]*data-journal-shoppable-grid[^>]*>/,
              guideCardsHtml,
              'data-ssr-hydrated="true"'
            );
          }

          // Hydrate visible FAQs (keep visible accordion + speakable for shoppers/AEO; omit restricted FAQPage JSON-LD)
          const liveFaqs = getJournalGuideFaqs(slug, rawTitle, rawCategory);
          const faqsMarkup = liveFaqs
            .map(
              (faq) =>
                `<details open class="group py-4 [&_summary::-webkit-details-marker]:hidden"><summary class="flex cursor-pointer list-none items-center justify-between gap-4"><h3 class="font-display text-[1.08rem] leading-snug text-[#121212]">${escapeHtml(faq.q)}</h3><span class="text-base text-[#555555] transition-transform duration-300 group-open:rotate-45" aria-hidden="true">+</span></summary><p data-speakable class="pt-2.5 text-[13px] leading-relaxed text-[#555555]">${escapeHtml(faq.a)}</p></details>`
            )
            .join('');
          html = replaceBalancedDiv(html, /<div[^>]*data-blog-faqs-list[^>]*>/, faqsMarkup);

          // Update BlogPosting & BreadcrumbList JSON-LD
          html = updateJsonLdNodes(html, 'BlogPosting', (node) => {
            node.headline = rawTitle;
            node.description = rawSeoDesc;
            node.image = [rawCover];
            if (publishedIso) node.datePublished = publishedIso;
            else delete node.datePublished;
            if (modifiedIso) node.dateModified = modifiedIso;
            else delete node.dateModified;
            node.articleSection = rawCategory;
            node.keywords = tags.join(', ');
            node.author = { '@type': 'Person', name: rawAuthor };
            node.mainEntityOfPage = { '@type': 'WebPage', '@id': canonical };
          });
          html = updateJsonLdNodes(html, 'BreadcrumbList', (node) => {
            node.name = 'Breadcrumb';
            node.itemListElement = [
              { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
              { '@type': 'ListItem', position: 2, name: 'Journal', item: `${SITE_URL}/journal` },
              { '@type': 'ListItem', position: 3, name: rawTitle, item: canonical }
            ];
          });
          html = updateJsonLdNodes(html, 'WebPage', (node) => {
            if (node['@id'] && String(node['@id']).endsWith('#webpage')) {
              node['@id'] = `${canonical}#webpage`;
              node.url = canonical;
              node.name = rawSeoTitle;
              node.description = rawSeoDesc;
              node.image = rawCover;
              node.thumbnailUrl = rawCover;
              node.primaryImageOfPage = {
                '@type': 'ImageObject',
                '@id': `${canonical}#primaryimage`,
                url: rawCover,
                contentUrl: rawCover,
                caption: rawSeoTitle
              };
            }
          });
          html = html.replace(
            /<link rel="alternate" hreflang="en-in" href="[^"]*">/,
            () => `<link rel="alternate" hreflang="en-in" href="${escapeHtml(canonical)}">`
          );
          html = html.replace(
            /<link rel="alternate" hreflang="x-default" href="[^"]*">/,
            () => `<link rel="alternate" hreflang="x-default" href="${escapeHtml(canonical)}">`
          );

          const blogHeaders: Record<string, string> = {
            'Content-Type': 'text/html; charset=utf-8',
            'X-Content-Type-Options': 'nosniff'
          };
          const blogLastMod = toHttpDate(modifiedIso);
          if (blogLastMod) blogHeaders['Last-Modified'] = blogLastMod;

          return new Response(html, {
            status: 200,
            headers: blogHeaders
          });
        } catch {
          return render404Response(request, env);
        }
        });
      }
    }

    // 5. Dynamic Live D1 Products & ItemList JSON-LD for /, /shop, /stack-builder, /collections/*, /journal, and SEO landing pages
    const normalizedPath = url.pathname.replace(/\/$/, '') || '/';
    const isLiveLandingPage =
      normalizedPath === '/gifts-for-girlfriend-under-500' ||
      normalizedPath === '/anti-tarnish-jewellery-vapi' ||
      normalizedPath === '/anti-tarnish-jewellery-gujarat' ||
      normalizedPath === '/affordable-anti-tarnish-jewellery-india';

    if (
      env.DB &&
      (normalizedPath === '/' ||
        normalizedPath === '/shop' ||
        normalizedPath === '/stack-builder' ||
        url.pathname.startsWith('/collections/') ||
        normalizedPath === '/journal' ||
        isLiveLandingPage)
    ) {
      return withEdgeCache(request, ctx, HTML_CACHE_CONTROL, false, async () => {
      try {
        const assetRes = await fetchStaticAssetClean(request);
        if (assetRes.ok && (assetRes.headers.get('content-type') || '').includes('text/html')) {
          let html = await assetRes.text();
          let listingLastMod: string | null = null;

          if (normalizedPath === '/journal') {
            const blogs = await loadLivePublishedBlogs(env.DB);
            listingLastMod = toHttpDate(computeLatestContentDate([], blogs));
            if (blogs.length > 0) {
              const articlesHtml = blogs
                .map((b) => {
                  const dateLabel = formatReadableDate(b.publishedAt || b.updatedAt);
                  const imgHtml = b.coverImage
                    ? `<a href="/journal/${encodeURIComponent(b.slug)}" class="block aspect-[16/10] overflow-hidden bg-[#f6f6f6]"><img src="${escapeHtml(optimizeSsrImage(b.coverImage, 600))}" alt="${escapeHtml(b.title)}" loading="lazy" decoding="async" class="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" /></a>`
                    : '';
                  return `<article class="group flex flex-col overflow-hidden rounded-xl border border-[#e6e6e6] bg-white transition-colors hover:border-[#121212]">${imgHtml}<div class="flex flex-1 flex-col p-5"><div class="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#4a090c]"><span>${escapeHtml(b.category || 'Styling Guide')}</span>${dateLabel ? `<span class="text-[#cccccc]">·</span><time class="font-normal text-[#6b6b6b]">${escapeHtml(dateLabel)}</time>` : ''}</div><h2 class="mt-2 font-display text-[22px] leading-snug text-[#121212] group-hover:text-[#4a090c]"><a href="/journal/${encodeURIComponent(b.slug)}">${escapeHtml(b.title)}</a></h2><p class="mt-2 line-clamp-3 text-[13px] leading-relaxed text-[#555555]">${escapeHtml(b.excerpt || '')}</p><a href="/journal/${encodeURIComponent(b.slug)}" class="mt-auto pt-4 text-[11px] font-medium text-[#121212] underline decoration-[#121212] underline-offset-4">Read guide →</a></div></article>`;
                })
                .join('');
              html = html.replace(
                /<div id="journal-loading" class="([^"]*)"/,
                (_m, cls: string) => `<div id="journal-loading" class="${cls} hidden"`
              );
              html = html.replace(
                /(<section id="journal-grid" class=")([^"]*)(">)[\s\S]*?(<\/section>)/,
                (_m, o: string, cls: string, mid: string, c: string) =>
                  `${o}${cls.replace(/\bhidden\b\s*/g, '')}${mid}${articlesHtml}${c}`
              );
            }
            html = updateJsonLdNodes(html, 'ItemList', (node) => {
              node.numberOfItems = blogs.length;
              node.itemListElement = blogs.map((b, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                url: `${SITE_URL}/journal/${b.slug}`,
                name: b.title
              }));
            });
          } else if (normalizedPath === '/stack-builder') {
            const allProducts = await loadLivePublishedProducts(env.DB);
            listingLastMod = toHttpDate(computeLatestContentDate(allProducts, []));
            const liveInStock = allProducts.filter((p) => p.inStock);
            const stepMap: Array<{ key: string; cat: string }> = [
              { key: 'necklace', cat: 'necklaces' },
              { key: 'ring', cat: 'rings' },
              { key: 'earring', cat: 'earrings' }
            ];
            stepMap.forEach(({ key, cat }, stepIdx) => {
              const exact = liveInStock.filter((p) => p.category === cat);
              const fallbackSlice = liveInStock.slice(stepIdx, stepIdx + 3);
              const stepItems = exact.length ? exact : fallbackSlice.length ? fallbackSlice : liveInStock.slice(0, 3);
              const stepMarkup = stepItems
                .map((item, idx) => {
                  const img = escapeHtml(optimizeSsrImage(item.imageUrl, 300));
                  const inr = Math.round(item.pricePaise / 100).toLocaleString('en-IN');
                  return `<label class="stack-option-card group relative flex cursor-pointer flex-col rounded-xl border border-[#e6e6e6] bg-white p-2.5 transition-colors hover:border-[#b0b0b0] has-[:checked]:border-[#121212] has-[:checked]:bg-[#faf7f4]"><input type="radio" name="stack-${key}" value="${escapeHtml(item.id)}" ${idx === 0 ? 'checked' : ''} data-name="${escapeHtml(item.name)}" data-price="${item.pricePaise}" data-image="${img}" data-slug="${escapeHtml(item.slug)}" class="sr-only stack-radio" aria-label="${escapeHtml(item.name)} ₹${inr}" /><img src="${img}" alt="${escapeHtml(item.name)}" width="300" height="300" loading="${stepIdx === 0 ? 'eager' : 'lazy'}" decoding="async" class="aspect-square w-full rounded-lg bg-[#f6f6f6] object-cover transition-opacity group-hover:opacity-90" /><div class="mt-2 min-w-0"><p class="line-clamp-1 text-[12px] font-medium leading-snug text-[#121212]">${escapeHtml(item.name)}</p><p class="mt-0.5 text-[12px] font-semibold text-[#121212]">₹${inr}</p></div><span class="selected-check absolute right-3 top-3 ${idx === 0 ? 'flex' : 'hidden'} h-5 w-5 items-center justify-center rounded-full bg-[#121212] text-[10px] text-white">✓</span></label>`;
                })
                .join('');
              html = replaceBalancedDiv(
                html,
                new RegExp(`<div[^>]*data-stack-group="${key}"[^>]*>`),
                stepMarkup
              );
            });
            const wristItems = liveInStock.filter((p) => p.category === 'bracelets' || p.category === 'bangles');
            const wristCards = (wristItems.length ? wristItems : liveInStock).slice(0, 4).map((p) => renderSsrProductCard(p)).join('');
            html = replaceBalancedDiv(
              html,
              /<div[^>]*data-stack-bracelets-grid[^>]*>/,
              wristCards,
              'data-ssr-hydrated="true"'
            );
          } else {
            const [allProducts, categoryImageMap] = await Promise.all([
              loadLivePublishedProducts(env.DB),
              loadLiveCategoryImageMap(env.DB)
            ]);
            const colSlug = url.pathname.startsWith('/collections/')
              ? url.pathname.replace('/collections/', '').replace(/\/$/, '').trim()
              : '';

            // Hydrate homepage React island props directly from live published in-stock D1 products
            // so initial SSR HTML, React hydration, button labels, prices, and thumbnails share ONE source.
            if (normalizedPath === '/') {
              const livePricingConfig = await loadLivePricingConfig(env.DB, env);
              const liveInStock = allProducts.filter((p) => p.inStock && p.isPublished !== false);
              const encodeAstroValue = (val: any): any => {
                if (Array.isArray(val)) return [1, val.map(encodeAstroValue)];
                if (val && typeof val === 'object') {
                  const obj: Record<string, any> = {};
                  for (const [k, v] of Object.entries(val)) {
                    if (v !== undefined) obj[k] = encodeAstroValue(v);
                  }
                  return [0, obj];
                }
                return [0, val];
              };
              const feedToIslandProduct = (p: FeedProduct) => {
                const imgs = [
                  { url: optimizeSsrImage(p.imageUrl, 600), alt: p.name, isPrimary: true },
                  ...(p.gallery || [])
                    .filter((g) => g?.url && g.url !== p.imageUrl)
                    .slice(0, 2)
                    .map((g) => ({ url: optimizeSsrImage(g.url, 600), alt: g.alt || p.name }))
                ];
                return {
                  id: p.id,
                  name: p.name,
                  slug: p.slug,
                  sku: p.sku,
                  category: p.category,
                  collection: 'atelier-curations',
                  headline: p.headline || p.name,
                  description: p.description || p.headline || p.name,
                  material: p.material || 'Stainless Steel',
                  finish: p.finish || 'Gold-Tone',
                  dimensions: p.dimensions || '',
                  careInstructions: [],
                  warranty: 'Free Transit Replacement & 7-Day Size Exchange',
                  pricePaise: p.pricePaise,
                  compareAtPricePaise: p.compareAtPricePaise ?? undefined,
                  rating: 0,
                  reviewCount: 0,
                  isBestseller: Boolean(p.isBestseller),
                  isNewArrival: Boolean(p.isNewArrival),
                  inStock: true,
                  images: imgs
                };
              };
              const updateIslandProps = (
                inputHtml: string,
                componentName: string,
                updater: (props: Record<string, any>) => void
              ): string =>
                inputHtml.replace(
                  new RegExp(`(component-url="[^"]*${componentName}[^"]*"[^>]*props=")([^"]*)(")`),
                  (_m, before: string, rawProps: string, after: string) => {
                    try {
                      const decoded = rawProps
                        .replace(/&quot;/g, '"')
                        .replace(/&amp;/g, '&')
                        .replace(/&#39;/g, "'")
                        .replace(/&lt;/g, '<')
                        .replace(/&gt;/g, '>');
                      const parsed = JSON.parse(decoded);
                      updater(parsed);
                      return `${before}${escapeHtml(JSON.stringify(parsed))}${after}`;
                    } catch {
                      return `${before}${rawProps}${after}`;
                    }
                  }
                );

              // Do NOT mutate <astro-island props> for HomeMostWanted or HomeStackStudio without
              // rewriting their SSR inner HTML — doing so triggers React hydration error #418 on
              // every homepage load and degrades INP. Both islands sync live D1 products in useEffect.

              // Update ItemList JSON-LD on / strictly with live published in-stock D1 bestsellers
              const homeBest = [
                ...liveInStock.filter((p) => p.isBestseller),
                ...liveInStock.filter((p) => !p.isBestseller)
              ].slice(0, 8);
              html = updateJsonLdNodes(html, 'ItemList', (node) => {
                node.numberOfItems = homeBest.length;
                node.itemListElement = homeBest.map((product, index) => ({
                  '@type': 'ListItem',
                  position: index + 1,
                  url: `${SITE_URL}/products/${product.slug}`,
                  name: product.name,
                  image: optimizeSsrImage(product.imageUrl, 600)
                }));
              });
            } else if (colSlug && categoryImageMap[colSlug] && !html.includes('/images/promo/')) {
              const rawHeroUrl = categoryImageMap[colSlug];
              const safeHeroImg = escapeHtml(optimizeSsrImage(rawHeroUrl, 900));
              html = html.replace(
                /<img([^>]*id="collection-hero-image"[^>]*)>/,
                (_m, attrs: string) => `<img${attrs.replace(/\bsrc="[^"]*"/, `src="${safeHeroImg}"`)}>`
              );
              html = html.replace(
                /<meta property="og:image" content="[^"]*">/,
                () => `<meta property="og:image" content="${escapeHtml(rawHeroUrl)}">`
              );
              html = html.replace(
                /<meta property="twitter:image" content="[^"]*">/,
                () => `<meta property="twitter:image" content="${escapeHtml(rawHeroUrl)}">`
              );
              html = updateJsonLdNodes(html, 'Product', (node) => {
                if (node.offers && node.offers['@type'] === 'AggregateOffer') {
                  node.image = [rawHeroUrl];
                }
              });
            }
            let matching = colSlug ? filterCollectionProducts(allProducts, colSlug) : allProducts;
            listingLastMod = toHttpDate(
              computeLatestContentDate(matching.length ? matching : allProducts, [])
            );

            if (colSlug && matching.length > 0) {
              const prices = matching.map((p) => Math.round(p.pricePaise / 100)).filter((n) => n > 0);
              if (prices.length) {
                const lowPrice = String(Math.min(...prices));
                const highPrice = String(Math.max(...prices));
                html = updateJsonLdNodes(html, 'Product', (node) => {
                  if (node.offers && node.offers['@type'] === 'AggregateOffer') {
                    node.offers.lowPrice = lowPrice;
                    node.offers.highPrice = highPrice;
                    node.offers.offerCount = matching.length;
                    node.offers.availability = 'https://schema.org/InStock';
                  }
                });
                html = html.replace(
                  /(<span[^>]*data-collection-starting-price[^>]*>)[\s\S]*?(<\/span>)/,
                  (_m, o: string, c: string) => `${o}Starting at ₹${Number(lowPrice).toLocaleString('en-IN')}${c}`
                );
                html = html.replace(
                  /(<strong[^>]*data-collection-low-inline[^>]*>)[\s\S]*?(<\/strong>)/g,
                  (_m, o: string, c: string) => `${o}₹${Number(lowPrice).toLocaleString('en-IN')}${c}`
                );
              }
            }

            if (normalizedPath === '/') {
              const inStock = allProducts.filter((p) => p.inStock);
              const bestFirst = [
                ...inStock.filter((p) => p.isBestseller),
                ...inStock.filter((p) => !p.isBestseller)
              ];
              matching = bestFirst.slice(0, 8);
            } else if (isLiveLandingPage) {
              matching = allProducts.filter((p) => p.inStock).slice(0, 8);
            }

            const cardBadgeFor = (p: FeedProduct) => {
              if (colSlug === 'earrings-under-200' && p.pricePaise <= 20000) return 'Under ₹200';
              if (colSlug === 'bracelets-for-women-under-300' && p.pricePaise <= 30000) return 'Under ₹300';
              if (colSlug === 'adjustable-rings-for-women') return 'Adjustable';
              if (colSlug === 'signet-and-statement-rings') return 'Gold-Tone';
              if (colSlug === 'silver-rings-for-girls') return 'Silver-Tone';
              if (colSlug === 'floral-and-heart-jewellery') return 'Everyday';
              if (colSlug === 'bangles') return 'Hinged Cuff';
              if (colSlug === 'anti-tarnish-jewellery-under-250' && p.pricePaise <= 25000) return 'Under ₹250';
              if (colSlug === 'anti-tarnish-jewellery' || colSlug === 'daily-wear-anti-tarnish-jewellery') return 'Everyday';
              if (colSlug === 'gifts-for-girlfriend-under-500' && p.pricePaise <= 49900) return 'Under ₹500';
              if (colSlug === 'earrings' || p.category === 'earrings') return 'Lightweight';
              if (colSlug === 'rings' || colSlug === 'anti-tarnish-minimal-rings') {
                return isSilverOnlyProduct(p) ? 'Silver-Tone' : 'Gold-Tone';
              }
              if (p.pricePaise <= 9900) return '₹99 Pick';
              return '';
            };

            const buildCards = (items: FeedProduct[]) =>
              items.length
                ? items
                    .map((p, idx) =>
                      renderSsrProductCard(
                        p,
                        cardBadgeFor(p),
                        normalizedPath === '/' || normalizedPath === '/shop' || Boolean(colSlug),
                        idx < 2 && (Boolean(colSlug) || normalizedPath === '/shop')
                      )
                    )
                    .join('')
                : `<p class="col-span-full py-10 text-center text-sm text-[#5c554e]">New handcrafted pieces are arriving shortly. Browse our <a href="/shop" class="underline">live shop</a>.</p>`;

            if (normalizedPath === '/') {
              html = replaceBalancedDiv(
                html,
                /<div[^>]*data-catalog-grid="bestsellers"[^>]*>/,
                buildCards(matching),
                'data-ssr-hydrated="true"'
              );
            } else if (normalizedPath === '/shop') {
              html = replaceBalancedDiv(
                html,
                /<div[^>]*id="shop-products-grid"[^>]*>/,
                buildCards(matching),
                'data-ssr-hydrated="true"'
              );
              html = html.replace(
                /(<span[^>]*id="shop-all-count"[^>]*>)[\s\S]*?(<\/span>)/,
                (_m, open: string, close: string) => `${open}${matching.length}${close}`
              );
            } else if (colSlug) {
              const isEmptyCollection = matching.length === 0;
              if (isEmptyCollection && (colSlug === 'gift-sets' || colSlug === 'jewellery-set')) {
                const emptyTarget =
                  colSlug === 'gift-sets'
                    ? `${SITE_URL}/collections/mystery-jewellery-jar`
                    : `${SITE_URL}/collections/anti-tarnish-jewellery`;
                return Response.redirect(emptyTarget, 301);
              }
              // Empty category: keep visitors shopping with live in-stock picks instead of a dead-end page
              const fallbackPicks = isEmptyCollection
                ? allProducts.filter((p) => p.inStock).sort((a, b) => a.pricePaise - b.pricePaise).slice(0, 8)
                : [];
              const gridMarkup = isEmptyCollection && fallbackPicks.length
                ? `<div class="col-span-full mb-2 rounded-xl border border-[#e6e6e6] bg-[#faf7f4] px-4 py-3 text-[13px] leading-relaxed text-[#121212]"><strong class="font-semibold">Fresh stock for this edit is being inspected at our Vapi workshop.</strong> Meanwhile, shop our in-stock everyday bestsellers from ₹${Math.round(fallbackPicks[0].pricePaise / 100).toLocaleString('en-IN')}, with 15% off on 2+ Prepaid pieces.</div>` +
                  fallbackPicks.map((p) => renderSsrProductCard(p, cardBadgeFor(p), true)).join('')
                : buildCards(matching);
              html = replaceBalancedDiv(
                html,
                /<div[^>]*id="collection-products-grid"[^>]*>/,
                gridMarkup,
                'data-ssr-hydrated="true"'
              );
              html = html.replace(
                /(<p[^>]*id="collection-count-badge"[^>]*>)[\s\S]*?(<\/p>)/,
                (_m, open: string, close: string) =>
                  isEmptyCollection
                    ? `${open}Restocking soon · ${fallbackPicks.length} live picks below${close}`
                    : `${open}Showing ${matching.length} ${matching.length === 1 ? 'piece' : 'pieces'}${close}`
              );
              // Prevent empty category collections from triggering Soft 404 in Google Search Console.
              // Noindex pages must not carry a self-canonical or hreflang (Screaming Frog: Non-Indexable Canonical /
              // Noindex Return Links), so both are stripped.
              if (isEmptyCollection) {
                html = html.replace(
                  /<meta name="robots" content="[^"]*">/,
                  '<meta name="robots" content="noindex, follow">'
                );
                html = html.replace(
                  /<meta name="googlebot" content="[^"]*">/,
                  '<meta name="googlebot" content="noindex, follow">'
                );
                html = html.replace(/<link rel="canonical" href="[^"]*">\s*/g, '');
                html = html.replace(/<link rel="alternate" hreflang="[^"]*" href="[^"]*">\s*/g, '');
              } else {
                // Consolidate mirror virtual collections to their parent canonical when the rendered product set
                // is 100% identical (prevents "Duplicate, Google chose different canonical" & "Crawled - not indexed").
                const mirrorParentMap: Record<string, string> = {
                  'daily-wear-anti-tarnish-jewellery': 'anti-tarnish-jewellery',
                  'anti-tarnish-minimal-rings': 'rings'
                };
                const parentSlug = mirrorParentMap[colSlug];
                if (parentSlug) {
                  const parentItems = filterCollectionProducts(allProducts, parentSlug);
                  const sig = (list: FeedProduct[]) => list.map((p) => p.id).sort().join(',');
                  if (parentItems.length > 0 && sig(matching) === sig(parentItems)) {
                    const parentCanonical = `${SITE_URL}/collections/${parentSlug}`;
                    html = html.replace(
                      /<link rel="canonical" href="[^"]*">/,
                      () => `<link rel="canonical" href="${parentCanonical}">`
                    );
                    // Canonicalised pages must not self-declare hreflang (Screaming Frog: Hreflang Not Using Canonical)
                    html = html.replace(/<link rel="alternate" hreflang="[^"]*" href="[^"]*">\s*/g, '');
                    html = html.replace(
                      /<meta property="og:url" content="[^"]*">/,
                      () => `<meta property="og:url" content="${parentCanonical}">`
                    );
                  }
                }
              }
            } else if (isLiveLandingPage) {
              html = replaceBalancedDiv(
                html,
                /<div[^>]*data-live-products="[^"]*"[^>]*>/,
                buildCards(matching),
                'data-ssr-hydrated="true"'
              );
            }

            html = updateJsonLdNodes(html, 'ItemList', (node) => {
              node.numberOfItems = matching.length;
              node.itemListElement = matching.map((p, idx) => ({
                '@type': 'ListItem',
                position: idx + 1,
                url: `${SITE_URL}/products/${p.slug}`,
                name: p.name,
                image: p.imageUrl
              }));
            });
          }

          const listingHeaders: Record<string, string> = {
            'Content-Type': 'text/html; charset=utf-8',
            'X-Content-Type-Options': 'nosniff'
          };
          if (listingLastMod) listingHeaders['Last-Modified'] = listingLastMod;

          return new Response(html, {
            status: 200,
            headers: listingHeaders
          });
        }
        return assetRes;
      } catch {
        return env.ASSETS.fetch(request);
      }
      });
    }

    // Serve all static pages via Cloudflare Assets (200 OK directly without 307 trailing-slash redirects)
    try {
      const assetRes = await fetchStaticAssetClean(request);
      if (assetRes.status === 404) {
        const resHeaders = new Headers(assetRes.headers);
        resHeaders.set('Cache-Control', 'no-cache, no-store, must-revalidate');
        resHeaders.set('Cloudflare-CDN-Cache-Control', 'no-cache');
        resHeaders.set('X-Robots-Tag', 'noindex, nofollow');
        return new Response(assetRes.body, {
          status: 404,
          statusText: assetRes.statusText,
          headers: resHeaders
        });
      }
      return assetRes;
    } catch {
      return new Response('Static asset unavailable.', { status: 500 });
    }
  }
};
