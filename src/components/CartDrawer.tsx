import React, { useState, useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { CartItem, Product } from '../types/ecommerce';
import { SlidingNumber } from '@/components/motion-primitives/sliding-number';
import {
  getCartItems,
  updateQuantity,
  addToCart,
  calculateCartPricing,
  pruneStaleCartItems,
  resolveCartItemDisplayPricePaise
} from '../stores/cartStore';
import {
  DEFAULT_PRICING_CONFIG,
  calculateOrderPricing,
  resolvePricingConfig
} from '../lib/pricing';
import {
  validateStorefrontCouponCode as validateCouponCode,
  syncStorefrontCoupons as syncCouponsFromCloudflare,
  syncStorefrontPricingSettings as syncSiteSettingsFromCloudflare,
  getStorefrontPricingSettings as getSiteSettings
} from '../lib/storefrontSettings';
import { ensureCatalog } from '../stores/catalogStore';
import { estimateDeliveryForPincode } from '../utils/deliveryEta';
import { trackFunnelEvent } from '../lib/funnel-tracker';

const GIFT_PREF_KEY = 'satvastones_gift_packaging';

export default function CartDrawer() {
  const [isOpen, setIsOpen] = useState(false);
  const [items, setItems] = useState<CartItem[]>([]);
  const [couponCode, setCouponCode] = useState('');
  const [couponDiscountPaise, setCouponDiscountPaise] = useState(0);
  const [couponFreeShipping, setCouponFreeShipping] = useState(false);
  const [couponOverrideStack, setCouponOverrideStack] = useState(false);
  const [couponApplied, setCouponApplied] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [couponPendingNote, setCouponPendingNote] = useState('');
  const [pricingConfig, setPricingConfig] = useState(DEFAULT_PRICING_CONFIG);
  const stackPercent = pricingConfig.stackDiscountPercent;
  const [couponsVersion, setCouponsVersion] = useState(0);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [giftWrapEnabled, setGiftWrapEnabled] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinEstimate, setPinEstimate] = useState<{ ok: boolean; text: string } | null>(null);
  const [waLeadInput, setWaLeadInput] = useState('');
  const [waLeadSaved, setWaLeadSaved] = useState('');
  const [waLeadError, setWaLeadError] = useState('');
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    const syncPricingSettings = () => {
      try {
        setPricingConfig(resolvePricingConfig(getSiteSettings()));
      } catch (_) {}
    };
    syncPricingSettings();
    syncSiteSettingsFromCloudflare().then(syncPricingSettings).catch(() => {});
    setItems(getCartItems());
    try {
      setGiftWrapEnabled(localStorage.getItem(GIFT_PREF_KEY) === '1');
      const savedWa = (localStorage.getItem('satvastones_captured_wa') || '').replace(/\D/g, '').slice(-10);
      if (/^[6-9]\d{9}$/.test(savedWa)) {
        setWaLeadSaved(savedWa);
        setWaLeadInput(savedWa);
      }
      const savedPin = localStorage.getItem('satvastones_last_pincode') || '';
      if (savedPin.length === 6) {
        setPinInput(savedPin);
        const est = estimateDeliveryForPincode(savedPin);
        if (est.valid) {
          setPinEstimate({
            ok: true,
            text: `Get it by ${est.dateLabel} (${est.etaRangeText}, ${est.regionLabel})`
          });
        }
      }
    } catch (_) {}
    syncCouponsFromCloudflare().then(() => setCouponsVersion((v) => v + 1)).catch(() => {});

    let cancelled = false;
    const loadCatalog = () => {
      ensureCatalog()
        .then((products) => {
          if (!cancelled && products.length > 0) {
            pruneStaleCartItems(new Set(products.map((p) => p.id)));
            setCatalogProducts(products);
          }
        })
        .catch(() => {});
    };
    loadCatalog();

    window.addEventListener('satvastones:products_updated', loadCatalog);
    window.addEventListener('satvastones:settings_updated', syncPricingSettings);

    const restoreSavedCoupon = () => {
      try {
        const savedCoupon = localStorage.getItem('satvastones_applied_coupon');
        if (savedCoupon) {
          const parsed = JSON.parse(savedCoupon);
          if (parsed.code) {
            setCouponCode(String(parsed.code).toUpperCase());
            setCouponDiscountPaise(Number(parsed.discountPaise) || 0);
            setCouponFreeShipping(Boolean(parsed.freeShipping || String(parsed.code).toUpperCase() === 'WELCOME15FREE'));
            setCouponOverrideStack(Boolean(parsed.overrideStackDiscount));
            setCouponApplied(true);
            setCouponsVersion((v) => v + 1);
          }
        }
      } catch (_) {}
    };
    restoreSavedCoupon();

    const handleOpen = () => {
      setIsOpen(true);
      const currentItems = getCartItems();
      if (currentItems.length > 0) {
        const sub = currentItems.reduce((s, i) => s + i.pricePaise * i.quantity, 0);
        trackFunnelEvent({ eventType: 'cart_opened', subtotalPaise: sub, valuePaise: sub, items: currentItems });
      }
    };
    const handleUpdate = (e: CustomEvent<CartItem[]>) => {
      setItems(e.detail || []);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    const handleCouponsUpdated = () => setCouponsVersion((v) => v + 1);

    window.addEventListener('satvastones:open_cart', handleOpen);
    window.addEventListener('satvastones:cart_updated' as any, handleUpdate);
    window.addEventListener('satvastones:coupon_applied', restoreSavedCoupon);
    window.addEventListener('satvastones:coupons_updated', handleCouponsUpdated);
    window.addEventListener('keydown', handleKey);

    return () => {
      cancelled = true;
      window.removeEventListener('satvastones:products_updated', loadCatalog);
      window.removeEventListener('satvastones:settings_updated', syncPricingSettings);
      window.removeEventListener('satvastones:open_cart', handleOpen);
      window.removeEventListener('satvastones:cart_updated' as any, handleUpdate);
      window.removeEventListener('satvastones:coupon_applied', restoreSavedCoupon);
      window.removeEventListener('satvastones:coupons_updated', handleCouponsUpdated);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  // Lock scroll behind drawer, capture/restore focus, and trap Tab focus inside dialog (#50)
  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const panel = drawerRef.current;
    const focusTimer = window.setTimeout(() => {
      const firstFocusable = panel?.querySelector<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      firstFocusable?.focus();
    }, 30);

    const handleTrap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !panel) return;
      const focusables = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleTrap);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleTrap);
      document.body.style.overflow = previous;
      previousFocusRef.current?.focus?.();
    };
  }, [isOpen]);

  const disableAutoStack = couponApplied && couponOverrideStack && couponDiscountPaise > 0;
  const { totalQty: itemCount, rawSubtotalPaise: subtotalPaise, baseSubtotalPaise, autoStackDiscountPaise } =
    calculateCartPricing(items, stackPercent, disableAutoStack);
  const nonOverrideSubtotalPaise = calculateCartPricing(items, stackPercent, false).rawSubtotalPaise;
  const cartCouponInput =
    couponApplied && couponCode
      ? {
          code: couponCode,
          flatDiscountPaise: couponDiscountPaise > 0 ? couponDiscountPaise : undefined,
          minOrderPaise: 0,
          minPieces: 1,
          freeShipping: couponFreeShipping,
          overrideStackDiscount: couponOverrideStack
        }
      : null;
  const priced = calculateOrderPricing({
    subtotalPaise,
    totalQty: itemCount,
    isCod: false,
    config: pricingConfig,
    coupon: cartCouponInput,
    giftPackaging: giftWrapEnabled
  });
  const effectiveDiscountPaise = priced.baseDiscountPaise;
  const netSubtotalPaise = priced.netAfterBaseDiscountPaise;
  const freeShippingRemaining = priced.freeShippingRemainingPaise;
  const freeShipThresholdRupees = Math.round(pricingConfig.freeShippingThresholdPaise / 100);
  const shippingProgress = priced.freeShippingUnlocked
    ? 100
    : Math.min(100, Math.round((netSubtotalPaise / Math.max(1, pricingConfig.freeShippingThresholdPaise)) * 100));
  const shippingPaise = priced.shippingPaise;
  const giftWrapPaise = priced.giftPackagingPaise;
  const grandTotalPaise = priced.totalPaise;
  const stackUnlocked = itemCount >= pricingConfig.stackMinPieces;
  const freeShipUnlocked = priced.freeShippingUnlocked;

  // Recalculate min-piece, percentage, and stack-override coupon discounts whenever bag or synced coupons change
  useEffect(() => {
    if (!couponApplied || !couponCode) return;
    const code = couponCode.trim().toUpperCase();
    const probe = validateCouponCode(code, baseSubtotalPaise, itemCount);
    const targetSubtotal = probe.overrideStackDiscount ? baseSubtotalPaise : nonOverrideSubtotalPaise;
    const res = validateCouponCode(code, targetSubtotal, itemCount);

    if (res.valid) {
      setCouponDiscountPaise(res.discountPaise);
      setCouponFreeShipping(Boolean(res.freeShipping));
      setCouponOverrideStack(Boolean(res.overrideStackDiscount));
      setCouponPendingNote('');
      setCouponError('');
      try {
        localStorage.setItem(
          'satvastones_applied_coupon',
          JSON.stringify({
            code,
            discountPaise: res.discountPaise,
            discountPercent: res.coupon?.discountPercent,
            freeShipping: Boolean(res.freeShipping),
            overrideStackDiscount: Boolean(res.overrideStackDiscount),
            minPieces: Number(res.coupon?.minPieces || 1),
            description: res.message
          })
        );
      } catch (_) {}
    } else {
      setCouponDiscountPaise(0);
      setCouponFreeShipping(false);
      setCouponOverrideStack(false);
      setCouponPendingNote(res.needsMorePieces || res.coupon ? res.message : '');
      if (res.coupon) {
        try {
          localStorage.setItem(
            'satvastones_applied_coupon',
            JSON.stringify({
              code,
              discountPaise: 0,
              discountPercent: res.coupon?.discountPercent,
              freeShipping: false,
              overrideStackDiscount: Boolean(res.coupon?.overrideStackDiscount || res.coupon?.isCreatorCoupon),
              minPieces: Number(res.coupon?.minPieces || 1),
              description: res.coupon?.description || ''
            })
          );
        } catch (_) {}
      }
    }
  }, [couponApplied, couponCode, baseSubtotalPaise, nonOverrideSubtotalPaise, itemCount, couponsVersion]);

  // Removed legacy duplicated shipping calc — now computed via calculateOrderPricing above

  const toggleGiftWrap = (checked: boolean) => {
    setGiftWrapEnabled(checked);
    try {
      localStorage.setItem(GIFT_PREF_KEY, checked ? '1' : '0');
      window.dispatchEvent(new CustomEvent('satvastones:gift_pref_updated', { detail: { enabled: checked } }));
    } catch (_) {}
  };

  const handleSaveWhatsappLead = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = waLeadInput.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(digits)) {
      setWaLeadError('Enter a valid 10-digit Indian WhatsApp number.');
      return;
    }
    setWaLeadError('');
    setWaLeadSaved(digits);
    try {
      localStorage.setItem('satvastones_captured_wa', digits);
    } catch {}
    trackFunnelEvent({
      eventType: 'lead_captured',
      whatsappNumber: digits,
      subtotalPaise,
      valuePaise: grandTotalPaise,
      items,
      metadata: { source: 'cart_drawer_1tap' }
    });
  };

  const handleCheckCartPin = (e: React.FormEvent) => {
    e.preventDefault();
    const est = estimateDeliveryForPincode(pinInput);
    if (!est.valid) {
      setPinEstimate({ ok: false, text: 'Enter a valid 6-digit Indian PIN code.' });
      return;
    }
    try {
      localStorage.setItem('satvastones_last_pincode', est.pincode);
    } catch (_) {}
    setPinEstimate({
      ok: true,
      text: `Get it by ${est.dateLabel} (${est.etaRangeText}, ${est.regionLabel})`
    });
  };

  const formatINR = (paise: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(Math.round(paise / 100));
  };

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setCouponError('');
    setCouponPendingNote('');
    const code = couponCode.trim().toUpperCase();
    if (!code) return;

    let probe = validateCouponCode(code, baseSubtotalPaise, itemCount);
    if (!probe.valid && !probe.coupon) {
      await syncCouponsFromCloudflare();
      setCouponsVersion((v) => v + 1);
      probe = validateCouponCode(code, baseSubtotalPaise, itemCount);
    }

    const targetSubtotal = probe.overrideStackDiscount ? baseSubtotalPaise : nonOverrideSubtotalPaise;
    const res = validateCouponCode(code, targetSubtotal, itemCount);

    if (res.valid) {
      setCouponCode(code);
      setCouponDiscountPaise(res.discountPaise);
      setCouponFreeShipping(Boolean(res.freeShipping));
      setCouponOverrideStack(Boolean(res.overrideStackDiscount));
      setCouponApplied(true);
      setCouponError('');
      setCouponPendingNote('');
      try {
        localStorage.setItem(
          'satvastones_applied_coupon',
          JSON.stringify({
            code,
            discountPaise: res.discountPaise,
            discountPercent: res.coupon?.discountPercent,
            freeShipping: Boolean(res.freeShipping),
            overrideStackDiscount: Boolean(res.overrideStackDiscount),
            minPieces: Number(res.coupon?.minPieces || 1),
            description: res.message
          })
        );
      } catch (_) {}
    } else if (res.needsMorePieces && res.coupon) {
      setCouponCode(code);
      setCouponDiscountPaise(0);
      setCouponFreeShipping(false);
      setCouponOverrideStack(false);
      setCouponApplied(true);
      setCouponPendingNote(res.message);
      setCouponError('');
      try {
        localStorage.setItem(
          'satvastones_applied_coupon',
          JSON.stringify({
            code,
            discountPaise: 0,
            discountPercent: res.coupon?.discountPercent,
            freeShipping: false,
            overrideStackDiscount: Boolean(res.coupon?.overrideStackDiscount || res.coupon?.isCreatorCoupon),
            minPieces: Number(res.coupon?.minPieces || 1),
            description: res.coupon?.description || ''
          })
        );
      } catch (_) {}
    } else {
      setCouponError(res.message);
    }
  };

  const handleRemoveCoupon = () => {
    setCouponApplied(false);
    setCouponDiscountPaise(0);
    setCouponFreeShipping(false);
    setCouponOverrideStack(false);
    setCouponPendingNote('');
    setCouponError('');
    setCouponCode('');
    try {
      localStorage.removeItem('satvastones_applied_coupon');
    } catch (_) {}
  };

  // Real catalogue pieces only: goal-aware ordering to lift basket size & AOV naturally:
  // 1) If 1 piece in bag: prioritize affordable pairings (₹99–₹199) so customer triggers 15% off easily.
  // 2) If 2+ pieces & short of ₹799 free prepaid shipping: prioritize pieces close to bridging the shipping gap.
  // 3) Otherwise: show complementary cross-category bestsellers.
  const catalogById = new Map(catalogProducts.map((p) => [p.id, p]));
  const soldOutItemIds = new Set(
    items
      .filter((i) => {
        const live = catalogById.get(i.productId);
        return live && live.inStock === false;
      })
      .map((i) => i.productId)
  );
  const hasSoldOutItems = soldOutItemIds.size > 0;
  const handleRemoveSoldOutItems = () => {
    items.forEach((i) => {
      if (soldOutItemIds.has(i.productId)) {
        updateQuantity(i.productId, 0, i.variantId);
      }
    });
  };

  const cartIds = new Set(items.map((i) => i.productId));
  const cartCategories = new Set(
    items.map((i) => catalogProducts.find((p) => p.id === i.productId)?.category).filter(Boolean)
  );
  const inStockCandidates = catalogProducts.filter((p) => !cartIds.has(p.id) && p.inStock);
  const under149Candidates = inStockCandidates
    .filter((p) => p.pricePaise <= 14900)
    .sort((a, b) => a.pricePaise - b.pricePaise);
  const sortedCandidates = [...inStockCandidates].sort((a, b) => {
    const aDiffCat = !cartCategories.has(a.category) ? 0 : 1;
    const bDiffCat = !cartCategories.has(b.category) ? 0 : 1;
    if (itemCount === 0) {
      return a.pricePaise - b.pricePaise;
    }
    if (itemCount === 1) {
      if (aDiffCat !== bDiffCat) return aDiffCat - bDiffCat;
      return a.pricePaise - b.pricePaise;
    }
    if (itemCount >= 2 && freeShippingRemaining > 0) {
      const aBridges = a.pricePaise >= freeShippingRemaining ? 0 : 1;
      const bBridges = b.pricePaise >= freeShippingRemaining ? 0 : 1;
      if (aBridges !== bBridges) return aBridges - bBridges;
      return Math.abs(a.pricePaise - freeShippingRemaining) - Math.abs(b.pricePaise - freeShippingRemaining);
    }
    if (aDiffCat !== bDiffCat) return aDiffCat - bDiffCat;
    return Number(b.isBestseller) - Number(a.isBestseller);
  });
  const availableUpsells =
    itemCount === 0 && under149Candidates.length > 0
      ? under149Candidates.slice(0, 3)
      : sortedCandidates.slice(0, 3);
  const hasUnder149Upsell = availableUpsells.some((p) => p.pricePaise <= 14900);
  const emptyUpsellHeading =
    under149Candidates.length > 0 ? 'Quick Start Under ₹149' : 'Popular Quick-Add Picks';
  const upsellHeadline =
    itemCount === 1 && hasUnder149Upsell
      ? `Complete Your Bag Under ₹149 (Unlock ${stackPercent}% Off)`
      : itemCount === 1
        ? `Add 1 more piece for ${stackPercent}% off your bag`
        : freeShippingRemaining > 0
          ? `Add ${formatINR(freeShippingRemaining)} more after discounts to save ${formatINR(pricingConfig.prepaidShippingPaise)} shipping`
          : 'Pair with your order';

  return (
    <>
      {/* Backdrop */}
      <div
        onClick={() => setIsOpen(false)}
        className={`fixed inset-0 z-50 bg-black/50 transition-opacity duration-300 ${
          isOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        aria-hidden="true"
      />

      {/* Slide-over (Stitch Architectural Bag Drawer) */}
      <div
        ref={drawerRef}
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-full transform flex-col border-l border-[#D3C2C9] bg-[#FCF9F7] text-[#1B1C1B] transition-[transform,visibility] duration-250 ease-out sm:max-w-[460px] ${
          isOpen ? 'visible translate-x-0' : 'invisible translate-x-full'
        }`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-title"
        aria-hidden={!isOpen}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#D3C2C9] px-5 py-4 sm:px-6">
          <div className="flex items-baseline gap-3">
            <h2 id="cart-title" className="font-display text-[28px] leading-none text-[#1B1C1B]">
              Your Bag
            </h2>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.08em] text-[#4F4349] tabular-nums">
              <SlidingNumber value={itemCount} />
              <span>{itemCount === 1 ? 'piece' : 'pieces'}</span>
            </span>
          </div>
          <button
            onClick={() => setIsOpen(false)}
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-[2px] border border-[#D3C2C9] bg-[#FCF9F7] text-[#1B1C1B] transition-colors hover:bg-[#F0EDEB]"
            aria-label="Close bag"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.6} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Calm Dual-Milestone Progress Bar (15% off 2+ pieces & Free Express Delivery ₹799+ Prepaid) */}
        <div className="shrink-0 border-b border-[#D3C2C9] bg-[#F6F3F1] px-5 py-3.5 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11.5px] font-semibold">
            <span className={stackUnlocked ? 'uppercase tracking-[0.06em] text-[#051E00]' : 'uppercase tracking-[0.06em] text-[#1B1C1B]'}>
              {stackUnlocked ? `${stackPercent}% stack discount unlocked` : `Add ${Math.max(1, 2 - itemCount)} more for ${stackPercent}% off`}
            </span>
            <span className={`font-mono text-[11px] tabular-nums ${freeShipUnlocked ? 'text-[#051E00]' : 'text-[#4F4349]'}`}>
              {freeShipUnlocked ? 'Free Prepaid Delivery' : `${formatINR(freeShippingRemaining)} after discounts to Free Shipping (₹${freeShipThresholdRupees}+)`}
            </span>
          </div>
          <div
            className="mt-2 h-1.5 w-full overflow-hidden bg-[#E5E2E0]"
            role="progressbar"
            aria-label="Free express delivery progress"
            aria-valuenow={subtotalPaise === 0 ? 0 : shippingProgress}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <motion.div
              className={`h-full ${freeShipUnlocked ? 'bg-[#051E00]' : 'bg-[#310924]'}`}
              initial={false}
              animate={{
                width: `${subtotalPaise === 0 ? 0 : Math.max(8, shippingProgress)}%`,
              }}
              transition={
                shouldReduceMotion
                  ? { duration: 0 }
                  : { type: 'spring', stiffness: 180, damping: 26 }
              }
            />
          </div>
        </div>

        {/* Scrollable Body (Items + Pairings + Gift Wrap + PIN + Promo Breakdown) */}
        <div className="flex-1 min-h-[200px] overflow-y-auto px-5 pb-5 pt-2" data-lenis-prevent>
          {items.length === 0 ? (
            <div className="flex flex-col gap-6 py-4">
              <div className="flex flex-col items-center justify-center px-4 py-6 text-center">
                <h3 className="font-display text-[1.6rem] leading-tight">Your bag is empty.</h3>
                <p className="mt-2 max-w-[270px] text-[12.5px] leading-relaxed text-[#4F4349]">
                  Rings from ₹99. Pick 2+ pieces for 15% off on Prepaid.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <a
                    href="/collections/rings"
                    onClick={() => setIsOpen(false)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-[2px] bg-[#310924] px-5 text-[12px] font-semibold uppercase tracking-[0.08em] text-white transition-colors hover:bg-[#4A1E3A]"
                  >
                    Shop ₹99 Rings
                  </a>
                  <a
                    href="/collections/mystery-jewellery-jar"
                    onClick={() => setIsOpen(false)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-[2px] border border-[#1B1C1B] px-4 text-[12px] font-semibold uppercase tracking-[0.08em] text-[#1B1C1B] hover:bg-[#F0EDEB]"
                  >
                    Mystery Jar ₹599
                  </a>
                </div>
              </div>

              {availableUpsells.length > 0 && (
                <div className="border-t border-[#e6e6e6] pt-4">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#4a090c]">
                    {emptyUpsellHeading}
                  </p>
                  <div className="mt-2.5 space-y-2">
                    {availableUpsells.map((upsell) => (
                      <div key={`empty-${upsell.id}`} className="flex items-center gap-3 rounded-xl border border-[#e6e6e6] bg-white p-2">
                        <img
                          src={upsell.images[0]?.url}
                          alt={upsell.name}
                          width="48"
                          height="60"
                          className="h-[60px] w-12 shrink-0 rounded-lg bg-[#f6f6f6] object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <a
                            href={`/products/${upsell.slug}`}
                            onClick={() => setIsOpen(false)}
                            className="block truncate text-[12px] font-medium text-[#121212] hover:underline"
                          >
                            {upsell.name}
                          </a>
                          <p className="text-[12px] font-semibold text-[#121212]">{formatINR(upsell.pricePaise)}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            addToCart({
                              productId: upsell.id,
                              name: upsell.name,
                              slug: upsell.slug,
                              pricePaise: upsell.pricePaise,
                              image: upsell.images[0]?.url || '',
                              quantity: 1
                            });
                          }}
                          className="min-h-[44px] shrink-0 cursor-pointer rounded-lg border border-[#121212] px-3.5 text-[11.5px] font-semibold text-[#121212] transition-colors hover:bg-[#121212] hover:text-white"
                        >
                          + Add
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <ul className="divide-y divide-[#e5ded3]">
                {items.map((item) => (
                  <li key={`${item.productId}-${item.variantId || 'std'}`} className="flex gap-3.5 py-4">
                    <a href={`/products/${item.slug}`} onClick={() => setIsOpen(false)} className="shrink-0">
                      <img
                        src={item.image}
                        alt={item.name}
                        width="72"
                        height="90"
                        className="h-[90px] w-[72px] object-cover"
                      />
                    </a>
                    <div className="flex flex-1 flex-col justify-between">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <a
                            href={`/products/${item.slug}`}
                            onClick={() => setIsOpen(false)}
                            className="text-[12px] leading-snug text-[#14110f] hover:underline hover:decoration-[#d8c3a6] hover:underline-offset-2"
                          >
                            {item.name}
                          </a>
                          <button
                            onClick={() => updateQuantity(item.productId, 0, item.variantId)}
                            className="-mr-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center text-[#555555] transition-colors hover:text-[#4a090c]"
                            aria-label={`Remove ${item.name} from bag`}
                          >
                            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                        </div>
                        <p className="mt-0.5 text-[10px] uppercase tracking-[0.1em] text-[#5c554e]">
                          {/\bsilver\b/i.test(item.name) && !/\bgold\b/i.test(item.name) ? 'silver-tone' : 'gold-tone'} · everyday finish
                        </p>
                        {soldOutItemIds.has(item.productId) && (
                          <p className="mt-1 inline-block rounded bg-[#f8eeee] px-2 py-0.5 text-[11px] font-semibold text-[#8c1d1d]">
                            Out of stock: remove to checkout
                          </p>
                        )}
                      </div>

                      <div className="mt-2 flex items-center justify-between">
                        <div className="flex items-center rounded-lg border border-[#d8d0c4]">
                          <button
                            onClick={() => updateQuantity(item.productId, item.quantity - 1, item.variantId)}
                            className="flex h-10 w-10 cursor-pointer items-center justify-center text-sm text-[#14110f] transition-colors hover:bg-[#f1ece3]"
                            aria-label="Decrease quantity"
                          >−</button>
                          <span className="w-7 text-center text-[12px] font-medium" aria-live="polite">{item.quantity}</span>
                          <button
                            onClick={() => updateQuantity(item.productId, item.quantity + 1, item.variantId)}
                            className="flex h-10 w-10 cursor-pointer items-center justify-center text-sm text-[#14110f] transition-colors hover:bg-[#f1ece3]"
                            aria-label="Increase quantity"
                          >+</button>
                        </div>
                        <span className="text-[12px] font-medium text-[#14110f]">
                          {formatINR(
                            resolveCartItemDisplayPricePaise(item, stackPercent, disableAutoStack) * item.quantity
                          )}
                        </span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>

              {/* Real pairings */}
              {availableUpsells.length > 0 && (
                <div className="border-t border-[#e6e6e6] pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#4a090c]">{upsellHeadline}</p>
                    <span className="shrink-0 text-[10px] font-medium text-[#666666]">1-click add</span>
                  </div>

                  <div className="mt-3 space-y-2">
                    {availableUpsells.map((upsell) => (
                      <div key={upsell.id} className="flex items-center gap-3 rounded-xl border border-[#e6e6e6] bg-white p-2">
                        <img
                          src={upsell.images[0]?.url}
                          alt={upsell.name}
                          width="48"
                          height="60"
                          className="h-[60px] w-12 shrink-0 rounded-lg bg-[#f6f6f6] object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <a
                            href={`/products/${upsell.slug}`}
                            onClick={() => setIsOpen(false)}
                            className="block truncate text-[12px] font-medium text-[#121212] hover:underline"
                          >
                            {upsell.name}
                          </a>
                          <p className="text-[12px] text-[#555555]">{formatINR(upsell.pricePaise)}</p>
                        </div>
                        <button
                          onClick={() => {
                            addToCart({
                              productId: upsell.id,
                              name: upsell.name,
                              slug: upsell.slug,
                              pricePaise: upsell.pricePaise,
                              image: upsell.images[0]?.url || '',
                              quantity: 1
                            });
                          }}
                          className="min-h-[44px] shrink-0 cursor-pointer rounded-lg border border-[#121212] px-3.5 text-[12px] font-semibold text-[#121212] transition-colors hover:bg-[#121212] hover:text-white"
                          aria-label={`Add ${upsell.name} to bag`}
                        >
                          + Add
                        </button>
                      </div>
                    ))}
                  </div>

                  {itemCount < 2 && (
                    <a
                      href="/collections/rings"
                      onClick={() => setIsOpen(false)}
                      className="mt-3 flex min-h-[44px] items-center justify-between rounded-lg border border-[#e6e6e6] bg-[#faf7f4] px-3 py-2 text-[11.5px] font-medium text-[#121212] transition-colors hover:border-[#121212]"
                    >
                      <span>Add a ₹99 ring to save 15% on everything</span>
                      <span aria-hidden="true">→</span>
                    </a>
                  )}
                </div>
              )}

              {/* 1-Tap WhatsApp Bag Save & UPI Reward Lock (Captures Contact Before Checkout) */}
              <div className="mt-4 rounded-xl border border-[#cfe3d6] bg-[#f0f7f2] p-3">
                {waLeadSaved ? (
                  <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#18603e]">
                    <span>
                      <strong className="font-semibold">✓ Number saved</strong> for +91 {waLeadSaved} (dispatch &amp; cart reminders)
                    </span>
                    <button
                      type="button"
                      onClick={() => setWaLeadSaved('')}
                      className="shrink-0 cursor-pointer text-[10.5px] underline underline-offset-2"
                    >
                      Edit
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSaveWhatsappLead} className="space-y-2">
                    <p className="text-[11px] font-semibold text-[#18603e]">
                      Save your bag &amp; get dispatch updates on WhatsApp (optional)
                    </p>
                    <div className="flex gap-1.5">
                      <span className="flex h-9 items-center rounded-lg border border-[#cfe3d6] bg-white px-2 text-[11.5px] font-medium text-[#433f3b]">
                        +91
                      </span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        value={waLeadInput}
                        onChange={(e) => setWaLeadInput(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        placeholder="10-digit WhatsApp number"
                        aria-label="WhatsApp number to save bag and unlock UPI reward"
                        className="h-9 flex-1 rounded-lg border border-[#cfe3d6] bg-white px-2.5 text-[12px] text-[#141312] placeholder:text-[#6e6861] focus:border-[#18603e] focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="h-9 shrink-0 cursor-pointer rounded-lg bg-[#18603e] px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#134c31]"
                      >
                        Lock
                      </button>
                    </div>
                    {waLeadError && <p className="text-[10.5px] font-medium text-[#a32626]">{waLeadError}</p>}
                  </form>
                )}
              </div>

              {/* Optional Gift Packaging (+₹25) & Free Pouch Guarantee */}
              <div className="mt-4 rounded-xl border border-[#e6e6e6] bg-[#faf7f4] p-3">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={giftWrapEnabled}
                    onChange={(e) => toggleGiftWrap(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[#121212]"
                  />
                  <span className="min-w-0 flex-1 text-[11.5px] leading-snug text-[#121212]">
                    <span className="flex items-center justify-between gap-2 font-semibold">
                      <span>Add Gift Presentation Wrapping</span>
                      <span className="text-[#4a090c]">+₹25</span>
                    </span>
                    <span className="mt-0.5 block text-[11px] text-[#555555]">
                      Free sheer pouch already included.
                    </span>
                  </span>
                </label>
              </div>

              {/* Compact PIN Code Delivery Date Check */}
              <div className="mt-3 rounded-xl border border-[#e6e6e6] bg-white p-3">
                <form onSubmit={handleCheckCartPin} className="flex items-center gap-2">
                  <label htmlFor="cart-pin-input" className="sr-only">Check delivery date by PIN code</label>
                  <input
                    id="cart-pin-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="PIN code for delivery date"
                    className="min-h-[40px] flex-1 rounded-lg border border-[#d8d8d8] px-3 text-[12px] text-[#121212] placeholder:text-[#6b6b6b] focus:border-[#121212] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] shrink-0 cursor-pointer rounded-lg border border-[#121212] px-3 text-[11px] font-semibold text-[#121212] hover:bg-[#121212] hover:text-white"
                  >
                    Check
                  </button>
                </form>
                {pinEstimate && (
                  <p className={`mt-1.5 text-[11px] font-medium ${pinEstimate.ok ? 'text-[#18603e]' : 'text-[#4a090c]'}`} role="status">
                    {pinEstimate.text}
                  </p>
                )}
              </div>
              {/* Promo & Cost Breakdown inside Scrollable Area */}
              <div className="mt-4 space-y-2.5 border-t border-[#e6e6e6] pt-3">
                {!couponApplied ? (
                  <form onSubmit={handleApplyCoupon} className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Promo code (e.g. SATVA10)"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value)}
                      aria-label="Promo code"
                      className="h-10 flex-1 border border-[#d8d8d8] bg-white px-3 text-[11px] uppercase tracking-[0.08em] text-[#121212] placeholder:normal-case placeholder:text-[#6b6b6b] focus:border-[#121212] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="h-10 cursor-pointer border border-[#121212] bg-white px-4 text-[10px] font-medium uppercase tracking-[0.14em] text-[#121212] transition-colors hover:bg-[#121212] hover:text-white"
                    >
                      Apply
                    </button>
                  </form>
                ) : disableAutoStack || couponDiscountPaise > autoStackDiscountPaise ? (
                  <div className="flex items-center justify-between border border-[#cfe3d6] bg-[#f0f7f2] px-3 py-2 text-[11px] text-[#18603e]">
                    <span>
                      <strong className="font-semibold">{couponCode}</strong> applied (−{formatINR(couponDiscountPaise)}
                      {couponFreeShipping ? ' + Free delivery' : ''})
                    </span>
                    <button onClick={handleRemoveCoupon} className="cursor-pointer underline underline-offset-2">
                      Remove
                    </button>
                  </div>
                ) : couponFreeShipping ? (
                  <div className="flex items-center justify-between border border-[#cfe3d6] bg-[#f0f7f2] px-3 py-2 text-[11px] text-[#18603e]">
                    <span>
                      <strong className="font-semibold">{couponCode}</strong> applied (Free delivery + {stackPercent}% stack off)
                    </span>
                    <button onClick={handleRemoveCoupon} className="cursor-pointer underline underline-offset-2">
                      Remove
                    </button>
                  </div>
                ) : couponDiscountPaise > 0 && autoStackDiscountPaise >= couponDiscountPaise ? (
                  <div className="flex items-center justify-between gap-2 border border-[#e3d4c2] bg-[#faf7f4] px-3 py-2 text-[11px] text-[#5c3d28]">
                    <span>
                      <strong className="font-semibold">{couponCode}</strong> saved. Your {stackPercent}% 2+ pieces discount already saves more (−{formatINR(autoStackDiscountPaise)}).
                    </span>
                    <button onClick={handleRemoveCoupon} className="shrink-0 cursor-pointer underline underline-offset-2">
                      Remove
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 border border-[#e3d4c2] bg-[#faf7f4] px-3 py-2 text-[11px] text-[#5c3d28]">
                    <span>
                      <strong className="font-semibold">{couponCode}</strong> saved. {couponPendingNote || 'Add more to unlock savings.'}
                    </span>
                    <button onClick={handleRemoveCoupon} className="shrink-0 cursor-pointer underline underline-offset-2">
                      Remove
                    </button>
                  </div>
                )}
                {couponError && <p className="text-[11px] font-medium text-[#a32626]">{couponError}</p>}

                <div className="space-y-1 text-[12px] text-[#555555]">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="tabular-price inline-flex items-center font-medium text-[#121212]">
                      <span>₹</span>
                      <SlidingNumber value={Math.round(subtotalPaise / 100)} useIndianGrouping />
                    </span>
                  </div>
                  {effectiveDiscountPaise > 0 && (
                    <div className="flex justify-between font-medium text-[#18603e]">
                      <span>
                        {disableAutoStack
                          ? `Creator privilege (${couponCode})`
                          : autoStackDiscountPaise >= couponDiscountPaise
                            ? `2+ pieces stack discount (${stackPercent}% off)`
                            : `Promo discount (${couponCode})`}
                      </span>
                      <span>− {formatINR(effectiveDiscountPaise)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Shipping</span>
                    <span className={shippingPaise === 0 ? 'font-medium text-[#18603e]' : ''}>
                      {shippingPaise === 0 ? 'Free express' : formatINR(shippingPaise)}
                    </span>
                  </div>
                  {giftWrapPaise > 0 && (
                    <div className="flex justify-between">
                      <span>Gift presentation wrap</span>
                      <span className="font-medium text-[#121212]">+₹25</span>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Compact Pinned Checkout Footer (Stitch Deep Plum CTA) */}
        {items.length > 0 && (
          <div className="shrink-0 space-y-2.5 border-t border-[#D3C2C9] bg-[#FCF9F7] px-5 pb-4 pt-3.5 sm:px-6">
            {hasSoldOutItems && (
              <div className="flex items-center justify-between gap-2 border border-[#BA1A1A]/30 bg-[#FFDAD6] px-3 py-2 text-[11.5px] text-[#93000A]">
                <span>Out-of-stock item in bag.</span>
                <button
                  type="button"
                  onClick={handleRemoveSoldOutItems}
                  className="shrink-0 cursor-pointer font-semibold underline underline-offset-2"
                >
                  Remove Sold Out
                </button>
              </div>
            )}

            <div className="flex items-baseline justify-between text-[#1B1C1B]">
              <span className="text-[11.5px] font-semibold uppercase tracking-[0.08em]">
                Estimated Total (Prepaid)
              </span>
              <span className="font-mono tabular-price inline-flex items-baseline text-[22px] font-semibold leading-none">
                <span>₹</span>
                <SlidingNumber value={Math.round(grandTotalPaise / 100)} useIndianGrouping />
              </span>
            </div>

            {hasSoldOutItems ? (
              <button
                type="button"
                disabled
                className="flex min-h-[48px] w-full cursor-not-allowed items-center justify-center rounded-[2px] bg-[#E5E2E0] text-[12.5px] font-semibold uppercase tracking-[0.08em] text-[#4F4349]"
              >
                Remove Sold-Out Items to Checkout
              </button>
            ) : (
              <a
                href="/checkout"
                className="flex min-h-[48px] w-full items-center justify-center rounded-[2px] bg-[#310924] text-[12.5px] font-semibold uppercase tracking-[0.08em] text-white transition-colors hover:bg-[#4A1E3A]"
              >
                Proceed to Secure Checkout
              </a>
            )}

            <p className="text-center font-mono text-[10.5px] leading-snug text-[#4F4349]">
              Free standard delivery ₹{freeShipThresholdRupees}+ after discounts ({formatINR(pricingConfig.prepaidShippingPaise)} below) · Optional Fast Air ₹{Math.round(pricingConfig.expressAirShippingPaise / 100)}
            </p>
          </div>
        )}
      </div>
    </>
  );
}
