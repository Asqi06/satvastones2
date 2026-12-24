'use client';
import React from 'react';
import { InView } from '@/components/motion-primitives/in-view';
import { Spotlight } from '@/components/motion-primitives/spotlight';

export interface VerificationTest {
  title: string;
  body: string;
}

export interface MaterialsVerificationGridProps {
  tests: VerificationTest[];
}

export default function MaterialsVerificationGrid({ tests }: MaterialsVerificationGridProps) {
  return (
    <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-8'>
      {tests.map((test, i) => (
        <InView
          key={test.title}
          variants={{
            hidden: { opacity: 0, y: 14 },
            visible: { opacity: 1, y: 0 },
          }}
          transition={{ duration: 0.45, delay: i * 0.06, ease: [0.22, 1, 0.36, 1] }}
          viewOptions={{ margin: '0px 0px -40px 0px' }}
          once
        >
          <div className='relative h-full overflow-hidden border border-white/15 bg-white/[0.04] px-5 py-6 transition-colors hover:border-[#C59B38]/55'>
            <Spotlight
              size={220}
              className='from-[#C59B38]/24 via-[#C59B38]/8 to-transparent'
              springOptions={{ bounce: 0 }}
            />
            <div className='relative z-10'>
              <span className='font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[#F4B4D7]'>
                Check {String(i + 1).padStart(2, '0')}
              </span>
              <h3 className='font-display mt-2 text-[22px] leading-tight text-white'>{test.title}</h3>
              <p className='mt-2 text-[12.5px] leading-relaxed text-white/80'>{test.body}</p>
            </div>
          </div>
        </InView>
      ))}
    </div>
  );
}
