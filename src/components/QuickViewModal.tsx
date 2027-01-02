import React, { useEffect, useState, useRef } from 'react';
import type { Product } from '../types/ecommerce';
import { PRODUCTS, formatPrice } from '../data/products';
import { ensureCatalog } from '../stores/catalogStore';
import { addToCart } from '../stores/cartStore';
import { resolveCompliantPricing } from '../lib/price-history';

export default function QuickViewModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [product, setProduct] = useState<Product | null>(null);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const openByLookup = async (slug?: string, productId?: string) => {
      if (!slug && !productId) return;
      setIsOpen(true);
      setError('');
      setActiveImageIdx(0);
      setQty(1);

      const staticMatch =
        PRODUCTS.find((p) => (slug && p.slug === slug) || (productId && p.id === productId)) || null;
      if (staticMatch) {
        setProduct(staticMatch);
        setLoading(false);
      } else {
        setProduct(null);
        setLoading(true);
      }

      try {
        const liveCatalog = await ensureCatalog();
        const liveMatch =
          liveCatalog.find((p) => (slug && p.slug === slug) || (productId && p.id === productId)) || null;
        if (liveMatch) {
          setProduct(liveMatch);
        } else if (!staticMatch) {
          setError('This piece could not be loaded right now. Try opening the product page directly.');
        }
      } catch {
        if (!staticMatch) {
          setError('Could not load product details right now.');
        }
      } finally {
        setLoading(false);
      }
    };

    const handleCustomEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ slug?: string; productId?: string }>).detail || {};
      void openByLookup(detail.slug, detail.productId);
    };

    const handleDelegatedClick = (e: MouseEvent) => {
      const trigger = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-quick-view-slug], .quick-view-btn');
      if (!trigger) return;
      e.preventDefault();
      e.stopPropagation();
      void openByLookup(trigger.dataset.quickViewSlug, trigger.dataset.quickViewId);
    };

    window.addEventListener('satvastones:quick_view', handleCustomEvent);
    document.addEventListener('click', handleDelegatedClick);
    return () => {
      window.removeEventListener('satvastones:quick_view', handleCustomEvent);
      document.removeEventListener('click', handleDelegatedClick);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const panel = modalRef.current;
    const focusTimer = window.setTimeout(() => {
      const firstBtn = panel?.querySelector<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      firstBtn?.focus();
    }, 30);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        return;
      }
      if (e.key === 'Tab' && panel) {
        const focusables = Array.from(
          panel.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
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
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      prevFocusRef.current?.focus?.();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const images = product?.images || [];
  const activeImg = images[activeImageIdx] || images[0];
  const pricing = product
    ? resolveCompliantPricing({
        pricePaise: product.pricePaise,
        compareAtPricePaise: product.compareAtPricePaise,
        lowestPrice30dPaise: product.lowestPrice30dPaise
      })
    : null;
  const hasCompare = Boolean(pricing?.hasMrp);
  const discountPct = pricing?.hasReal30dDiscount ? pricing.realSavePercent : 0;

  return (
    <div
      className="fixed inset-0 z-[72] flex items-end justify-center bg-[#1B1C1B]/60 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={product ? `Quick view for ${product.name}` : 'Product quick view'}
      onClick={() => setIsOpen(false)}
    >
      <div
        ref={modalRef}
        className="relative max-h-[92dvh] w-full max-w-2xl overflow-y-auto border border-[#D3C2C9] bg-[#FCF9F7] text-[#1B1C1B]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#D3C2C9] bg-[#FCF9F7] px-5 py-3.5">
          <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#855233]">Quick View</p>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            aria-label="Close quick view"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-[2px] border border-[#D3C2C9] bg-[#FFFFFF] text-[#1B1C1B] transition-colors hover:border-[#310924] hover:text-[#310924]"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="p-5 sm:p-6">
          {loading ? (
            <div className="py-12 text-center font-mono text-[12px] text-[#4F4349]">Loading piece details…</div>
          ) : error ? (
            <div className="border border-[#D3C2C9] bg-[#F6F3F1] p-6 text-center">
              <p className="text-[13px] text-[#310924]">{error}</p>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="mt-4 min-h-[44px] cursor-pointer rounded-[2px] bg-[#310924] px-5 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-white"
              >
                Close
              </button>
            </div>
          ) : product ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <div className="aspect-[4/5] overflow-hidden border border-[#D3C2C9] bg-[#F0EDEB]">
                  <img
                    src={activeImg?.url || '/satvastones-logo.png'}
                    alt={activeImg?.alt || product.name}
                    width="480"
                    height="600"
                    className="h-full w-full object-cover"
                  />
                </div>
                {images.length > 1 && (
                  <div className="mt-2.5 flex gap-2 overflow-x-auto">
                    {images.slice(0, 4).map((img, idx) => (
                      <button
                        key={`${product.id}-qv-${idx}`}
                        type="button"
                        onClick={() => setActiveImageIdx(idx)}
                        aria-label={`Preview photo ${idx + 1}`}
                        className={`h-14 w-12 shrink-0 cursor-pointer overflow-hidden border ${
                          idx === activeImageIdx ? 'border-[#310924]' : 'border-[#D3C2C9] opacity-70 hover:opacity-100'
                        }`}
                      >
                        <img src={img.url} alt="" width="64" height="80" className="h-full w-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col justify-between sm:col-span-7">
                <div>
                  <span className="inline-block border border-[#D3C2C9] bg-[#F6F3F1] px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-[#855233]">
                    {product.finish || 'Everyday Fashion Finish'}
                  </span>

                  <h2 className="font-display mt-2.5 text-[26px] leading-tight text-[#1B1C1B]">
                    {product.name}
                  </h2>

                  <div className="mt-3 flex flex-wrap items-baseline gap-2.5">
                    <span className="font-mono text-[22px] font-semibold tabular-nums text-[#1B1C1B]">
                      {formatPrice(product.pricePaise)}
                    </span>
                    {hasCompare && pricing?.compareAtPricePaise && (
                      <span className="font-mono text-[12.5px] text-[#6E6067] tabular-nums">
                        MRP <span className="line-through">{formatPrice(pricing.compareAtPricePaise)}</span>
                      </span>
                    )}
                    {discountPct > 0 && (
                      <span className="bg-[#18340C] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#C9EDB3]">
                        Save {discountPct}% vs 30-day low
                      </span>
                    )}
                  </div>
                  {(hasCompare || pricing?.hasReal30dDiscount) && pricing && (
                    <p className="mt-1 text-[11.5px] text-[#4F4349] tabular-nums">
                      30-day lowest price: <strong className="font-semibold text-[#1B1C1B]">{formatPrice(pricing.lowestPrice30dPaise)}</strong> · Incl. all taxes
                    </p>
                  )}

                  <p className="mt-3 text-[13px] leading-relaxed text-[#4F4349]">
                    {product.headline}
                  </p>

                  <ul className="mt-4 space-y-1.5 border-y border-[#D3C2C9] py-3 text-[12px] text-[#4F4349]">
                    <li>· Country of Origin: India · Non-perishable (Expiry: N/A)</li>
                    <li>· 15% off automatically on any 2+ pieces (Prepaid)</li>
                    <li>· Free prepaid delivery ₹799+ (₹49 below) · 7-day size exchange</li>
                  </ul>
                </div>

                <div className="mt-5 space-y-2.5">
                  <div className="flex items-stretch gap-2.5">
                    <div className="flex items-center rounded-[2px] border border-[#D3C2C9] bg-[#FFFFFF]">
                      <button
                        type="button"
                        onClick={() => setQty((q) => Math.max(1, q - 1))}
                        aria-label="Decrease quantity"
                        className="flex h-11 w-11 cursor-pointer items-center justify-center text-base text-[#1B1C1B] hover:bg-[#F6F3F1]"
                      >
                        −
                      </button>
                      <span className="w-7 text-center font-mono text-[13px] font-medium tabular-nums" aria-live="polite">
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQty((q) => Math.min(10, q + 1))}
                        aria-label="Increase quantity"
                        className="flex h-11 w-11 cursor-pointer items-center justify-center text-base text-[#1B1C1B] hover:bg-[#F6F3F1]"
                      >
                        +
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={!product.inStock}
                      onClick={() => {
                        addToCart({
                          productId: product.id,
                          name: product.name,
                          slug: product.slug,
                          pricePaise: product.pricePaise,
                          image: activeImg?.url || '',
                          quantity: qty
                        });
                        setIsOpen(false);
                      }}
                      className="flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-[2px] bg-[#310924] px-5 text-[11.5px] font-semibold uppercase tracking-[0.14em] text-white transition-colors hover:bg-[#4A1E3A] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {product.inStock ? 'Add to Bag' : 'Out of Stock'}
                    </button>
                  </div>

                  <a
                    href={`/products/${product.slug}`}
                    onClick={() => setIsOpen(false)}
                    className="flex min-h-[44px] w-full items-center justify-center rounded-[2px] border border-[#1B1C1B] bg-[#FFFFFF] px-4 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-[#1B1C1B] transition-colors hover:bg-[#F6F3F1]"
                  >
                    View Full Details &amp; Size Guide
                  </a>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
