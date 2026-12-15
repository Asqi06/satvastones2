import React, { useState, useEffect, useRef } from 'react';
import { formatPrice } from '../data/products';
import { ensureCatalog } from '../stores/catalogStore';
import type { Product } from '../types/ecommerce';

const POPULAR = ['₹99 rings', 'Mystery jar', 'Korean earrings', 'Heart', 'Floral', 'Bracelet'];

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
  if (norm.includes('under 500') || norm.includes('below 500') || norm === 'gift') {
    return p.pricePaise <= 59900;
  }

  const hay = `${p.name} ${p.category} ${p.sku} ${p.material} ${p.headline || ''} ${p.slug}`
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
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const lastFocused = useRef<HTMLElement | null>(null);

  // Refresh the live catalogue every time the palette opens, so products added
  // in the admin panel are searchable without a page rebuild.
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
  }, [query, catalog]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#14110f]/60 px-4 pt-12 backdrop-blur-sm sm:pt-20"
      onClick={() => setIsOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Search Satvastones Jewellery"
    >
      <div
        ref={panelRef}
        className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#e6e6e6] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search header */}
        <div className="flex items-center gap-3 border-b border-[#e6e6e6] bg-white px-4 py-3.5 sm:px-5">
          <svg
            className="h-4 w-4 shrink-0 text-[#4a090c]"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.6}
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            placeholder="Search rings, chains, bracelets, earrings…"
            aria-label="Search jewellery collections"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full bg-transparent text-[14px] text-[#121212] placeholder:text-[#8c8c8c] focus:outline-none"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="cursor-pointer px-1 text-[11px] font-medium text-[#666666] transition-colors hover:text-[#121212]"
              aria-label="Clear search"
            >
              Clear
            </button>
          )}
          <button
            onClick={() => setIsOpen(false)}
            aria-label="Close search"
            className="shrink-0 cursor-pointer rounded-md border border-[#e6e6e6] bg-[#faf7f4] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#555555] transition-colors hover:border-[#121212] hover:text-[#121212]"
          >
            Esc
          </button>
        </div>

        {/* Suggestions */}
        {!query && (
          <div className="border-b border-[#e6e6e6] bg-[#faf7f4] px-4 py-4 sm:px-5">
            <span className="mb-2.5 block text-[10px] font-semibold uppercase tracking-[0.14em] text-[#666666]">Popular searches</span>
            <div className="flex flex-wrap gap-2">
              {POPULAR.map((tag) => (
                <button
                  key={tag}
                  onClick={() => setQuery(tag)}
                  className="cursor-pointer rounded-full border border-[#e6e6e6] bg-white px-3.5 py-1.5 text-[11.5px] font-medium text-[#121212] transition-colors hover:border-[#121212]"
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Results */}
        <div data-lenis-prevent className="flex-1 overflow-y-auto overscroll-contain">
          {query && results.length === 0 ? (
            <div className="px-5 py-14 text-center">
              <p className="font-display text-[22px] text-[#121212]">Nothing matched “{query}”.</p>
              <p className="mx-auto mt-1.5 max-w-xs text-[12.5px] leading-relaxed text-[#555555]">
                Try a category like necklace, ring, or bangle, or browse all pieces.
              </p>
              <a
                href="/shop"
                onClick={() => setIsOpen(false)}
                className="mt-5 inline-flex h-10 items-center rounded-lg bg-[#000000] px-5 text-[12px] font-semibold text-white"
              >
                Shop All Pieces
              </a>
            </div>
          ) : (
            <ul className="divide-y divide-[#ececec]">
              {results.map((product) => (
                <li key={product.id}>
                  <a
                    href={`/products/${product.slug}`}
                    onClick={() => setIsOpen(false)}
                    className="group flex items-center gap-3.5 px-4 py-3 transition-colors hover:bg-[#faf7f4] sm:px-5"
                  >
                    <img
                      src={optimizeSearchThumb(product.images[0]?.url)}
                      alt=""
                      width={52}
                      height={64}
                      loading="eager"
                      decoding="async"
                      className="h-16 w-[3.25rem] shrink-0 rounded-lg bg-[#f6f6f6] object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="block text-[10px] font-medium uppercase tracking-[0.1em] text-[#666666]">
                        {product.category}
                      </span>
                      <h4 className="mt-0.5 truncate text-[13px] font-semibold text-[#121212] transition-colors group-hover:text-[#4a090c]">
                        {product.name}
                      </h4>
                      <p className="mt-0.5 truncate text-[11.5px] text-[#666666]">{product.material}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="text-[13px] font-semibold text-[#121212]">
                        {formatPrice(product.pricePaise)}
                      </span>
                      {product.compareAtPricePaise && (
                        <span className="block text-[11px] text-[#8c8c8c] line-through">
                          {formatPrice(product.compareAtPricePaise)}
                        </span>
                      )}
                    </div>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[#e6e6e6] bg-[#faf7f4] px-4 py-3 text-[10px] font-medium uppercase tracking-[0.12em] text-[#555555] sm:px-5">
          <span>Free express delivery over ₹499</span>
          <span className="hidden sm:inline">Dispatched from Vapi</span>
        </div>
      </div>
    </div>
  );
}
