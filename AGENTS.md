## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Deployment

Whenever committing, pushing, or deploying changes, always ship to **both GitHub and Cloudflare at the same time**:

1. Run `npm run build` and verify zero errors.
2. Commit and push to GitHub (`git push origin main`).
3. Deploy the built site + Worker to Cloudflare (`npx wrangler deploy`).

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
