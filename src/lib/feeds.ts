import { safeHttpUrl } from './http';
import { resolveProductMaterialSpec } from './seo-meta';
import {
  DEFAULT_PRICING_CONFIG,
  calculateSingleProductShippingPaise,
  type PricingConfig
} from './pricing';
import {
  buildGmcProductTypeDisplay,
  buildOptimizedMerchantTitle,
  inferGmcColor,
  inferGmcProductType,
  normalizeGmcAgeGroup,
  normalizeGmcCondition,
  normalizeGmcGender,
  sanitizeMerchantText,
  suggestProductHighlights,
  type GmcAgeGroup,
  type GmcCondition,
  type GmcGender
} from './merchant';

const SITE_URL = 'https://www.satvastones.in';
const DEFAULT_FALLBACK_IMAGE = `${SITE_URL}/satvastones-logo.png`;

// Journal slugs that 301 to another page; they must never be advertised to crawlers or AI agents.
const REDIRECTED_BLOG_SLUGS = new Set([
  'best-affordable-anti-tarnish-waterproof-jewellery-brand-in-india-complete-2026-buyer-s-guide'
]);

function describeMaterial(p: FeedProduct): string {
  return resolveProductMaterialSpec({
    name: p.name,
    description: p.description,
    material: p.material,
    finish: p.finish
  }).displayMaterial;
}

export interface FeedProduct {
  id: string;
  name: string;
  slug: string;
  sku: string;
  category: string;
  headline?: string;
  description?: string;
  pricePaise: number;
  compareAtPricePaise?: number | null;
  imageUrl: string;
  gallery?: Array<{ url: string; alt?: string }>;
  material?: string;
  finish?: string;
  dimensions?: string;
  inStock: boolean;
  isPublished?: boolean;
  weightGrams?: number;
  seoTitle?: string;
  seoDescription?: string;
  updatedAt?: string;
  createdAt?: string;
  isBestseller?: boolean;
  isNewArrival?: boolean;
  brand?: string;
  productType?: string;
  color?: string;
  gender?: GmcGender;
  ageGroup?: GmcAgeGroup;
  gtin?: string;
  mpn?: string;
  condition?: GmcCondition;
  merchantTitle?: string;
  productHighlights?: string[];
}

export interface FeedBlog {
  id: string;
  title: string;
  slug: string;
  excerpt?: string;
  coverImage?: string;
  category?: string;
  status?: string;
  publishedAt?: string;
  updatedAt?: string;
}

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toIsoDate(value?: string): string {
  if (!value) return new Date().toISOString().slice(0, 10);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return new Date().toISOString().slice(0, 10);
  return parsed.toISOString().slice(0, 10);
}

function mapGoogleProductCategory(category: string): string {
  switch (String(category || '').toLowerCase()) {
    case 'rings':
      return 'Apparel & Accessories > Jewelry > Rings';
    case 'necklaces':
      return 'Apparel & Accessories > Jewelry > Necklaces';
    case 'bracelets':
    case 'bangles':
      return 'Apparel & Accessories > Jewelry > Bracelets';
    case 'earrings':
      return 'Apparel & Accessories > Jewelry > Earrings';
    case 'gift-sets':
    case 'jewellery-set':
    case 'mystery-jewellery-jar':
      return 'Apparel & Accessories > Jewelry > Jewelry Sets';
    default:
      return 'Apparel & Accessories > Jewelry';
  }
}

