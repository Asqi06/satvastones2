# Satvastones Design System (`DESIGN.md`) — Quiet-Luxury Editorial Flagship

> **Design Philosophy**: Digital Vitrine — make every ₹99–₹599 waterproof piece feel like a ₹4,000 boutique heirloom through extreme restraint, generous negative space, asymmetric editorial pacing, and ultra-low cognitive load.

## 1. Conversion Psychology & Anti-Slop Principles

1. **Halo Effect (Gallery Framing)**: Borderless `4:5` studio photography, zero boxy discount stickers, zero star-rating clutter on product grids, and generous whitespace elevate perceived value before price is even read.
2. **Hick's Law (Low Cognitive Load)**:
   - Headlines: **2–4 words** (`Everyday Waterproof Gold`, `Most Wanted`, `The 3-Piece Stack`).
   - Subcopy: **1 short line (≤ 12 words)** per section. Never multi-sentence walls of text on the homepage.
   - Single primary CTA per viewport; secondary actions use understated underlined links.
3. **Anti-AI-Slop Rhythm**: Every consecutive section uses a **distinct structural composition** (Full-bleed Hero -> Hairline Trust Bar -> 5:7 Asymmetric Category Lookbook -> Digital Vitrine Product Row -> 4:8 Split Bundle Studio -> 7:5 Gifting Diptych -> Hairline Atelier Guarantee -> Compact FAQ). Zero repetitive identical 3-card or 4-card template blocks.
4. **Honest Trust & Risk Reversal**: Real GSTIN (`24DDAPV4074H1ZF`), Chala Vapi workshop provenance, Razorpay 256-bit SSL, 48h transit replacement, and 7-day size exchanges — never fake urgency, fake scarcity, or invented testimonials.

## 2. Color Tokens (Warm Parchment & Deep Oxblood)

| Token | Hex | Role |
|---|---|---|
| `--color-canvas` | `#faf8f5` | Warm alabaster page canvas (softer & richer than stark `#fff`) |
| `--color-surface` | `#f3efe9` | Warm travertine/stone section & studio photo backdrop |
| `--color-surface-elevated` | `#ffffff` | Crisp elevated surfaces (header, modals, checkout cards) |
| `--color-text-main` / `--ink` | `#141312` | Deep espresso-charcoal ink (17.5:1 on alabaster) |
| `--color-text-body` | `#433f3b` | Secondary editorial copy (9.8:1 on alabaster) |
| `--color-text-muted` | `#6e6861` | Quiet metadata & hairline captions (5.1:1 WCAG AA) |
| `--color-border-subtle` | `#e7e1d8` | Warm hairline rules (`1px`) |
| `--color-accent` | `#4a090c` | Signature Satvastones deep oxblood/burgundy (announcement strip, micro-accents) |
| `--color-brand-gold` / `--gold` | `#b5945b` | Restrained brushed-gold focus rings & hairlines |
| `--color-urgency-text` | `#18603e` | Calm confirmation green (unlocked cart/prepaid rewards) |

## 3. Typography & Tracking Tokens

- **Display Serif**: `'Lora', Georgia, serif` (`.font-display`, weight `500`, tight tracking `-0.025em`, italic emphasis on 1 focal word).
- **UI Sans**: `'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif` (weights `400`–`600`, `tabular-nums` on all prices).
- **Case & Tracking**:
  - Micro-labels / eyebrows: `10.5px–11px`, uppercase, `tracking-[0.16em]`.
  - Product titles: `13.5px` medium, sentence case, 1-line truncated.
  - Prices: `13.5px` semibold, `tabular-nums`, calm ink `#141312`.

## 4. Digital Vitrine Product Card Spec

- **Image**: Edge-to-edge `4:5` studio frame on `#f3efe9`, `700ms` slow opacity cross-fade to worn/secondary view.
- **No stickers on photo** (only `Sold Out` if unavailable).
- **Quick Add**:
  - Desktop (`hover: hover`): Quiet full-width `+ Add to Bag` bar slides up cleanly inside the bottom edge of the photo on hover/focus-within.
  - Mobile/Touch: Compact hairline `+ Bag` button cleanly integrated alongside the price row so cards stay ultra-short and airy.
- **Metadata**: 1-line title + price + 10px finish pip + quiet micro-status (`Bestseller` / `New`) in italic/muted text only when earned.

## 5. Active Business Rules (Preserved Everywhere)

- **Free Express Delivery**: `₹799+` on **Prepaid orders only** (`₹49` below ₹799 or on COD).
- **Automatic Stack Savings**: `15% off` any `2+` pieces on Prepaid.
- **Prepaid UPI Bonus**: Random instant reward **up to ₹200** (weighted mostly ₹25–₹95, server-capped ≤ 35% of net order).
- **Partial COD (All Orders)**: `30%` confirmation advance via Razorpay + `70%` on delivery; flat `₹49` shipping; max `5%` discount cap; interactive Prepaid comparison screen.
