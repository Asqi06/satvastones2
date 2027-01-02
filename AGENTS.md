## Graphify Knowledge Graph (Mandatory First Step)

This project uses updated **Graphify** (`graphifyy`, installed via `uv tool` and configured via `.graphifyignore` + git `post-commit` hook) to maintain a persistent codebase knowledge graph in `graphify-out/` (gitignored).

- **Query the graph first for codebase/architecture questions:** Before scanning or grepping many files to understand architecture, file relationships, routes, or cross-module flows, check `graphify-out/GRAPH_REPORT.md` or run `graphify query "<question>"` (using the interpreter saved in `graphify-out/.graphify_python`).
- **Keep the graph current:** The git `post-commit` hook (`graphify hook install`) automatically rebuilds AST nodes/edges after every commit. After major doc/architecture updates, run `/graphify --update` to refresh semantic doc nodes.
- **Ignore rules:** `.graphifyignore` excludes `.agents/`, `dist/`, `node_modules/`, raw media, and untracked scratch exports so the graph stays focused on the real Satvastones codebase (`src/`, `functions/`, `scripts/`, `db/`, and root docs).

## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Deployment

Whenever committing, pushing, or deploying changes, always ship to **both GitHub and Cloudflare at the same time**:

1. Run `npm run build` and verify zero errors (this automatically runs `scripts/verify-seo-guardrails.mjs` and blocks any build with broken schemas, duplicate/long titles, garbled regex copy, or unverified claims).
2. Commit and push to GitHub (`git push origin main`).
3. Deploy the built site + Worker to Cloudflare (`npx wrangler deploy`).
4. Run `npm run verify:live` against live production (`https://www.satvastones.in`) and verify **Exit Code 0** before declaring the task done.

## 3-Layer Architecture & D1-First Override Lock (Read Before Editing SEO / Copy)

- **Live Cloudflare D1 Overrides Static Files:** `src/worker.ts` dynamically rewrites PDPs (`/products/*`), Journal guides (`/journal/*`), collections, `/sitemap.xml`, and `/feeds/google-merchant.xml` from live Cloudflare D1 tables (`products`, `product_meta`, `blogs`) FIRST, falling back to static `.ts`/`.astro` files only when no D1 row/override exists. Whenever updating titles, descriptions, or blog guides, always inspect live D1 (`blogs`, `product_meta`, `products`) and verify the live rendered URL via `npm run verify:live`.
- **Never Run Blind Global Find-and-Replace on Copy or Meta Tags:** Never run context-free global regex replacements across `.astro`/`.ts`/D1 copy (which previously produced `"everyday, everyday"`, `"UPI/Razorpay and UPI"`, and `"& UPI/Razorpay"` CTR friction in meta descriptions). Edit sentences intentionally and let `npm run build` verify every page.
- **Keep Merchant Listings Schema Intact:** Every PDP `Product` JSON-LD `Offer` (in both `src/pages/products/[slug].astro` and `src/worker.ts`) MUST include complete `shippingDetails` (`OfferShippingDetails` with `shippingRate` `MonetaryAmount` in `INR`) and `hasMerchantReturnPolicy` (`IN`, 7-day window). Never delete these blocks.
- **Strict Title Uniqueness (Zero Keyword Cannibalization):** Every indexable page, collection, and journal guide must have a distinct `<title>` (`<= 60` chars) and `<meta name="description">` (`<= 155` chars) matched to its exact search intent (transactional PDP vs assortment collection vs informational journal guide).

## Anti-Bloat, Performance & SEO Guardrails (Mandatory)

Follow these rules on every feature, refactor, and code review to prevent AI/vibecoded bloat and Google ranking regressions:

1. **No Base64 Images in D1 / APIs:** Never store `data:image/*` blobs inside D1 `site_settings` or JSON endpoints. Store media in `public/images/` or Cloudflare R2 (`R2_BUCKET`). Keep `GET /api/settings` under `50 KB`.
2. **No Unused SDKs or Admin Code on Public Pages:** This site runs on Cloudflare D1 + R2 — never re-add Supabase or other unused cloud SDKs. Never import `src/stores/adminStore.ts` inside public storefront components mounted in `BaseLayout.astro`.
3. **Minimal Global Islands in `BaseLayout.astro`:** Do not mount page-specific or transactional modals (e.g. `GSTInvoiceModal`) on all public pages. Scope islands strictly to routes that need them.
4. **Zero Hydration Mismatches (`React #418`):** Never mutate `<astro-island props="...">` via regex in `src/worker.ts` without rewriting its matching SSR inner HTML. Live D1 client updates belong in `useEffect`.
5. **Honest Copy & Schema Discipline (Dec 2026 Google QRG):**
   - Never add restricted `FAQPage` JSON-LD on commercial pages (visible FAQ accordions are fine; skip `FAQPage` schema).
   - Never add fake `lastmod` / `dateModified` timestamps (`new Date()`) when no real date exists.
   - Never write unverified material/warranty claims (`316L`, `18K PVD`, `waterproof`, `anti-tarnish guarantee`, `COD`, `free delivery ₹499`).
6. **No Thin / Duplicate Sitemap URLs:** Do not add overlapping filter-like collection URLs to `sitemap.xml` when they repeat the same SKUs.
7. **Mobile-First LCP & Above-the-Fold:** On collection and product pages, keep the mobile above-the-fold compact so real products/prices are visible without scrolling, set `loading="eager" fetchpriority="high"` ONLY on the primary LCP image(s), and keep secondary hover images `loading="lazy"`.

## Documentation

Full documentation: https://docs.astro.build

Consult these guides before working on related tasks:

- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Using React, Vue, Svelte, or other framework components](https://docs.astro.build/en/guides/framework-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)
