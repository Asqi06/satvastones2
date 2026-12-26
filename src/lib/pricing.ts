/**
 * Single source of truth for Satvastones pricing, discounts, and shipping.
 * Used identically across CartDrawer, Checkout, /api/orders, Product JSON-LD,
 * Google Merchant Feed, and policy pages.
 */

export interface PricingConfig {
  prepaidShippingPaise: number;
  codShippingPaise: number;
  freeShippingThresholdPaise: number;
  stackDiscountPercent: number;
  stackMinPieces: number;
  giftPackagingFeePaise: number;
  codAllowDiscounts: boolean;
  upiBonusEnabled: boolean;
  upiBonusMaxPaise: number;
}

export const DEFAULT_PRICING_CONFIG: PricingConfig = {
  prepaidShippingPaise: 4900,       // ₹49
  codShippingPaise: 8900,           // ₹89
  freeShippingThresholdPaise: 79900,// ₹799 (prepaid only, checked AFTER discounts)
  stackDiscountPercent: 15,         // 15% on 2+ pieces (prepaid only)
  stackMinPieces: 2,
  giftPackagingFeePaise: 2500,      // ₹25 optional gift wrap
  codAllowDiscounts: false,         // COD: no discounts, full payment on delivery
  upiBonusEnabled: true,
  upiBonusMaxPaise: 20000           // ₹200 max random prepaid UPI bonus
};

function finiteNonNegativeInt(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n);
}

/**
 * Resolves live pricing settings from D1 `site_settings.global_config` (or env),
 * falling back cleanly to `DEFAULT_PRICING_CONFIG`.
 */
export function resolvePricingConfig(
  settings?: Record<string, any> | null,
  env?: Record<string, any> | null
): PricingConfig {
  const s = settings && typeof settings === 'object' ? settings : {};
  const e = env && typeof env === 'object' ? env : {};

  const prepaidShip =
    finiteNonNegativeInt(s.prepaidShippingPaise) ??
    finiteNonNegativeInt(s.shippingChargePaise) ??
    finiteNonNegativeInt(e.SHIPPING_CHARGE_PAISE) ??
    DEFAULT_PRICING_CONFIG.prepaidShippingPaise;

  const codShip =
    finiteNonNegativeInt(s.codShippingPaise) ??
    finiteNonNegativeInt(s.codShippingChargePaise) ??
    finiteNonNegativeInt(e.COD_SHIPPING_CHARGE_PAISE) ??
    DEFAULT_PRICING_CONFIG.codShippingPaise;

  const freeThreshold =
    finiteNonNegativeInt(s.freeShippingThresholdPaise) ??
    finiteNonNegativeInt(e.FREE_SHIPPING_THRESHOLD_PAISE) ??
    DEFAULT_PRICING_CONFIG.freeShippingThresholdPaise;

  const rawStackPct =
    finiteNonNegativeInt(s.stackDiscountPercent) ??
    finiteNonNegativeInt(e.STACK_DISCOUNT_PERCENT);
  const stackPct = rawStackPct === null
    ? DEFAULT_PRICING_CONFIG.stackDiscountPercent
    : Math.min(50, Math.max(0, rawStackPct));

  const rawUpiMaxRupees = finiteNonNegativeInt(s.prepaidUpiBonusMaxRupees);
  const upiBonusMaxPaise = rawUpiMaxRupees === null
    ? DEFAULT_PRICING_CONFIG.upiBonusMaxPaise
    : Math.min(20000, Math.max(0, rawUpiMaxRupees * 100));

  return {
    prepaidShippingPaise: prepaidShip,
    codShippingPaise: codShip,
    freeShippingThresholdPaise: freeThreshold,
    stackDiscountPercent: stackPct,
    stackMinPieces: DEFAULT_PRICING_CONFIG.stackMinPieces,
    giftPackagingFeePaise: DEFAULT_PRICING_CONFIG.giftPackagingFeePaise,
    codAllowDiscounts: false,
    upiBonusEnabled: s.prepaidUpiBonusEnabled !== false,
    upiBonusMaxPaise
  };
}

export function roundToWholeRupeePaise(paise: number): number {
  return Math.round((Number(paise) || 0) / 100) * 100;
}

export function formatPricingINR(paise: number): string {
  const roundedPaise = Math.round(Number(paise) || 0);
  const hasPaise = roundedPaise % 100 !== 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: hasPaise ? 2 : 0
  }).format(roundedPaise / 100);
}

