'use client';
import React, { useState } from 'react';
import { AnimatedBackground } from '@/components/motion-primitives/animated-background';
import { TransitionPanel } from '@/components/motion-primitives/transition-panel';

const METAL_PROFILES = [
  {
    id: 'satvastones',
    label: 'Stainless Steel Base',
    badge: 'What We Curate Most',
    summary:
      'Most Satvastones pieces use a stainless steel base with gold-tone or silver-tone finishing. Like all fashion jewellery, wear depends on skin chemistry, humidity, sweat, and sprays, so we share plain care notes instead of making material or colour promises.',
    metrics: [
      { k: 'Typical Feel', v: 'Firm structure, lightweight wear' },
      { k: 'Everyday Care', v: 'Keep perfumes & sprays away' },
      { k: 'Finish Longevity', v: 'Varies by wear & storage habits' },
      { k: 'Price Range', v: 'Honest daily pricing (from ₹99)' },
    ],
  },
  {
    id: 'alloy',
    label: 'Standard Brass / Alloy',
    badge: 'Common Street Fashion',
    summary:
      'Often made with softer copper, zinc, or brass bases and thin decorative washes. Usually lighter in upfront price, though frequent moisture or sweat can dull the look quickly.',
    metrics: [
      { k: 'Typical Feel', v: 'Softer metal, bends more easily' },
      { k: 'Everyday Care', v: 'Keep strictly dry & wipe often' },
      { k: 'Finish Longevity', v: 'Tends to show wear sooner' },
      { k: 'Price Range', v: 'Low upfront, frequent replacing' },
    ],
  },
  {
    id: 'silver',
    label: '925 Sterling Silver',
    badge: 'Precious Metal Option',
    summary:
      'Genuine precious silver alloy that naturally darkens over time when exposed to air and humidity, so it needs regular polishing cloths and a higher budget.',
    metrics: [
      { k: 'Typical Feel', v: 'Heavier, softer precious metal' },
      { k: 'Everyday Care', v: 'Needs routine silver polishing' },
      { k: 'Finish Longevity', v: 'Re-polishable with care' },
      { k: 'Price Range', v: 'Higher ticket & upkeep' },
    ],
  },
] as const;

export default function MaterialsInteractiveComparison() {
  const [activeIndex, setActiveIndex] = useState(0);

  return (
    <div className='mt-7 border border-[#D3C2C9] bg-[#F6F3F1] p-5 sm:p-7'>
      <div className='flex flex-wrap items-center justify-between gap-3 border-b border-[#D3C2C9] pb-4'>
        <div
          className='flex flex-wrap items-center gap-1'
          role='tablist'
          aria-label='Compare jewellery bases interactively'
        >
          <AnimatedBackground
            defaultValue={METAL_PROFILES[0].id}
            onValueChange={(id) => {
              const idx = METAL_PROFILES.findIndex((m) => m.id === id);
              if (idx >= 0) setActiveIndex(idx);
            }}
            className='rounded-[2px] bg-[#310924]'
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
          >
            {METAL_PROFILES.map((profile, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={profile.id}
                  type='button'
                  data-id={profile.id}
                  role='tab'
                  aria-selected={active}
                  className={`min-h-[44px] cursor-pointer px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] transition-colors ${
                    active ? 'text-[#FCF9F7]' : 'text-[#4F4349] hover:text-[#1B1C1B]'
                  }`}
                >
                  {profile.label}
                </button>
              );
            })}
          </AnimatedBackground>
        </div>

        <span className='font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#855233]'>
          {METAL_PROFILES[activeIndex].badge}
        </span>
      </div>

      <div className='overflow-hidden pt-5'>
        <TransitionPanel
          activeIndex={activeIndex}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          variants={{
            enter: { opacity: 0, y: 10 },
            center: { opacity: 1, y: 0 },
            exit: { opacity: 0, y: -10 },
          }}
        >
          {METAL_PROFILES.map((profile) => (
            <div key={profile.id} role='tabpanel' className='space-y-5'>
              <p className='max-w-2xl text-[13.5px] leading-relaxed text-[#4F4349]'>
                {profile.summary}
              </p>
              <dl className='grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4'>
                {profile.metrics.map((m) => (
                  <div key={m.k} className='border border-[#D3C2C9] bg-[#FFFFFF] px-4 py-3.5'>
                    <dt className='font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-[#4F4349]'>
                      {m.k}
                    </dt>
                    <dd
                      className={`mt-1 text-[13px] font-semibold ${
                        profile.id === 'satvastones' ? 'text-[#051E00]' : 'text-[#1B1C1B]'
                      }`}
                    >
                      {m.v}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </TransitionPanel>
      </div>
    </div>
  );
}
