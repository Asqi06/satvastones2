'use client';
import React from 'react';
import { Magnetic } from '@/components/motion-primitives/magnetic';

export default function HeroEditorialCta() {
  return (
    <div className='hero-fade hero-fade--late flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:gap-6'>
      <Magnetic
        intensity={0.14}
        range={72}
        springOptions={{ stiffness: 220, damping: 18, mass: 0.25 }}
        className='w-full sm:w-auto'
      >
        <a
          href='/collections/bestsellers'
          className='inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-sm bg-[#FCF9F7] px-6 py-3 text-sm font-semibold text-[#1B1C1B] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[#F0EDEB] active:scale-[0.98] sm:w-auto'
        >
          <span>Shop bestsellers</span>
          <svg className='h-4 w-4 stroke-[1.7]' fill='none' viewBox='0 0 24 24' stroke='currentColor' aria-hidden='true'>
            <path strokeLinecap='round' strokeLinejoin='round' d='M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3' />
          </svg>
        </a>
      </Magnetic>
      <a
        href='/stack-builder'
        className='inline-flex min-h-[44px] w-fit items-center gap-1.5 border-b border-white/75 pb-0.5 text-sm font-medium text-white transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#F4B4D7] hover:text-[#F4B4D7]'
      >
        <span>Build a 3 piece set · 15% off</span>
      </a>
    </div>
  );
}
