export interface ProductSeoInput {
  name: string;
  description?: string;
  category: string;
  pricePaise: number;
  material?: string;
  finish?: string;
  customSeoTitle?: string;
  customSeoDescription?: string;
}

export interface ProductMaterialSpec {
  isSilverOnly: boolean;
  isOxidized: boolean;
  steelGrade: 'stainless' | '304' | '316L';
  steelShort: string;
  displayMaterial: string;
  schemaMaterial: string;
  badgeLabel: string;
  descMetalPhrase: string;
}

export interface ProductSeoMeta {
  title: string;
  description: string;
  coreName: string;
  materialSpec: ProductMaterialSpec;
}

export function clampCleanText(value: string, maxLen: number): string {
  const clean = String(value || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = lastSpace > Math.floor(maxLen * 0.55) ? sliced.slice(0, lastSpace) : sliced;
  return `${trimmed.replace(/[,;:\-–—&]+$/, '').trim()}…`;
}

export function resolveProductMaterialSpec(input: {
  name: string;
  description?: string;
  material?: string;
  finish?: string;
}): ProductMaterialSpec {
  const nameAndDesc = `${input.name || ''} ${input.description || ''}`;
  const fullText = `${nameAndDesc} ${input.material || ''} ${input.finish || ''}`;
  const lowerNameFinish = `${input.name || ''} ${input.finish || ''}`.toLowerCase();

  const isOxidized = /\boxidi[sz]ed\b/i.test(fullText);
  const mentionsSilver = /\bsilver\b/i.test(lowerNameFinish) || isOxidized;
  const mentionsGold = /\bgold\b/i.test(lowerNameFinish);
  const isSilverOnly = mentionsSilver && !mentionsGold;

  // Preserve explicit non-steel material labels; otherwise standardize honestly as Stainless Steel
  const rawMaterial = String(input.material || '').trim();
  const hasExplicitNonSteel = /\b(brass|copper|alloy|zinc)\b/i.test(rawMaterial) && !/\bsteel\b/i.test(fullText);
  const steelGrade: 'stainless' | '304' | '316L' = 'stainless';
  const steelShort = 'Stainless Steel';

  if (hasExplicitNonSteel) {
    const cleanMat = rawMaterial.slice(0, 80);
    return {
      isSilverOnly,
      isOxidized,
      steelGrade: 'stainless',
      steelShort: cleanMat,
      displayMaterial: cleanMat,
      schemaMaterial: cleanMat,
      badgeLabel: isSilverOnly ? 'Silver Finish' : '18K Gold Plated',
      descMetalPhrase: cleanMat.toLowerCase()
    };
  }

  if (isOxidized) {
    return {
      isSilverOnly: true,
      isOxidized: true,
      steelGrade,
      steelShort,
      displayMaterial: `Nickel-Free Oxidized Silver Finish on Stainless Steel`,
      schemaMaterial: `Oxidized Silver Finish, Stainless Steel`,
      badgeLabel: `Nickel-Free · Oxidized Silver`,
      descMetalPhrase: `oxidized silver finish`
    };
  }

  if (isSilverOnly) {
    return {
      isSilverOnly: true,
      isOxidized: false,
      steelGrade,
      steelShort,
      displayMaterial: `Stainless Steel (Waterproof Silver Finish)`,
      schemaMaterial: `Stainless Steel, Silver Finish`,
      badgeLabel: `Waterproof Silver · Stainless Steel`,
      descMetalPhrase: `waterproof silver stainless steel`
    };
  }

  const goldCoating = /\bpvd\b/i.test(fullText) ? '18K Gold PVD Plated' : '18K Gold Plated';
  return {
    isSilverOnly: false,
    isOxidized: false,
    steelGrade,
    steelShort,
    displayMaterial: `${steelShort} + ${goldCoating}`,
    schemaMaterial: `${steelShort}, ${goldCoating}`,
    badgeLabel: `${goldCoating} · Stainless Steel`,
    descMetalPhrase: `18K gold-plated stainless steel`
  };
}

/**
 * Strips repetitive marketplace-style prefixes/suffixes (e.g. "Satvastones Women ...",
 * "Generic Women ...", "304 Stainless Steel", "Free Size") so Google SERP titles stay
 * clean, keyword-rich, and never clip the core product noun (Ring, Earrings, Jhumka, etc.).
 */
export function cleanSeoProductCoreName(rawName: string): string {
  let s = String(rawName || '')
    .replace(/\bJewelry\b/g, 'Jewellery')
    .replace(/\bjewelry\b/g, 'jewellery')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading brand / marketplace filler prefixes
  s = s.replace(/^(?:satvastones|generic)\s+/i, '');
  s = s.replace(/^(?:women'?s?|womens|unisex|girls'?|ladies'?)\s+/i, '');

  // Strip parenthetical technical tags & redundant material/size fluff
  s = s
    .replace(/\((?:316l|304)\s*(?:surgical\s*)?(?:stainless\s*)?steel\)/gi, '')
    .replace(/\(nickel[- ]?free\)/gi, '')
    .replace(/\b(?:316l|304)\s*(?:surgical\s*)?(?:stainless\s*)?steel\b/gi, '')
    .replace(/\b(?:surgical\s*)?stainless\s*steel\b/gi, '')
    .replace(/\bpvd\s*coated\b/gi, '')
    .replace(/\banti[- ]?tarnish\b/gi, '')
    .replace(/\b18k\s*(?:gold\s*)?(?:vacuum\s*)?(?:pvd\s*)?plated\b/gi, '')
    .replace(/\bhypoallergenic\b/gi, '')
    .replace(/\bfree\s*size\b/gi, '')
    .replace(/\bfor\s+women(?:\s+and\s+girls)?\b/gi, '')
    .replace(/\bwith\s+glass\s+storage\s+and\s+ribbon\b/gi, '')
    .replace(/\bgold\s*finish\b/gi, 'Gold')
    .replace(/\bgold\s*tone\b/gi, 'Gold');

  // Clean dangling punctuation & repeated words
  s = s
    .replace(/\s*[-–—|,]+\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b(\w+)\s+\1\b/gi, '$1')
    .replace(/\s+(?:with|and|in|of|for)$/i, '')
    .trim();

  // Move trailing lone "Gold" / "Silver" to front if not already present (e.g., "Heart Ring Gold" -> "Gold Heart Ring")
  if (/\s+Gold$/i.test(s) && !/^Gold\b/i.test(s)) {
    const withoutTrailing = s.replace(/\s+Gold$/i, '').trim();
    if (!/\bGold\b/i.test(withoutTrailing)) {
      s = `Gold ${withoutTrailing}`;
    } else {
      s = withoutTrailing;
    }
  } else if (/\s+Silver$/i.test(s) && !/^Silver\b/i.test(s)) {
    const withoutTrailing = s.replace(/\s+Silver$/i, '').trim();
    if (!/\bSilver\b/i.test(withoutTrailing)) {
      s = `Silver ${withoutTrailing}`;
    } else {
      s = withoutTrailing;
    }
  }

  return s || String(rawName || 'Satvastones Piece').trim();
}

function shortenPreservingCategory(coreName: string, category: string, maxLen: number): string {
  if (coreName.length <= maxLen) return coreName;

  // Progressive trimming of secondary modifiers before hard truncation
  let s = coreName
    .replace(/\bwith\s+crystal\s+stones\b/gi, 'Crystal')
    .replace(/\bwith\s+black\s+enamel\s+and\s+crystal\b/gi, 'Enamel')
    .replace(/\bwith\s+black\s+enamel\b/gi, 'Enamel')
    .replace(/\bwhite\s+pink\s+marbled\s+enamel\b/gi, 'Marbled Enamel')
    .replace(/\bmulti[- ]?color\s+rhinestone\b/gi, 'Rhinestone')
    .replace(/\bmatte\s+floral\s+studs\b/gi, '')
    .replace(/\bbotanical\s+band\b/gi, '')
    .replace(/\borganic\s+band\b/gi, '')
    .replace(/\btextured\s+band\b/gi, '')
    .replace(/\badjustable\s+band\b/gi, 'Adjustable')
    .replace(/\bopen\s+band\b/gi, 'Open')
    .replace(/\bopenable\b/gi, '')
    .replace(/\bconvertible\b/gi, '')
    .replace(/\bstatement\b/gi, '')
    .replace(/\bminimalist\b/gi, '')
    .replace(/\btextured\b/gi, '')
    .replace(/\bwhite\s+marbled\b/gi, 'White')
    .replace(/\bdainty\b/gi, '')
    .replace(/\bboho\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (s.length <= maxLen) return s;

  // Ensure the primary category noun stays at the end if we must trim
  const categoryNounMap: Record<string, { regex: RegExp; noun: string }> = {
    rings: { regex: /\brings?\b/i, noun: 'Ring' },
    earrings: { regex: /\b(earrings?|studs?|hoops?|jhumkas?|drops?)\b/i, noun: 'Earrings' },
    bracelets: { regex: /\b(bracelets?|bangles?|cuffs?)\b/i, noun: 'Bracelet' },
    bangles: { regex: /\b(bangles?|kadas?|cuffs?)\b/i, noun: 'Bangle' },
    necklaces: { regex: /\b(necklaces?|pendants?|chains?)\b/i, noun: 'Necklace' },
    'mystery-jewellery-jar': { regex: /\bjar\b/i, noun: 'Jar' }
  };

  const catRule = categoryNounMap[category];
  const sliced = s.slice(0, maxLen).replace(/\s+\S*$/, '').replace(/[,;:\-–—&]+$/, '').trim();
  if (catRule && !catRule.regex.test(sliced)) {
    const budget = Math.max(10, maxLen - catRule.noun.length - 1);
    const trimmed = s.slice(0, budget).replace(/\s+\S*$/, '').replace(/[,;:\-–—&]+$/, '').trim();
    return `${trimmed} ${catRule.noun}`.trim();
  }
  return sliced || s.slice(0, maxLen).trim();
}

export function buildProductSeoMeta(input: ProductSeoInput): ProductSeoMeta {
  const priceRupees = Math.round((Number(input.pricePaise) || 0) / 100);
  const priceText = `₹${priceRupees.toLocaleString('en-IN')}`;
  const materialSpec = resolveProductMaterialSpec(input);
  const coreName = cleanSeoProductCoreName(input.name);
  const brandSuffix = ' | Satvastones';
  const priceSuffix = ` (${priceText})${brandSuffix}`;

  const hasUnbalancedParens = (s: string) => (s.match(/\(/g) || []).length !== (s.match(/\)/g) || []).length;
  const looksBroken = (s: string) =>
    hasUnbalancedParens(s) ||
    /\s[A-Za-z]$/.test(s) ||
    /…$/.test(s) ||
    /\b(waterproof\s+waterproof|generic|brass|jewelry|lightweight 6g|1 pair)\b/i.test(s);

  // Validate custom title strictly: must match current live price, no double Satvastones, no unverified steel grade codes
  const rawCustomTitle = String(input.customSeoTitle || '').trim();
  const customTitleMatchesPrice = rawCustomTitle.includes(priceText);
  const customTitleDoubleBrand =
    (rawCustomTitle.match(/satvastones/gi) || []).length > 1 ||
    /^satvastones\b/i.test(rawCustomTitle);
  const customTitleHasGradeCode = /\b(?:304|316l?)\b/i.test(rawCustomTitle);

  let finalTitle = '';
  if (
    input.category !== 'mystery-jewellery-jar' &&
    rawCustomTitle &&
    customTitleMatchesPrice &&
    !customTitleDoubleBrand &&
    !customTitleHasGradeCode &&
    !looksBroken(rawCustomTitle)
  ) {
    const normalized = /satvastones/i.test(rawCustomTitle)
      ? rawCustomTitle
      : `${rawCustomTitle}${brandSuffix}`;
    if (normalized.length <= 60) {
      finalTitle = normalized;
    }
  }

  if (!finalTitle) {
    if (input.category === 'mystery-jewellery-jar') {
      const isDeluxeJar = priceRupees >= 750 || /\b(deluxe|luxe|7\+)\b/i.test(input.name);
      finalTitle = isDeluxeJar
        ? 'Deluxe Mystery Jewellery Jar ₹799 | 7+ Pieces | Satvastones'
        : 'Mystery Jewellery Jar ₹599 | 5+ Pieces | Satvastones';
    } else {
      const maxCoreBudget = Math.max(16, 60 - priceSuffix.length);
      let bestCore = shortenPreservingCategory(coreName, input.category, maxCoreBudget);

      // Opportunistically prepend high-CTR differentiator when space permits cleanly
      const prefixCandidates =
        input.category === 'earrings'
          ? ['Anti-Tarnish', 'Nickel-Free']
          : ['Anti-Tarnish'];

      for (const prefix of prefixCandidates) {
        if (
          !new RegExp(`\\b${prefix}\\b`, 'i').test(bestCore) &&
          `${prefix} ${bestCore}${priceSuffix}`.length <= 60
        ) {
          bestCore = `${prefix} ${bestCore}`;
          break;
        }
      }

      finalTitle = `${bestCore}${priceSuffix}`;
    }
  }

  // Validate custom description strictly: exact live price, no stale old price (e.g. "at ₹299" when price is ₹349), accurate steel grade
  const rawCustomDesc = String(input.customSeoDescription || '').trim();
  const explicitDescPrices = [...rawCustomDesc.matchAll(/(?:at|for|from)\s*₹([\d,]+)/gi)].map((m) =>
    Number(m[1].replace(/,/g, ''))
  );
  const customDescHasStalePrice = explicitDescPrices.some((val) => val > 0 && val !== priceRupees);
  const customDescValid =
    Boolean(rawCustomDesc) &&
    rawCustomDesc.length >= 90 &&
    rawCustomDesc.length <= 155 &&
    rawCustomDesc.includes(priceText) &&
    !customDescHasStalePrice &&
    !/^discover\b/i.test(rawCustomDesc) &&
    !/^buy\s+(?:satvastones|generic)\b/i.test(rawCustomDesc) &&
    !/\b(?:304|316l?)\b/i.test(rawCustomDesc) &&
    !looksBroken(rawCustomDesc);

  let finalDescription = '';
  if (customDescValid) {
    finalDescription = rawCustomDesc;
  } else {
    // Build a punchy, complete meta description (<=155 chars) that NEVER truncates mid-sentence
    const shortDescName = shortenPreservingCategory(coreName, input.category, 38);
    const candidates: string[] = [];

    if (input.category === 'mystery-jewellery-jar') {
      const isDeluxeJar = priceRupees >= 750 || /\b(deluxe|luxe|7\+)\b/i.test(input.name);
      candidates.push(
        isDeluxeJar
          ? `Deluxe Mystery Jewellery Jar (${priceText}): 7+ everyday pieces in a keepsake glass jar. Free prepaid shipping ₹799+ after discounts & COD ₹89.`
          : `Mystery Jewellery Jar (${priceText}): 5+ everyday pieces in a keepsake glass jar. Prepaid free shipping ₹799+ after discounts & COD ₹89.`
      );
    } else if (input.category === 'earrings') {
      candidates.push(
        `Buy ${shortDescName} at ${priceText}. Everyday ${materialSpec.descMetalPhrase} earrings packed in Vapi. 15% off 2+ Prepaid & COD via WhatsApp.`,
        `Buy ${shortDescName} at ${priceText}. Everyday ${materialSpec.descMetalPhrase} earrings from Satvastones. Save 15% on 2+ & COD.`
      );
    } else if (input.category === 'rings') {
      candidates.push(
        `Buy ${shortDescName} at ${priceText}. Everyday ${materialSpec.descMetalPhrase} ring packed in Vapi. 15% off 2+ Prepaid & COD via WhatsApp.`,
        `Buy ${shortDescName} at ${priceText}. Everyday ${materialSpec.descMetalPhrase} ring from Satvastones. Save 15% on 2+ & COD.`
      );
    } else if (input.category === 'bracelets' || input.category === 'bangles') {
      candidates.push(
        `Buy ${shortDescName} at ${priceText}. Everyday ${materialSpec.descMetalPhrase} wristwear from Vapi. 15% off 2+ Prepaid & COD via WhatsApp.`,
        `Buy ${shortDescName} at ${priceText}. Everyday ${materialSpec.descMetalPhrase} wristwear from Satvastones. Save 15% on 2+ & COD.`
      );
    } else {
      candidates.push(
        `Buy ${shortDescName} at ${priceText}. Everyday ${materialSpec.descMetalPhrase} jewellery from Vapi. 15% off 2+ Prepaid & COD via WhatsApp.`,
        `Buy ${shortDescName} at ${priceText}. Everyday ${materialSpec.descMetalPhrase} jewellery from Satvastones. Save 15% on 2+ & COD.`
      );
    }

    const picked = candidates.find((c) => c.length <= 155);
    finalDescription = picked || clampCleanText(candidates[candidates.length - 1], 155);
  }

  return {
    title: finalTitle,
    description: finalDescription,
    coreName,
    materialSpec
  };
}
