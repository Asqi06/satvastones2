import React, { useState } from 'react';

interface Props {
  context?: 'checkout' | 'contact' | 'signup';
  marketingCheckboxId?: string;
  onMarketingChange?: (checked: boolean) => void;
}

export default function DPDPNotice({
  context = 'checkout',
  marketingCheckboxId = 'dpdp-marketing-optin',
  onMarketingChange
}: Props) {
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [marketingAccepted, setMarketingAccepted] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(context !== 'checkout');

  const handleMarketingToggle = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.checked;
    setMarketingAccepted(val);
    if (onMarketingChange) onMarketingChange(val);
  };

  if (context === 'checkout') {
    return (
      <div className="space-y-2.5 text-[11.5px] leading-relaxed text-[#555555]">
        {/* Unbundled optional WhatsApp/offers opt-in (unchecked by default) */}
        <label htmlFor={marketingCheckboxId} className="flex cursor-pointer select-none items-start gap-2.5">
          <input
            id={marketingCheckboxId}
            name={marketingCheckboxId}
            type="checkbox"
            checked={marketingAccepted}
            onChange={handleMarketingToggle}
            aria-label="Send me order updates and occasional offers on WhatsApp (optional)"
            className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-[#121212]"
          />
          <span className="text-[11.5px] leading-snug text-[#4a4a4a]">
            Send me order updates &amp; occasional offers on WhatsApp (optional)
          </span>
        </label>

        {/* Compact, non-alarming collapsible DPDP bilingual disclosure */}
        <div className="border-t border-[#e8e3dc] pt-2">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsDetailsOpen((prev) => !prev)}
              aria-expanded={isDetailsOpen}
              className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[#6b6b6b] transition-colors hover:text-[#121212]"
            >
              <span className="underline decoration-[#cfc7bc] underline-offset-2">
                How we use your details (Privacy notice · EN / हिन्दी)
              </span>
              <svg
                className={`h-3 w-3 transition-transform ${isDetailsOpen ? 'rotate-180' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.8}
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
              </svg>
            </button>

            {isDetailsOpen && (
              <div className="flex shrink-0 rounded border border-[#e6e6e6] bg-white p-0.5 text-[9.5px] font-medium">
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`cursor-pointer rounded px-1.5 py-0.5 ${
                    lang === 'en' ? 'bg-[#121212] text-white' : 'text-[#555555]'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLang('hi')}
                  className={`cursor-pointer rounded px-1.5 py-0.5 ${
                    lang === 'hi' ? 'bg-[#121212] text-white' : 'text-[#555555]'
                  }`}
                >
                  हिन्दी
                </button>
              </div>
            )}
          </div>

          {isDetailsOpen && (
            <div className="mt-2 rounded-lg border border-[#e8e3dc] bg-white px-3 py-2.5 text-[11px] leading-relaxed text-[#555555]">
              {lang === 'en' ? (
                <p>
                  We use your name, phone, email, and address only to process payment, issue your GST invoice (GSTIN 24DDAPV4074H1ZF), and deliver your parcel from Vapi. We never sell your data.{' '}
                  <a href="/privacy-policy" className="text-[#121212] underline underline-offset-2">
                    Privacy policy
                  </a>{' '}
                  ·{' '}
                  <a href="/privacy-rights" className="text-[#121212] underline underline-offset-2">
                    Data rights
                  </a>
                </p>
              ) : (
                <p>
                  आपका नाम, मोबाइल नंबर, ईमेल और पता केवल भुगतान पूरा करने, GST चालान (24DDAPV4074H1ZF) जारी करने और वापी से आपका पार्सल भेजने के लिए उपयोग किया जाता है। हम आपका डेटा कभी नहीं बेचते।{' '}
                  <a href="/privacy-policy" className="text-[#121212] underline underline-offset-2">
                    गोपनीयता नीति
                  </a>{' '}
                  ·{' '}
                  <a href="/privacy-rights" className="text-[#121212] underline underline-offset-2">
                    प्राइवेसी पोर्टल
                  </a>
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-[#e6e6e6] bg-white p-4 text-[11px] leading-relaxed text-[#555555]">
      {/* Language switcher */}
      <div className="flex items-center justify-between gap-3 border-b border-[#ececec] pb-2.5">
        <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#121212]">
          <svg
            className="h-3.5 w-3.5 text-[#4a090c]"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.6}
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 21a9.004 9.004 0 008.716-6.747M12 21a9.004 9.004 0 01-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 017.843 4.582M12 3a8.997 8.997 0 00-7.843 4.582m15.686 0A11.953 11.953 0 0112 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0121 12c0 .778-.099 1.533-.284 2.253m0 0A17.919 17.919 0 0112 16.5c-3.162 0-6.133-.815-8.716-2.247m0 0A9.015 9.015 0 013 12c0-1.605.42-3.113 1.157-4.418"
            />
          </svg>
          DPDP Act 2023 · collection notice
        </span>

        <div className="flex shrink-0 rounded-md border border-[#e6e6e6] bg-[#faf7f4] p-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em]">
          <button
            type="button"
            onClick={() => setLang('en')}
            className={`cursor-pointer rounded px-2 py-0.5 transition-colors ${
              lang === 'en' ? 'bg-[#121212] text-white' : 'text-[#555555] hover:text-[#121212]'
            }`}
          >
            EN
          </button>
          <button
            type="button"
            onClick={() => setLang('hi')}
            className={`cursor-pointer px-2 py-0.5 transition-colors ${
              lang === 'hi' ? 'bg-[#14110f] text-[#f6f1e8]' : 'text-[#6f675f] hover:text-[#14110f]'
            }`}
          >
            हिन्दी
          </button>
        </div>
      </div>

      {/* Bilingual notice */}
      {lang === 'en' ? (
        <div className="mt-2.5 space-y-1.5">
          <p>
            <strong className="font-medium text-[#14110f]">What we collect:</strong> your full name, mobile number, delivery address and email ID.
          </p>
          <p>
            <strong className="font-medium text-[#14110f]">Why:</strong> strictly to issue a statutory GST invoice (GSTIN 24DDAPV4074H1ZF), process secure Razorpay payment, and dispatch your order from Vapi via BlueDart or Delhivery.
          </p>
          <p className="text-[10px] text-[#8a8279]">
            We never sell your data. Read the{' '}
            <a href="/privacy-policy" className="underline decoration-[#d8c3a6] underline-offset-2 text-[#14110f]">
              privacy policy
            </a>{' '}
            or use the{' '}
            <a href="/privacy-rights" className="underline decoration-[#d8c3a6] underline-offset-2 text-[#14110f]">
              privacy portal
            </a>
            .
          </p>
        </div>
      ) : (
        <div className="mt-2.5 space-y-1.5">
          <p>
            <strong className="font-medium text-[#14110f]">हम क्या जानकारी एकत्र करते हैं:</strong> आपका पूरा नाम, मोबाइल फोन नंबर, डिलीवरी का पता और ईमेल आईडी।
          </p>
          <p>
            <strong className="font-medium text-[#14110f]">डेटा उपयोग का उद्देश्य:</strong> भारतीय जीएसटी कानून (GSTIN 24DDAPV4074H1ZF) के तहत कर चालान जारी करने, रेजरपे से सुरक्षित भुगतान पूरा करने, और वापी (गुजरात) से ब्लू डार्ट/डिलीवरी द्वारा आपका पार्सल भेजने के लिए अनिवार्य है।
          </p>
          <p className="text-[10px] text-[#8a8279]">
            हम आपका डेटा कभी नहीं बेचते।{' '}
            <a href="/privacy-policy" className="underline decoration-[#d8c3a6] underline-offset-2 text-[#14110f]">
              गोपनीयता नीति
            </a>{' '}
            पढ़ें या{' '}
            <a href="/privacy-rights" className="underline decoration-[#d8c3a6] underline-offset-2 text-[#14110f]">
              प्राइवेसी पोर्टल
            </a>{' '}
            पर जाएं।
          </p>
        </div>
      )}

      {/* Unbundled marketing opt-in */}
      <div className="mt-3 border-t border-[#e5ded3] pt-2.5">
        <label htmlFor={marketingCheckboxId} className="flex cursor-pointer select-none items-start gap-2.5">
          <input
            id={marketingCheckboxId}
            name={marketingCheckboxId}
            type="checkbox"
            checked={marketingAccepted}
            onChange={handleMarketingToggle}
            aria-label="Optional marketing updates on WhatsApp, SMS or email"
            className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-[#14110f]"
          />
          <span className="text-[10px] leading-relaxed text-[#6f675f]">
            {lang === 'en' ? (
              <>
                <strong className="font-medium text-[#14110f]">Optional.</strong> Send me festive offers, care tips and new capsule previews on WhatsApp, SMS or email. Withdraw anytime in one click.
              </>
            ) : (
              <>
                <strong className="font-medium text-[#14110f]">वैकल्पिक।</strong> मुझे व्हाट्सएप, एसएमएस या ईमेल पर छूट, देखभाल सुझाव और नए संग्रह के अपडेट भेजें। कभी भी रद्द कर सकते हैं।
              </>
            )}
          </span>
        </label>
      </div>
    </div>
  );
}