export interface OrderPricingCouponInput {
  code: string;
  discountPercent?: number;
  flatDiscountPaise?: number;
  minOrderPaise?: number;
  minPieces?: number;
  freeShipping?: boolean;
  overrideStackDiscount?: boolean;
}

export interface OrderPricingInput {
  subtotalPaise: number;
  totalQty: number;
  isCod: boolean;
  config: PricingConfig;
  coupon?: OrderPricingCouponInput | null;
  requestedPrepaidBonusPaise?: number;
  giftPackaging?: boolean;
}

export interface OrderPricingResult {
  subtotalPaise: number;
  totalQty: number;
  isCod: boolean;
  autoStackDiscountPaise: number;
  couponDiscountPaise: number;
  couponEligible: boolean;
  couponFreeShipping: boolean;
  couponOverrideStack: boolean;
  appliedCouponCode: string;
  baseDiscountPaise: number;
  discountSource: 'none' | 'stack' | 'coupon';
  netAfterBaseDiscountPaise: number;
  prepaidBonusPaise: number;
  totalDiscountPaise: number;
  netAfterAllDiscountsPaise: number;
  freeShippingRemainingPaise: number;
  freeShippingUnlocked: boolean;
  shippingPaise: number;
  giftPackagingPaise: number;
  totalPaise: number;
}

/**
 * Computes authoritative totals identically on client and server.
 * Policy:
 * - Prepaid: 15% (config.stackDiscountPercent) auto-discount on 2+ pieces, or better eligible coupon.
 *   Free shipping at config.freeShippingThresholdPaise (₹799) evaluated on total AFTER all discounts.
 *   Below threshold: config.prepaidShippingPaise (₹49).
 * - COD: no discounts, no free shipping, flat config.codShippingPaise (₹89), full payment on delivery.
 */
