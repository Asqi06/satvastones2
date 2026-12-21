# Satvastones Design System (`DESIGN.md`)

> Warm minimalist everyday luxury for India — waterproof, nickel-free stainless steel and 18K gold-plated jewellery designed to wear on repeat.

## 1. Brand Voice & Direction

- **Positioning**: Pinterest-inspired minimalist everyday luxury at accessible Indian prices (starting from ₹99).
- **Tone**: Warm, composed, trustworthy, editorial. Never bargain-bin (`"Rings < ₹100"`, `"Save 30%"` pills on every card) and never pretentious (`"Royal Heirloom"` hype).
- **Copy Discipline**:
  - Lead above the fold with at most 2 value anchors: **Free Express Delivery on ₹499+** and **Automatic 15% Off Any 2+ Pieces**.
  - Place payment/COD nuances (UPI prepaid perk, COD eligibility) calmly in Cart Drawer, Checkout, and FAQs.
  - Never invent fake reviews, fake statistics, or arbitrary numbered steps.
  - Avoid em dashes (`—`) in UI copy; use commas, periods, colons, or middots (`·`).

## 2. Color Tokens (Warm Minimalist Editorial)

| Token | Hex | Role |
|---|---|---|
| `--color-canvas` | `#ffffff` | Primary page background |
| `--color-surface` | `#f8f5f0` | Warm ivory / travertine section & card surface |
| `--color-surface-hover` | `#efece6` | Secondary warm stone surface |
| `--color-card-tint` | `#f5f2ed` | Studio product photography frame |
| `--color-text-main` / `--ink` | `#111110` | Primary charcoal ink (18.8:1 on white) |
| `--color-text-body` | `#3d3a36` | Body copy (11.2:1 on white) |
| `--color-text-muted` | `#6b6760` | Secondary metadata (5.4:1 on white, WCAG AA) |
| `--color-border-subtle` | `#e9e5de` | Hairline warm dividers |
| `--color-border-light` | `#dad5cc` | Structural borders & inputs |
| `--color-brand-gold` / `--gold` | `#b5945b` | Restrained brushed-gold accent (focus rings, hairline accents) |
| `--color-accent` | `#4a090c` | Deep house burgundy (announcement strip, active underlines, badges) |
| `--color-urgency-text` | `#18603e` | Calm confirmation green (unlocked cart rewards, status) |

## 3. Typography

- **Display / Editorial Serif**: `'Lora', Georgia, serif` (`.font-display`, weight 500, tight tracking `-0.02em`, italic accent for single key words).
- **UI / Body Sans**: `'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif` (`.font-sans`, weights 400–600, `tabular-nums` on all prices).
- **Scale**:
  - Hero H1: `34px` mobile -> `52px` desktop (`line-height: 1.08`)
  - Section H2: `26px` mobile -> `34px` desktop (`line-height: 1.12`)
  - Card Title: `13.5px` medium, 1-line truncated on homepage/catalog cards
  - Price: `14px` semibold `tabular-nums`
  - Eyebrow / Micro-label: `11px`–`12px` uppercase, `letter-spacing: 0.1em`–`0.12em`

## 4. Component & Card Rules

- **Product Cards (`ProductCard.astro` & `catalog-cards.ts`)**:
  - Clean `4/5` aspect-ratio studio image with subtle hover crossfade to secondary shot.
  - At most **1 quiet badge** when earned: `Sold Out`, `Bestseller`, `New`, or `Under ₹199`. **No** `"Save 20%–30%"` discount pills and **no** strikethrough MRP clutter on catalog cards.
  - **No** millimeter dimensions, extender specs, or clasp technical text on catalog cards (those belong on PDP).
  - **1-line product title**, **calm price** (with subtle finish swatch), and **1 primary action** (`Add to Bag`). No competing `"Quick view"` link cluttering the card footer.
- **Buttons & Radii**:
  - Architectural `2px` radius (`.btn-atelier`) for primary CTAs and cards; `44px` minimum touch target height across all interactive controls.
- **Overlays & Mobile Viewport (390px)**:
  - Mobile bottom navigation (`MobileBottomNav.astro`) is `56px` + safe-area inset.
  - Cookie consent banner (`CookieConsentManager.tsx`) sits cleanly above the dock without overlapping WhatsApp concierge; WhatsApp button stays on the right (`right-3.5`) and hides gracefully when the consent banner is open.
- **Motion & Accessibility**:
  - Subtle, GPU-composited transitions (`150ms–350ms` UI, `700ms` image hover gated to `@media (hover: hover) and (pointer: fine)`).
  - Full `prefers-reduced-motion: reduce` support.
  - Visible brushed-gold `:focus-visible` outlines, Escape-closable drawers/modals, `inert`/`aria-hidden` on closed off-canvas drawers.

## 5. Homepage Section Sequence

1. Single-line calm Announcement Bar (2 core value anchors only)
2. Sticky Header (semantic nav, single-source accessible mobile drawer)
3. Editorial Hero (clean campaign imagery, crisp H1, 1 primary CTA, 1 subtle secondary link)
4. Compact Trust Micro-Strip (4 factual pillars: Waterproof Steel · Zero Green Skin · 24–48h Dispatch · 7-Day Exchanges)
5. Balanced Category Row (5 categories: Rings, Earrings, Necklaces, Bracelets, Gift Hampers)
6. Airy Best Sellers Grid (non-overlapping filter tabs: Best Sellers, Rings, Earrings, Necklaces, Bracelets + View All)
7. The 3-Piece Stack (live-computed 15% bundle savings + 1-click Add All 3)
8. Split Feature: Mystery Jewellery Jar (aligned with live product data) + Curated Gift Hampers
9. Verified Reviews (live D1 reviews when present; truthful Vapi Workshop Quality Inspection reassurance when 0 reviews exist)
10. Concise Collapsible FAQs (real buyer objections) + unnumbered Atelier Editorial Links
11. Minimal Newsletter + Clean Footer (with GSTIN, Chala Vapi workshop, and support trust)
