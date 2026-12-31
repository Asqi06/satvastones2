'use client';
import React, { useEffect, useState } from 'react';
import type { Product } from '@/types/ecommerce';
import { addToCart } from '@/stores/cartStore';
import { ensureCatalog } from '@/stores/catalogStore';
import { InView } from '@/components/motion-primitives/in-view';
import { Magnetic } from '@/components/motion-primitives/magnetic';
import { TextMorph } from '@/components/motion-primitives/text-morph';

const FULL_WIDTHS: Record<string, number> = {
  '/images/promo/home-mystery-jar.jpg': 1024,
  '/images/promo/home-gift-hampers.jpg': 768,
};

function OptimizedPromoPicture({
  src,
  alt,
  width,
  height,
  sizes,
  className,
}: {
  src: string;
  alt: string;
  width: number;
  height: number;
  sizes: string;
  className: string;
}) {
  const isPromoJpg = src.startsWith('/images/promo/') && /\.jpg$/i.test(src);
  if (!isPromoJpg) {
    return (
      <img
        src={src}
        alt={alt}
        width={width}
        height={height}
        sizes={sizes}
        loading='lazy'
        decoding='async'
        className={className}
      />
    );
  }
  const base = src.replace(/\.jpg$/i, '');
  const fullWidth = FULL_WIDTHS[src] ?? 900;
  return (
    <picture className='contents'>
      <source type='image/avif' srcSet={`${base}-480w.avif?v=2 480w, ${base}.avif?v=2 ${fullWidth}w`} sizes={sizes} />
      <source type='image/webp' srcSet={`${base}-480w.webp?v=2 480w, ${base}.webp?v=2 ${fullWidth}w`} sizes={sizes} />
      <img
        src={`${src}?v=2`}
        srcSet={`${base}-480w.jpg?v=2 480w, ${src}?v=2 ${fullWidth}w`}
        sizes={sizes}
        alt={alt}
        width={width}
        height={height}
        loading='lazy'
        decoding='async'
        className={className}
      />
    </picture>
  );
}

export interface HomeGiftingDiptychProps {
  mysteryJarImage: string;
  giftHampersImage: string;
}

