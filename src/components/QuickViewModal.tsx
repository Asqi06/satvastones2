import React, { useEffect, useState, useRef } from 'react';
import type { Product } from '../types/ecommerce';
import { PRODUCTS, formatPrice } from '../data/products';
import { ensureCatalog } from '../stores/catalogStore';
import { addToCart } from '../stores/cartStore';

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
  const hasCompare = Boolean(product?.compareAtPricePaise && product.compareAtPricePaise > product.pricePaise);
  const discountPct =
    product && hasCompare && product.compareAtPricePaise
      ? Math.round(((product.compareAtPricePaise - product.pricePaise) / product.compareAtPricePaise) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-[72] flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={product ? `Quick view for ${product.name}` : 'Product quick view'}
      onClick={() => setIsOpen(false)}
    >
      <div
        ref={modalRef}
        className="relative max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white text-[#121212] shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#e6e6e6] bg-white px-5 py-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#4a090c]">Quick View</p>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            aria-label="Close quick view"
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-lg border border-[#e6e6e6] text-[#121212] transition-colors hover:border-[#121212]"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="p-5 sm:p-6">
          {loading ? (
            <div className="py-12 text-center text-[13px] text-[#555555]">Loading piece details…</div>
          ) : error ? (
            <div className="rounded-xl border border-[#e6e6e6] bg-[#faf7f4] p-6 text-center">
              <p className="text-[13px] text-[#4a090c]">{error}</p>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="mt-4 min-h-[44px] cursor-pointer rounded-lg bg-[#121212] px-5 text-[12px] font-semibold text-white"
              >
                Close
              </button>
            </div>
          ) : product ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <div className="aspect-[4/5] overflow-hidden rounded-xl bg-[#f6f6f6]">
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
                        className={`h-14 w-12 shrink-0 cursor-pointer overflow-hidden rounded-lg border-2 ${
                          idx === activeImageIdx ? 'border-[#121212]' : 'border-transparent opacity-70 hover:opacity-100'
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
                  <span className="inline-block rounded-full bg-[#faf7f4] px-3 py-1 text-[11px] font-medium text-[#4a090c]">
                    {product.finish || '18K Gold Plated · Anti-Tarnish'}
                  </span>

                  <h2 className="font-display mt-2.5 text-[24px] leading-tight text-[#121212]">
                    {product.name}
                  </h2>

                  <div className="mt-3 flex flex-wrap items-baseline gap-2.5">
                    <span className="text-[22px] font-semibold text-[#121212]">
                      {formatPrice(product.pricePaise)}
                    </span>
                    {hasCompare && product.compareAtPricePaise && (
                      <span className="text-[13px] text-[#6b6b6b] line-through">
                        {formatPrice(product.compareAtPricePaise)}
                      </span>
                    )}
                    {discountPct > 0 && (
                      <span className="rounded-full bg-[#f0f7f2] px-2.5 py-0.5 text-[11px] font-semibold text-[#18603e]">
                        Save {discountPct}%
                      </span>
                    )}
                  </div>

                  <p className="mt-3 text-[13px] leading-relaxed text-[#4a4a4a]">
                    {product.headline}
                  </p>

                  <ul className="mt-4 space-y-1.5 border-y border-[#e6e6e6] py-3 text-[12px] text-[#4a4a4a]">
                    <li>· {product.material || 'Nickel-free stainless steel'} (sweat &amp; water safe)</li>
                    <li>· 15% off automatically on any 2+ pieces</li>
                    <li>· Extra ₹25 off on UPI prepaid (orders ₹199+)</li>
                  </ul>
                </div>

                <div className="mt-5 space-y-2.5">
                  <div className="flex items-stretch gap-2.5">
                    <div className="flex items-center rounded-lg border border-[#d8d8d8] bg-white">
                      <button
                        type="button"
                        onClick={() => setQty((q) => Math.max(1, q - 1))}
                        aria-label="Decrease quantity"
                        className="flex h-11 w-11 cursor-pointer items-center justify-center text-base text-[#121212] hover:bg-[#f6f6f6]"
                      >
                        −
                      </button>
                      <span className="w-7 text-center text-[13px] font-medium" aria-live="polite">
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQty((q) => Math.min(10, q + 1))}
                        aria-label="Increase quantity"
                        className="flex h-11 w-11 cursor-pointer items-center justify-center text-base text-[#121212] hover:bg-[#f6f6f6]"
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
                      className="flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-lg bg-[#121212] px-5 text-[13px] font-semibold text-white transition-colors hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {product.inStock ? 'Add to Bag' : 'Out of Stock'}
                    </button>
                  </div>

                  <a
                    href={`/products/${product.slug}`}
                    onClick={() => setIsOpen(false)}
                    className="flex min-h-[44px] w-full items-center justify-center rounded-lg border border-[#121212] bg-white px-4 text-[12.5px] font-semibold text-[#121212] transition-colors hover:bg-[#faf7f4]"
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
