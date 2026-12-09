/**
 * Shared Google Merchant Center (GMC) formatting, attribute inference,
 * title validation, and highlight helpers used across Admin UI, Feeds, and SSR.
 */

export type GmcGender = 'female' | 'male' | 'unisex';
export type GmcAgeGroup = 'adult' | 'kids' | 'toddler' | 'infant';
export type GmcCondition = 'new' | 'refurbished' | 'used';

export interface MerchantAttributeSource {
  name?: string;
  headline?: string;
  description?: string;
  category?: string;
  material?: string;
  finish?: string;
  dimensions?: string;
  sku?: string;
  id?: string;
  brand?: string;
  productType?: string;
  color?: string;
  gender?: GmcGender | string;
  ageGroup?: GmcAgeGroup | string;
  gtin?: string;
  mpn?: string;
  condition?: GmcCondition | string;
  merchantTitle?: string;
  productHighlights?: string[];
}

const PROMO_PHRASE_RE =
  /\b(free shipping|free delivery|best quality|best seller|bestseller|top rated|#1|number 1|sale|discount|flat \d+%|%\s*off|limited time|hurry|buy now|order now|cash on delivery|\bcod\b|cheap|lowest price|guaranteed)\b/i;

const GIMMICKS_RE = /[—–|★✦✨🔥💥✅❤️💎⭐🎁]/;

const ALLOWED_CAPS_CODES = new Set(['18K', '14K', '24K', '316L', 'PVD', 'AAA', 'CZ', 'CNC']);

export function normalizeGmcGender(value: unknown, source?: MerchantAttributeSource): GmcGender {
  const raw = String(value || '').toLowerCase().trim();
  if (raw === 'male' || raw === 'men') return 'male';
  if (raw === 'unisex') return 'unisex';
  if (raw === 'female' || raw === 'women') return 'female';

  const haystack = `${source?.name || ''} ${source?.headline || ''} ${source?.description || ''}`.toLowerCase();
  if (/\b(couple|couples|unisex|men\s*&\s*women|men and women|him and her)\b/.test(haystack)) {
    return 'unisex';
  }
  const hasMen = /\b(men|mens|men's|gents|boys|male)\b/.test(haystack);
  const hasWomen = /\b(women|womens|women's|ladies|girls|girlfriend|bride|bridal|female)\b/.test(haystack);
  if (hasMen && !hasWomen) return 'male';
  if (hasMen && hasWomen) return 'unisex';
  return 'female';
}

export function normalizeGmcAgeGroup(value: unknown): GmcAgeGroup {
  const raw = String(value || '').toLowerCase().trim();
  if (raw === 'kids' || raw === 'toddler' || raw === 'infant' || raw === 'adult') return raw;
  return 'adult';
}

export function normalizeGmcCondition(value: unknown): GmcCondition {
  const raw = String(value || '').toLowerCase().trim();
  if (raw === 'refurbished' || raw === 'used' || raw === 'new') return raw;
  return 'new';
}

export function inferGmcColor(source: MerchantAttributeSource): string {
  const explicit = String(source.color || '').trim();
  if (explicit) return explicit;

  const nameLower = `${source.name || ''} ${source.headline || ''}`.toLowerCase();
  const fullLower = `${nameLower} ${source.material || ''} ${source.finish || ''} ${source.description || ''}`.toLowerCase();

  if (nameLower.includes('rose gold')) return 'Rose Gold';
  const baseMetal = /\bsilver\b/.test(nameLower) || /\brhodium\b/.test(fullLower) ? 'Silver' : 'Gold';

  if (/\bwhite\b|\benamel\b/.test(nameLower)) return `${baseMetal} / White`;
  if (/\bblack\b|\bonyx\b/.test(nameLower)) return `${baseMetal} / Black`;
  if (/\bgreen\b|\bemerald\b/.test(fullLower)) return `${baseMetal} / Green`;
  if (/\bblue\b/.test(nameLower)) return `${baseMetal} / Light Blue`;
  if (/\bpink\b|\bblush\b/.test(fullLower)) return `${baseMetal} / Pink`;
  if (/\bpurple\b|\bamethyst\b/.test(fullLower)) return `${baseMetal} / Purple`;
  if (/\bpearl\b|\bivory\b/.test(nameLower)) return `${baseMetal} / Pearl`;
  return baseMetal;
}

export function inferGmcProductType(source: MerchantAttributeSource): string {
  const explicit = String(source.productType || '').trim();
  if (explicit && explicit.includes('>')) return explicit;

  const cat = String(source.category || '').toLowerCase().trim();
  const hay = `${source.name || ''} ${source.headline || ''}`.toLowerCase();

  if (cat === 'rings') {
    if (/\b(statement|triple-band|triple band|butterfly|crown)\b/.test(hay)) {
      return /\badjustable\b/.test(hay)
        ? 'Jewelry > Rings > Adjustable Statement Rings'
        : 'Jewelry > Rings > Statement Rings';
    }
    if (/\b(wrap|open|adjustable)\b/.test(hay)) return 'Jewelry > Rings > Adjustable Rings';
    if (/\b(band|plumeria|minimal)\b/.test(hay)) return 'Jewelry > Rings > Band Rings';
    return 'Jewelry > Rings > Everyday Rings';
  }
  if (cat === 'earrings') {
    if (/\b(hoop|huggie|bali)\b/.test(hay)) return 'Jewelry > Earrings > Hoop Earrings';
    if (/\b(drop|dangle|tassel)\b/.test(hay)) return 'Jewelry > Earrings > Drop Earrings';
    return 'Jewelry > Earrings > Stud Earrings';
  }
  if (cat === 'necklaces') {
    if (/\b(pendant|heart)\b/.test(hay)) return 'Jewelry > Necklaces > Pendant Necklaces';
    if (/\b(snake|herringbone|chain)\b/.test(hay)) return 'Jewelry > Necklaces > Chain Necklaces';
    return 'Jewelry > Necklaces > Fashion Necklaces';
  }
  if (cat === 'bracelets') {
    if (/\bcuff\b/.test(hay)) return 'Jewelry > Bracelets > Cuff Bracelets';
    if (/\b(paperclip|double-layer|charm|chain)\b/.test(hay)) return 'Jewelry > Bracelets > Charm & Chain Bracelets';
    return 'Jewelry > Bracelets > Fashion Bracelets';
  }
  if (cat === 'bangles') return 'Jewelry > Bracelets > Bangle & Kada Bracelets';
  if (cat === 'mystery-jewellery-jar') return 'Jewelry > Jewelry Sets > Mystery Jewelry Gift Jars';
  if (cat === 'gift-sets' || cat === 'jewellery-set') return 'Jewelry > Jewelry Sets > Fashion Jewelry Sets';
  return 'Jewelry > Fashion Jewelry';
}

export function buildGmcProductTypeDisplay(value: string): string {
  return String(value || '').replace(/\bJewellery\b/g, 'Jewelry').trim();
}

export function sanitizeMerchantText(text: string): string {
  return String(text || '')
    .replace(/[—–]+/g, ', ')
    .replace(/\|+/g, ' ')
    .replace(/[★✦✨🔥💥✅❤️💎⭐🎁•]+/g, ' ')
    .replace(PROMO_PHRASE_RE, '')
    .replace(/\s+,/g, ',')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,\s-]+|[,\s-]+$/g, '')
    .trim();
}

/**
 * Builds a Google Shopping title matching:
 * [Brand] + [Gender/Age Group] + [Product Type/Design] + [Key Material/Finish] + [Color/Size/Pattern]
 * Keeps core product keywords front-loaded in <= 70 chars and stays <= 150 chars with zero promo/symbols.
 */
export function buildOptimizedMerchantTitle(source: MerchantAttributeSource): string {
  const brand = sanitizeMerchantText(source.brand || 'Satvastones') || 'Satvastones';
  const gender = normalizeGmcGender(source.gender, source);
  const ageGroup = normalizeGmcAgeGroup(source.ageGroup);

  const genderLabel =
    gender === 'male' ? "Men's" : gender === 'unisex' ? 'Unisex' : "Women's";
  const audienceToken = ageGroup === 'kids' ? `Kids' ${genderLabel === "Women's" ? 'Girls' : genderLabel}` : genderLabel;

  let design = String(source.name || 'Jewelry Piece')
    .replace(/\bJewellery\b/g, 'Jewelry')
    .replace(/\bjewellery\b/g, 'jewelry')
    .replace(new RegExp(`^${brand}\\s+`, 'i'), '')
    .replace(/^(?:women['’]?s|women|men['’]?s|men|unisex|girls['’]?|girls)\s+/i, '')
    .replace(/\s*\([^)]*(steel|nickel-free|anti-tarnish|316l)[^)]*\)/gi, '')
    .replace(/\bfor\s+(women|men|girls|couples)\b/gi, '')
    .replace(/[—–|]+/g, ' ')
    .replace(/\s+-\s+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const color = inferGmcColor(source);
  const isSilver = color.toLowerCase().startsWith('silver');
  const designLower = design.toLowerCase();
  const hasSteel = /\b(304|316l|stainless\s*steel)\b/i.test(designLower);
  const hasGoldPlated = /\b(18k|gold\s*plated|pvd)\b/i.test(designLower);
  const hasAntiTarnish = /\b(anti[- ]?tarnish|waterproof)\b/i.test(designLower);

  const materialToken = isSilver
    ? hasSteel
      ? hasAntiTarnish ? '' : 'Waterproof Anti-Tarnish'
      : 'Waterproof 316L Stainless Steel'
    : hasSteel
      ? hasGoldPlated
        ? hasAntiTarnish ? '' : 'Waterproof Anti-Tarnish'
        : hasAntiTarnish ? '18K Gold Plated' : 'Waterproof Anti-Tarnish'
      : hasGoldPlated
        ? '316L Stainless Steel'
        : '18K Gold Plated Waterproof Steel';

  const catLower = String(source.category || '').toLowerCase();
  const sizeOrPatternToken =
    catLower === 'rings' &&
    /\badjustable|open\b/i.test(`${design} ${source.headline || ''} ${source.description || ''}`) &&
    !/\badjustable|free\s*size\b/i.test(designLower)
      ? 'Adjustable Free Size'
      : '';

  const colorAlreadyInDesign = color
    .toLowerCase()
    .split(/[\s/]+/)
    .some((c) => c.length > 2 && designLower.includes(c));

  const parts = [
    brand,
    audienceToken,
    sanitizeMerchantText(design),
    materialToken,
    !colorAlreadyInDesign ? color : '',
    sizeOrPatternToken
  ].filter(Boolean);

  // Clean word-boundary cap (<= 115 chars) so Google Shopping never truncates mid-word
  let joined = parts.join(' ').replace(/\s{2,}/g, ' ').trim();
  if (joined.length > 115) {
    const cut = joined.slice(0, 115);
    const lastSpace = cut.lastIndexOf(' ');
    joined = (lastSpace > 60 ? cut.slice(0, lastSpace) : cut).replace(/[,\s-]+$/, '').trim();
  }
  return joined;
}

export function validateMerchantTitle(title: string): {
  length: number;
  first70: string;
  warnings: string[];
  ok: boolean;
} {
  const clean = String(title || '').trim();
  const warnings: string[] = [];

  if (!clean) {
    warnings.push('Title is empty.');
  }
  if (clean.length > 150) {
    warnings.push(`Too long (${clean.length}/150 chars max).`);
  }
  if (clean.length > 0 && clean.length < 35) {
    warnings.push('Very short title — include Gender, Product Type, Material/Finish, and Color.');
  }
  if (GIMMICKS_RE.test(clean)) {
    warnings.push('Remove decorative symbols (—, |, ★, ✦, emojis).');
  }
  if (PROMO_PHRASE_RE.test(clean)) {
    warnings.push('Remove promotional text (e.g. Free Shipping, Sale, COD, Best Quality).');
  }

  const allCapsWords = clean.match(/\b[A-Z]{3,}\b/g)?.filter((w) => !ALLOWED_CAPS_CODES.has(w)) || [];
  if (allCapsWords.length > 0) {
    warnings.push(`Avoid ALL CAPS words: ${allCapsWords.join(', ')}.`);
  }

  const first70 = clean.slice(0, 70);
  if (clean.length >= 25 && !/\b(ring|earring|hoop|stud|necklace|chain|pendant|bracelet|cuff|bangle|kada|jar|set)\b/i.test(first70)) {
    warnings.push('Front-load product type (Ring, Earrings, Necklace, Bracelet, Jar) within the first 70 chars for mobile.');
  }

  return {
    length: clean.length,
    first70,
    warnings,
    ok: clean.length > 0 && warnings.length === 0
  };
}

export function suggestProductHighlights(source: MerchantAttributeSource, titleToAvoid = ''): string[] {
  const color = inferGmcColor(source);
  const isSilver = color.toLowerCase().startsWith('silver');
  const cat = String(source.category || '').toLowerCase();
  const hay = `${source.name || ''} ${source.headline || ''} ${source.description || ''} ${source.dimensions || ''}`.toLowerCase();
  const dim = String(source.dimensions || '').trim();

  const candidates: string[] = [];

  if (cat === 'mystery-jewellery-jar') {
    candidates.push(
      'Includes assorted rings, earrings, necklaces, or bracelets packed in fabric gift pouches',
      'Reusable hexagonal glass storage jar topped with a metal lid and red satin ribbon',
      'Crafted in sweat-safe 316L stainless steel suited for sensitive skin',
      'Compact 80g countertop jar keeps daily jewellery organized and travel-ready',
      'Ready-to-gift keepsake jar format with brass-toned clasp details'
    );
  } else {
    candidates.push(
      isSilver
        ? 'High-luster rhodium-polished surface crafted for sweat and shower resistance'
        : 'Vacuum PVD coating resists humidity, perfume mist, and everyday handwashing',
      'Nickel-free surgical alloy prevents green skin discoloration and ear irritation'
    );

    if (cat === 'rings') {
      candidates.push(
        /\badjustable|open|wrap\b/.test(hay)
          ? 'Open-back band gently flexes to fit most finger sizes comfortably'
          : 'Smooth rounded inner edges provide pinch-free all-day finger comfort',
        dim ? `Balanced band proportions: ${dim}` : 'Slim stacking profile pairs effortlessly across index, middle, or ring fingers'
      );
    } else if (cat === 'earrings') {
      candidates.push(
        /\bhoop|huggie\b/.test(hay)
          ? 'Click-lock hinge closure secures firmly without snagging hair or dupattas'
          : 'Featherweight balanced post sits flush on the lobe without downward pull',
        dim ? `Measured drop profile: ${dim}` : 'Versatile sculptural silhouette transitions from workday wear to evening outfits'
      );
    } else if (cat === 'necklaces') {
      candidates.push(
        dim ? `Layered collar fit: ${dim}` : 'Lobster clasp with extension links lets you style from collar to collarbone',
        'Smooth chain links resist tangling and sit flat against daily necklines'
      );
    } else {
      candidates.push(
        /\bcuff\b/.test(hay)
          ? 'Contoured oval cuff geometry hugs the wrist without twisting or snagging sleeves'
          : 'Dual-chain drape with clasp extender adjusts smoothly across wrist sizes',
        dim ? `Wrist dimensions: ${dim}` : 'Low-profile hardware stacks cleanly beside wristwatches and bangles'
      );
    }

    candidates.push('Wipe clean with a dry microfiber cloth after workouts or monsoon wear');
  }

  // Filter out empty items, ensure < 150 chars, and trim if needed
  const normalizedTitle = titleToAvoid.toLowerCase();
  return candidates
    .map((line) => line.replace(/[—–]/g, ', ').trim().slice(0, 148))
    .filter((line) => line.length > 0 && (!normalizedTitle || line.toLowerCase() !== normalizedTitle))
    .slice(0, 5);
}