function formatCategoryLabel(category: string): string {
  return String(category || 'Jewellery')
    .split('-')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

function resolveAbsoluteImage(url?: string): string {
  return safeHttpUrl(url, DEFAULT_FALLBACK_IMAGE);
}

export function inferProductGender(p: FeedProduct): GmcGender {
  return normalizeGmcGender(p.gender, p);
}

export function buildMerchantFeedTitle(p: FeedProduct): string {
  const customTitle = sanitizeMerchantText(p.merchantTitle || '');
  const hasStaleDuplication =
    /\b(?:304|316l?)\b/i.test(customTitle) ||
    /\bstainless steel\b.*\bstainless steel\b/i.test(customTitle) ||
    /\badjustable free$/i.test(customTitle);
  if (customTitle.length >= 20 && !hasStaleDuplication) {
    return customTitle.slice(0, 150).trim();
  }
  return buildOptimizedMerchantTitle(p);
}

export function inferProductColor(p: FeedProduct): string {
  return inferGmcColor(p);
}

export function filterCollectionProducts(allProducts: FeedProduct[], colSlug: string): FeedProduct[] {
  if (!colSlug) return allProducts;
  if (colSlug === 'anti-tarnish-jewellery' || colSlug === 'daily-wear-anti-tarnish-jewellery') {
    return allProducts.filter((p) => p.inStock).sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'anti-tarnish-jewellery-under-250') {
    return allProducts.filter((p) => p.inStock && p.pricePaise <= 25000).sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'bestsellers') {
    const flagged = allProducts.filter((p) => p.inStock && p.isBestseller);
    if (flagged.length > 0) {
      return flagged.sort((a, b) => a.pricePaise - b.pricePaise);
    }
    return allProducts.filter((p) => p.inStock).sort((a, b) => a.pricePaise - b.pricePaise).slice(0, 12);
  }
  if (colSlug === 'new-arrivals') {
    return allProducts
      .filter((p) => p.inStock)
      .sort((a, b) => {
        const tB = Date.parse(String(b.createdAt || b.updatedAt || '')) || 0;
        const tA = Date.parse(String(a.createdAt || a.updatedAt || '')) || 0;
        return tB - tA || a.pricePaise - b.pricePaise;
      })
      .slice(0, 24);
  }
  if (colSlug === 'gifts') {
    const giftCats = new Set(['gift-hampers', 'gift-sets', 'mystery-jewellery-jar']);
    const giftPrimary = allProducts.filter(
      (p) => p.inStock && (giftCats.has(p.category) || /\b(hamper|gift|jar)\b/i.test(`${p.name} ${p.slug}`))
    );
    if (giftPrimary.length > 0) {
      return giftPrimary.sort((a, b) => {
        const rank = (c: string) => (c === 'gift-hampers' ? 0 : c === 'mystery-jewellery-jar' ? 1 : 2);
        return rank(a.category) - rank(b.category) || a.pricePaise - b.pricePaise;
      });
    }
    return allProducts.filter((p) => p.inStock && p.pricePaise <= 59900).sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'gift-hampers') {
    return allProducts
      .filter((p) => p.inStock && (p.category === 'gift-hampers' || /\bhamper\b/i.test(`${p.name} ${p.slug}`)))
      .sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'birthday-gift-hampers') {
    const bday = allProducts.filter(
      (p) =>
        p.inStock &&
        (p.category === 'gift-hampers' || p.category === 'gift-sets' || p.category === 'mystery-jewellery-jar') &&
        /\b(birthday|fairy|teddy|luxury|lavender|perfume|jar|hamper)\b/i.test(`${p.name} ${p.slug} ${p.headline || ''}`)
    );
    return bday.sort((a, b) => {
      const rank = (p: FeedProduct) => (/\bbirthday\b/i.test(`${p.name} ${p.slug}`) ? 0 : p.category === 'gift-hampers' ? 1 : 2);
      return rank(a) - rank(b) || a.pricePaise - b.pricePaise;
    });
  }
  if (colSlug === 'best-friend-gift-hampers') {
    const bff = allProducts.filter(
      (p) =>
        p.inStock &&
        (p.category === 'gift-hampers' || p.category === 'gift-sets' || p.category === 'mystery-jewellery-jar') &&
        /\b(best friend|bestie|aesthetic|jhumka|scrunchie|claw|hamper|jar)\b/i.test(`${p.name} ${p.slug} ${p.headline || ''}`)
    );
    return bff.sort((a, b) => {
      const rank = (p: FeedProduct) => (/\bbest friend\b/i.test(`${p.name} ${p.slug}`) ? 0 : p.category === 'gift-hampers' ? 1 : 2);
      return rank(a) - rank(b) || a.pricePaise - b.pricePaise;
    });
  }
  if (colSlug === 'gifts-for-girlfriend-under-500') {
    return allProducts.filter((p) => p.inStock && p.pricePaise <= 49900).sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'rings' || colSlug === 'anti-tarnish-minimal-rings') {
    return allProducts.filter((p) => p.category === 'rings').sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'rings-under-100') {
    const budgetRings = allProducts
      .filter((p) => p.inStock && p.category === 'rings' && p.pricePaise <= 10000)
      .sort((a, b) => a.pricePaise - b.pricePaise);
    return budgetRings.length
      ? budgetRings
      : allProducts.filter((p) => p.inStock && p.category === 'rings' && p.pricePaise <= 14900).sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'bangles') {
    const banglePattern = /\b(bangle|cuff|kada|hinged)\b/i;
    return allProducts
      .filter(
        (p) =>
          p.inStock &&
          (p.category === 'bangles' ||
            (p.category === 'bracelets' && banglePattern.test(`${p.name} ${p.slug} ${p.headline || ''}`)))
      )
      .sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'adjustable-rings-for-women') {
    const adjPattern = /\b(adjustable|open|wrap|free size)\b/i;
    return allProducts
      .filter((p) => p.inStock && p.category === 'rings' && adjPattern.test(`${p.name} ${p.slug} ${p.headline || ''}`))
      .sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'signet-and-statement-rings') {
    const stmtPattern = /\b(signet|snake|multi-band|stack|statement|triple|crater|textured|wavy|chain|crown|wide|feather|hugging|seashell)\b/i;
    return allProducts
      .filter((p) => p.inStock && p.category === 'rings' && stmtPattern.test(`${p.name} ${p.slug} ${p.headline || ''}`))
      .sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'earrings-under-200') {
    return allProducts
      .filter((p) => p.inStock && p.category === 'earrings' && p.pricePaise <= 20000)
      .sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'floral-and-heart-jewellery') {
    const motifPattern = /\b(heart|flower|floral|daisy|clover|butterfly|plumeria|leaf|botanical)\b/i;
    return allProducts
      .filter((p) => p.inStock && motifPattern.test(`${p.name} ${p.slug} ${p.headline || ''}`))
      .sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'bracelets-for-women-under-300') {
    return allProducts
      .filter(
        (p) =>
          p.inStock &&
          (p.category === 'bracelets' || p.category === 'bangles') &&
          p.pricePaise <= 30000
      )
      .sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'silver-rings-for-girls') {
    const silverPattern = /\b(silver|oxidized|oxidised|white pearl)\b/i;
    return allProducts
      .filter(
        (p) =>
          p.inStock &&
          p.category === 'rings' &&
          silverPattern.test(`${p.name} ${p.slug} ${p.finish || ''} ${p.color || ''}`)
      )
      .sort((a, b) => a.pricePaise - b.pricePaise);
  }
  if (colSlug === 'korean-jewellery') {
    const koreanPattern = /\b(korean|dainty|floral|flower|plumeria|heart|enamel|butterfly|olive|swan|crystal|star|tassel|open|adjustable)\b/i;
    const matched = allProducts
      .filter((p) => p.inStock && (p.category === 'rings' || p.category === 'earrings' || koreanPattern.test(`${p.name} ${p.slug} ${p.headline || ''}`)))
      .sort((a, b) => a.pricePaise - b.pricePaise);
    return matched.length ? matched : allProducts.filter((p) => p.inStock).sort((a, b) => a.pricePaise - b.pricePaise);
  }
  return allProducts.filter((p) => p.category === colSlug);
}

export function computeLatestContentDate(products: FeedProduct[], blogs: FeedBlog[]): Date | null {
  let latestMs = 0;
  for (const p of products) {
    if (!p.updatedAt) continue;
    const ms = new Date(p.updatedAt).getTime();
    if (!Number.isNaN(ms) && ms > latestMs) latestMs = ms;
  }
  for (const b of blogs) {
    const raw = b.updatedAt || b.publishedAt;
    if (!raw) continue;
    const ms = new Date(raw).getTime();
    if (!Number.isNaN(ms) && ms > latestMs) latestMs = ms;
  }
  return latestMs > 0 ? new Date(latestMs) : null;
}

/**
 * Generates a live XML Sitemap with Google Image extensions from D1 products & blogs.
 * Excludes noindex pages (/track-order, /wishlist, /account, /checkout, /admin) and empty collections.
 */
export function generateSitemapXml(products: FeedProduct[], blogs: FeedBlog[]): string {
  const productDates = products
    .map((p) => p.updatedAt)
    .filter(Boolean)
    .map((d) => toIsoDate(d))
    .sort();
  const blogDates = blogs
    .map((b) => b.updatedAt || b.publishedAt)
    .filter(Boolean)
    .map((d) => toIsoDate(d))
    .sort();
  const latestProductMod = productDates.length ? productDates[productDates.length - 1] : null;
  const latestBlogMod = blogDates.length ? blogDates[blogDates.length - 1] : null;

  const collectionImageMap: Record<string, { url: string; title: string }> = {
    'anti-tarnish-jewellery': { url: `${SITE_URL}/images/og/og-home.jpg`, title: 'Satvastones Waterproof Anti-Tarnish Jewellery India' },
    'rings': { url: `${SITE_URL}/images/og/og-rings.jpg`, title: 'Satvastones Anti-Tarnish Gold & Silver Rings From ₹99' },
    'rings-under-100': { url: `${SITE_URL}/images/og/og-rings.jpg`, title: 'Satvastones Anti-Tarnish Rings Under ₹100 (₹99 Steel)' },
    'adjustable-rings-for-women': { url: `${SITE_URL}/images/og/og-rings.jpg`, title: 'Satvastones Adjustable Anti-Tarnish Rings for Women' },
    'signet-and-statement-rings': { url: `${SITE_URL}/images/og/og-rings.jpg`, title: 'Satvastones Gold Signet, Snake & Stackable Rings' },
    'silver-rings-for-girls': { url: `${SITE_URL}/images/og/og-rings.jpg`, title: 'Satvastones Waterproof Silver Rings for Girls' },
    'anti-tarnish-minimal-rings': { url: `${SITE_URL}/images/og/og-rings.jpg`, title: 'Satvastones Minimal Everyday Rings From ₹99' },
    'earrings': { url: `${SITE_URL}/images/og/og-earrings.jpg`, title: 'Satvastones Nickel-Free Anti-Tarnish Earrings India' },
    'earrings-under-200': { url: `${SITE_URL}/images/og/og-earrings.jpg`, title: 'Satvastones Anti-Tarnish Earrings Under ₹200' },
    'bracelets': { url: `${SITE_URL}/images/og/og-bracelets.jpg`, title: 'Satvastones Anti-Tarnish Gold Bracelets & Daisy Cuffs' },
    'bracelets-for-women-under-300': { url: `${SITE_URL}/images/og/og-bracelets.jpg`, title: 'Satvastones Anti-Tarnish Bracelets Under ₹300' },
    'bangles': { url: `${SITE_URL}/images/og/og-bangles.jpg`, title: 'Satvastones Anti-Tarnish Gold Bangles & Hinged Cuffs' },
    'necklaces': { url: `${SITE_URL}/images/og/og-necklaces.jpg`, title: 'Satvastones Anti-Tarnish Gold Necklaces & Pendants' },
    'korean-jewellery': { url: `${SITE_URL}/images/og/og-korean.jpg`, title: 'Satvastones Korean Anti-Tarnish Rings & Earrings India' },
    'mystery-jewellery-jar': { url: `${SITE_URL}/images/og/og-mystery-jar.jpg`, title: 'Satvastones Anti-Tarnish Mystery Jewellery Jar ₹599 India' },
    'gifts': { url: `${SITE_URL}/images/og/og-gifts.jpg`, title: 'Satvastones Gift Hampers, Mystery Jars & Jewellery Gifts India' },
    'gift-hampers': { url: `${SITE_URL}/images/og/og-gift-hampers.jpg`, title: 'Satvastones Curated Gift Hampers for Girls & Women India' },
    'birthday-gift-hampers': { url: `${SITE_URL}/images/og/og-gift-hampers.jpg`, title: 'Satvastones Birthday Gift Hampers for Girls & Girlfriend India' },
    'best-friend-gift-hampers': { url: `${SITE_URL}/images/og/og-gift-hampers.jpg`, title: 'Satvastones Best Friend Gift Hampers & Aesthetic Gift Boxes' },
    'gifts-for-girlfriend-under-500': { url: `${SITE_URL}/images/og/og-gifts.jpg`, title: 'Satvastones Jewellery Gifts for Girlfriend Under ₹500' },
    'floral-and-heart-jewellery': { url: `${SITE_URL}/images/og/og-gifts.jpg`, title: 'Satvastones Heart, Floral & Butterfly Jewellery' },
    'anti-tarnish-jewellery-under-250': { url: `${SITE_URL}/images/og/og-earrings.jpg`, title: 'Satvastones Anti-Tarnish Jewellery Under ₹250' },
    'daily-wear-anti-tarnish-jewellery': { url: `${SITE_URL}/images/og/og-home.jpg`, title: 'Satvastones Daily Wear Anti-Tarnish Jewellery India' },
    'bestsellers': { url: `${SITE_URL}/images/og/og-home.jpg`, title: 'Satvastones Bestselling Anti-Tarnish Jewellery India' },
    'new-arrivals': { url: `${SITE_URL}/images/og/og-home.jpg`, title: 'Satvastones New Anti-Tarnish Jewellery Drops From ₹99' }
  };

  const staticPages: Array<{
    path: string;
    changefreq: string;
    priority: string;
    lastmod?: string | null;
    image?: { url: string; title: string };
  }> = [
    { path: '/', changefreq: 'daily', priority: '1.0', lastmod: latestProductMod, image: { url: `${SITE_URL}/images/og/og-home.jpg`, title: 'Satvastones Waterproof Anti-Tarnish Jewellery India From ₹99' } },
    { path: '/shop', changefreq: 'daily', priority: '0.9', lastmod: latestProductMod, image: { url: `${SITE_URL}/images/og/og-home.jpg`, title: 'Shop Satvastones Anti-Tarnish Gold & Silver Jewellery' } },
    { path: '/affordable-anti-tarnish-jewellery-india', changefreq: 'weekly', priority: '0.85', lastmod: latestProductMod, image: { url: `${SITE_URL}/images/og/og-home.jpg`, title: 'Affordable Anti-Tarnish Jewellery India Guide' } },
    { path: '/anti-tarnish-jewellery-gujarat', changefreq: 'weekly', priority: '0.85', lastmod: latestProductMod, image: { url: `${SITE_URL}/images/og/og-gifts.jpg`, title: 'Anti-Tarnish Jewellery in Gujarat' } },
    { path: '/anti-tarnish-jewellery-vapi', changefreq: 'weekly', priority: '0.85', lastmod: latestProductMod, image: { url: `${SITE_URL}/images/og/og-home.jpg`, title: 'Anti-Tarnish Jewellery Shop in Vapi' } },
    { path: '/journal', changefreq: 'daily', priority: '0.9', lastmod: latestBlogMod },
    { path: '/stack-builder', changefreq: 'weekly', priority: '0.8', lastmod: latestProductMod },
    { path: '/about', changefreq: 'monthly', priority: '0.7' },
    { path: '/materials', changefreq: 'monthly', priority: '0.8' },
    { path: '/jewellery-care', changefreq: 'monthly', priority: '0.8' },
    { path: '/faqs', changefreq: 'weekly', priority: '0.8' },
    { path: '/policies/warranty', changefreq: 'monthly', priority: '0.6' },
    { path: '/contact', changefreq: 'monthly', priority: '0.6' }
  ];

  // Primary collections always included when populated; mirror virtual collections are only included
  // once they contain a genuinely distinct subset (prevents "Crawled - currently not indexed" bloat).
  const collectionSlugs: Array<{ slug: string; priority: string; isMirror?: boolean }> = [
    { slug: 'anti-tarnish-jewellery', priority: '0.95' },
    { slug: 'rings', priority: '0.9' },
    { slug: 'necklaces', priority: '0.9' },
    { slug: 'bracelets', priority: '0.9' },
    { slug: 'earrings', priority: '0.9' },
    { slug: 'bangles', priority: '0.9' },
    { slug: 'adjustable-rings-for-women', priority: '0.9' },
    { slug: 'signet-and-statement-rings', priority: '0.82', isMirror: true },
    { slug: 'earrings-under-200', priority: '0.9' },
    { slug: 'bracelets-for-women-under-300', priority: '0.9' },
    { slug: 'floral-and-heart-jewellery', priority: '0.82', isMirror: true },
    { slug: 'silver-rings-for-girls', priority: '0.9' },
    { slug: 'gift-hampers', priority: '0.92' },
    { slug: 'gifts', priority: '0.92' },
    { slug: 'birthday-gift-hampers', priority: '0.88' },
    { slug: 'best-friend-gift-hampers', priority: '0.88' },
    { slug: 'gift-sets', priority: '0.85' },
    { slug: 'jewellery-set', priority: '0.85' },
    { slug: 'mystery-jewellery-jar', priority: '0.9' },
    { slug: 'korean-jewellery', priority: '0.9' },
    { slug: 'anti-tarnish-jewellery-under-250', priority: '0.9' },
    { slug: 'gifts-for-girlfriend-under-500', priority: '0.9' },
    { slug: 'rings-under-100', priority: '0.9' },
    { slug: 'daily-wear-anti-tarnish-jewellery', priority: '0.8', isMirror: true },
    { slug: 'anti-tarnish-minimal-rings', priority: '0.8', isMirror: true },
    { slug: 'bestsellers', priority: '0.8', isMirror: true },
    { slug: 'new-arrivals', priority: '0.8', isMirror: true }
  ];

  const seenCollectionSignatures = new Set<string>();

  for (const col of collectionSlugs) {
    const colProducts = filterCollectionProducts(products, col.slug);
    if (colProducts.length > 0) {
      const signature = colProducts.map((p) => p.id).sort().join(',');
      if (col.isMirror && seenCollectionSignatures.has(signature)) {
        continue;
      }
      seenCollectionSignatures.add(signature);
      const colDates = colProducts
        .map((p) => p.updatedAt)
        .filter(Boolean)
        .map((d) => toIsoDate(d))
        .sort();
      staticPages.push({
        path: `/collections/${col.slug}`,
        changefreq: 'daily',
        priority: col.priority,
        lastmod: colDates.length ? colDates[colDates.length - 1] : latestProductMod,
        image: collectionImageMap[col.slug]
      });
    }
  }

  const entries: string[] = [];

  for (const page of staticPages) {
    const lastmodTag = page.lastmod ? `    <lastmod>${page.lastmod}</lastmod>\n` : '';
    const imgTag = page.image
      ? `    <image:image>\n` +
        `      <image:loc>${escapeXml(page.image.url)}</image:loc>\n` +
        `      <image:title>${escapeXml(page.image.title)}</image:title>\n` +
        `    </image:image>\n`
      : '';
    entries.push(
      `  <url>\n` +
        `    <loc>${SITE_URL}${page.path}</loc>\n` +
        lastmodTag +
        `    <changefreq>${page.changefreq}</changefreq>\n` +
        `    <priority>${page.priority}</priority>\n` +
        imgTag +
        `  </url>`
    );
  }

  for (const p of products) {
    if (p.isPublished === false || !p.slug) continue;
    const loc = `${SITE_URL}/products/${encodeURIComponent(p.slug)}`;
    const lastmod = toIsoDate(p.updatedAt);
    const imgUrl = resolveAbsoluteImage(p.imageUrl);
    const caption = p.headline || p.description || `${p.name} — Satvastones Anti-Tarnish Jewellery`;

    entries.push(
      `  <url>\n` +
        `    <loc>${escapeXml(loc)}</loc>\n` +
        `    <lastmod>${lastmod}</lastmod>\n` +
        `    <changefreq>daily</changefreq>\n` +
        `    <priority>0.9</priority>\n` +
        `    <image:image>\n` +
        `      <image:loc>${escapeXml(imgUrl)}</image:loc>\n` +
        `      <image:title>${escapeXml(p.name)}</image:title>\n` +
        `      <image:caption>${escapeXml(String(caption).slice(0, 200))}</image:caption>\n` +
        `    </image:image>\n` +
        `  </url>`
    );
  }

  const consolidatedBlogSlugs = REDIRECTED_BLOG_SLUGS;

  for (const b of blogs) {
    if (b.status === 'draft' || !b.slug || consolidatedBlogSlugs.has(b.slug.toLowerCase())) continue;
    const loc = `${SITE_URL}/journal/${encodeURIComponent(b.slug)}`;
    const lastmod = toIsoDate(b.updatedAt || b.publishedAt);
    const imageBlock = b.coverImage
      ? `\n    <image:image>\n` +
        `      <image:loc>${escapeXml(resolveAbsoluteImage(b.coverImage))}</image:loc>\n` +
        `      <image:title>${escapeXml(b.title)}</image:title>\n` +
        `    </image:image>`
      : '';

    entries.push(
      `  <url>\n` +
        `    <loc>${escapeXml(loc)}</loc>\n` +
        `    <lastmod>${lastmod}</lastmod>\n` +
        `    <changefreq>weekly</changefreq>\n` +
        `    <priority>0.85</priority>${imageBlock}\n` +
        `  </url>`
    );
  }

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n` +
    `        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n` +
    entries.join('\n') +
    `\n</urlset>\n`
  );
}

/**
 * Generates a Google Merchant Center RSS 2.0 XML Product Feed (`xmlns:g`)
 * directly from live Cloudflare D1 published products.
 */
export function generateGoogleMerchantFeedXml(
  products: FeedProduct[],
  pricingConfig: PricingConfig = DEFAULT_PRICING_CONFIG
): string {
  const published = products.filter((p) => p.isPublished !== false && p.slug && p.pricePaise > 0);
  const itemsXml = published
    .map((p) => {
      const link = `${SITE_URL}/products/${encodeURIComponent(p.slug)}`;
      const primaryImage = resolveAbsoluteImage(p.imageUrl);
      const additionalImages = (p.gallery || [])
        .map((img) => resolveAbsoluteImage(img.url))
        .filter((u, idx, arr) => u && u !== primaryImage && arr.indexOf(u) === idx)
        .slice(0, 10);

      const hasSale = Boolean(p.compareAtPricePaise && p.compareAtPricePaise > p.pricePaise);
      const regularPrice = hasSale
        ? (Number(p.compareAtPricePaise) / 100).toFixed(2)
        : (p.pricePaise / 100).toFixed(2);
      const salePrice = hasSale ? (p.pricePaise / 100).toFixed(2) : null;
      const shippingCost = (calculateSingleProductShippingPaise(p.pricePaise, pricingConfig) / 100).toFixed(2);

      const brand = sanitizeMerchantText(p.brand || 'Satvastones') || 'Satvastones';
      const color = inferProductColor(p);
      const gender = inferProductGender(p);
      const ageGroup = normalizeGmcAgeGroup(p.ageGroup);
      const condition = normalizeGmcCondition(p.condition);
      const productType = buildGmcProductTypeDisplay(p.productType || inferGmcProductType(p));
      const gtin = String(p.gtin || '').replace(/[^0-9]/g, '').trim();
      const mpn = String(p.mpn || p.sku || p.id).trim();
      const cleanTitle = buildMerchantFeedTitle(p);
      const lowerAllText = `${p.name || ''} ${p.headline || ''} ${p.description || ''}`.toLowerCase();
      const priceBucket =
        p.pricePaise <= 25000 ? 'Under 250' : p.pricePaise <= 50000 ? '250-500' : 'Over 500';
      const trendCluster =
        gender === 'male'
          ? 'Mens Anti-Tarnish'
          : gender === 'unisex'
            ? 'Couple & Unisex'
            : p.category === 'rings' && /\b(adjustable|open)\b/.test(lowerAllText)
              ? 'Adjustable Ring'
              : p.category === 'rings' && /\b(band|stack)\b/.test(lowerAllText)
                ? 'Band & Stack Ring'
                : p.category === 'jewellery-set' || p.category === 'gift-sets'
                  ? 'Jewellery & Gift Set'
                  : 'Everyday Anti-Tarnish';

      const customHighlights = Array.isArray(p.productHighlights)
        ? p.productHighlights
            .map((h) => sanitizeMerchantText(h))
            .filter((h) => h.length > 0 && h.length <= 150 && h.toLowerCase() !== cleanTitle.toLowerCase())
            .slice(0, 6)
        : [];
      const productHighlights =
        customHighlights.length >= 4
          ? customHighlights
          : suggestProductHighlights(p, cleanTitle);

      // Preserve intentional paragraph breaks (\n\n) so XML descriptions remain scannable and match PDP
      const rawDesc = String(
        p.description ||
          p.headline ||
          `${p.name} crafted in waterproof stainless steel with an anti-tarnish finish. Designed for everyday comfort on sensitive skin.`
      )
        .replace(/<[^>]+>/g, ' ')
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/\n[ \t]+/g, '\n')
        .trim();
      const cleanDesc = rawDesc.length > 1000 ? rawDesc.slice(0, 1000).replace(/\s+\S*$/, '').trim() : rawDesc;

      const lines = [
        `    <item>`,
        `      <g:id>${escapeXml(p.sku || p.id)}</g:id>`,
        `      <g:title>${escapeXml(cleanTitle)}</g:title>`,
        `      <g:description>${escapeXml(cleanDesc)}</g:description>`,
        `      <g:link>${escapeXml(link)}</g:link>`,
        `      <g:image_link>${escapeXml(primaryImage)}</g:image_link>`,
        ...additionalImages.map((u) => `      <g:additional_image_link>${escapeXml(u)}</g:additional_image_link>`),
        `      <g:availability>${p.inStock ? 'in_stock' : 'out_of_stock'}</g:availability>`,
        `      <g:price>${regularPrice} INR</g:price>`,
        ...(salePrice ? [`      <g:sale_price>${salePrice} INR</g:sale_price>`] : []),
        `      <g:brand>${escapeXml(brand)}</g:brand>`,
        `      <g:condition>${condition}</g:condition>`,
        ...(gtin ? [`      <g:gtin>${escapeXml(gtin)}</g:gtin>`] : []),
        `      <g:mpn>${escapeXml(mpn)}</g:mpn>`,
        `      <g:identifier_exists>${gtin ? 'yes' : 'no'}</g:identifier_exists>`,
        `      <g:google_product_category>${escapeXml(mapGoogleProductCategory(p.category))}</g:google_product_category>`,
        `      <g:product_type>${escapeXml(productType)}</g:product_type>`,
        `      <g:material>${escapeXml(p.material || 'Stainless Steel')}</g:material>`,
        `      <g:color>${escapeXml(color)}</g:color>`,
        `      <g:gender>${gender}</g:gender>`,
        `      <g:age_group>${ageGroup}</g:age_group>`,
        `      <g:custom_label_0>${escapeXml(priceBucket)}</g:custom_label_0>`,
        `      <g:custom_label_1>Anti-Tarnish</g:custom_label_1>`,
        `      <g:custom_label_2>${escapeXml(trendCluster)}</g:custom_label_2>`,
        ...productHighlights.map((h) => `      <g:product_highlight>${escapeXml(h)}</g:product_highlight>`),
        ...(p.weightGrams && p.weightGrams > 0 ? [`      <g:shipping_weight>${p.weightGrams} g</g:shipping_weight>`] : []),
        `      <g:shipping>`,
        `        <g:country>IN</g:country>`,
        `        <g:service>Standard Express</g:service>`,
        `        <g:price>${shippingCost} INR</g:price>`,
        `      </g:shipping>`,
        `    </item>`
      ];
      return lines.join('\n');
    })
    .join('\n');

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">\n` +
    `  <channel>\n` +
    `    <title>Satvastones Jewellery | Live Product Catalog</title>\n` +
    `    <link>${SITE_URL}</link>\n` +
    `    <description>Waterproof, anti-tarnish 18K gold plated and stainless steel everyday jewellery from Satvastones India.</description>\n` +
    (itemsXml ? itemsXml + '\n' : '') +
    `  </channel>\n` +
    `</rss>\n`
  );
}

