'use client';
import React, { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

const TAGLINE_WORDS = [
  'Everyday',
  'jewellery',
  'that',
  'feels',
  'light',
  'from',
  'morning',
  'to',
  'night,',
  'priced',
  'honestly',
  'from',
  '₹99',
  'and',
  'packed',
  'ready',
  'to',
  'gift.',
];

export default function HomeTaglineReveal() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const shouldReduceMotion = useReducedMotion();
  const [activeCount, setActiveCount] = useState<number>(TAGLINE_WORDS.length);

  useEffect(() => {
    if (shouldReduceMotion) {
      setActiveCount(TAGLINE_WORDS.length);
      return;
    }

    let rafId = 0;
    const updateReveal = () => {
      rafId = 0;
      const el = sectionRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight || 800;
      const start = vh * 0.88;
      const end = vh * 0.34;
      const progress = Math.min(1, Math.max(0, (start - rect.top) / (start - end)));
      const nextCount = Math.round(progress * TAGLINE_WORDS.length);
      setActiveCount(nextCount);
    };

    const scheduleUpdate = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(updateReveal);
    };

    updateReveal();
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate, { passive: true });

    return () => {
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, [shouldReduceMotion]);

  return (
    <section
      ref={sectionRef}
      className='border-b border-[#D3C2C9] bg-[#FCF9F7] py-16 sm:py-20 lg:py-24'
      aria-label='Why Satvastones'
    >
      <div className='mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-12'>
        <p className='max-w-[680px] font-display text-3xl leading-[1.14] tracking-[-0.02em] text-[#1B1C1B] text-balance sm:text-5xl sm:leading-[1.1]'>
          {TAGLINE_WORDS.map((word, index) => {
            const isActive = shouldReduceMotion || index < activeCount;
            return (
              <span
                key={`${word}-${index}`}
                className='inline-block transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]'
                style={{ opacity: isActive ? 1 : 0.26 }}
              >
                {word}
                {index < TAGLINE_WORDS.length - 1 ? '\u00A0' : ''}
              </span>
            );
          })}
        </p>
      </div>
    </section>
  );
}
