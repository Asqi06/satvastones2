/**
 * Hard Automated SEO, Schema & Anti-Hallucination Build Gate
 * Wired directly into `npm run build` so no AI agent or commit can ship:
 *  - Missing Merchant Listings schema (`shippingDetails.shippingRate` or `hasMerchantReturnPolicy`)
 *  - Restricted `FAQPage` or deprecated `HowTo` JSON-LD
 *  - Duplicate `<title>` tags (keyword cannibalization), `<title> > 60` chars, or `<meta description> > 155` chars
 *  - Garbled blind-regex copy (`everyday, everyday`, `Silver-Tone-Tone`, `UPI/Razorpay and UPI`, etc.)
 *  - SERP CTR friction (`UPI/Razorpay` inside `<meta name="description">`) or banned unverified claims (`COD`, `316L`, `18K PVD`, `waterproof`, `guaranteed`)
 *  - Public storefront imports of `adminStore.ts` or public `/api/products` draft/cost leaks
 */
import fs from 'node:fs';
import path from 'node:path';

const failures = [];
const fail = (msg) => failures.push(msg);

const decodeEntities = (s) =>
  String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

function walkFiles(dir, extFilter) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full, extFilter));
    else if (extFilter(ent.name)) out.push(full);
  }
  return out;
}

// 1. Source Architecture & Anti-Regression Locks
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
if (allDeps['@supabase/supabase-js']) {
  fail('[ARCHITECTURE] Forbidden unused SDK `@supabase/supabase-js` found in package.json (AGENTS.md Rule #2).');
}

const adminFreePublicFiles = [
  'src/layouts/BaseLayout.astro',
  'src/pages/index.astro',
  'src/pages/shop.astro',
  'src/pages/collections/[slug].astro',
  'src/pages/products/[slug].astro',
  'src/pages/journal/[slug].astro'
];
for (const rel of adminFreePublicFiles) {
  if (fs.existsSync(rel)) {
    const content = fs.readFileSync(rel, 'utf8');
    if (/stores\/adminStore/.test(content)) {
      fail(`[BUNDLE_BLOAT] Public page/layout ${rel} must NEVER import src/stores/adminStore.ts (AGENTS.md Rule #2).`);
    }
  }
}

