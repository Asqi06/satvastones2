import React, { useState, useEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { formatPrice } from '../data/products';
import { ensureCatalog } from '../stores/catalogStore';
import { addToCart } from '../stores/cartStore';
import type { Product } from '../types/ecommerce';

const POPULAR = ['₹99 rings', 'Under ₹200', 'Mystery jar', 'Korean earrings', 'Gift hamper', 'Bracelet'];

const QUICK_EDITS = [
  { label: 'Rings From ₹99', kicker: 'Everyday', href: '/collections/rings' },
  { label: 'Bestsellers', kicker: 'Most Ordered', href: '/collections/bestsellers' },
  { label: 'Mystery Jar · ₹599', kicker: 'Keepsake Gift', href: '/collections/mystery-jewellery-jar' },
  { label: '3-Piece Stack (15% Off)', kicker: 'Auto Savings', href: '/stack-builder' }
];

function normalizeSearchQuery(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/jewelry/g, 'jewellery')
    .replace(/₹/g, '')
    .trim();
}

function optimizeSearchThumb(url?: string): string {
  if (!url) return '';
  if (url.includes('res.cloudinary.com') && url.includes('/image/upload/')) {
    const parts = url.split('/image/upload/');
    if (parts.length === 2) {
      const rest = parts[1].replace(/^(?:(?:[a-z]{1,3}_[^/]+)(?:\/|$))+/i, '');
      return `${parts[0]}/image/upload/f_auto,q_auto,w_160,c_limit/${rest}`;
    }
  }
  return url;
}

function matchesSearchQuery(p: Product, q: string): boolean {
  const norm = normalizeSearchQuery(q);
  if (!norm) return false;
  if (norm === '99' || norm === '99 rings' || norm.includes('under 100') || norm.includes('below 100')) {
    if (/\brings?\b/.test(norm) && p.category !== 'rings') return false;
    return p.pricePaise <= 10000;
  }
  if (norm.includes('under 200') || norm.includes('below 200')) {
    return p.pricePaise <= 20000;
  }
  if (norm.includes('under 250') || norm.includes('below 250')) {
    return p.pricePaise <= 25000;
  }
  if (norm.includes('under 500') || norm.includes('below 500')) {
    return p.pricePaise <= 50000;
  }
  if (norm === 'gift') {
    return p.pricePaise <= 79900;
  }

  const hay = `${p.name} ${p.category} ${p.sku} ${p.material} ${p.finish || ''} ${p.headline || ''} ${p.slug}`
    .toLowerCase()
    .replace(/jewelry/g, 'jewellery')
    .replace(/\bcuff\b/g, 'cuff bangle bracelet');
  const words = hay.split(/[^a-z0-9]+/).filter(Boolean);
  const tokens = norm.split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.length === 0) return false;
  return tokens.every((tok) => words.some((w) => w.startsWith(tok)));
}