export function calculateOrderPricing(input: OrderPricingInput): OrderPricingResult {
  const cfg = input.config;
  const subtotalPaise = Math.max(0, roundToWholeRupeePaise(input.subtotalPaise));
  const totalQty = Math.max(0, Math.floor(Number(input.totalQty) || 0));
  const isCod = Boolean(input.isCod);
  const giftPackagingPaise = input.giftPackaging && subtotalPaise > 0 ? cfg.giftPackagingFeePaise : 0;

  if (isCod && !cfg.codAllowDiscounts) {
    const shippingPaise = subtotalPaise > 0 ? cfg.codShippingPaise : 0;
    return {
      subtotalPaise,
      totalQty,
      isCod: true,
      autoStackDiscountPaise: 0,
      couponDiscountPaise: 0,
      couponEligible: false,
      couponFreeShipping: false,
      couponOverrideStack: false,
      appliedCouponCode: '',
      baseDiscountPaise: 0,
      discountSource: 'none',
      netAfterBaseDiscountPaise: subtotalPaise,
      prepaidBonusPaise: 0,
      totalDiscountPaise: 0,
      netAfterAllDiscountsPaise: subtotalPaise,
      freeShippingRemainingPaise: cfg.freeShippingThresholdPaise,
      freeShippingUnlocked: false,
      shippingPaise,
      giftPackagingPaise,
      totalPaise: Math.max(0, subtotalPaise + shippingPaise + giftPackagingPaise)
    };
  }

  // Prepaid discount computation
  let couponEligible = false;
  let couponDiscountPaise = 0;
  let couponFreeShipping = false;
  let couponOverrideStack = false;

  const cpn = input.coupon;
  if (cpn && cpn.code) {
    const minPieces = Math.max(1, Number(cpn.minPieces || 1));
    const minOrder = Math.max(0, Number(cpn.minOrderPaise || 0));
    if (totalQty >= minPieces && subtotalPaise >= minOrder) {
      couponEligible = true;
      couponOverrideStack = Boolean(cpn.overrideStackDiscount);
      couponFreeShipping = Boolean(cpn.freeShipping);
      if (cpn.discountPercent && cpn.discountPercent > 0) {
        const pct = Math.min(100, Math.max(0, cpn.discountPercent));
        couponDiscountPaise = roundToWholeRupeePaise((subtotalPaise * pct) / 100);
      } else if (cpn.flatDiscountPaise && cpn.flatDiscountPaise > 0) {
        couponDiscountPaise = Math.min(subtotalPaise, roundToWholeRupeePaise(cpn.flatDiscountPaise));
      }
    }
  }

  const stackEligible =
    !(couponEligible && couponOverrideStack) &&
    totalQty >= cfg.stackMinPieces &&
    cfg.stackDiscountPercent > 0;

  const autoStackDiscountPaise = stackEligible
    ? roundToWholeRupeePaise((subtotalPaise * cfg.stackDiscountPercent) / 100)
    : 0;

  let baseDiscountPaise = 0;
  let discountSource: 'none' | 'stack' | 'coupon' = 'none';
  let appliedCouponCode = '';

  if (couponEligible && couponOverrideStack) {
    baseDiscountPaise = couponDiscountPaise;
    discountSource = couponDiscountPaise > 0 ? 'coupon' : 'none';
    appliedCouponCode = cpn!.code.toUpperCase();
  } else if (couponEligible && (couponDiscountPaise > autoStackDiscountPaise || (couponFreeShipping && couponDiscountPaise >= autoStackDiscountPaise))) {
    baseDiscountPaise = couponDiscountPaise;
    discountSource = couponDiscountPaise > 0 ? 'coupon' : 'none';
    appliedCouponCode = cpn!.code.toUpperCase();
  } else if (autoStackDiscountPaise > 0) {
    baseDiscountPaise = autoStackDiscountPaise;
    discountSource = 'stack';
    if (couponEligible && couponFreeShipping) {
      appliedCouponCode = cpn!.code.toUpperCase();
    }
  } else if (couponEligible && couponFreeShipping) {
    appliedCouponCode = cpn!.code.toUpperCase();
  }

  const netAfterBaseDiscountPaise = Math.max(0, subtotalPaise - baseDiscountPaise);

  // Prepaid random UPI bonus (bounded server-side to <= 35% of net order & <= config.upiBonusMaxPaise)
  const reqBonus = Math.max(0, roundToWholeRupeePaise(input.requestedPrepaidBonusPaise || 0));
  const maxAllowedBonus = cfg.upiBonusEnabled
    ? Math.min(cfg.upiBonusMaxPaise, Math.floor((netAfterBaseDiscountPaise * 0.35) / 100) * 100)
    : 0;
  const prepaidBonusPaise = Math.min(reqBonus, maxAllowedBonus);

  const totalDiscountPaise = baseDiscountPaise + prepaidBonusPaise;
  const netAfterAllDiscountsPaise = Math.max(0, subtotalPaise - totalDiscountPaise);

  // Free prepaid shipping checked strictly on total AFTER all discounts
  const effectiveCouponFreeShip = Boolean(couponEligible && couponFreeShipping);
  const freeShippingUnlocked =
    subtotalPaise > 0 &&
    (effectiveCouponFreeShip || netAfterAllDiscountsPaise >= cfg.freeShippingThresholdPaise);
  const freeShippingRemainingPaise = freeShippingUnlocked || subtotalPaise === 0
    ? 0
    : Math.max(0, cfg.freeShippingThresholdPaise - netAfterAllDiscountsPaise);

  const shippingPaise = subtotalPaise === 0 || freeShippingUnlocked ? 0 : cfg.prepaidShippingPaise;
  const totalPaise = Math.max(0, netAfterAllDiscountsPaise + shippingPaise + giftPackagingPaise);

  return {
    subtotalPaise,
    totalQty,
    isCod: false,
    autoStackDiscountPaise,
    couponDiscountPaise: couponEligible ? couponDiscountPaise : 0,
    couponEligible,
    couponFreeShipping: effectiveCouponFreeShip,
    couponOverrideStack: Boolean(couponEligible && couponOverrideStack),
    appliedCouponCode,
    baseDiscountPaise,
    discountSource,
    netAfterBaseDiscountPaise,
    prepaidBonusPaise,
    totalDiscountPaise,
    netAfterAllDiscountsPaise,
    freeShippingRemainingPaise,
    freeShippingUnlocked,
    shippingPaise,
    giftPackagingPaise,
    totalPaise
  };
}

/**
 * Helper for single-product shipping rate in JSON-LD / Google Merchant XML.
 * Uses the exact same config as checkout.
 */
export function calculateSingleProductShippingPaise(
  productPricePaise: number,
  config: PricingConfig = DEFAULT_PRICING_CONFIG
): number {
  return productPricePaise >= config.freeShippingThresholdPaise ? 0 : config.prepaidShippingPaise;
}
