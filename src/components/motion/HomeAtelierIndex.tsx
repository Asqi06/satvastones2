'use client';
import React from 'react';
import { AnimatedBackground } from '@/components/motion-primitives/animated-background';

export interface AtelierLink {
  title: string;
  href: string;
}

export interface HomeAtelierIndexProps {
  links: AtelierLink[];
}

export default function HomeAtelierIndex({ links }: HomeAtelierIndexProps) {
  return (
    <section className='border-t border-[#D3C2C9] bg-[#FCF9F7]' aria-label='Explore Satvastones'>
      <div className='mx-auto grid max-w-[1440px] grid-cols-2 divide-y divide-[#D3C2C9] sm:grid-cols-4 sm:divide-x sm:divide-y-0'>
        <AnimatedBackground
          enableHover
          className='bg-[#F0EDEB]'
          transition={{
            type: 'spring',
            stiffness: 320,
            damping: 30,
          }}
        >
          {links.map((item) => (
            <a
              key={item.href}
              data-id={item.href}
              href={item.href}
              className='group flex min-h-[64px] w-full items-center justify-between px-5 py-4 font-mono text-[11.5px] font-medium uppercase tracking-[0.08em] text-[#1B1C1B] transition-colors hover:text-[#310924] lg:px-8'
            >
              <span>{item.title}</span>
              <span
                className='text-[#855233] transition-transform duration-150 group-hover:translate-x-1 group-hover:text-[#310924]'
                aria-hidden='true'
              >
                →
              </span>
            </a>
          ))}
        </AnimatedBackground>
      </div>
    </section>
  );
}
