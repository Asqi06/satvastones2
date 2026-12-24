'use client';
import { cn } from '@/lib/utils';
import { AnimatePresence, motion, MotionConfig, type Transition } from 'motion/react';
import {
  Children,
  cloneElement,
  type ReactElement,
  useEffect,
  useState,
  useId,
} from 'react';

export type AnimatedBackgroundProps = {
  children:
    | ReactElement<{ 'data-id': string }>[]
    | ReactElement<{ 'data-id': string }>;
  defaultValue?: string;
  onValueChange?: (newActiveId: string | null) => void;
  className?: string;
  transition?: Transition;
  enableHover?: boolean;
};

export function AnimatedBackground({
  children,
  defaultValue,
  onValueChange,
  className,
  transition,
  enableHover = false,
}: AnimatedBackgroundProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const uniqueId = useId();

  const handleSetActiveId = (id: string | null) => {
    setActiveId(id);

    if (onValueChange) {
      onValueChange(id);
    }
  };

  useEffect(() => {
    if (defaultValue !== undefined) {
      setActiveId(defaultValue);
    }
  }, [defaultValue]);

  return (
    <MotionConfig reducedMotion='user'>
      {Children.map(children, (child: any, index) => {
        const id = child.props['data-id'];
        const existingClick = child.props.onClick;

        const interactionProps = enableHover
          ? {
              onMouseEnter: () => handleSetActiveId(id),
              onMouseLeave: () => handleSetActiveId(null),
              onFocus: () => handleSetActiveId(id),
              onBlur: () => handleSetActiveId(null),
            }
          : {
              onClick: (event: any) => {
                handleSetActiveId(id);
                if (typeof existingClick === 'function') existingClick(event);
              },
            };

        return cloneElement(
          child,
          {
            key: index,
            className: cn('relative inline-flex', child.props.className),
            'data-checked': activeId === id ? 'true' : 'false',
            ...interactionProps,
          },
          <>
            <AnimatePresence initial={false}>
              {activeId === id && (
                <motion.div
                  layoutId={`background-${uniqueId}`}
                  className={cn('pointer-events-none absolute inset-0', className)}
                  transition={transition}
                  initial={{ opacity: defaultValue ? 1 : 0 }}
                  animate={{
                    opacity: 1,
                  }}
                  exit={{
                    opacity: 0,
                  }}
                />
              )}
            </AnimatePresence>
            <div className='relative z-10 flex w-full items-center justify-between'>{child.props.children}</div>
          </>
        );
      })}
    </MotionConfig>
  );
}