export default function HomeGiftingDiptych({
  mysteryJarImage,
  giftHampersImage,
}: HomeGiftingDiptychProps) {
  const [jarProduct, setJarProduct] = useState<Product | null>(null);
  const [jarAdded, setJarAdded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    ensureCatalog()
      .then((products) => {
        if (cancelled) return;
        const inStock = products.filter((p) => p.inStock !== false);
        const jar = inStock
          .filter(
            (p) =>
              p.category === 'mystery-jewellery-jar' ||
              /mystery|jar/i.test(p.slug) ||
              /mystery|jar/i.test(p.name)
          )
          .sort((a, b) => a.pricePaise - b.pricePaise)[0];
        if (jar) setJarProduct(jar);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const jarPriceText = jarProduct
    ? `₹${Math.round(jarProduct.pricePaise / 100).toLocaleString('en-IN')}`
    : '₹599';

  const handleAddJar = () => {
    if (!jarProduct) {
      window.location.href = '/collections/mystery-jewellery-jar';
      return;
    }
    addToCart({
      productId: jarProduct.id,
      name: jarProduct.name,
      slug: jarProduct.slug,
      pricePaise: jarProduct.pricePaise,
      image: jarProduct.images?.[0]?.url || mysteryJarImage,
      quantity: 1,
    });
    setJarAdded(true);
    window.setTimeout(() => setJarAdded(false), 1400);
  };

  return (
    <section className='bg-white py-14 sm:py-20' aria-label='Featured gifting'>
      <div className='mx-auto grid max-w-[1440px] grid-cols-1 gap-6 px-4 sm:px-6 lg:grid-cols-2 lg:gap-8 lg:px-12'>
        {/* Editorial Gifting Card 1: Mystery Jewellery Jar */}
        <InView
          className='grid grid-cols-1 overflow-hidden rounded-3xl bg-[#FAF7F4] sm:grid-cols-2'
          variants={{
            hidden: { opacity: 0, y: 16 },
            visible: { opacity: 1, y: 0 },
          }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          viewOptions={{ margin: '0px 0px -50px 0px' }}
          once
        >
          <div className='min-h-[280px] overflow-hidden sm:min-h-[340px]'>
            <OptimizedPromoPicture
              src={mysteryJarImage}
              alt='Satvastones Mystery Jewellery Jar packed in a glass keepsake jar'
              width={640}
              height={720}
              sizes='(min-width: 1024px) 25vw, 100vw'
              className='h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.03]'
            />
          </div>
          <div className='flex flex-col justify-between gap-6 p-6 sm:p-8'>
            <div>
              <p className='mb-2 text-xs font-medium text-[#855233]'>
                Signature keepsake
              </p>
              <h2 className='font-display text-3xl leading-[1.08] text-[#1B1C1B] sm:text-4xl'>
                Mystery Jewellery <span className='text-[#310924]'>Jar</span>
              </h2>
              <p id='home-jar-subtitle' className='mt-3 text-sm leading-relaxed text-[#4F4349] text-pretty'>
                A surprise mix of everyday pieces in a reusable glass jar with satin ribbon.
              </p>
            </div>
            <div className='flex flex-wrap items-center gap-4'>
              <Magnetic
                intensity={0.12}
                range={72}
                springOptions={{ stiffness: 220, damping: 18, mass: 0.25 }}
              >
                <button
                  id='home-add-jar-btn'
                  type='button'
                  onClick={handleAddJar}
                  className={`min-h-[44px] cursor-pointer rounded-full px-6 py-2.5 text-sm font-semibold text-white transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] tabular-nums ${
                    jarAdded ? 'bg-[#18340C] text-[#C9EDB3]' : 'bg-[#310924] hover:bg-[#4A1E3A]'
                  }`}
                >
                  <TextMorph as='span'>{jarAdded ? 'Added to bag' : `Add jar · ${jarPriceText}`}</TextMorph>
                </button>
              </Magnetic>
              <a
                href='/collections/mystery-jewellery-jar'
                className='inline-flex min-h-[44px] items-center border-b border-[#1B1C1B]/40 pb-0.5 text-sm font-medium text-[#1B1C1B] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#310924] hover:text-[#310924]'
              >
                Customize
              </a>
            </div>
          </div>
        </InView>

        {/* Editorial Gifting Card 2: Gift Hampers */}
        <InView
          className='grid grid-cols-1 overflow-hidden rounded-3xl bg-[#FAF7F4] sm:grid-cols-2'
          variants={{
            hidden: { opacity: 0, y: 16 },
            visible: { opacity: 1, y: 0 },
          }}
          transition={{ duration: 0.45, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
          viewOptions={{ margin: '0px 0px -50px 0px' }}
          once
        >
          <div className='min-h-[280px] overflow-hidden sm:min-h-[340px]'>
            <OptimizedPromoPicture
              src={giftHampersImage}
              alt='Satvastones ready to gift birthday and best friend jewellery hampers'
              width={640}
              height={720}
              sizes='(min-width: 1024px) 25vw, 100vw'
              className='h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.03]'
            />
          </div>
          <div className='flex flex-col justify-between gap-6 p-6 sm:p-8'>
            <div>
              <p className='mb-2 text-xs font-medium text-[#855233]'>
                Ready to gift
              </p>
              <h2 className='font-display text-3xl leading-[1.08] text-[#1B1C1B] sm:text-4xl'>
                Gift <span className='text-[#310924]'>Hampers</span>
              </h2>
              <p className='mt-3 text-sm leading-relaxed text-[#4F4349] text-pretty'>
                Curated birthday and best friend boxes with space for your personal note.
              </p>
            </div>
            <div>
              <a
                href='/collections/gift-hampers'
                className='inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#1B1C1B] bg-white px-6 py-2.5 text-sm font-semibold text-[#1B1C1B] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[#1B1C1B] hover:text-white active:scale-[0.98]'
              >
                <span>Shop hampers</span>
                <svg className='h-4 w-4 stroke-[1.6]' fill='none' viewBox='0 0 24 24' stroke='currentColor' aria-hidden='true'>
                  <path strokeLinecap='round' strokeLinejoin='round' d='M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3' />
                </svg>
              </a>
            </div>
          </div>
        </InView>
      </div>
    </section>
  );
}
