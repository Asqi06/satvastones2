'use client';
import React, { useState } from 'react';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/motion-primitives/accordion';

export interface FAQEntry {
  q: string;
  a: string;
}

export interface HomeMotionFAQProps {
  faqs: FAQEntry[];
  defaultOpenFirst?: boolean;
  preserveLineBreaks?: boolean;
}

export default function HomeMotionFAQ({
  faqs,
  defaultOpenFirst = true,
  preserveLineBreaks = false,
}: HomeMotionFAQProps) {
  const [expanded, setExpanded] = useState<React.Key | null>(defaultOpenFirst ? 'faq-0' : null);

  return (
    <Accordion
      className='border border-[#D3C2C9] bg-white px-5 sm:px-6'
      expandedValue={expanded}
      onValueChange={setExpanded}
      transition={{ duration: 0.25, ease: [0.2, 0, 0, 1] }}
    >
      {faqs.map((faq, idx) => {
        const key = `faq-${idx}`;
        const isOpen = expanded === key;
        const isLast = idx === faqs.length - 1;
        return (
          <AccordionItem
            key={key}
            value={key}
            className={isLast ? '' : 'border-b border-[#D3C2C9]'}
          >
            <AccordionTrigger className='flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-4 py-4 text-left'>
              <h3 className='text-[15px] font-semibold leading-snug text-[#1B1C1B] transition-colors group-hover:text-[#310924]'>
                {faq.q}
              </h3>
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center text-lg text-[#4F4349] transition-transform duration-200 ${
                  isOpen ? 'rotate-45 text-[#310924]' : 'rotate-0'
                }`}
                aria-hidden='true'
              >
                +
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <p
                data-speakable
                className={`aeo-answer max-w-[65ch] pb-4 pt-1 text-[14px] leading-relaxed text-[#4F4349] ${
                  preserveLineBreaks ? 'whitespace-pre-line' : ''
                }`}
              >
                {faq.a}
              </p>
            </AccordionContent>
          </AccordionItem>
        );
      })}
    </Accordion>
  );
}
