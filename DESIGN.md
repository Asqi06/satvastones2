# Satvastones Jewellery — Design System & Editorial Copy Standard

## 1. Visual Language (Stitch Architectural Ledger + Motion Primitives)
- **Aesthetic:** Warm architectural editorial luxury ("Quiet Vapi Atelier"). Flat tonal layering separated by `1px solid #D3C2C9` hairlines. No decorative drop shadows on cards, buttons, or navigation bars.
- **Border Radius:** `0px` on structural containers, cards, tables, and image frames; `2px` (`rounded-[2px]`) on interactive buttons, inputs, tabs, and tags; `9999px` reserved for small status dots and circular icon badges.

## 2. Color Tokens (`src/styles/global.css`)
- **Surfaces:**
  - Linen Canvas (`--color-surface`): `#FCF9F7`
  - Pure Lowest (`--color-surface-lowest`): `#FFFFFF`
  - Warm Low (`--color-surface-low`): `#F6F3F1`
  - Container (`--color-surface-container`): `#F0EDEB`
  - Highest (`--color-surface-highest`): `#E5E2E0`
- **Ink & Hairlines:**
  - Primary Ink: `#1B1C1B`
  - Secondary / Muted Ink: `#4F4349`
  - Outline: `#817379`
  - Hairline Border: `#D3C2C9`
- **Brand Accents:**
  - Deep Plum Primary CTA (`--color-plum`): `#310924`
  - Plum Container Band (`--color-plum-container`): `#4A1E3A` (with `#F4B4D7` soft rose labels)
  - Warm Bronze Eyebrows (`--color-bronze`): `#855233`
  - Highlight Gold (`--color-gold`): `#C59B38`
  - Forest Trust / Savings (`--color-forest`): `#051E00` (badge `#18340C` / `#C9EDB3`)
  - Inverse Footer (`--color-inverse-surface`): `#30302F` (text `#F3F0EE`)

## 3. Typography
- **Display / Headings (`--font-serif` / `.font-display`):** `Instrument Serif` (weight 400, italic accents in `#310924`).
- **UI & Body (`--font-sans`):** `Instrument Sans` (400 / 500 / 600).
- **Tabular Prices, SKUs, GSTIN, Micro-Labels (`--font-mono`):** `Source Code Pro` with `tabular-nums`.

## 4. Motion Primitives (`src/components/motion-primitives/`)
Powered by `motion` (`motion/react`) with full `useReducedMotion()` support:
- `ReadingScrollProgress` (`ScrollProgress`) in the sticky header.
- `AnimatedBackground` gliding plum indicator for collection tabs and metal comparison tabs.
- `SlidingNumber` (with Indian `en-IN` rupee grouping) for Bag Drawer totals and Stack Studio pricing.
- `TextMorph` for stateful Add to Bag / Added feedback.
- `Magnetic` subtle pointer attraction on primary studio CTAs.
- `Accordion` for smooth FAQ disclosure panels.
- `InView`, `Spotlight`, `Tilt`, `TransitionPanel`, `TextEffect` for restrained section choreography (Antislop dial: ENERGY 2 / RHYTHM 3 / MOTION 2).

## 5. Copywriting, SEO / GEO / AEO & Honesty Mandate
- **Strictly NO material, colour, or shine guarantees anywhere:** Never promise "100% waterproof", "never fades", "lifetime shine", "zero green skin guarantee", or colour warranties. Always explain clearly that fashion jewellery wear depends on skin chemistry, sweat, humidity, soaps, perfumes, and storage habits.
- **Humanized Indian English:** Warm, direct, scannable copy with zero AI clichés and zero em dashes (`—`).
- **Business Rules (Consistent Site-Wide):**
  - Free Express Delivery: `₹799+` on **Prepaid orders only** (`₹49` below ₹799 on Prepaid).
  - Auto Stack Savings: `15% off` any `2+` pieces on Prepaid.
  - Prepaid UPI Reward: Instant random reward up to `₹200` (standard Razorpay checkout, no WhatsApp step).
  - Open COD via WhatsApp: Cash on Delivery is open on all orders — choosing COD on `/checkout` opens a direct option to send the complete order to WhatsApp (`+91 90167 03180`) for confirmation and pay full amount on delivery. COD carries flat `₹89` shipping and **no discounts apply on COD**.
  - COD Cart Abandonment Cap: Shoppers who abandon checkout after selecting COD receive a **maximum 5% discount recovery offer (`STAY5`)** (usable on Prepaid), never 10%.
  - Buyer Protection: `7-day size exchange` on unused rings, bracelets, bangles, and necklaces + `48-hour transit damage replacement` with continuous 360° unboxing video.
  - Verified Entity: Satvastones Jewellery (Anirudh A Verma), Chala, Vapi, Gujarat 396191 · GSTIN `24DDAPV4074H1ZF` · WhatsApp `+91 90167 03180`.
