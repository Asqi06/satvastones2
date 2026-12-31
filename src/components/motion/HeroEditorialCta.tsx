'use client';
import React from 'react';
import { Magnetic } from '@/components/motion-primitives/magnetic';

export default function HeroEditorialCta() {
  return (
    <div className='hero-fade hero-fade--late flex flex-col gap-3 pt-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4'>
      <Magnetic
        intensity={0.16}
        range={76}
        springOptions={{ stiffness: 220, damping: 18, mass: 0.25 }}
        className='w-full sm:w-auto'
      >
        <a
          href='/collections/bestsellers'
          className='inline-flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-[2px] bg-[#FCF9F7] px-7 py-3.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-[#1B1C1B] transition-colors duration-150 hover:bg-[#F0EDEB] sm:w-auto'
        >
          <span>Shop Bestsellers</span>
          <svg className='h-4 w-4 stroke-[1.7]' fill='none' viewBox='0 0 24 24' stroke='currentColor' aria-hidden='true'>
            <path strokeLinecap='round' strokeLinejoin='round' d='M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3' />
          </svg>
        </a>
      </Magnetic>
      <a
        href='/stack-builder'
        className='inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[2px] border border-white/75 bg-[#180a13]/35 px-7 py-3.5 text-[12.5px] font-semibold uppercase tracking-[0.08em] text-white backdrop-blur-[2px] transition-colors duration-150 hover:bg-white/15 sm:w-auto'
      >
        <span>Build 3-Piece Stack · 15% Off</span>
      </a>
    </div>
  );
}
