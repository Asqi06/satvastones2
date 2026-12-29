'use client';
import React, { useEffect, useState } from 'react';
import type { Product } from '@/types/ecommerce';
import { addToCart } from '@/stores/cartStore';
import { ensureCatalog } from '@/stores/catalogStore';
import { DEFAULT_PRICING_CONFIG, roundToWholeRupeePaise } from '@/lib/pricing';
import { InView } from '@/components/motion-primitives/in-view';
import { Magnetic } from '@/components/motion-primitives/magnetic';
import { SlidingNumber } from '@/components/motion-primitives/sliding-number';
import { Spotlight } from '@/components/motion-primitives/spotlight';
import { TextMorph } from '@/components/motion-primitives/text-morph';
import { Tilt } from '@/components/motion-primitives/tilt';

function optimizeStackThumb(url?: string, width = 450): string {
  if (!url) return '/images/promo/home-most-gifted.jpg';
  if (url.includes('res.cloudinary.com') && url.includes('/image/upload/')) {
    const parts = url.split('/image/upload/');
    if (parts.length === 2) {
      const rest = parts[1].replace(/^(?:[^/]*,)?(?:f_auto|q_auto|w_\d+|c_limit)[^/]*\//, '');
      return `${parts[0]}/image/upload/f_auto,q_auto,w_${width},c_limit/${rest}`;
    }
  }
  return url;
}

export interface HomeStackStudioProps {
  initialItems: Product[];
  stackDiscountPercent?: number;
}

export default function HomeStackStudio({
  initialItems,
  stackDiscountPercent = DEFAULT_PRICING_CONFIG.stackDiscountPercent
}: HomeStackStudioProps) {
  const [bundlePicks, setBundlePicks] = useState<Product[]>(initialItems.slice(0, 3));
  const [added, setAdded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    ensureCatalog()
      .then((products) => {
        if (cancelled) return;
        const inStock = products.filter((p) => p.inStock !== false);
        if (inStock.length < 3) return;
        const ring = inStock.find((p) => p.category === 'rings');
        const earring = inStock.find((p) => p.category === 'earrings');
        const third =
          inStock.find((p) => p.category === 'necklaces' || p.category === 'bracelets') ||
          inStock.find((p) => p !== ring && p !== earring);
        const picks = [ring, earring, third].filter((x): x is Product => Boolean(x)).slice(0, 3);
        if (picks.length === 3) setBundlePicks(picks);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const totalPaise = bundlePicks.reduce((sum, item) => sum + item.pricePaise, 0);
  const discountPaise =
    bundlePicks.length >= 2
      ? roundToWholeRupeePaise((totalPaise * stackDiscountPercent) / 100)
      : 0;
  const discountedRupees = Math.round((totalPaise - discountPaise) / 100);
  const mrpRupees = Math.round(totalPaise / 100);

  const handleAddBundle = () => {
    if (!bundlePicks.length) {
      window.location.href = '/stack-builder';
      return;
    }
    bundlePicks.forEach((item) => {
      addToCart({
        productId: item.id,
        name: item.name,
        slug: item.slug,
        pricePaise: item.pricePaise,
        image: item.images?.[0]?.url || '',
        quantity: 1,
      });
    });
    setAdded(true);
    window.setTimeout(() => setAdded(false), 1500);
  };

  return (
    <section
      className='border-b border-[#310924] bg-[#4A1E3A] py-14 text-white sm:py-18'
      aria-label='The 3-Piece Stack'
    >
      <div className='mx-auto grid max-w-[1440px] grid-cols-1 items-center gap-8 px-4 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-12'>
        <InView
          className='flex flex-col gap-5 lg:col-span-5'
          variants={{
            hidden: { opacity: 0, y: 16 },
            visible: { opacity: 1, y: 0 },
          }}
          transition={{ duration: 0.5, ease: [0.2, 0, 0, 1] }}
          viewOptions={{ margin: '0px 0px -60px 0px' }}
          once
        >
          <span className='font-mono text-[11.5px] uppercase tracking-[0.1em] text-[#F4B4D7]'>
            Auto {stackDiscountPercent}% Off · House Edit
          </span>
          <h2 className='font-display text-[34px] leading-[1.05] tracking-[-0.02em] text-white sm:text-[50px]'>
            The 3-Piece <em className='italic text-[#F4B4D7]'>Stack</em>
          </h2>
          <p className='text-[14.5px] leading-relaxed text-[#F4B4D7]/90'>
            Three ready-to-wear picks from Vapi. Add all three in one tap for {stackDiscountPercent}% off on Prepaid.
          </p>

          {bundlePicks.length >= 3 && (
            <div className='flex flex-wrap items-baseline gap-3 pt-1'>
              <strong
                id='home-bundle-sale-price'
                className='font-display inline-flex items-baseline text-[38px] leading-none text-white tabular-nums'
              >
                <span>₹</span>
                <SlidingNumber value={discountedRupees} useIndianGrouping />
              </strong>
              <span
                id='home-bundle-mrp-price'
                className='font-mono inline-flex items-baseline text-[14px] text-[#F4B4D7] line-through tabular-nums'
              >
                <span>₹</span>
                <SlidingNumber value={mrpRupees} useIndianGrouping />
              </span>
              <span className='bg-[#18340C] px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.06em] text-[#C9EDB3]'>
                Save {stackDiscountPercent}%
              </span>
            </div>
          )}

          <div className='flex flex-wrap items-center gap-4 pt-2'>
            {bundlePicks.length >= 3 ? (
              <Magnetic
                intensity={0.16}
                range={80}
                springOptions={{ stiffness: 220, damping: 18, mass: 0.25 }}
              >
                <button
                  id='home-add-bundle-btn'
                  type='button'
                  onClick={handleAddBundle}
                  className={`min-h-[48px] cursor-pointer rounded-[2px] px-7 py-3.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] transition-colors ${
                    added
                      ? 'bg-[#18340C] text-[#C9EDB3]'
                      : 'bg-[#FCF9F7] text-[#1B1C1B] hover:bg-[#F0EDEB]'
                  }`}
                >
                  <TextMorph as='span'>
                    {added ? '3-Piece Stack Added' : `Add All 3 · ₹${discountedRupees}`}
                  </TextMorph>
                </button>
              </Magnetic>
            ) : (
              <a
                href='/stack-builder'
                className='inline-flex min-h-[48px] items-center rounded-[2px] bg-[#FCF9F7] px-7 py-3.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-[#1B1C1B] hover:bg-[#F0EDEB]'
              >
                Open Stack Builder
              </a>
            )}
            <a
              href='/stack-builder'
              className='inline-flex min-h-[44px] items-center border-b border-[#F4B4D7] pb-0.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-white transition-colors hover:text-[#F4B4D7]'
            >
              Build Your Own
            </a>
          </div>
        </InView>

        <div
          data-home-stack-thumbs
          className='grid grid-cols-1 gap-4 sm:grid-cols-3 lg:col-span-7'
        >
          {bundlePicks.map((item) => (
            <Tilt
              key={item.id}
              rotationFactor={3}
              springOptions={{ stiffness: 260, damping: 24 }}
            >
              <a
                href={`/products/${item.slug}`}
                className='group relative block border border-[#D3C2C9] bg-[#FCF9F7] p-3 text-[#1B1C1B] transition-colors hover:border-white'
              >
                <Spotlight
                  size={200}
                  className='from-[#C59B38]/20 via-[#B87D5B]/10 to-transparent'
                  springOptions={{ bounce: 0 }}
                />
                <div className='relative z-10 mb-3 aspect-square overflow-hidden border border-[#D3C2C9]/60 bg-[#F6F3F1]'>
                  <img
                    src={optimizeStackThumb(item.images?.[0]?.url, 450)}
                    alt={item.name}
                    width={400}
                    height={400}
                    loading='lazy'
                    decoding='async'
                    className='h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]'
                  />
                </div>
                <p className='relative z-10 truncate text-[14px] font-semibold text-[#1B1C1B]'>
                  {item.name}
                </p>
                <p className='relative z-10 mt-0.5 font-mono text-[12px] text-[#4F4349] tabular-nums'>
                  ₹{Math.round(item.pricePaise / 100)}
                </p>
              </a>
            </Tilt>
          ))}
        </div>
      </div>
    </section>
  );
}
