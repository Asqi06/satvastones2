/**
 * Post-Deploy Live Production Verification Gate (`npm run verify:live`)
 * Verifies live Cloudflare Worker SSR + D1 Database + Sitemap + Google Merchant Feed + Public APIs
 * so D1 database overrides never drift out of sync with static Astro code.
 */
const SITE = process.env.VERIFY_SITE_URL || 'https://www.satvastones.in';

let passed = 0;
let failed = 0;

const decodeEntities = (s) =>
  String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

function assert(cond, msg) {
  if (!cond) {
    console.error(`❌ FAIL: ${msg}`);
    failed += 1;
  } else {
    console.log(`✅ PASS: ${msg}`);
    passed += 1;
  }
}

// 1. Product Detail Pages: Merchant Listings Schema, Clean H1/Name, Title/Meta limits
const jarPdpRes = await fetch(`${SITE}/products/anti-tarnish-mystery-jewellery-jar-gift-set`);
const jarPdpHtml = await jarPdpRes.text();
const jarPdpTitle = decodeEntities((jarPdpHtml.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '').trim();
const jarPdpDesc = decodeEntities((jarPdpHtml.match(/<meta name="description" content="([\s\S]*?)"/) || [])[1] || '').trim();
const jarPdpH1 = decodeEntities(((jarPdpHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const jarPdpSchemas = [...jarPdpHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const prodNode = jarPdpSchemas.find((s) => s['@type'] === 'Product');

assert(jarPdpRes.status === 200, 'Classic Mystery Jar PDP returns HTTP 200');
assert(!/guaranteed|\|/i.test(jarPdpH1), `Classic Jar H1 has no pipes or "Guaranteed": "${jarPdpH1}"`);
assert(jarPdpTitle.length > 0 && jarPdpTitle.length <= 60, `Classic Jar <title> <= 60 chars (${jarPdpTitle.length}): "${jarPdpTitle}"`);
assert(jarPdpDesc.length > 0 && jarPdpDesc.length <= 155 && !/UPI\/Razorpay/i.test(jarPdpDesc), `Classic Jar <meta desc> <= 155 chars (${jarPdpDesc.length})`);
assert(
  prodNode?.offers?.shippingDetails?.shippingRate?.value === '49.00' &&
    prodNode?.offers?.shippingDetails?.shippingRate?.currency === 'INR',
  'Classic Jar OfferShippingDetails has valid shippingRate (49.00 INR)'
);
assert(
  prodNode?.offers?.hasMerchantReturnPolicy?.applicableCountry === 'IN' &&
    prodNode?.offers?.hasMerchantReturnPolicy?.merchantReturnDays === 7,
  'Classic Jar has valid MerchantReturnPolicy (IN, 7 days)'
);
assert(!jarPdpSchemas.some((s) => s['@type'] === 'FAQPage'), 'Classic Jar PDP emits zero restricted FAQPage JSON-LD');

const deluxeRes = await fetch(`${SITE}/products/deluxe-anti-tarnish-mystery-jewellery-jar`);
const deluxeHtml = await deluxeRes.text();
const deluxeSchemas = [...deluxeHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const deluxeProd = deluxeSchemas.find((s) => s['@type'] === 'Product');
assert(deluxeProd?.offers?.shippingDetails?.shippingRate?.value === '0.00', 'Deluxe ₹799 Jar OfferShippingDetails has free shippingRate (0.00 INR)');

// 2. 3-Way Anti-Cannibalization Check (PDP vs Collection vs Journal Guide in D1)
const [colJarRes, journalJarRes] = await Promise.all([
  fetch(`${SITE}/collections/mystery-jewellery-jar`),
  fetch(`${SITE}/journal/mystery-jewellery-jar-india-whats-inside-guide`)
]);
const colJarHtml = await colJarRes.text();
const journalJarHtml = await journalJarRes.text();
const colJarTitle = decodeEntities((colJarHtml.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '').trim();
const journalJarTitle = decodeEntities((journalJarHtml.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '').trim();
const journalSchemas = [...journalJarHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

assert(
  jarPdpTitle !== colJarTitle && colJarTitle !== journalJarTitle && jarPdpTitle !== journalJarTitle,
  `Mystery Jar PDP, Collection, and Journal titles are 100% distinct`
);
assert(!journalSchemas.some((s) => s['@type'] === 'FAQPage'), 'Journal article emits zero restricted FAQPage JSON-LD');
assert(
  journalJarHtml.includes('/products/anti-tarnish-mystery-jewellery-jar-gift-set'),
  'Journal guide links directly to commercial Classic Mystery Jar PDP'
);

// 3. Key Money Pages Metadata & Clean Copy Check
const keyRoutes = [
  '/',
  '/shop',
  '/collections/rings-under-100',
  '/collections/adjustable-rings-for-women',
  '/collections/earrings-under-200',
  '/collections/bracelets-for-women-under-300',
  '/collections/gift-hampers',
  '/collections/birthday-gift-hampers',
  '/collections/gifts-for-girlfriend-under-500',
  '/journal/best-anti-tarnish-jewellery-gifts-for-girlfriend-under-500-india'
];
for (const route of keyRoutes) {
  const r = await fetch(`${SITE}${route}`);
  const h = await r.text();
  const t = decodeEntities((h.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '').trim();
  const d = decodeEntities((h.match(/<meta name="description" content="([\s\S]*?)"/) || [])[1] || '').trim();
  const h1 = decodeEntities(((h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  assert(r.status === 200 && t.length <= 60, `${route} <title> <= 60 chars (${t.length}): "${t}"`);
  assert(d.length <= 155 && !/UPI\s*(?:\/|&|and)\s*Razorpay/i.test(d), `${route} <meta desc> <= 155 chars (${d.length}) & no UPI/Razorpay friction`);
  assert(
    !/everyday,\s*everyday|Silver-Tone-Tone|UPI\/Razorpay and UPI|Everyday &(?:amp;)? Everyday/i.test(h),
    `${route} has zero garbled regex copy`
  );
  if (route === '/collections/gift-hampers') {
    assert(/Gift Box/i.test(t) && /Gift Box/i.test(h1), `/collections/gift-hampers targets "Gift Box" in title & H1`);
  }
  if (route === '/collections/earrings-under-200') {
    assert(h1.includes('₹49'), `/collections/earrings-under-200 H1 shows live ₹49 starting price`);
  }
  if (route === '/collections/rings-under-100') {
    assert(/Ring Sets?/i.test(t) && /₹84/.test(h), `/collections/rings-under-100 targets "Ring Set" + ₹84 combo math`);
  }
}
assert(
  colJarHtml.includes('Under ₹100') && colJarHtml.includes('Under ₹300') && colJarHtml.includes('Under ₹500') && !/UPI\s*(?:\/|&|and)\s*Razorpay/i.test(colJarHtml),
  '/collections/mystery-jewellery-jar shows honest Under ₹100 / ₹300 / ₹500 budget pickers'
);

// 4. Live Sitemap & Google Merchant Center XML Feed Check
const [smRes, gmcRes] = await Promise.all([
  fetch(`${SITE}/sitemap.xml`),
  fetch(`${SITE}/feeds/google-merchant.xml`)
]);
const smXml = await smRes.text();
const gmcXml = await gmcRes.text();
assert(smXml.includes(`${SITE}/collections/birthday-gift-hampers`), 'sitemap.xml includes /collections/birthday-gift-hampers');
assert(smXml.includes(`${SITE}/collections/best-friend-gift-hampers`), 'sitemap.xml includes /collections/best-friend-gift-hampers');

const gmcTitles = [...gmcXml.matchAll(/<g:title>(.*?)<\/g:title>/g)].map((m) => m[1]);
const badGmc = gmcTitles.filter((t) => /\beveryday\b.*\beveryday\b|guaranteed|[₹$]|\/$|,\s*&amp;/i.test(t));
assert(gmcTitles.length > 0 && badGmc.length === 0, `google-merchant.xml has ${gmcTitles.length} items with 0 garbled/policy-violating titles`);

// 5. Public API Security & D1 Cleanliness Check
const [apiProdRes, apiBlogRes] = await Promise.all([
  fetch(`${SITE}/api/products`),
  fetch(`${SITE}/api/blogs`)
]);
const apiProds = (await apiProdRes.json()).products || [];
const apiBlogs = (await apiBlogRes.json()).blogs || [];
assert(apiProds.length > 0 && !apiProds.some((p) => p.isPublished === false), `Public /api/products hides unpublished drafts (${apiProds.length} live)`);
assert(!apiProds.some((p) => p.costPaise !== undefined), 'Public /api/products strips internal costPaise');
assert(
  !apiProds.some((p) => /\bcod\b|cash on delivery/i.test(`${p.seoDescription || ''} ${p.seoTitle || ''}`)),
  'Zero D1 products contain stale COD seoTitle/seoDescription overrides'
);
assert(
  !apiBlogs.some((b) => b.slug === 'best-affordable-anti-tarnish-waterproof-jewellery-brand-in-india-complete-2026-buyer-s-guide'),
  'Redirected legacy unverified blog is unpublished from /api/blogs'
);

// 6. Typography & 2027 E-Commerce Amendment Rules (G.S.R. 789(E)) Live Checks
assert(
  jarPdpHtml.includes('family=Lora:') && jarPdpHtml.includes('Plus+Jakarta+Sans') && !jarPdpHtml.includes('Instrument+Serif'),
  'Live storefront loads Lora + Plus Jakarta Sans (zero Instrument Serif AI-template fonts)'
);
assert(
  jarPdpHtml.includes('Country of Origin') && jarPdpHtml.includes('Expiry / Best Before') && jarPdpHtml.includes('Not Applicable'),
  'Live PDP displays mandatory Country of Origin & Expiry/Best Before (N/A) before checkout'
);
assert(
  apiProds.every((p) => typeof p.lowestPrice30dPaise === 'number' && p.lowestPrice30dPaise > 0),
  'Public /api/products returns verified lowestPrice30dPaise for all live SKUs'
);
const [compRes, grvRes] = await Promise.all([
  fetch(`${SITE}/compliance`),
  fetch(`${SITE}/grievance-redressal`)
]);
const compHtml = await compRes.text();
const grvHtml = await grvRes.text();
assert(
  compRes.status === 200 && compHtml.includes('Certificate of Dark-Pattern Free Interface Compliance') && compHtml.includes('SS-DPA-2027-01'),
  'Live /compliance displays 2027 Annual Dark-Pattern Self-Audit Certificate'
);
assert(
  grvRes.status === 200 && grvHtml.includes('id="grievance-form"') && grvHtml.includes('consumerhelpline.gov.in') && grvHtml.includes('1915'),
  'Live /grievance-redressal provides recorded-copy complaint form & NCH 1915 escalation'
);

// 7. Zero-Stale-Cache Verification (Mobile & Desktop Immediate Deploy Visibility)
const cacheRoutes = ['/', '/products/anti-tarnish-mystery-jewellery-jar-gift-set', '/about', '/compliance'];
for (const route of cacheRoutes) {
  const cr = await fetch(`${SITE}${route}`);
  const cc = (cr.headers.get('cache-control') || '').toLowerCase();
  const cdnCc = (cr.headers.get('cdn-cache-control') || '').toLowerCase();
  const ver = cr.headers.get('x-satva-version') || '';
  assert(
    cr.status === 200 && cc.includes('no-store') && cc.includes('no-cache') && cdnCc.includes('no-store') && ver.length > 0,
    `${route} enforces zero-stale HTML cache (CC="${cc}", CDN="${cdnCc}", ver="${ver}")`
  );
}
const promoImgRes = await fetch(`${SITE}/images/promo/hero-poster.webp?v=3`);
const promoImgCc = (promoImgRes.headers.get('cache-control') || '').toLowerCase();
assert(
  promoImgRes.status === 200 && !promoImgCc.includes('2592000') && promoImgCc.includes('must-revalidate'),
  `Unhashed promo image uses ETag revalidation without 30-day lock (CC="${promoImgCc}")`
);

// 8. Live Instagram Reels API Security & R2 Video Range-Streaming Check
const igRes = await fetch(`${SITE}/api/instagram-reels`);
const igCc = (igRes.headers.get('cache-control') || '').toLowerCase();
const igJson = await igRes.json();
assert(
  igRes.status === 200 && igJson.success === true && Array.isArray(igJson.reels) && igJson.reels.length >= 3 && igJson.accessToken === undefined && igCc.includes('no-cache'),
  `Public /api/instagram-reels serves ${igJson.reels?.length || 0} live reels with no-cache & zero token leak (source=${igJson.source})`
);
for (const reel of (igJson.reels || []).slice(0, 6)) {
  const vidUrl = reel.videoUrl.startsWith('http') ? reel.videoUrl : `${SITE}${reel.videoUrl}`;
  const vr = await fetch(vidUrl, { headers: { Range: 'bytes=0-1023' } });
  const vct = (vr.headers.get('content-type') || '').toLowerCase();
  assert(
    (vr.status === 206 || vr.status === 200) && vct.includes('video/mp4'),
    `Reel video "${reel.id}" streams HTTP ${vr.status} (${vct})`
  );
}

if (failed > 0) {
  console.error(`\n❌ LIVE PRODUCTION VERIFICATION FAILED (${failed} failed, ${passed} passed).`);
  process.exit(1);
}
console.log(`\n✅ ALL ${passed} LIVE PRODUCTION VERIFICATION CHECKS PASSED!`);