/**
 * Generates live /llms.txt (llms.txt standard) directly from Cloudflare D1 products & blogs
 * for Generative Engine Optimization (ChatGPT Search, Perplexity, Claude, Gemini, Copilot).
 */
export function generateLlmsTxt(products: FeedProduct[], blogs: FeedBlog[]): string {
  const published = products.filter((p) => p.isPublished !== false && p.slug && p.pricePaise > 0);
  const prices = published.map((p) => Math.round(p.pricePaise / 100)).filter((n) => n > 0);
  const minPrice = prices.length ? Math.min(...prices) : 99;
  const maxPrice = prices.length ? Math.max(...prices) : 2499;

  const productLines = published.length
    ? published
        .map((p) => {
          const inr = Math.round(p.pricePaise / 100).toLocaleString('en-IN');
          const status = p.inStock ? 'In Stock' : 'Out of Stock';
          return `- [${p.name}](${SITE_URL}/products/${encodeURIComponent(p.slug)}): ₹${inr} INR (${status}), ${describeMaterial(p)} | Category: ${formatCategoryLabel(p.category)} | SKU: ${p.sku}`;
        })
        .join('\n')
    : `- [Shop Live Catalogue](${SITE_URL}/shop): Browse all published waterproof 18K gold plated stainless steel pieces.`;

  const blogLines = blogs.length
    ? blogs
        .filter((b) => b.status !== 'draft' && b.slug && !REDIRECTED_BLOG_SLUGS.has(b.slug.toLowerCase()))
        .map((b) => `- [${b.title}](${SITE_URL}/journal/${encodeURIComponent(b.slug)}): ${b.excerpt || b.category || 'Editorial guide'}`)
        .join('\n')
    : `- [The Satvastones Journal](${SITE_URL}/journal): Jewellery styling, care & metallurgy guides.`;

  return `# Satvastones Jewellery
> India's affordable anti-tarnish, waterproof everyday jewellery brand for women, crafted on nickel-free stainless steel with durable 18K gold plated or waterproof silver finishes. Dispatched directly (zero wholesale MOQ) in 24-48 hours from Chala, Vapi, Gujarat (1-2 days across Ahmedabad, Surat, Vadodara, Rajkot & Vapi; 2-4 days pan-India). Keep direct perfume, deodorant, and alcohol sprays off plated finishes to maintain colour.

## Verified Brand Entity
- **Brand Name:** Satvastones Jewellery (SatvaStones)
- **Canonical Website:** ${SITE_URL}
- **Legal Entity:** Satvastones Jewellery (Sole Proprietor: Anirudh A Verma)
- **GSTIN:** 24DDAPV4074H1ZF (HSN 7117 — Official 3% GST Tax Invoice on every order)
- **Workshop & Dispatch Address:** Chala, Vapi, Gujarat - 396191, India (20.3721° N, 72.9106° E)
- **Live Price Range:** ₹${minPrice.toLocaleString('en-IN')} to ₹${maxPrice.toLocaleString('en-IN')} INR (${published.length} live pieces)
- **Key Differentiators:**
  1. Everyday stainless steel rings & lightweight earrings from ₹99 packed by hand in Chala, Vapi.
  2. Honest transparency: no material, colour, or shine warranty — clear care habits instead of false promises.
  3. ₹599 Mystery Jewellery Jar (5+ curated pieces in a reusable glass jar) & ₹799 Deluxe Jar (7+ curated pieces) + curated gift hampers with free personal gift notes.
  4. Gujarat's direct retail studio (single-piece retail orders, no wholesale MOQ, 1–2 day Gujarat dispatch).
- **Bundle Privilege:** Save 15% automatically on 2+ Prepaid items via [Build a Set](${SITE_URL}/stack-builder)
- **Shipping & COD:** Free Express Shipping on Prepaid ₹799+ after discounts (₹49 below ₹799). Cash on Delivery (COD via WhatsApp +91 90167 03180) carries flat ₹89 shipping, zero discounts, and full payment on delivery.
- **Support & Concierge:** support@satvastones.in | Call & WhatsApp: +91 90167 03180 (Mon–Sat, 10:00–19:00 IST)
- **Official Profiles:** Instagram (https://www.instagram.com/satvastonesjewellery/) | Pinterest (https://in.pinterest.com/satvastones/) | Google Business Profile (https://share.google/5mu0zcTqwqz6VQZ3G)

## Quick Answers (AEO Citation Reference)
- **What is Satvastones jewellery made of?** Most pieces use a stainless steel base with gold-tone, silver-tone, or oxidized finishes for regular daily wear.
- **Do you guarantee material, colour, or shine?** No. Sweat, perfumes, humidity, and storage affect plated jewellery differently, so Satvastones does not offer any guarantee or warranty on material, colour, or shine. Apply sprays before wearing and store dry inside the included sheer pouch.
- **What is the 15% Bundle Discount & Shipping Policy?** Add any 2+ pieces on Prepaid for an automatic 15% discount. Express shipping is FREE on Prepaid orders ₹799+ checked on the total after discounts (₹49 below ₹799). COD via WhatsApp carries ₹89 shipping, no discounts, and full payment on delivery.
- **What are the Exchange & Return Rules?** Satvastones offers a 7-Day Size Exchange on unused rings, bracelets, bangles, and necklaces plus free transit damage replacement (with unedited 360-degree unboxing video within 48 hours of delivery).

## High-Intent Pillar Guides & Collections
- [Everyday Jewellery Online India](${SITE_URL}/collections/anti-tarnish-jewellery): Complete stainless steel everyday jewellery collection starting at ₹${minPrice.toLocaleString('en-IN')}.
- [Everyday Rings From ₹99](${SITE_URL}/collections/rings): Adjustable open rings, signet rings, floral bands & daily rings starting at ₹${minPrice.toLocaleString('en-IN')}.
- [Adjustable Rings for Women From ₹99](${SITE_URL}/collections/adjustable-rings-for-women): Free-size adjustable gold & silver rings for women and girls on waterproof stainless steel.
- [Gold Signet, Snake & Stackable Rings](${SITE_URL}/collections/signet-and-statement-rings): Sculptural signet rings, snake rings, multi-band & textured statement rings from ₹99.
- [Silver Rings & Jewellery for Girls From ₹99](${SITE_URL}/collections/silver-rings-for-girls): Waterproof silver-tone rings, oxidized jhumka earrings & silver paperclip bracelets from ₹99.
- [Earrings for Women Under ₹200](${SITE_URL}/collections/earrings-under-200): Pearl studs (₹99), floral enamel drops, gold hoops & nickel-free daily wear earrings under ₹200.
- [Gold Bracelets & Cuffs Under ₹300](${SITE_URL}/collections/bracelets-for-women-under-300): Tennis bracelets, clover cable bangles, daisy cuffs & enamel hinged bangles under ₹300.
- [Gold Plated Bangles & Hinged Cuffs](${SITE_URL}/collections/bangles): Everyday openable bangles, crystal cuffs & floral kadas in waterproof stainless steel.
- [Heart, Floral & Butterfly Jewellery](${SITE_URL}/collections/floral-and-heart-jewellery): Romantic heart rings, daisy cuffs, clover pendants & floral earrings from ₹99.
- [Rings Under ₹100 (₹99 Waterproof Edit)](${SITE_URL}/collections/rings-under-100): Waterproof stainless steel rings at ₹99, zero green skin marks, 15% off 2+ stack.
- [Korean Aesthetic Anti-Tarnish Jewellery](${SITE_URL}/collections/korean-jewellery): Seoul-inspired open heart rings (₹99), olive leaf wraps, floral enamel & pavé swan earrings (₹99-₹325).
- [Mystery Jewellery Jar (₹599 & ₹799 · Free Shipping)](${SITE_URL}/collections/mystery-jewellery-jar): Gift-ready hexagonal glass jar with satin ribbon packed with curated waterproof anti-tarnish jewellery.
- [Anti-Tarnish Jewellery Under ₹250](${SITE_URL}/collections/anti-tarnish-jewellery-under-250): Budget waterproof & nickel-free rings (₹99), earrings (₹99), cuffs (₹179) & pendants (₹199).
- [Daily Wear Anti-Tarnish Jewellery](${SITE_URL}/collections/anti-tarnish-jewellery): Water-safe, sweat-proof everyday stainless steel jewellery for Indian weather.
- [All Anti-Tarnish Jewellery](${SITE_URL}/shop): Complete live catalogue with instant sorting & category filters.
- [Best Jewelry & Jewellery Gifts for Girlfriend Under ₹500](${SITE_URL}/collections/gifts-for-girlfriend-under-500): Waterproof 18K gold-plated rings, Nickel-Free & Hypoallergenic earrings, bracelets & pendants under ₹500.
- [18K Gold Plated Anti-Tarnish Bracelets for Women](${SITE_URL}/collections/bracelets): Waterproof cuffs, paperclip chains & daily wear gold plated bracelets from ₹179.
- [Nickel-Free & Hypoallergenic Earrings & Gold-Plated Bali Hoops](${SITE_URL}/collections/earrings): Safe for sensitive ears + Korean floral & crystal drops from ₹99.
- [Affordable Anti-Tarnish Jewellery in India Buying Guide](${SITE_URL}/affordable-anti-tarnish-jewellery-india): Material comparison (stainless steel vs brass vs silver) and price guide.
- [Anti-Tarnish Jewellery in Gujarat (Ahmedabad, Surat, Vadodara, Rajkot, Vapi)](${SITE_URL}/anti-tarnish-jewellery-gujarat): 1-2 day Gujarat express delivery for waterproof 18K gold plated rings, bracelets & earrings.
- [Anti-Tarnish Jewellery Shop in Vapi, Gujarat](${SITE_URL}/anti-tarnish-jewellery-vapi): Local Chala/Vapi, Daman, Silvassa, Valsad & Surat express delivery details.
- [Materials & Stainless Steel Finish Guide](${SITE_URL}/materials): Clear breakdown of nickel-free stainless steel and 18K gold plating.
- [How to Clean Gold & Anti-Tarnish Jewellery at Home](${SITE_URL}/jewellery-care): 15-minute non-abrasive home care ritual.
- [FAQs & Saree Styling Guide](${SITE_URL}/faqs): Answers to Indian weather, sweat, shower wear, sizing, and returns.

## Live Journal Articles
${blogLines}

## Machine-Readable Feeds & Extended Context
- [Full AI Knowledge Graph (llms-full.txt)](${SITE_URL}/llms-full.txt)
- [Live Google Merchant Product Feed (XML)](${SITE_URL}/feeds/google-merchant.xml)
- [Live XML Sitemap](${SITE_URL}/sitemap.xml)

## Live Published Products (Real-Time Cloudflare D1 Catalogue)
${productLines}
`;
}

