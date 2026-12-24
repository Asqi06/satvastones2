'use client';
import React from 'react';
import { ScrollProgress } from '@/components/motion-primitives/scroll-progress';

export default function ReadingScrollProgress() {
  return (
    <div
      className='pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden'
      aria-hidden='true'
    >
      <ScrollProgress
        className='h-full bg-gradient-to-r from-[#855233] via-[#c59b38] to-[#310924]'
        springOptions={{
          stiffness: 240,
          damping: 38,
          restDelta: 0.001,
        }}
      />
    </div>
  );
}
