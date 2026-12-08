import React, { useState, useEffect } from 'react';
import type { CartItem, Product } from '../types/ecommerce';
import { getCartItems, updateQuantity, addToCart, calculateCartPricing } from '../stores/cartStore';
import { validateCouponCode, syncCouponsFromCloudflare } from '../stores/adminStore';
import { ensureCatalog } from '../stores/catalogStore';

const FREE_SHIPPING_THRESHOLD_PAISE = 49900; // ₹499

export default function CartDrawer() {
  const [isOpen, setIsOpen] = useState(false);
  const [items, setItems] = useState<CartItem[]>([]);
  const [couponCode, setCouponCode] = useState('');
  const [couponDiscountPaise, setCouponDiscountPaise] = useState(0);
  const [couponFreeShipping, setCouponFreeShipping] = useState(false);
  const [couponApplied, setCouponApplied] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);

  useEffect(() => {
    setItems(getCartItems());
    syncCouponsFromCloudflare();

    let cancelled = false;
    const loadCatalog = () => {
      ensureCatalog()
        .then((products) => {
          if (!cancelled) setCatalogProducts(products);
        })
        .catch(() => {});
    };
    loadCatalog();

    window.addEventListener('satvastones:products_updated', loadCatalog);

    const restoreSavedCoupon = () => {
      try {
        const savedCoupon = localStorage.getItem('satvastones_applied_coupon');
        if (savedCoupon) {
          const parsed = JSON.parse(savedCoupon);
          if (parsed.code) {
            setCouponCode(parsed.code);
            setCouponDiscountPaise(Number(parsed.discountPaise) || 0);
            setCouponFreeShipping(Boolean(parsed.freeShipping || String(parsed.code).toUpperCase() === 'WELCOME15FREE'));
            setCouponApplied(true);
          }
        }
      } catch (_) {}
    };
    restoreSavedCoupon();

    const handleOpen = () => setIsOpen(true);
    const handleUpdate = (e: CustomEvent<CartItem[]>) => {
      setItems(e.detail || []);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };

    window.addEventListener('satvastones:open_cart', handleOpen);
    window.addEventListener('satvastones:cart_updated' as any, handleUpdate);
    window.addEventListener('satvastones:coupon_applied', restoreSavedCoupon);
    window.addEventListener('keydown', handleKey);

    return () => {
      cancelled = true;
      window.removeEventListener('satvastones:products_updated', loadCatalog);
      window.removeEventListener('satvastones:open_cart', handleOpen);
      window.removeEventListener('satvastones:cart_updated' as any, handleUpdate);
      window.removeEventListener('satvastones:coupon_applied', restoreSavedCoupon);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  // Lock the page behind the drawer without disturbing the scroll position.
  useEffect(() => {
    if (!isOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [isOpen]);

  const { totalQty: itemCount, rawSubtotalPaise: subtotalPaise, autoStackDiscountPaise } =
    calculateCartPricing(items, 15);
  const effectiveDiscountPaise = Math.max(autoStackDiscountPaise, couponDiscountPaise);
  const netSubtotalPaise = Math.max(0, subtotalPaise - effectiveDiscountPaise);
  const postStackSubtotalPaise = Math.max(0, subtotalPaise - autoStackDiscountPaise);

  // Recalculate percentage/min-order coupon discounts live whenever cart subtotal changes
  useEffect(() => {
    if (!couponApplied || !couponCode) return;
    const code = couponCode.trim().toUpperCase();
    const res = validateCouponCode(code, subtotalPaise);
    if (res.valid) {
      setCouponDiscountPaise(res.discountPaise);
      setCouponFreeShipping(Boolean(res.freeShipping));
      try {
        localStorage.setItem(
          'satvastones_applied_coupon',
          JSON.stringify({
            code,
            discountPaise: res.discountPaise,
            discountPercent: res.coupon?.discountPercent,
            freeShipping: Boolean(res.freeShipping),
            description: res.message
          })
        );
      } catch (_) {}
    } else if (subtotalPaise > 0) {
      setCouponDiscountPaise(0);
      setCouponFreeShipping(false);
    }
  }, [couponApplied, couponCode, subtotalPaise]);

  const freeShippingRemaining = couponFreeShipping
    ? 0
    : Math.max(0, FREE_SHIPPING_THRESHOLD_PAISE - postStackSubtotalPaise);
  const shippingProgress = couponFreeShipping
    ? 100
    : Math.min(100, Math.round((postStackSubtotalPaise / FREE_SHIPPING_THRESHOLD_PAISE) * 100));
  const shippingPaise =
    couponFreeShipping || postStackSubtotalPaise >= FREE_SHIPPING_THRESHOLD_PAISE || subtotalPaise === 0 ? 0 : 4900;
  const grandTotalPaise = Math.max(0, netSubtotalPaise + shippingPaise);

  const formatINR = (paise: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(Math.round(paise / 100));
  };

  const handleApplyCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    setCouponError('');
    const code = couponCode.trim().toUpperCase();
    if (!code) return;

    const res = validateCouponCode(code, subtotalPaise);
    if (res.valid) {
      setCouponDiscountPaise(res.discountPaise);
      setCouponFreeShipping(Boolean(res.freeShipping));
      setCouponApplied(true);
      setCouponError('');
      try {
        localStorage.setItem(
          'satvastones_applied_coupon',
          JSON.stringify({
            code,
            discountPaise: res.discountPaise,
            discountPercent: res.coupon?.discountPercent,
            freeShipping: Boolean(res.freeShipping),
            description: res.message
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
    setCouponCode('');
    try {
      localStorage.removeItem('satvastones_applied_coupon');
    } catch (_) {}
  };

  // Real catalogue pieces only — goal-aware ordering to lift basket size & AOV naturally:
  // 1) If 1 piece in bag: prioritize affordable pairings (₹99–₹199) so customer triggers 15% off easily.
  // 2) If 2+ pieces & short of ₹499 free shipping: prioritize pieces close to bridging the shipping gap.
  // 3) Otherwise: show complementary cross-category bestsellers.
  const cartIds = new Set(items.map((i) => i.productId));
  const cartCategories = new Set(
    items.map((i) => catalogProducts.find((p) => p.id === i.productId)?.category).filter(Boolean)
  );
  const inStockCandidates = catalogProducts.filter((p) => !cartIds.has(p.id) && p.inStock);
  const sortedCandidates = [...inStockCandidates].sort((a, b) => {
    const aDiffCat = !cartCategories.has(a.category) ? 0 : 1;
    const bDiffCat = !cartCategories.has(b.category) ? 0 : 1;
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
  const availableUpsells = sortedCandidates.slice(0, 3);
  const upsellHeadline =
    itemCount === 1
      ? 'Add 1 more piece for 15% off your bag'
      : freeShippingRemaining > 0
        ? `Add ${formatINR(freeShippingRemaining)} more to save ₹49 shipping`
        : 'Pair with your order';

  return (
    <>
      {/* Backdrop */}
      <div
        onClick={() => setIsOpen(false)}
        className={`fixed inset-0 z-50 bg-black/50 backdrop-blur-xs transition-opacity duration-300 ${
          isOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        aria-hidden="true"
      />

      {/* Slide-over (Missoma crisp gallery-white bag drawer) */}
      <div
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-full transform flex-col border-l border-[#e6e6e6] bg-white text-[#121212] shadow-2xl transition-[transform,visibility] duration-300 ease-out sm:max-w-[430px] ${
          isOpen ? 'visible translate-x-0' : 'invisible translate-x-full'
        }`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-title"
        aria-hidden={!isOpen}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#e6e6e6] px-5 py-4">
          <div className="flex items-baseline gap-2.5">
            <h2 id="cart-title" className="font-display text-[1.7rem] font-light leading-none">
              Your Bag
            </h2>
            <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-[#6b6b6b]">
              {itemCount} {itemCount === 1 ? 'piece' : 'pieces'}
            </span>
          </div>
          <button
            onClick={() => setIsOpen(false)}
            className="flex h-10 w-10 cursor-pointer items-center justify-center border border-[#e6e6e6] text-[#121212] transition-colors hover:border-[#121212]"
            aria-label="Close bag"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Free-shipping + 15% stack progress */}
        <div className="border-b border-[#e6e6e6] bg-[#faf7f4] px-5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] leading-snug text-[#121212]">
            <p>
              {freeShippingRemaining > 0 ? (
                <>
                  Add <strong className="font-semibold">{formatINR(freeShippingRemaining)}</strong> more for free delivery.
                </>
              ) : (
                <strong className="font-semibold text-[#18603e]">Free express delivery active (₹0).</strong>
              )}
            </p>
            {itemCount === 1 && (
              <span className="text-[10.5px] font-semibold text-[#4a090c]">Add 1 more for 15% off</span>
            )}
            {itemCount >= 2 && (
              <span className="text-[10.5px] font-semibold text-[#18603e]">15% stack discount active</span>
            )}
          </div>
          <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-[#e2ddd6]">
            <div
              className="h-full rounded-full bg-[#4a090c] transition-all duration-500"
              style={{ width: `${subtotalPaise === 0 ? 0 : Math.max(4, shippingProgress)}%` }}
            />
          </div>
          <div className="mt-1.5 flex justify-between text-[9.5px] uppercase tracking-[0.1em] text-[#6b6b6b]">
            <span>₹0</span>
            <span>₹499 free delivery</span>
          </div>
        </div>

        {/* Items */}
        <div className="flex-1 overflow-y-auto px-5 py-2" data-lenis-prevent>
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-6 py-16 text-center">
              <h3 className="font-display text-[1.6rem] leading-tight">Your bag is empty.</h3>
              <p className="mt-2 max-w-[260px] text-[12px] leading-relaxed text-[#6f675f]">
                Waterproof 316L steel rings start at ₹99. Add any 2+ pieces for automatic 15% off.
              </p>
              <a
                href="/collections/rings"
                onClick={() => setIsOpen(false)}
                className="mt-6 inline-flex h-11 items-center justify-center rounded-lg bg-[#000000] px-6 text-[13px] font-semibold text-white transition-colors hover:bg-[#2a2a2a]"
              >
                Shop ₹99 Rings
              </a>
              <a
                href="/collections/mystery-jewellery-jar"
                onClick={() => setIsOpen(false)}
                className="mt-3 text-[12px] font-medium text-[#4a090c] underline underline-offset-4"
              >
                Or try the ₹599 Mystery Jar
              </a>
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
                            className="-mr-1 shrink-0 cursor-pointer p-1 text-[#8c8c8c] transition-colors hover:text-[#4a090c]"
                            aria-label={`Remove ${item.name} from bag`}
                          >
                            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                        </div>
                        <p className="mt-0.5 text-[10px] uppercase tracking-[0.1em] text-[#5c554e]">
                          {/\b304\b/.test(item.name) ? '304 steel' : '316L steel'} · {/\bsilver\b/i.test(item.name) && !/\bgold\b/i.test(item.name) ? 'waterproof silver' : '18K gold PVD'}
                        </p>
                      </div>

                      <div className="mt-2 flex items-center justify-between">
                        <div className="flex items-center border border-[#d8d0c4]">
                          <button
                            onClick={() => updateQuantity(item.productId, item.quantity - 1, item.variantId)}
                            className="h-7 w-7 cursor-pointer text-sm text-[#14110f] transition-colors hover:bg-[#f1ece3]"
                            aria-label="Decrease quantity"
                          >−</button>
                          <span className="w-6 text-center text-[11px] font-medium" aria-live="polite">{item.quantity}</span>
                          <button
                            onClick={() => updateQuantity(item.productId, item.quantity + 1, item.variantId)}
                            className="h-7 w-7 cursor-pointer text-sm text-[#14110f] transition-colors hover:bg-[#f1ece3]"
                            aria-label="Increase quantity"
                          >+</button>
                        </div>
                        <span className="text-[12px] font-medium text-[#14110f]">
                          {formatINR(item.pricePaise * item.quantity)}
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
                          className="shrink-0 cursor-pointer rounded-lg border border-[#121212] px-3 py-1.5 text-[11px] font-semibold text-[#121212] transition-colors hover:bg-[#121212] hover:text-white"
                          aria-label={`Add ${upsell.name} to bag`}
                        >
                          Add
                        </button>
                      </div>
                    ))}
                  </div>

                  {itemCount < 2 && (
                    <a
                      href="/collections/rings"
                      onClick={() => setIsOpen(false)}
                      className="mt-3 flex items-center justify-between rounded-lg border border-[#e6e6e6] bg-[#faf7f4] px-3 py-2.5 text-[11.5px] font-medium text-[#121212] transition-colors hover:border-[#121212]"
                    >
                      <span>Add a ₹99 ring to save 15% on everything</span>
                      <span aria-hidden="true">→</span>
                    </a>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {items.length > 0 && (
          <div className="space-y-3 border-t border-[#e6e6e6] bg-white px-5 pb-5 pt-4">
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
            ) : (
              <div className="flex items-center justify-between border border-[#cfe3d6] bg-[#f0f7f2] px-3 py-2 text-[11px] text-[#18603e]">
                <span>
                  <strong className="font-semibold">{couponCode}</strong> applied (−{formatINR(couponDiscountPaise)}
                  {couponFreeShipping ? ' + Free delivery' : ''})
                </span>
                <button onClick={handleRemoveCoupon} className="cursor-pointer underline underline-offset-2">
                  Remove
                </button>
              </div>
            )}
            {couponError && <p className="text-[11px] font-medium text-[#a32626]">{couponError}</p>}

            <div className="space-y-1.5 text-[11.5px] text-[#555555]">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-medium text-[#121212]">{formatINR(subtotalPaise)}</span>
              </div>
              {effectiveDiscountPaise > 0 && (
                <div className="flex justify-between font-medium text-[#18603e]">
                  <span>
                    {autoStackDiscountPaise >= couponDiscountPaise
                      ? '2+ pieces stack discount (15% off)'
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
              <div className="flex items-baseline justify-between border-t border-[#e6e6e6] pt-2 text-[#121212]">
                <span className="text-[10.5px] font-medium uppercase tracking-[0.14em]">Total</span>
                <span className="font-display text-[1.6rem] leading-none">{formatINR(grandTotalPaise)}</span>
              </div>
            </div>

            <a
              href="/checkout"
              className="flex h-12 w-full items-center justify-center rounded-lg bg-[#000000] text-[13.5px] font-semibold text-white transition-colors hover:bg-[#2a2a2a]"
            >
              Proceed to Secure Checkout
            </a>

            <p className="text-center text-[10px] tracking-[0.04em] text-[#555555]">
              Razorpay UPI &amp; Cards · Cash on Delivery · 7-day exchange · GST Bill
            </p>
          </div>
        )}
      </div>
    </>
  );
}
