'use client';
import React, { useEffect, useState } from 'react';
import type { Product } from '@/types/ecommerce';
import { addToCart } from '@/stores/cartStore';
import { ensureCatalog } from '@/stores/catalogStore';
import { Magnetic } from '@/components/motion-primitives/magnetic';
import { SlidingNumber } from '@/components/motion-primitives/sliding-number';
import { TextMorph } from '@/components/motion-primitives/text-morph';

const TONE_OPTIONS = ['Gold Tone', 'Silver Tone', 'Mixed Tones'] as const;

export interface MysteryJarBuilderProps {
  jarImage: string;
}

export default function MysteryJarBuilder({ jarImage }: MysteryJarBuilderProps) {
  const [jarProducts, setJarProducts] = useState<Product[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [selectedTone, setSelectedTone] = useState<(typeof TONE_OPTIONS)[number]>('Gold Tone');
  const [giftNote, setGiftNote] = useState('');
  const [added, setAdded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    ensureCatalog()
      .then((products) => {
        if (cancelled) return;
        const jars = products
          .filter(
            (p) =>
              p.inStock !== false &&
              (p.category === 'mystery-jewellery-jar' || /mystery|jar/i.test(`${p.slug} ${p.name}`))
          )
          .sort((a, b) => a.pricePaise - b.pricePaise);
        setJarProducts(jars);
        setLoadFailed(jars.length === 0);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadFailed(true);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const editions = jarProducts.slice(0, 2).map((p, idx) => ({
    id: p.id,
    name: p.name,
    slug: p.slug,
    pricePaise: p.pricePaise,
    image: p.images?.[0]?.url || jarImage,
    note:
      p.headline ||
      (idx === 0
        ? 'Hand-picked everyday mix in a glass keepsake jar'
        : 'Expanded surprise assortment packed in a glass jar'),
  }));

  const activeEdition = editions.length > 0 ? editions[Math.min(selectedIdx, editions.length - 1)] : null;
  const priceRupees = activeEdition ? Math.round(activeEdition.pricePaise / 100) : 0;

  const handleAddCustomJar = () => {
    if (!activeEdition) return;
    try {
      const noteText = [`Mystery Jar Tone: ${selectedTone}`, giftNote.trim() ? `Gift Note: ${giftNote.trim()}` : '']
        .filter(Boolean)
        .join(' | ');
      localStorage.setItem('satvastones_gift_note', noteText);
    } catch {}

    addToCart({
      productId: activeEdition.id,
      name: `${activeEdition.name} (${selectedTone})`,
      slug: activeEdition.slug,
      pricePaise: activeEdition.pricePaise,
      image: activeEdition.image,
      quantity: 1,
    });
    setAdded(true);
    window.setTimeout(() => setAdded(false), 1400);
  };

  return (
    <section className='border-b border-[#D3C2C9] bg-[#FCF9F7]' aria-label='Customize Mystery Jewellery Jar'>
      <div className='mx-auto grid max-w-[1440px] grid-cols-1 items-stretch lg:grid-cols-12'>
        {/* Left: Visual Frame + Honest Highlights */}
        <div className='flex flex-col justify-between gap-6 border-b border-[#D3C2C9] bg-[#F6F3F1] p-5 sm:p-8 lg:col-span-6 lg:border-b-0 lg:border-r lg:p-12'>
          <div className='relative overflow-hidden border border-[#D3C2C9] bg-white'>
            <img
              src={activeEdition?.image || jarImage}
              alt='Satvastones glass keepsake jar packed with everyday jewellery pieces'
              width={720}
              height={540}
              loading='eager'
              decoding='async'
              className='aspect-[4/3] w-full object-cover'
            />
            <span className='absolute left-4 top-4 border border-[#310924] bg-white px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-[#310924]'>
              Hand-Packed in Vapi
            </span>
          </div>

          <div className='grid grid-cols-3 gap-4 border-t border-[#D3C2C9] pt-5'>
            <div>
              <p className='font-display text-[24px] leading-tight text-[#1B1C1B] sm:text-[28px]'>Reusable</p>
              <p className='mt-0.5 text-[12px] text-[#4F4349]'>Glass jar with ribbon</p>
            </div>
            <div>
              <p className='font-display text-[24px] leading-tight text-[#1B1C1B] sm:text-[28px]'>No Repeats</p>
              <p className='mt-0.5 text-[12px] text-[#4F4349]'>Distinct pieces per jar</p>
            </div>
            <div>
              <p className='font-display text-[24px] leading-tight text-[#1B1C1B] sm:text-[28px]'>24-48h</p>
              <p className='mt-0.5 text-[12px] text-[#4F4349]'>Vapi studio dispatch</p>
            </div>
          </div>
        </div>

        {/* Right: Interactive Jar Customizer */}
        <div className='flex flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10 lg:col-span-6 lg:px-12 lg:py-12'>
          <div>
            <p className='mb-2 font-mono text-[11px] uppercase tracking-[0.1em] text-[#855233]'>
              Signature Keepsake · Ready to Gift
            </p>
            <h2 className='font-display text-[34px] leading-[1.06] tracking-[-0.02em] text-[#1B1C1B] sm:text-[46px]'>
              Customize your <em className='italic text-[#310924]'>Mystery</em> Jar
            </h2>
            <p className='mt-2.5 text-[14.5px] leading-relaxed text-[#4F4349]'>
              Pick your edition and preferred metal tone, add a personal note if it is a gift, and our Vapi studio packs a wearable surprise assortment inside a reusable glass jar. Keep sprays off plated pieces to help the finish last longer.
            </p>
          </div>

          {/* 1. Edition Selection */}
          <div>
            <p className='mb-2.5 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[#4F4349]'>
              1. Choose Jar Edition
            </p>
            <div className={`grid grid-cols-1 gap-3 ${editions.length > 1 ? 'sm:grid-cols-2' : ''}`}>
              {editions.map((ed, idx) => {
                const active = idx === selectedIdx;
                return (
                  <button
                    key={ed.id}
                    type='button'
                    onClick={() => setSelectedIdx(idx)}
                    aria-pressed={active}
                    className={`min-h-[76px] cursor-pointer p-4 text-left transition-colors ${
                      active
                        ? 'border-2 border-[#310924] bg-[#F6F3F1]'
                        : 'border border-[#D3C2C9] bg-white hover:border-[#310924]'
                    }`}
                  >
                    <div className='mb-1 flex items-center justify-between gap-2'>
                      <span className='text-[14.5px] font-semibold text-[#1B1C1B]'>{ed.name}</span>
                      <span className='font-mono text-[14.5px] font-semibold text-[#310924] tabular-nums'>
                        ₹{Math.round(ed.pricePaise / 100)}
                      </span>
                    </div>
                    <p className='text-[12px] text-[#4F4349]'>{ed.note}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Metal Tone Preference */}
          <div>
            <p className='mb-2.5 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[#4F4349]'>
              2. Preferred Tone
            </p>
            <div className='grid grid-cols-3 gap-2.5'>
              {TONE_OPTIONS.map((tone) => {
                const active = tone === selectedTone;
                return (
                  <button
                    key={tone}
                    type='button'
                    onClick={() => setSelectedTone(tone)}
                    aria-pressed={active}
                    className={`min-h-[44px] cursor-pointer rounded-[2px] px-3 py-2 text-[11.5px] font-semibold uppercase tracking-[0.06em] transition-colors ${
                      active
                        ? 'border-2 border-[#310924] bg-[#F6F3F1] text-[#310924]'
                        : 'border border-[#D3C2C9] bg-white text-[#1B1C1B] hover:border-[#310924]'
                    }`}
                  >
                    {tone}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Optional Gift Note */}
          <label className='flex flex-col gap-1.5'>
            <span className='text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[#4F4349]'>
              3. Optional Gift Card Note (Free)
            </span>
            <input
              type='text'
              value={giftNote}
              onChange={(e) => setGiftNote(e.target.value)}
              maxLength={140}
              placeholder='Write a short message for your gift card'
              className='min-h-[46px] w-full rounded-[2px] border border-[#D3C2C9] bg-white px-3.5 py-2.5 text-[14px] text-[#1B1C1B] placeholder:text-[#817379] focus:border-[#310924] focus:outline-none'
            />
          </label>

          {/* CTA */}
          <div className='flex flex-col gap-2.5 pt-1'>
            {activeEdition ? (
              <Magnetic
                intensity={0.14}
                range={76}
                springOptions={{ stiffness: 220, damping: 18, mass: 0.25 }}
              >
                <button
                  type='button'
                  onClick={handleAddCustomJar}
                  className={`inline-flex min-h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-[2px] px-6 py-3.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-white transition-colors ${
                    added ? 'bg-[#18340C] text-[#C9EDB3]' : 'bg-[#310924] hover:bg-[#4A1E3A]'
                  }`}
                >
                  <TextMorph as='span'>
                    {added ? 'Custom Jar Added to Bag' : `Add Custom Jar to Bag · ₹${priceRupees}`}
                  </TextMorph>
                </button>
              </Magnetic>
            ) : (
              <div className='border border-[#D3C2C9] bg-[#F6F3F1] px-4 py-3 text-center text-[13px] text-[#4F4349]'>
                {loading
                  ? 'Loading live Mystery Jar editions…'
                  : loadFailed
                    ? 'Could not load live Mystery Jar stock right now. Please refresh or browse the shop.'
                    : 'Mystery Jar editions are currently unavailable.'}
              </div>
            )}
            <p className='text-center font-mono text-[11px] text-[#051E00]'>
              Pair any 2+ pieces for automatic 15% off · Free Prepaid delivery ₹799+ after discounts
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
