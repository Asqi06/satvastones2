'use client';
import React, { type ReactNode, useRef, useState } from 'react';
import {
  motion,
  useInView,
  useReducedMotion,
  type Variant,
  type Transition,
  type UseInViewOptions,
} from 'motion/react';

export type InViewProps = {
  children: ReactNode;
  className?: string;
  variants?: {
    hidden: Variant;
    visible: Variant;
  };
  transition?: Transition;
  viewOptions?: UseInViewOptions;
  as?: keyof React.JSX.IntrinsicElements;
  once?: boolean;
};

const defaultVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1 },
};

export function InView({
  children,
  className,
  variants = defaultVariants,
  transition,
  viewOptions,
  as = 'div',
  once = true,
}: InViewProps) {
  const ref = useRef<HTMLElement>(null);
  const isInView = useInView(ref, { once, ...viewOptions });
  const shouldReduceMotion = useReducedMotion();
  const [isViewed, setIsViewed] = useState(false);

  const MotionComponent = motion[as as keyof typeof motion] as typeof motion.div;

  return (
    <MotionComponent
      ref={ref as React.RefObject<HTMLDivElement>}
      className={className}
      initial={shouldReduceMotion ? 'visible' : 'hidden'}
      onAnimationComplete={() => {
        if (once) setIsViewed(true);
      }}
      animate={shouldReduceMotion || isInView || isViewed ? 'visible' : 'hidden'}
      variants={variants}
      transition={shouldReduceMotion ? { duration: 0 } : transition}
    >
      {children}
    </MotionComponent>
  );
}
