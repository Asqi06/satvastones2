'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import type { Product } from '@/types/ecommerce';
import { formatPrice } from '@/data/products';
import { addToCart } from '@/stores/cartStore';
import { ensureCatalog } from '@/stores/catalogStore';
import { isInWishlist, toggleWishlist } from '@/stores/wishlistStore';
import { AnimatedBackground } from '@/components/motion-primitives/animated-background';
import { TextMorph } from '@/components/motion-primitives/text-morph';

const FILTER_TABS = [
  { key: 'bestsellers', label: 'Best Sellers' },
  { key: 'rings', label: 'Rings' },
  { key: 'earrings', label: 'Earrings' },
  { key: 'bracelets', label: 'Bracelets' },
  { key: 'hampers', label: 'Gift Hampers' },
] as const;

type FilterKey = (typeof FILTER_TABS)[number]['key'];

function getOptimizedImageUrl(url: string, width = 450): string {
  if (!url) return '/images/promo/home-most-gifted.jpg';
  if (url.includes('res.cloudinary.com') && url.includes('/image/upload/')) {
    const parts = url.split('/image/upload/');
    if (parts.length === 2) {
      const rest = parts[1].replace(/^(?:[^/]*,)?w_\d+[^/]*\//, '');
      return `${parts[0]}/image/upload/f_auto,q_auto,w_${width},c_limit/${rest}`;
    }
  }
  if (url.includes('images.unsplash.com')) {
    let clean = url.replace(/w=\d+/, `w=${width}`).replace(/&q=\d+/, '&q=80');
    if (!clean.includes('fm=')) clean += '&fm=webp';
    return clean;
  }
  return url;
}

function getFinishNote(product: Product) {
  const haystack = `${product.name} ${product.finish || ''} ${product.material || ''}`.toLowerCase();
  if (haystack.includes('oxidized') || haystack.includes('oxidised')) {
    return { label: 'Oxidized tone', swatch: '#b8bec6' };
  }
  if (haystack.includes('silver') && !haystack.includes('gold')) {
    return { label: 'Silver tone', swatch: '#cfd3d8' };
  }
  if (haystack.includes('rose gold') || haystack.includes('rose-gold')) {
    return { label: 'Rose-gold tone', swatch: '#d9a594' };
  }
  return { label: 'Gold tone', swatch: '#c59b38' };
}

export interface HomeMostWantedProps {
  initialProducts: Product[];
}

export default function HomeMostWanted({ initialProducts }: HomeMostWantedProps) {
  const [activeFilter, setActiveFilter] = useState<FilterKey>('bestsellers');
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [wishlistIds, setWishlistIds] = useState<Set<string>>(new Set());
  const [addedMap, setAddedMap] = useState<Record<string, boolean>>({});
  const [syncError, setSyncError] = useState(false);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    let cancelled = false;
    ensureCatalog()
      .then((live) => {
        if (!cancelled && live.length > 0) {
          setProducts(live);
          setSyncError(false);
        }
      })
      .catch(() => {
        if (!cancelled) setSyncError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const syncWishlist = () => {
      const next = new Set<string>();
      products.forEach((p) => {
        if (isInWishlist(p.id)) next.add(p.id);
      });
      setWishlistIds(next);
    };

    syncWishlist();
    window.addEventListener('satvastones:wishlist_updated', syncWishlist);
    return () => {
      window.removeEventListener('satvastones:wishlist_updated', syncWishlist);
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const inStock = products.filter((p) => p.inStock !== false);
    if (activeFilter === 'bestsellers') {
      const best = inStock.filter((p) => p.isBestseller);
      const rest = inStock.filter((p) => !p.isBestseller);
      return [...best, ...rest].slice(0, 8);
    }
    if (activeFilter === 'rings') {
      return inStock
        .filter((p) => p.category === 'rings')
        .sort((a, b) => a.pricePaise - b.pricePaise)
        .slice(0, 8);
    }
    if (activeFilter === 'earrings') {
      return inStock
        .filter((p) => p.category === 'earrings')
        .sort((a, b) => a.pricePaise - b.pricePaise)
        .slice(0, 8);
    }
    if (activeFilter === 'bracelets') {
      return inStock
        .filter((p) => p.category === 'bracelets' || p.category === 'bangles')
        .sort((a, b) => a.pricePaise - b.pricePaise)
        .slice(0, 8);
    }
    return inStock
      .filter(
        (p) =>
          p.category === 'gift-hampers' ||
          p.category === 'gift-sets' ||
          p.category === 'mystery-jewellery-jar' ||
          /hamper|jar|gift/i.test(`${p.name} ${p.slug}`)
      )
      .slice(0, 8);
  }, [products, activeFilter]);

  const handleFilterChange = (next: string | null) => {
    if (!next) return;
    setActiveFilter(next as FilterKey);
  };

  const handleAddToBag = (event: React.MouseEvent, product: Product, image: string) => {
    event.preventDefault();
    event.stopPropagation();
    addToCart({
      productId: product.id,
      name: product.name,
      slug: product.slug,
      pricePaise: product.pricePaise,
      image,
      quantity: 1,
    });
    setAddedMap((prev) => ({ ...prev, [product.id]: true }));
    window.setTimeout(() => {
      setAddedMap((prev) => ({ ...prev, [product.id]: false }));
    }, 1100);
  };

  const handleToggleWishlist = (event: React.MouseEvent, product: Product) => {
    event.preventDefault();
    event.stopPropagation();
    const isNowSaved = toggleWishlist(product);
    setWishlistIds((prev) => {
      const next = new Set(prev);
      if (isNowSaved) next.add(product.id);
      else next.delete(product.id);
      return next;
    });
  };

  return (
    <section id='live-catalog' className='border-b border-[#D3C2C9] bg-[#FCF9F7] py-14 sm:py-18'>
      <div className='mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-12'>
        <div className='mb-8 flex flex-wrap items-end justify-between gap-4'>
          <div>
            <p className='mb-1.5 font-mono text-[11.5px] uppercase tracking-[0.1em] text-[#855233]'>
              Daily Staples &amp; Gifting
            </p>
            <h2 className='font-display text-[32px] leading-[1.06] tracking-[-0.02em] text-[#1B1C1B] sm:text-[46px]'>
              Most Wanted
            </h2>
          </div>

          {/* Stitch Filter Pills powered by Motion Primitives AnimatedBackground */}
          <div
            id='home-catalog-filters'
            className='scrollbar-none flex max-w-full items-center gap-1.5 overflow-x-auto pb-1'
            role='tablist'
            aria-label='Filter most wanted jewellery by category'
          >
            <AnimatedBackground
              defaultValue='bestsellers'
              onValueChange={handleFilterChange}
              className='rounded-[2px] bg-[#310924]'
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
            >
              {FILTER_TABS.map((tab) => {
                const isActive = activeFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type='button'
                    data-id={tab.key}
                    data-home-filter={tab.key}
                    role='tab'
                    aria-selected={isActive}
                    className={`home-filter-pill min-h-[44px] shrink-0 cursor-pointer rounded-[2px] border px-4 py-2 text-[11.5px] font-semibold uppercase tracking-[0.08em] transition-colors ${
                      isActive
                        ? 'border-[#310924] bg-[#310924] text-white'
                        : 'border-[#D3C2C9] text-[#1B1C1B] hover:border-[#310924]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </AnimatedBackground>
          </div>
        </div>

        {syncError && products.length === 0 && (
          <div className='border border-[#D3C2C9] bg-white p-6 text-center'>
            <p className='text-[14px] text-[#4F4349]'>
              Could not load live stock right now. Open the shop page to browse all pieces.
            </p>
            <a
              href='/shop'
              className='mt-4 inline-flex min-h-[44px] items-center justify-center rounded-[2px] bg-[#310924] px-6 text-[12px] font-semibold uppercase tracking-[0.08em] text-white hover:bg-[#4A1E3A]'
            >
              Open Full Shop
            </a>
          </div>
        )}

        {/* Stitch 4-Column Architectural Product Grid (2-col on mobile) */}
        <AnimatePresence mode='wait' initial={false}>
          <motion.div
            key={activeFilter}
            id='home-products-grid'
            role='tabpanel'
            initial={shouldReduceMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.24, ease: [0.2, 0, 0, 1] }}
            className='grid grid-cols-2 items-stretch gap-3 sm:gap-5 lg:grid-cols-4 lg:gap-6'
          >
        {filteredProducts.length === 0 ? (
              <div className='col-span-full border border-[#D3C2C9] bg-white py-12 text-center'>
                <p className='text-[14px] text-[#4F4349]'>
                  {syncError
                    ? 'Could not load live stock right now. Open the shop page to browse.'
                    : products.length === 0
                      ? 'Loading live pieces from our Vapi workshop…'
                      : 'No pieces currently stocked in this filter.'}
                </p>
                <a
                  href='/shop'
                  className='mt-3 inline-flex min-h-[44px] items-center text-[12px] font-semibold uppercase tracking-[0.08em] text-[#310924] underline underline-offset-4'
                >
                  Browse All Pieces
                </a>
              </div>
            ) : (
              filteredProducts.map((product) => {
                const rawPrimary = product.images?.[0]?.url || '/images/promo/home-most-gifted.jpg';
                const rawSecondary = product.images?.[1]?.url || rawPrimary;
                const primaryImage = getOptimizedImageUrl(rawPrimary, 450);
                const secondaryImage = getOptimizedImageUrl(rawSecondary, 450);
                const finish = getFinishNote(product);
                const tag = product.isBestseller ? 'Bestseller' : product.isNewArrival ? 'New In' : finish.label;
                const isSaved = wishlistIds.has(product.id);
                const isAdded = Boolean(addedMap[product.id]);
                const savePct =
                  product.compareAtPricePaise && product.compareAtPricePaise > product.pricePaise
                    ? Math.round(((product.compareAtPricePaise - product.pricePaise) / product.compareAtPricePaise) * 100)
                    : 0;

                return (
                  <article
                    key={product.id}
                    className='product-card group flex flex-col justify-between border border-[#D3C2C9] bg-white'
                  >
                    <div>
                      <div className='relative aspect-square overflow-hidden border-b border-[#D3C2C9] bg-[#F6F3F1]'>
                        <a href={`/products/${product.slug}`} className='block h-full w-full' aria-label={product.name}>
                          {savePct >= 10 && (
                            <span className='absolute left-2.5 top-2.5 z-10 border border-[#310924] bg-white px-2 py-0.5 font-mono text-[10.5px] uppercase text-[#310924]'>
                              Save {savePct}%
                            </span>
                          )}
                          {product.inStock === false && (
                            <span className='absolute left-2.5 top-2.5 z-10 bg-[#1B1C1B] px-2 py-0.5 font-mono text-[10.5px] uppercase text-white'>
                              Sold Out
                            </span>
                          )}

                          <img
                            src={primaryImage}
                            srcSet={`${getOptimizedImageUrl(rawPrimary, 300)} 300w, ${getOptimizedImageUrl(rawPrimary, 450)} 450w, ${getOptimizedImageUrl(rawPrimary, 600)} 600w`}
                            sizes='(max-width: 640px) 48vw, (max-width: 1024px) 32vw, 320px'
                            alt={product.images?.[0]?.alt || product.name}
                            width={400}
                            height={400}
                            loading='lazy'
                            decoding='async'
                            className='product-card-image absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ease-out group-hover:opacity-0'
                          />
                          <img
                            src={secondaryImage}
                            srcSet={`${getOptimizedImageUrl(rawSecondary, 300)} 300w, ${getOptimizedImageUrl(rawSecondary, 450)} 450w, ${getOptimizedImageUrl(rawSecondary, 600)} 600w`}
                            sizes='(max-width: 640px) 48vw, (max-width: 1024px) 32vw, 320px'
                            alt={product.images?.[1]?.alt || `${product.name} alternate angle`}
                            width={400}
                            height={400}
                            loading='lazy'
                            decoding='async'
                            className='product-card-image absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-500 ease-out group-hover:opacity-100'
                          />
                        </a>

                        <button
                          type='button'
                          onClick={(e) => handleToggleWishlist(e, product)}
                          className={`absolute right-2 top-2 z-10 flex h-10 w-10 cursor-pointer items-center justify-center rounded-[2px] border transition-colors ${
                            isSaved
                              ? 'border-[#310924] bg-[#310924] text-white'
                              : 'border-[#D3C2C9] bg-white/95 text-[#1B1C1B] hover:border-[#310924] hover:text-[#310924]'
                          }`}
                          title={isSaved ? 'Remove from wishlist' : 'Save to wishlist'}
                          aria-label={isSaved ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
                          aria-pressed={isSaved}
                        >
                          <svg
                            className={`h-4 w-4 stroke-[1.6] ${isSaved ? 'fill-current' : 'fill-none'}`}
                            viewBox='0 0 24 24'
                            stroke='currentColor'
                            aria-hidden='true'
                          >
                            <path
                              strokeLinecap='round'
                              strokeLinejoin='round'
                              d='M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z'
                            />
                          </svg>
                        </button>
                      </div>

                      <div className='p-3 sm:p-4'>
                        <div className='mb-1 flex items-center justify-between gap-2'>
                          <span className='font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#855233]'>
                            {tag}
                          </span>
                          <span
                            className='flex h-3 w-3 shrink-0 items-center justify-center rounded-full border border-[#817379] p-[1.5px]'
                            title={finish.label}
                            aria-hidden='true'
                          >
                            <span className='h-full w-full rounded-full' style={{ background: finish.swatch }} />
                          </span>
                        </div>
                        <h3 className='line-clamp-2 text-[13.5px] font-semibold leading-snug text-[#1B1C1B] sm:text-[15px]'>
                          <a href={`/products/${product.slug}`} className='hover:text-[#310924] hover:underline'>
                            {product.name}
                          </a>
                        </h3>
                        <p className='mt-1 line-clamp-1 text-[11.5px] text-[#4F4349]'>
                          {finish.label} · Sheer pouch included
                        </p>
                      </div>
                    </div>

                    <footer className='flex flex-wrap items-center justify-between gap-2 border-t border-[#D3C2C9] p-3 pt-2.5 sm:p-4 sm:pt-3'>
                      <div className='flex items-baseline gap-1.5'>
                        <span className='font-mono text-[14px] font-semibold text-[#1B1C1B] tabular-nums sm:text-[15px]'>
                          {formatPrice(product.pricePaise)}
                        </span>
                        {product.compareAtPricePaise && product.compareAtPricePaise > product.pricePaise && (
                          <span className='font-mono text-[11.5px] text-[#817379] line-through tabular-nums'>
                            {formatPrice(product.compareAtPricePaise)}
                          </span>
                        )}
                      </div>

                      {product.inStock === false ? (
                        <span className='font-mono text-[11px] uppercase text-[#817379]'>Sold Out</span>
                      ) : (
                        <button
                          type='button'
                          onClick={(e) => handleAddToBag(e, product, primaryImage)}
                          className={`min-h-[40px] cursor-pointer rounded-[2px] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-white transition-colors sm:px-3.5 ${
                            isAdded ? 'bg-[#18340C] text-[#C9EDB3]' : 'bg-[#310924] hover:bg-[#4A1E3A]'
                          }`}
                        >
                          <TextMorph as='span'>{isAdded ? 'Added' : 'Add to Bag'}</TextMorph>
                        </button>
                      )}
                    </footer>
                  </article>
                );
              })
            )}
          </motion.div>
        </AnimatePresence>

        <div className='mt-8 flex justify-end'>
          <a
            href='/shop'
            className='inline-flex min-h-[44px] items-center gap-2 border-b border-[#1B1C1B] pb-0.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-[#1B1C1B] transition-colors hover:border-[#310924] hover:text-[#310924]'
          >
            <span>Browse All Pieces</span>
            <svg className='h-4 w-4 stroke-[1.6]' fill='none' viewBox='0 0 24 24' stroke='currentColor' aria-hidden='true'>
              <path strokeLinecap='round' strokeLinejoin='round' d='M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3' />
            </svg>
          </a>
        </div>
      </div>
    </section>
  );
}
