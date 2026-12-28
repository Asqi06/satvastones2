import React, { useState, useEffect } from 'react';

export interface ConsentState {
  necessary: boolean; // Always true
  analytics: boolean;
  marketing: boolean;
  consentId: string;
  timestamp: string;
  version: string;
}

const STORAGE_KEY = 'satvastones_dpdp_consent';
const POLICY_VERSION = '2026.1-DPDP';

export default function CookieConsentManager() {
  const [isOpen, setIsOpen] = useState(false);
  const [isPreferencesOpen, setIsPreferencesOpen] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [currentConsent, setCurrentConsent] = useState<ConsentState | null>(null);

  // Check saved consent on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed: ConsentState = JSON.parse(stored);
        if (parsed.version === POLICY_VERSION) {
          setCurrentConsent(parsed);
          setAnalytics(parsed.analytics);
          setMarketing(parsed.marketing);
          applyScriptConsent(parsed);
          return;
        }
      }
    } catch (e) {
      console.warn('DPDP Consent parser error:', e);
    }

    // No valid consent found -> Keep checkout & admin distraction-free; show banner on storefront routes
    const isQuietRoute =
      typeof window !== 'undefined' &&
      (window.location.pathname.startsWith('/checkout') || window.location.pathname.startsWith('/admin'));
    if (!isQuietRoute) {
      setIsOpen(true);
    }
    applyScriptConsent({
      necessary: true,
      analytics: false,
      marketing: false,
      consentId: '',
      timestamp: '',
      version: POLICY_VERSION
    });
  }, []);

  // Hide non-blocking consent bar whenever CartDrawer or QuickView opens so CTAs are never overlapped
  useEffect(() => {
    const handleReopen = () => {
      setIsPreferencesOpen(true);
    };
    const handleDrawerOpen = () => {
      setIsOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsPreferencesOpen(false);
    };
    window.addEventListener('satvastones:open_cookie_preferences', handleReopen);
    window.addEventListener('satvastones:open_cart', handleDrawerOpen);
    window.addEventListener('satvastones:quick_view', handleDrawerOpen);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('satvastones:open_cookie_preferences', handleReopen);
      window.removeEventListener('satvastones:open_cart', handleDrawerOpen);
      window.removeEventListener('satvastones:quick_view', handleDrawerOpen);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Apply script gating to DOM
  const applyScriptConsent = (consent: ConsentState) => {
    // Expose global helper for scripts
    (window as any).satvastonesConsent = consent;
    (window as any).hasConsent = (category: 'analytics' | 'marketing') => {
      return !!consent[category];
    };

    // Dispatch DOM event for any custom tag manager listeners
    window.dispatchEvent(new CustomEvent('satvastones:consent_changed', { detail: consent }));

    // Dynamically enable or block Google Analytics if present
    if ((window as any).gtag) {
      (window as any).gtag('consent', 'update', {
        analytics_storage: consent.analytics ? 'granted' : 'denied',
        ad_storage: consent.marketing ? 'granted' : 'denied',
        ad_user_data: consent.marketing ? 'granted' : 'denied',
        ad_personalization: consent.marketing ? 'granted' : 'denied'
      });
    }

    // Dynamically update Microsoft Clarity Consent v2 if present
    if ((window as any).clarity) {
      (window as any).clarity('consentv2', {
        ad_Storage: consent.marketing ? 'granted' : 'denied',
        analytics_Storage: consent.analytics ? 'granted' : 'denied'
      });
    }
  };

  const saveConsent = async (consentSettings: { analytics: boolean; marketing: boolean }) => {
    const consentId = 'dpdp-' + Date.now() + '-' + Math.random().toString(36).substring(2, 9);
    const timestampUtc = new Date().toISOString();

    const consentState: ConsentState = {
      necessary: true,
      analytics: consentSettings.analytics,
      marketing: consentSettings.marketing,
      consentId,
      timestamp: timestampUtc,
      version: POLICY_VERSION
    };

    // 1. Save locally
    localStorage.setItem(STORAGE_KEY, JSON.stringify(consentState));
    setCurrentConsent(consentState);
    applyScriptConsent(consentState);

    // 2. Close UI
    setIsOpen(false);
    setIsPreferencesOpen(false);

    // 3. Log consent to Cloudflare D1 backend per DPDP Rules 2025 Rule 4
    try {
      const acceptedCategories = ['necessary'];
      if (consentSettings.analytics) acceptedCategories.push('analytics');
      if (consentSettings.marketing) acceptedCategories.push('marketing');

      await fetch('/api/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          consent_id: consentId,
          timestamp_utc: timestampUtc,
          categories_accepted: acceptedCategories,
          policy_version: POLICY_VERSION,
          session_hash: 'sess-' + Math.random().toString(36).substring(2, 10)
        })
      });
    } catch (err) {
      console.warn('Backend consent logging notice:', err);
    }
  };

  const handleAcceptAll = () => {
    setAnalytics(true);
    setMarketing(true);
    saveConsent({ analytics: true, marketing: true });
  };

  const handleRejectAll = () => {
    setAnalytics(false);
    setMarketing(false);
    saveConsent({ analytics: false, marketing: false });
  };

  const handleSavePreferences = () => {
    saveConsent({ analytics, marketing });
  };

  // Broadcast banner visibility on <html> so mobile floating widgets (e.g. WhatsApp) never overlap it
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (isOpen && !isPreferencesOpen) {
      document.documentElement.setAttribute('data-cookie-banner-open', 'true');
    } else {
      document.documentElement.removeAttribute('data-cookie-banner-open');
    }
    return () => {
      document.documentElement.removeAttribute('data-cookie-banner-open');
    };
  }, [isOpen, isPreferencesOpen]);

  return (
    <>
      {/* 1. MAIN BANNER: Compact non-blocking bar (clears 56px mobile bottom dock cleanly) */}
      {isOpen && !isPreferencesOpen && (
        <div
          role="region"
          aria-label="Digital Personal Data Protection Consent Banner"
          className="fixed bottom-[calc(62px+env(safe-area-inset-bottom))] left-2.5 right-2.5 z-[45] rounded-[2px] border border-[#e9e5de] bg-white/98 px-3.5 py-3 shadow-[0_10px_28px_rgba(17,17,16,0.12)] backdrop-blur-md sm:left-4 sm:right-auto sm:max-w-[360px] sm:p-4 lg:bottom-5"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#4a090c]">
              Cookie Preferences
            </p>
            <div className="flex items-center gap-2 text-[11px] text-[#6b6760]">
              <a href="/privacy-policy" className="underline underline-offset-2 hover:text-[#111110]">
                Privacy
              </a>
              <span aria-hidden="true">·</span>
              <a href="/grievance-redressal" className="underline underline-offset-2 hover:text-[#111110]">
                Support
              </a>
            </div>
          </div>
          <p className="mt-1 text-[11.5px] leading-[1.45] text-[#3d3a36]">
            Essential cookies keep your bag working. Analytics stay off unless allowed.
          </p>

          <div className="mt-2.5 grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={handleAcceptAll}
              className="min-h-[44px] cursor-pointer rounded-[2px] bg-[#111110] px-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-white transition-colors hover:bg-[#2a2926]"
            >
              Accept
            </button>
            <button
              type="button"
              onClick={handleRejectAll}
              className="min-h-[44px] cursor-pointer rounded-[2px] border border-[#d8d3ca] bg-white px-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[#111110] transition-colors hover:border-[#111110]"
            >
              Essential
            </button>
            <button
              type="button"
              onClick={() => setIsPreferencesOpen(true)}
              className="min-h-[44px] cursor-pointer rounded-[2px] border border-[#d8d3ca] bg-white px-2 text-[11px] font-medium uppercase tracking-[0.08em] text-[#111110] transition-colors hover:border-[#111110]"
            >
              Manage
            </button>
          </div>
        </div>
      )}

      {/* 2. GRANULAR PREFERENCES MODAL */}
      {isPreferencesOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cookie-pref-title"
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setIsPreferencesOpen(false)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-[#e6e6e6] bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 border-b border-[#e6e6e6] px-5 py-4 sm:px-6">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#4a090c]">
                  Granular consent controls
                </p>
                <h2 id="cookie-pref-title" className="font-display mt-1 text-[24px] leading-none text-[#121212]">
                  Cookie &amp; privacy preferences
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsPreferencesOpen(false)}
                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#d4d4d4] text-[#121212] transition-colors hover:border-[#121212]"
                aria-label="Close preferences modal"
              >
                <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Modal Body */}
            <div data-lenis-prevent className="space-y-3 overflow-y-auto overscroll-contain px-5 py-5 text-[12px] leading-relaxed text-[#444444] sm:px-6">
              <p>
                Under <strong className="font-semibold text-[#121212]">Rules 3 and 4 of the Digital Personal Data Protection Rules, 2025</strong>, you control what is processed on your device. Toggle each category below.
              </p>

              {/* Category 1: Strictly Necessary (Locked) */}
              <div className="rounded-xl border border-[#e6e6e6] bg-[#faf7f4] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold text-[#121212]">Strictly necessary</span>
                  <span className="rounded-full border border-[#e6e6e6] bg-white px-2.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-[#555555]">
                    Always active
                  </span>
                </div>
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#555555]">
                  Required for bag persistence, CSRF security, Razorpay checkout authorisation and GST invoice generation. Cannot be switched off.
                </p>
              </div>

              {/* Category 2: Analytics */}
              <div className="rounded-xl border border-[#e6e6e6] bg-white p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <span className="block text-[12.5px] font-semibold text-[#121212]">Analytics &amp; performance</span>
                    <span className="mt-1 block text-[11.5px] leading-relaxed text-[#555555]">
                      Aggregated, privacy-safe metrics on site speed and checkout reliability.
                    </span>
                  </div>
                  <label className="relative mt-0.5 inline-flex shrink-0 cursor-pointer items-center">
                    <input
                      type="checkbox"
                      checked={analytics}
                      onChange={(e) => setAnalytics(e.target.checked)}
                      className="peer sr-only"
                    />
                    <span className="h-5 w-10 rounded-full border border-[#d8d8d8] bg-[#ececec] transition-colors peer-checked:border-[#121212] peer-checked:bg-[#121212]"></span>
                    <span className="pointer-events-none absolute left-[3px] top-[3px] h-[14px] w-[14px] rounded-full bg-white transition-transform peer-checked:translate-x-5"></span>
                  </label>
                </div>
              </div>

              {/* Category 3: Marketing */}
              <div className="rounded-xl border border-[#e6e6e6] bg-white p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <span className="block text-[12.5px] font-semibold text-[#121212]">Marketing &amp; re-targeting</span>
                    <span className="mt-1 block text-[11.5px] leading-relaxed text-[#555555]">
                      Used only with consent, for festive offers and product updates on Meta and Google.
                    </span>
                  </div>
                  <label className="relative mt-0.5 inline-flex shrink-0 cursor-pointer items-center">
                    <input
                      type="checkbox"
                      checked={marketing}
                      onChange={(e) => setMarketing(e.target.checked)}
                      className="peer sr-only"
                    />
                    <span className="h-5 w-10 rounded-full border border-[#d8d8d8] bg-[#ececec] transition-colors peer-checked:border-[#121212] peer-checked:bg-[#121212]"></span>
                    <span className="pointer-events-none absolute left-[3px] top-[3px] h-[14px] w-[14px] rounded-full bg-white transition-transform peer-checked:translate-x-5"></span>
                  </label>
                </div>
              </div>

              <div className="rounded-lg border-l-2 border-[#4a090c] bg-[#faf7f4] px-3.5 py-3 text-[11.5px] leading-relaxed text-[#444444]">
                <strong className="font-semibold text-[#121212]">Proof of consent:</strong> your choices generate an audit record retained for one year per Indian DPDP rules. You can change or revoke consent any time via Cookie Preferences in the footer.
              </div>
            </div>

            {/* Modal Footer Actions (Equal Prominence) */}
            <div className="flex flex-col items-center justify-between gap-2.5 border-t border-[#e6e6e6] bg-[#faf7f4] px-5 py-4 sm:flex-row sm:px-6">
              <button
                type="button"
                onClick={handleRejectAll}
                className="w-full cursor-pointer rounded-lg border border-[#121212] bg-white px-4 py-2.5 text-[11px] font-semibold text-[#121212] transition-colors hover:bg-[#f6f6f6] sm:w-auto"
              >
                Reject all optional
              </button>

              <div className="flex w-full items-center gap-2 sm:w-auto">
                <button
                  type="button"
                  onClick={handleAcceptAll}
                  className="w-full cursor-pointer rounded-lg border border-[#d8d8d8] bg-white px-4 py-2.5 text-[11px] font-semibold text-[#121212] transition-colors hover:border-[#121212] sm:w-auto"
                >
                  Accept all
                </button>
                <button
                  type="button"
                  onClick={handleSavePreferences}
                  className="w-full cursor-pointer rounded-lg bg-[#000000] px-5 py-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#2a2a2a] sm:w-auto"
                >
                  Save choices
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
