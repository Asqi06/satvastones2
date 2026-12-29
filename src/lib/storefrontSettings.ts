// Lightweight public storefront settings & coupon helpers (zero adminStore bloat on public pages)
import { DEFAULT_PRICING_CONFIG, type PricingConfigInput } from './pricing';

const COUPONS_KEY = 'satvastones_admin_coupons';
const SETTINGS_KEY = 'satvastones_site_settings';

export interface StorefrontCoupon {
  id: string;
  code: string;
  discountPercent?: number;
  flatDiscountPaise?: number;
  minOrderPaise?: number;
  minPieces?: number;
  freeShipping?: boolean;
  firstOrderOnly?: boolean;
  isCreatorCoupon?: boolean;
  overrideStackDiscount?: boolean;
  isActive: boolean;
  description: string;
}

const DEFAULT_COUPONS: StorefrontCoupon[] = [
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
    description: '10% OFF on everyday jewellery'
  },
  {
    id: 'coup-3',
    code: 'FESTIVE15',
    discountPercent: 15,
    minOrderPaise: 299900,
    isActive: true,
    description: '15% Privilege savings on festive orders above ₹2,999'
  },
  {
    id: 'coup-welcome-15-free',
    code: 'WELCOME15FREE',
    discountPercent: 15,
    minOrderPaise: 0,
    freeShipping: true,
    firstOrderOnly: true,
    isActive: true,
    description: '15% OFF + Free Express Delivery on your first purchase'
  },
  {
    id: 'coup-stay-10',
    code: 'STAY10',
    discountPercent: 10,
    minOrderPaise: 0,
    isActive: true,
    description: 'Instant 10% OFF Checkout Save Privilege (Prepaid)'
  }
];

function getCachedCoupons(): StorefrontCoupon[] {
  if (typeof window === 'undefined') return DEFAULT_COUPONS;
  try {
    const raw = localStorage.getItem(COUPONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    /* fallback to defaults */
  }
  return DEFAULT_COUPONS;
}

export async function syncStorefrontCoupons(): Promise<StorefrontCoupon[]> {
  try {
    const res = await fetch('/api/coupons');
    const data = await res.json();
    if (data?.success && Array.isArray(data.coupons)) {
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(COUPONS_KEY, JSON.stringify(data.coupons));
        } catch {}
      }
      return data.coupons;
    }
  } catch {
    /* non-fatal */
  }
  return getCachedCoupons();
}

export function validateStorefrontCouponCode(
  code: string,
  subtotalPaise: number,
  totalQty = 1
): {
  valid: boolean;
  discountPaise: number;
  freeShipping?: boolean;
  overrideStackDiscount?: boolean;
  needsMorePieces?: number;
  message: string;
  coupon?: StorefrontCoupon;
} {
  const coupons = getCachedCoupons();
  const normalized = code.trim().toUpperCase();
  const match =
    coupons.find((c) => c.code.toUpperCase() === normalized && c.isActive) ||
    DEFAULT_COUPONS.find((c) => c.code.toUpperCase() === normalized && c.isActive);

  if (!match) {
    return {
      valid: false,
      discountPaise: 0,
      freeShipping: false,
      overrideStackDiscount: false,
      message: 'Invalid or expired coupon code. Try FIRSTBUY or SATVA10'
    };
  }

  const minPieces = Math.max(1, Number(match.minPieces || 1));
  if (totalQty < minPieces) {
    const remaining = minPieces - Math.max(0, totalQty);
    const offerText = match.discountPercent ? ` (${match.discountPercent}% OFF)` : '';
    return {
      valid: false,
      discountPaise: 0,
      freeShipping: false,
      overrideStackDiscount: false,
      needsMorePieces: remaining,
      coupon: match,
      message: `Add ${remaining} more ${remaining === 1 ? 'piece' : 'pieces'} (min ${minPieces} pcs) to activate ${match.code}${offerText}.`
    };
  }

  if (match.minOrderPaise && subtotalPaise < match.minOrderPaise) {
    const minRupees = Math.round(match.minOrderPaise / 100);
    return {
      valid: false,
      discountPaise: 0,
      freeShipping: false,
      overrideStackDiscount: false,
      message: `Minimum order of ₹${minRupees.toLocaleString('en-IN')} required for coupon ${match.code}.`
    };
  }

  let discount = 0;
  if (match.discountPercent) {
    discount = Math.round((subtotalPaise * (match.discountPercent / 100)) / 100) * 100;
  } else if (match.flatDiscountPaise) {
    discount = Math.min(subtotalPaise, match.flatDiscountPaise);
  }

  const freeShipping = Boolean(match.freeShipping || normalized === 'WELCOME15FREE');
  const overrideStackDiscount = Boolean(match.overrideStackDiscount || match.isCreatorCoupon);

  return {
    valid: true,
    discountPaise: discount,
    freeShipping,
    overrideStackDiscount,
    message: match.description || `Coupon ${match.code} applied successfully!`,
    coupon: match
  };
}

export function getStorefrontPricingSettings(): PricingConfigInput {
  const defaults: PricingConfigInput = {
    shippingChargePaise: DEFAULT_PRICING_CONFIG.prepaidShippingPaise,
    freeShippingThresholdPaise: DEFAULT_PRICING_CONFIG.freeShippingThresholdPaise,
    stackDiscountPercent: DEFAULT_PRICING_CONFIG.stackDiscountPercent,
    prepaidUpiBonusEnabled: DEFAULT_PRICING_CONFIG.upiBonusEnabled,
    prepaidUpiBonusMinRupees: Math.round(DEFAULT_PRICING_CONFIG.upiBonusMinPaise / 100),
    prepaidUpiBonusMaxRupees: Math.round(DEFAULT_PRICING_CONFIG.upiBonusMaxPaise / 100)
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...defaults, ...parsed };
    }
  } catch {
    /* ignore */
  }
  return defaults;
}

export async function syncStorefrontPricingSettings(): Promise<PricingConfigInput> {
  try {
    const res = await fetch('/api/settings');
    const data = await res.json();
    if (data?.success && data.settings) {
      const merged = { ...getStorefrontPricingSettings(), ...data.settings };
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
          window.dispatchEvent(new CustomEvent('satvastones:settings_updated', { detail: merged }));
        } catch {}
      }
      return merged;
    }
  } catch {
    /* non-fatal */
  }
  return getStorefrontPricingSettings();
}