export default function SearchModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [addedId, setAddedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const lastFocused = useRef<HTMLElement | null>(null);
  const prefersReducedMotion = useReducedMotion();

  // Refresh the live catalogue every time the palette opens so newly published D1 items appear immediately.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    ensureCatalog()
      .then((products) => {
        if (!cancelled) setCatalog(products);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    const handleOpen = () => {
      lastFocused.current = document.activeElement as HTMLElement | null;
      setIsOpen(true);
      setTimeout(() => inputRef.current?.focus(), 60);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
      if (e.key === 'Escape') setIsOpen(false);
    };

    window.addEventListener('satvastones:open_search', handleOpen);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('satvastones:open_search', handleOpen);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Lock background scroll while open, restore focus on close
  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setActiveIndex(-1);
      lastFocused.current?.focus?.();
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', trap);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', trap);
    };
  }, [isOpen]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setActiveIndex(-1);
      return;
    }

    const norm = normalizeSearchQuery(q);
    const filtered = catalog
      .filter((p) => matchesSearchQuery(p, q))
      .sort((a, b) => {
        const aStock = a.inStock !== false ? 1 : 0;
        const bStock = b.inStock !== false ? 1 : 0;
        if (aStock !== bStock) return bStock - aStock;
        const aCat = a.category.toLowerCase().startsWith(norm) ? 1 : 0;
        const bCat = b.category.toLowerCase().startsWith(norm) ? 1 : 0;
        if (aCat !== bCat) return bCat - aCat;
        const aBest = a.isBestseller ? 1 : 0;
        const bBest = b.isBestseller ? 1 : 0;
        return bBest - aBest;
      });
    setResults(filtered.slice(0, 8));
    setActiveIndex(-1);
  }, [query, catalog]);

  const trendingProducts = catalog.filter((p) => p.inStock !== false).slice(0, 4);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!results.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && results[activeIndex]) {
      e.preventDefault();
      const target = results[activeIndex];
      setIsOpen(false);
      window.location.href = `/products/${target.slug}`;
    }
  };

  const handleQuickAdd = (e: React.MouseEvent, product: Product) => {
    e.preventDefault();
    e.stopPropagation();
    if (product.inStock === false) return;
    addToCart({
      productId: product.id,
      name: product.name,
      slug: product.slug,
      pricePaise: product.pricePaise,
      image: product.images[0]?.url || '',
      quantity: 1
    });
    setAddedId(product.id);
    window.setTimeout(() => {
      setAddedId((prev) => (prev === product.id ? null : prev));
    }, 1400);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-start justify-center bg-[#1B1C1B]/65 px-3 pt-6 sm:px-4 sm:pt-16"
          onClick={() => setIsOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Search Satvastones Jewellery"
        >
          <motion.div
            ref={panelRef}
            initial={prefersReducedMotion ? false : { opacity: 0, y: -12, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.99 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="flex max-h-[86dvh] w-full max-w-2xl flex-col overflow-hidden border border-[#D3C2C9] bg-[#FCF9F7]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Deep Plum Ledger Bar */}
            <div className="flex items-center justify-between gap-3 bg-[#310924] px-4 py-2 text-white sm:px-5">
              <span className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#F4B4D7]">
                Search Satvastones Catalogue · Live Vapi Stock
              </span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close search"
                className="cursor-pointer rounded-[2px] border border-white/25 px-2 py-0.5 font-mono text-[9.5px] font-medium uppercase tracking-[0.12em] text-white/90 transition-colors hover:border-white hover:bg-white/10"
              >
                Esc
              </button>
            </div>

            {/* Architectural Search Input */}
            <div className="flex items-center gap-3 border-b border-[#D3C2C9] bg-[#FFFFFF] px-4 py-3.5 sm:px-5">
              <svg
                className="h-5 w-5 shrink-0 text-[#310924]"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.7}
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
              </svg>
              <input
                ref={inputRef}
                type="text"
                placeholder="Search ₹99 rings, hoops, cuffs, Mystery Jar..."
                aria-label="Search jewellery collections"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleInputKeyDown}
                className="w-full bg-transparent text-[16px] text-[#1B1C1B] placeholder:text-[#817379] focus:outline-none sm:text-[15px]"
              />
              {query && (
                <div className="flex shrink-0 items-center gap-2">
                  <span className="hidden font-mono text-[10px] uppercase tracking-[0.1em] text-[#855233] sm:inline">
                    {results.length} {results.length === 1 ? 'match' : 'matches'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      inputRef.current?.focus();
                    }}
                    className="cursor-pointer rounded-[2px] border border-[#D3C2C9] bg-[#F6F3F1] px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-[#1B1C1B] transition-colors hover:border-[#310924] hover:text-[#310924]"
                    aria-label="Clear search"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {/* Body */}
            <div data-lenis-prevent className="flex-1 overflow-y-auto overscroll-contain">
              {!query ? (
                <div className="divide-y divide-[#D3C2C9]">
                  {/* Popular Queries */}
                  <div className="bg-[#F6F3F1] px-4 py-4 sm:px-5">
                    <span className="mb-2.5 block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#855233]">
                      Popular Searches
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {POPULAR.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setQuery(tag)}
                          className="min-h-[36px] cursor-pointer rounded-[2px] border border-[#D3C2C9] bg-[#FFFFFF] px-3 py-1.5 text-[12px] font-medium text-[#1B1C1B] transition-colors hover:border-[#310924] hover:bg-[#310924] hover:text-white"
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Curated Edits 2x2 Grid */}
                  <div className="bg-[#FCF9F7] px-4 py-4 sm:px-5">
                    <span className="mb-2.5 block font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#855233]">
                      Quick Shortcuts
                    </span>
                    <div className="grid grid-cols-2 gap-2.5">
                      {QUICK_EDITS.map((edit) => (
                        <a
                          key={edit.href}
                          href={edit.href}
                          onClick={() => setIsOpen(false)}
                          className="group flex items-center justify-between gap-2 border border-[#D3C2C9] bg-[#FFFFFF] px-3.5 py-2.5 transition-colors hover:border-[#310924]"
                        >
                          <span className="min-w-0">
                            <span className="block font-mono text-[9.5px] uppercase tracking-[0.1em] text-[#855233]">
                              {edit.kicker}
                            </span>
                            <span className="mt-0.5 block truncate text-[12.5px] font-semibold text-[#1B1C1B] group-hover:text-[#310924]">
                              {edit.label}
                            </span>
                          </span>
                          <span className="shrink-0 text-[#855233] transition-transform group-hover:translate-x-0.5" aria-hidden="true">
                            →
                          </span>
                        </a>
                      ))}
                    </div>
                  </div>

                  {/* Live Trending Strip */}
                  {trendingProducts.length > 0 && (
                    <div className="bg-[#FFFFFF] px-4 py-4 sm:px-5">
                      <div className="mb-3 flex items-center justify-between">
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#855233]">
                          Ready to Dispatch Today
                        </span>
                        <a
                          href="/shop"
                          onClick={() => setIsOpen(false)}
                          className="font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-[#310924] underline underline-offset-4"
                        >
                          Browse All →
                        </a>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        {trendingProducts.map((product) => (
                          <div
                            key={product.id}
                            className="group flex flex-col border border-[#D3C2C9] bg-[#FCF9F7] transition-colors hover:border-[#310924]"
                          >
                            <a
                              href={`/products/${product.slug}`}
                              onClick={() => setIsOpen(false)}
                              className="block aspect-[4/5] overflow-hidden bg-[#F0EDEB]"
                            >
                              <img
                                src={optimizeSearchThumb(product.images[0]?.url)}
                                alt={product.name}
                                width={160}
                                height={200}
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                              />
                            </a>
                            <div className="flex flex-1 flex-col justify-between p-2">
                              <a
                                href={`/products/${product.slug}`}
                                onClick={() => setIsOpen(false)}
                                className="line-clamp-1 text-[11.5px] font-semibold text-[#1B1C1B] group-hover:text-[#310924]"
                              >
                                {product.name}
                              </a>
                              <div className="mt-1.5 flex items-center justify-between gap-1">
                                <span className="font-mono text-[11.5px] font-semibold tabular-nums text-[#1B1C1B]">
                                  {formatPrice(product.pricePaise)}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => handleQuickAdd(e, product)}
                                  className="cursor-pointer rounded-[2px] bg-[#310924] px-2 py-1 font-mono text-[9.5px] font-semibold uppercase tracking-[0.06em] text-white transition-colors hover:bg-[#4A1E3A]"
                                >
                                  {addedId === product.id ? 'Added' : '+ Bag'}
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : results.length === 0 ? (
                <div className="bg-[#FFFFFF] px-5 py-14 text-center">
                  <p className="font-display text-[26px] text-[#1B1C1B]">Nothing matched “{query}”.</p>
                  <p className="mx-auto mt-1.5 max-w-xs text-[12.5px] leading-relaxed text-[#4F4349]">
                    Try searching a budget like “₹99 rings” or “under ₹200”, or explore all pieces.
                  </p>
                  <a
                    href="/shop"
                    onClick={() => setIsOpen(false)}
                    className="mt-5 inline-flex h-10 items-center rounded-[2px] bg-[#310924] px-5 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-white transition-colors hover:bg-[#4A1E3A]"
                  >
                    Shop All Pieces
                  </a>
                </div>
              ) : (
                <ul className="divide-y divide-[#D3C2C9] bg-[#FFFFFF]" role="listbox" aria-label="Search results">
                  {results.map((product, idx) => {
                    const isActive = idx === activeIndex;
                    const soldOut = product.inStock === false;
                    return (
                      <li key={product.id} role="option" aria-selected={isActive}>
                        <div
                          className={`group flex items-center gap-3.5 border-l-2 px-4 py-3 transition-colors sm:px-5 ${
                            isActive
                              ? 'border-[#310924] bg-[#F6F3F1]'
                              : 'border-transparent hover:border-[#310924] hover:bg-[#F6F3F1]'
                          }`}
                        >
                          <a
                            href={`/products/${product.slug}`}
                            onClick={() => setIsOpen(false)}
                            className="flex min-w-0 flex-1 items-center gap-3.5"
                          >
                            <img
                              src={optimizeSearchThumb(product.images[0]?.url)}
                              alt=""
                              width={52}
                              height={64}
                              loading="eager"
                              decoding="async"
                              className="h-16 w-[3.25rem] shrink-0 border border-[#D3C2C9] bg-[#F0EDEB] object-cover"
                            />
                            <div className="min-w-0 flex-1">
                              <span className="block font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-[#855233]">
                                {product.category.replace(/-/g, ' ')}
                              </span>
                              <h4 className="mt-0.5 truncate text-[13.5px] font-semibold text-[#1B1C1B] transition-colors group-hover:text-[#310924]">
                                {product.name}
                              </h4>
                              <p className="mt-0.5 truncate text-[11.5px] text-[#4F4349]">
                                {product.finish || product.material}
                              </p>
                            </div>
                          </a>

                          <div className="flex shrink-0 items-center gap-3">
                            <div className="text-right">
                              <span className="block font-mono text-[13px] font-semibold tabular-nums text-[#1B1C1B]">
                                {formatPrice(product.pricePaise)}
                              </span>
                              {product.compareAtPricePaise && product.compareAtPricePaise > product.pricePaise && (
                                <span className="block font-mono text-[10px] text-[#6E6067] tabular-nums">
                                  MRP <span className="line-through">{formatPrice(product.compareAtPricePaise)}</span> · 30d low {formatPrice(product.lowestPrice30dPaise || product.pricePaise)}
                                </span>
                              )}
                            </div>

                            {soldOut ? (
                              <span className="rounded-[2px] border border-[#D3C2C9] bg-[#F0EDEB] px-2.5 py-1.5 font-mono text-[10px] uppercase text-[#4F4349]">
                                Sold Out
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => handleQuickAdd(e, product)}
                                className="min-h-[36px] cursor-pointer rounded-[2px] bg-[#310924] px-3 font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] text-white transition-colors hover:bg-[#4A1E3A]"
                              >
                                {addedId === product.id ? 'Added ✓' : '+ Bag'}
                              </button>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Footer Ledger Bar */}
            <div className="flex items-center justify-between gap-3 border-t border-[#D3C2C9] bg-[#F6F3F1] px-4 py-2.5 font-mono text-[10px] font-medium uppercase tracking-[0.1em] text-[#4F4349] sm:px-5">
              <span>Organic Catalogue Results · Zero Sponsored Listings</span>
              <span className="hidden text-[#855233] sm:inline">↑↓ Navigate · ↵ Open</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
