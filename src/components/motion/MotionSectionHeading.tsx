'use client';
import React, { useRef } from 'react';
import { useInView, useReducedMotion } from 'motion/react';
import { TextEffect } from '@/components/motion-primitives/text-effect';

export interface MotionSectionHeadingProps {
  text: string;
  as?: 'h2' | 'h3' | 'p';
  className?: string;
  id?: string;
}

export default function MotionSectionHeading({
  text,
  as = 'h2',
  className,
  id,
}: MotionSectionHeadingProps) {
  const ref = useRef<HTMLDivElement>(null);
  const isInView = useInView(ref, { once: true, amount: 0.1 });
  const shouldReduceMotion = useReducedMotion();

  const Tag = as;

  if (shouldReduceMotion) {
    return (
      <Tag id={id} className={className}>
        {text}
      </Tag>
    );
  }

  return (
    <div ref={ref} id={id}>
      {isInView ? (
        <TextEffect
          as={as}
          per='word'
          preset='fade-in-blur'
          speedReveal={1.45}
          speedSegment={1.15}
          className={className}
        >
          {text}
        </TextEffect>
      ) : (
        <Tag className={className} style={{ opacity: 0 }}>
          {text}
        </Tag>
      )}
    </div>
  );
}