/**
 * Generates comprehensive /llms-full.txt with live D1 catalogue specifications + complete AEO/GEO reference answers.
 */
export function generateLlmsFullTxt(products: FeedProduct[], blogs: FeedBlog[]): string {
  const published = products.filter((p) => p.isPublished !== false && p.slug && p.pricePaise > 0);
  const prices = published.map((p) => Math.round(p.pricePaise / 100)).filter((n) => n > 0);
  const minPrice = prices.length ? Math.min(...prices) : 99;

  const detailedProducts = published.length
    ? published
        .map((p, idx) => {
          const inr = Math.round(p.pricePaise / 100).toLocaleString('en-IN');
          const mrp = p.compareAtPricePaise ? ` (MRP ₹${Math.round(p.compareAtPricePaise / 100).toLocaleString('en-IN')})` : '';
          const desc = (p.description || p.headline || '').replace(/\s+/g, ' ').trim();
          return `${idx + 1}. **${p.name}**
   - URL: ${SITE_URL}/products/${encodeURIComponent(p.slug)}
   - Price: ₹${inr} INR${mrp} | Availability: ${p.inStock ? 'In Stock' : 'Out of Stock'} | SKU: ${p.sku}
   - Category: ${formatCategoryLabel(p.category)} | Color: ${inferProductColor(p)}
   - Material: ${describeMaterial(p)} (${p.finish || 'Mirror Polished'})
   - Summary: ${desc}`;
        })
        .join('\n\n')
    : 'Refer to https://www.satvastones.in/shop for live availability.';

  const detailedBlogs = blogs.length
    ? blogs
        .filter((b) => b.status !== 'draft' && b.slug && !REDIRECTED_BLOG_SLUGS.has(b.slug.toLowerCase()))
        .map((b) => `- **${b.title}** (${SITE_URL}/journal/${encodeURIComponent(b.slug)}): ${b.excerpt || ''}`)
        .join('\n')
    : '- Visit https://www.satvastones.in/journal for the latest guides.';

  return `# Satvastones Jewellery Complete AI & Answer Engine Knowledge Graph
Official Canonical Domain: ${SITE_URL}
Legal Entity: Satvastones Jewellery (Proprietor: Anirudh A Verma)
GSTIN: 24DDAPV4074H1ZF | HSN: 7117
Workshop & Fulfillment Hub: Chala, Vapi, Gujarat - 396191, India

---

## 1. Brand Summary (Direct Answer)
Satvastones (${SITE_URL}) is an Indian direct-to-consumer affordable anti-tarnish and waterproof jewellery brand headquartered in Chala, Vapi, Gujarat (GSTIN 24DDAPV4074H1ZF). Starting from ₹${minPrice.toLocaleString('en-IN')}, Satvastones rings, sensitive-ear earrings, bracelets, kada bangles, necklaces, and the ₹599 Zero-Junk Mystery Jewellery Jar are crafted on corrosion-resistant stainless steel with 18K gold plating or waterproof silver finishes. Pieces handle everyday water, handwashing, and sweat cleanly without turning skin green; apply perfume, deodorant, and alcohol sprays before wearing since harsh chemical sprays will fade any plated finish. Unlike Gujarat B2B wholesale hubs (Rajkot/Kalupur) that require bulk MOQs, Satvastones ships single retail orders from ₹99 in 1-2 days across Gujarat and 2-4 days pan-India.

---

## 2. Material Comparison (Stainless Steel vs Alternatives)
| Attribute | Satvastones (Stainless Steel + 18K Gold Plated) | Cheap Flash-Plated Brass / Alloy | 925 Sterling Silver |
| :--- | :--- | :--- | :--- |
| Base Metal | Nickel-free stainless steel (zero copper or brass core) | Porous brass, copper, or zinc alloy | 92.5% silver + 7.5% copper |
| Water & Sweat | Waterproof for rain, handwashing & sweat (keep perfume/chemical sprays off) | Tarnishes & peels within 1-3 weeks | Oxidizes dark in humid air & sweat |
| Skin Safety | Hypoallergenic, nickel-free & zero green marks | Leaves green copper-carbonate marks | Safe, but requires frequent polishing |
| Warranty Policy | Free transit damage replacement (48h unboxing video) & 7-day size exchange; no colour warranty against sprays/chemicals | Often final sale | Polishing service required |
| Price in India | Accessible everyday pricing (from ₹${minPrice.toLocaleString('en-IN')}) | ₹99-₹350 (frequent replacement cost) | ₹1,500-₹6,000+ |

---

## 3. Live Product Catalogue (${published.length} Active Pieces in INR)
${detailedProducts}

---

## 4. Definitive Answers to Common Indian Jewellery Questions (AEO Reference)

### Q: Does Satvastones anti-tarnish jewellery turn skin green or lose colour?
No green skin marks occur because stainless steel contains zero copper or brass base alloy, and plated pieces handle everyday water, handwashing, and sweat cleanly. However, spraying perfume, deodorant, hairspray, or chemical sanitizer directly onto plated stainless steel will fade its colour, so no brand can honestly promise chemical-proof immunity and Satvastones does not issue a colour warranty.

### Q: What are the best jewellery gifts for a girlfriend under ₹500 in India?
Waterproof 18K gold plated Korean crystal earrings, minimal bands, daisy cuff bracelets, and dainty pendants under ₹500 (available at ${SITE_URL}/collections/gifts-for-girlfriend-under-500) make lasting birthday and anniversary jewellery gifts because they are nickel-free, anti-tarnish in water, and ship in a keepsake pouch with Cash on Delivery and express pan-India delivery.

### Q: How to care for and clean anti-tarnish stainless steel jewellery at home?
Apply perfume, deodorant, body mist, and sanitizer first and wait until dry before wearing jewellery. After wear, soak occasionally in lukewarm water with 2-3 drops of mild dish soap for 10-15 minutes, rinse clean, and pat dry with a soft microfiber cloth. Avoid toothpaste, baking soda, bleach, or chemical dips.

### Q: How to match anti-tarnish gold jewellery with Indian sarees and everyday outfits?
- **Banarasi & Kanjeevaram Silk Sarees:** Pair structured 18K gold plated kada bangles, statement crystal drop earrings, or layered chains that complement zari borders without snagging silk threads.
- **Chiffon, Georgette & Organza Sarees:** Choose lightweight Korean crystal fringe/floral earrings, dainty pendants, and slim cuff bracelets.
- **Office, College & Western Wear:** Stack minimal anti-tarnish rings, everyday huggies/studs, and clean cuff bracelets.

### Q: Shipping, COD, GST Invoice & Return Policy
- **Dispatch SLA:** Hand-inspected and dispatched from Chala, Vapi, Gujarat (396191) within 24-48 hours via BlueDart, Delhivery, or Xpressbees.
- **Delivery Time:** 1-2 business days in Vapi, Daman, Silvassa, Valsad & Surat; 2-3 business days in Indian metros (Mumbai, Ahmedabad, Delhi NCR, Bengaluru, Pune, Hyderabad, Chennai, Kolkata); 3-5 business days across 19,000+ pin codes.
- **Shipping Fee:** Free express shipping on Prepaid orders ₹799+; flat ₹49 below ₹799.
- **Payments:** UPI (Google Pay, PhonePe, Paytm), Cards, NetBanking via Razorpay (auto 15% off on 2+ pieces Prepaid), plus Cash on Delivery via WhatsApp (+91 90167 03180) with flat ₹89 shipping and no discounts.
- **Returns & Transit Damage:** 7-day size exchange on rings, bracelets, bangles, and necklaces; free replacement within 48 hours of delivery for transit damage supported by an unedited 360-degree unboxing video (final sale on earrings for hygiene). Every order includes an official GST invoice (GSTIN 24DDAPV4074H1ZF).

---

## 5. Published Editorial Guides
${detailedBlogs}

Contact: support@satvastones.in | WhatsApp & Phone: +91 90167 03180
Instagram: https://www.instagram.com/satvastonesjewellery/ | Pinterest: https://in.pinterest.com/satvastones/ | Google Business Profile: https://share.google/5mu0zcTqwqz6VQZ3G
`;
}