const workerSrc = fs.readFileSync('src/worker.ts', 'utf8');
if (!workerSrc.includes('OfferShippingDetails') || !workerSrc.includes('shippingRate') || !workerSrc.includes('hasMerchantReturnPolicy')) {
  fail('[SCHEMA_REGRESSION] src/worker.ts is missing OfferShippingDetails.shippingRate or hasMerchantReturnPolicy in PDP SSR JSON-LD.');
}
if (/updateJsonLdNodes\(\s*html\s*,\s*['"]FAQPage['"]/.test(workerSrc)) {
  fail('[SCHEMA_REGRESSION] src/worker.ts must never inject restricted FAQPage JSON-LD (AGENTS.md Rule #5).');
}

const apiProductsSrc = fs.readFileSync('functions/api/products.ts', 'utf8');
if (!apiProductsSrc.includes('isPublished !== false') || !apiProductsSrc.includes('delete rawMeta.costPaise')) {
  fail('[SECURITY_LEAK] functions/api/products.ts must filter unpublished drafts (isPublished !== false) and strip costPaise for public GET requests.');
}

const feedsSrc = fs.readFileSync('src/lib/feeds.ts', 'utf8');
for (const mustHaveCol of ['birthday-gift-hampers', 'best-friend-gift-hampers', 'mystery-jewellery-jar']) {
  const mirrorRegex = new RegExp(`slug:\\s*['"]${mustHaveCol}['"][^}]*isMirror:\\s*true`);
  if (!feedsSrc.includes(`'${mustHaveCol}'`) || mirrorRegex.test(feedsSrc)) {
    fail(`[SITEMAP_REGRESSION] High-intent collection "${mustHaveCol}" must remain a primary (non-mirror) collection in src/lib/feeds.ts.`);
  }
}

// 1b. Typography & 2027 E-Commerce Compliance Guardrails
const seoHeadSrc = fs.readFileSync('src/components/SEOHead.astro', 'utf8');
if (/Instrument\+Serif|Instrument\+Sans|Source\+Code\+Pro/.test(seoHeadSrc)) {
  fail('[TYPOGRAPHY_REGRESSION] SEOHead.astro must use Lora + Plus Jakarta Sans (never revert to Instrument Serif/Sans or Source Code Pro).');
}
const welcomePopupSrc = fs.readFileSync('src/components/WelcomeOfferPopup.tsx', 'utf8');
if (/useState\(\s*true\s*\)/.test(welcomePopupSrc)) {
  fail('[CONSENT_DARK_PATTERN] WelcomeOfferPopup.tsx must never pre-check marketing consent (must default to useState(false)).');
}
if (!fs.existsSync('src/pages/compliance.astro') || !fs.existsSync('functions/api/grievances.ts')) {
  fail('[COMPLIANCE_MISSING] Required 2027 E-Commerce compliance page (/compliance) or recorded-copy grievance API (/api/grievances) is missing.');
}

// 2. Compiled `dist/` HTML, Metadata, JSON-LD & Copy Audit
const htmlFiles = walkFiles('dist', (name) => name.endsWith('.html'));
if (htmlFiles.length < 50) {
  fail(`[BUILD_INCOMPLETE] Expected >= 50 built HTML files in dist/, found ${htmlFiles.length}. Run astro build first.`);
}

const garbledCopyRe =
  /everyday,\s*everyday|Silver-Tone-Tone|UPI\/Razorpay and UPI|UPI &(?:amp;)? UPI\/Razorpay|quickly quickly|Everyday &(?:amp;)? Everyday|\ban gold-tone\b/i;
const bannedMetaClaimRe =
  /\b(?:316l|18k\s*pvd|water[\s-]?proof|anti[\s-]?tarnish\s+guarantee|\bcod\b|cash\s+on\s+delivery|free\s+delivery\s*₹?\s*499|guaranteed)\b/i;

const seenTitles = new Map();

for (const file of htmlFiles) {
  const rel = path.relative('dist', file).replace(/\\/g, '/');
  const html = fs.readFileSync(file, 'utf8');
  const isNoindex = /<meta name="robots" content="[^"]*noindex/i.test(html);
  const isRedirectStub = rel.startsWith('policies/') && rel !== 'policies/warranty/index.html';
  const isTemplate = rel === 'journal/_template/index.html' || rel === '404.html';

  const title = decodeEntities((html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '').trim();
  const desc = decodeEntities((html.match(/<meta name="description" content="([\s\S]*?)"/) || [])[1] || '').trim();

  if (!isNoindex && !isRedirectStub && !isTemplate) {
    if (!title) fail(`[META_MISSING] ${rel} has an empty <title>.`);
    if (title.length > 60) {
      fail(`[TITLE_TOO_LONG] ${rel} <title> is ${title.length} chars (max 60): "${title}"`);
    }
    if (!desc) fail(`[META_MISSING] ${rel} has an empty <meta name="description">.`);
    if (desc.length > 155) {
      fail(`[DESC_TOO_LONG] ${rel} <meta description> is ${desc.length} chars (max 155): "${desc}"`);
    }
    if (/UPI\s*(?:\/|&|and)\s*Razorpay/i.test(desc)) {
      fail(`[CTR_FRICTION] ${rel} <meta description> contains "UPI/Razorpay" or "UPI & Razorpay" SERP friction: "${desc}"`);
    }
    if (bannedMetaClaimRe.test(`${title} ${desc}`)) {
      fail(`[UNVERIFIED_CLAIM] ${rel} title/meta contains a banned claim (COD/316L/18K PVD/waterproof/guaranteed): "${title}" | "${desc}"`);
    }
    // Enforce 100% unique <title> across all indexable non-seed routes to prevent keyword cannibalization
    if (!rel.startsWith('products/')) {
      if (seenTitles.has(title)) {
        fail(`[DUPLICATE_TITLE_CANNIBALIZATION] ${rel} shares identical <title> with ${seenTitles.get(title)}: "${title}"`);
      } else {
        seenTitles.set(title, rel);
      }
    }
  }

  // Validate all JSON-LD blocks
  const ldBlocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  for (const block of ldBlocks) {
    let parsed;
    try {
      parsed = JSON.parse(block[1]);
    } catch (err) {
      fail(`[INVALID_JSON_LD] ${rel} contains malformed JSON-LD: ${err.message}`);
      continue;
    }
    const types = Array.isArray(parsed['@type']) ? parsed['@type'] : [parsed['@type']];
    if (types.includes('FAQPage') || types.includes('HowTo')) {
      fail(`[RESTRICTED_SCHEMA] ${rel} emits restricted/deprecated ${types.join('/')} JSON-LD (AGENTS.md Rule #5).`);
    }
    if (types.includes('Product') && parsed.offers?.['@type'] === 'Offer') {
      const rate = parsed.offers?.shippingDetails?.shippingRate;
      const ret = parsed.offers?.hasMerchantReturnPolicy;
      if (!rate || rate.value === undefined || rate.currency !== 'INR') {
        fail(`[MERCHANT_SCHEMA] ${rel} Product Offer is missing shippingDetails.shippingRate (value + INR).`);
      }
      if (!ret || ret.applicableCountry !== 'IN' || !ret.merchantReturnDays) {
        fail(`[MERCHANT_SCHEMA] ${rel} Product Offer is missing hasMerchantReturnPolicy (IN + merchantReturnDays).`);
      }
    }
  }

  if (garbledCopyRe.test(html)) {
    fail(`[GARBLED_COPY] ${rel} contains corrupted duplicate/regex text (e.g. "everyday, everyday" or "UPI/Razorpay and UPI").`);
  }
}

if (failures.length > 0) {
  console.error(`\n❌ SEO & ANTI-HALLUCINATION GUARDRAIL GATE FAILED (${failures.length} issue(s)):`);
  for (const f of failures) console.error(`  - ${f}`);
  console.error('\nFix all reported guardrail violations above before committing or deploying.\n');
  process.exit(1);
}

console.log(`✅ SEO & Anti-Hallucination Guardrail Gate passed across ${htmlFiles.length} built pages (${seenTitles.size} unique indexable titles).`);
