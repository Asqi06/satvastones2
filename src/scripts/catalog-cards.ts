import type { Product } from '../types/ecommerce';
import { formatPrice } from '../data/products';
import { addToCart } from '../stores/cartStore';
import { toggleWishlist, isInWishlist } from '../stores/wishlistStore';
import { ensureCatalog } from '../stores/catalogStore';

/**
 * Client-side product card renderer.
 *
 * The static Astro `ProductCard.astro` remains the server-rendered/SEO version.
 * This mirrors it for grids that must reflect catalogue changes made in the admin
 * panel without a rebuild (home bestsellers, collection grids, search).
 *
 * Every interpolated value is escaped: catalogue data is owner-supplied but still
 * untrusted at render time, and this string goes through innerHTML.
 */

const ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ESCAPE_MAP[char]);
}

function optimizedImage(url: string, width = 360): string {
  if (!url) return url;
  if (url.includes('res.cloudinary.com') && url.includes('/image/upload/')) {
    const parts = url.split('/image/upload/');
    if (parts.length === 2) {
      const rest = parts[1].replace(/^(?:(?:[a-z]{1,3}_[^/]+)(?:\/|$))+/i, '');
      return `${parts[0]}/image/upload/f_auto,q_auto,w_${width},c_limit/${rest}`;
    }
  }
  if (!url.includes('images.unsplash.com')) return url;
  let clean = url.replace(/w=\d+/, `w=${width}`).replace(/&q=\d+/, '&q=75');
  if (!clean.includes('fm=')) clean += '&fm=webp';
  return clean;
}

function formatCardMaterial(product: Product): { label: string; swatch: string } {
  const haystack = `${product.name || ''} ${product.finish || ''} ${product.material || ''}`.toLowerCase();
  const isOxidized = haystack.includes('oxidized') || haystack.includes('oxidised');
  const isRoseGold = haystack.includes('rose gold') || haystack.includes('rose-gold');
  const isAdjustable = /\badjustable\b|\bflexible\b|\bfree size\b|\bopen cuff\b/i.test(
    `${product.name || ''} ${product.dimensions || ''}`
  );
  const fitCue = isAdjustable
    ? 'Adjustable Fit · Zero Green Skin'
    : product.dimensions
      ? product.dimensions.split(';')[0].trim()
      : 'Zero Green Skin · Nickel-Free';
  if (isOxidized && !haystack.includes('gold')) {
    return { label: `Oxidized Silver · ${fitCue}`, swatch: '#b8bec6' };
  }
  if (haystack.includes('silver') && !haystack.includes('gold')) {
    return { label: `Waterproof Silver · ${fitCue}`, swatch: '#cfd3d8' };
  }
  const goldLabel = haystack.includes('pvd') ? '18K Gold PVD' : isRoseGold ? '18K Rose Gold' : '18K Gold Plated';
  return { label: `${goldLabel} · ${fitCue}`, swatch: isRoseGold ? '#d9a594' : '#e2cc8c' };
}

export function renderProductCard(product: Product): string {
  const rawPrimary = product.images?.[0]?.url || '';
  const rawSecondary = product.images?.[1]?.url || rawPrimary;
  const primary = optimizedImage(rawPrimary, 360);
  const secondary = optimizedImage(rawSecondary, 360);
  const compare = product.compareAtPricePaise || 0;
  const discount = compare > product.pricePaise ? Math.round(((compare - product.pricePaise) / compare) * 100) : 0;
  const mat = formatCardMaterial(product);

  const outOfStock = product.inStock === false;
  const badgeLabel =
    discount > 0
      ? `Save ${discount}%`
      : product.isBestseller
        ? 'Best Seller'
        : product.isNewArrival
          ? 'New In'
          : product.pricePaise <= 9900
            ? '₹99 Pick'
            : '';
  const badgeHtml = outOfStock
    ? `<span class="absolute left-2.5 top-2.5 z-10 rounded-[2px] bg-[#111110] px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.12em] text-white">Sold Out</span>`
    : badgeLabel
      ? `<span class="absolute left-2.5 top-2.5 z-10 rounded-[2px] bg-white/92 px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.12em] text-[#111110] backdrop-blur-[2px]">${esc(badgeLabel)}</span>`
      : '';

  const starsHtml =
    Number(product.reviewCount) > 0 && Number(product.rating) > 0
      ? `<div class="flex items-center gap-0.5 text-[#111110]">${Array.from({ length: 5 })
          .map(
            (_, i) =>
              `<svg class="h-3 w-3 ${i < Math.round(Number(product.rating)) ? 'fill-[#111110]' : 'fill-[#dad5cc]'}" viewBox="0 0 20 20" aria-hidden="true"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/></svg>`
          )
          .join('')}</div>`
      : '';

  return `
<div class="product-card group relative flex flex-col" data-product-card>
  <div class="relative aspect-[4/5] overflow-hidden rounded-[2px] bg-[#f5f2ed]">
    <a href="/products/${esc(product.slug)}" class="block h-full w-full" aria-label="${esc(product.name)}">
      ${badgeHtml}
      <img src="${esc(primary)}" srcset="${esc(optimizedImage(rawPrimary, 240))} 240w, ${esc(optimizedImage(rawPrimary, 360))} 360w, ${esc(optimizedImage(rawPrimary, 540))} 540w" sizes="(max-width: 640px) 46vw, (max-width: 1024px) 30vw, 300px" alt="${esc(product.images?.[0]?.alt || product.name)}" width="400" height="500" loading="lazy" decoding="async" class="product-card-image absolute inset-0 h-full w-full object-cover transition-opacity duration-500 group-hover:opacity-0" />
      <img src="${esc(secondary)}" srcset="${esc(optimizedImage(rawSecondary, 240))} 240w, ${esc(optimizedImage(rawSecondary, 360))} 360w, ${esc(optimizedImage(rawSecondary, 540))} 540w" sizes="(max-width: 640px) 46vw, (max-width: 1024px) 30vw, 300px" alt="${esc(product.images?.[1]?.alt || product.name)}" width="400" height="500" loading="lazy" decoding="async" class="product-card-image absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
    </a>
    <button
      type="button"
      data-wishlist-id="${esc(product.id)}"
      data-wishlist-name="${esc(product.name)}"
      data-wishlist-slug="${esc(product.slug)}"
      data-wishlist-price="${esc(product.pricePaise)}"
      data-wishlist-image="${esc(primary)}"
      class="card-wishlist-btn absolute bottom-2 right-2 z-10 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-[#111110]/10 bg-white/92 text-[#111110] transition-colors duration-200 hover:border-[#4a090c] hover:bg-white hover:text-[#4a090c] active:scale-95"
      title="Save to wishlist"
      aria-label="Save ${esc(product.name)} to wishlist"
      aria-pressed="false"
    >
      <svg class="h-[16px] w-[16px] stroke-[1.4]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
        <path stroke-linecap="round" stroke-linejoin="round" d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z" />
      </svg>
    </button>
  </div>

  <div class="flex flex-1 flex-col gap-1 pt-3">
    ${starsHtml}
    <h3 class="line-clamp-2 min-h-[2.6em] text-[13.5px] font-medium leading-snug text-[#111110]">
      <a href="/products/${esc(product.slug)}" class="hover:underline hover:underline-offset-4">${esc(product.name)}</a>
    </h3>
    <p class="truncate text-[11.5px] leading-snug text-[#6b6760]">${esc(mat.label)}</p>
    <div class="mt-0.5 flex items-baseline gap-2">
      <span class="tabular-price text-[14px] font-semibold text-[#111110]">${formatPrice(product.pricePaise)}</span>
      ${compare > product.pricePaise ? `<span class="tabular-price text-[12px] text-[#8a857e] line-through">${formatPrice(compare)}</span>` : ''}
    </div>
    <div class="mt-0.5 flex items-center justify-between gap-2">
      <div class="flex items-center gap-1.5" aria-hidden="true">
        <span class="flex h-[16px] w-[16px] items-center justify-center rounded-full border border-[#111110]/35 p-[2px]">
          <span class="h-full w-full rounded-full" style="background:${mat.swatch}"></span>
        </span>
      </div>
      <button
        type="button"
        data-quick-view-slug="${esc(product.slug)}"
        data-quick-view-id="${esc(product.id)}"
        aria-label="Quick view ${esc(product.name)}"
        class="quick-view-btn min-h-[44px] cursor-pointer px-2 -mr-2 text-[11px] font-medium uppercase tracking-[0.1em] text-[#474440] underline underline-offset-4 transition-colors hover:text-[#111110]"
      >
        Quick view
      </button>
    </div>
    ${
      outOfStock
        ? `<button type="button" disabled aria-label="${esc(product.name)} is out of stock" class="mt-1 flex min-h-[44px] w-full cursor-not-allowed items-center justify-center rounded-[2px] border border-[#e2ddd6] bg-[#f5f2ed] px-3 text-[11px] font-medium uppercase tracking-[0.13em] text-[#6b6760]">Out of Stock</button>`
        : `<button
      type="button"
      data-product-id="${esc(product.id)}"
      data-product-name="${esc(product.name)}"
      data-product-slug="${esc(product.slug)}"
      data-product-price="${esc(product.pricePaise)}"
      data-product-image="${esc(primary)}"
      class="card-add-bag-btn mt-1 flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-[2px] border border-[#111110]/25 bg-white px-3 text-[11px] font-medium uppercase tracking-[0.13em] text-[#111110] transition-colors duration-200 hover:border-[#111110] hover:bg-[#111110] hover:text-white active:scale-[0.985]"
    >
      + Add to Bag
    </button>`
    }
  </div>
</div>`;
}

const SAVED_CLASSES = ['text-[#4a090c]', 'bg-[#faf7f4]', 'border-[#4a090c]'];

function setCardWishlistVisual(wishlistBtn: HTMLElement, isSaved: boolean): void {
  const name = wishlistBtn.dataset.wishlistName || 'piece';
  for (const cls of SAVED_CLASSES) {
    wishlistBtn.classList.toggle(cls, isSaved);
  }
  wishlistBtn.setAttribute('aria-pressed', String(isSaved));
  wishlistBtn.setAttribute('aria-label', isSaved ? `Remove ${name} from wishlist` : `Save ${name} to wishlist`);
  wishlistBtn.setAttribute('title', isSaved ? 'Remove from wishlist' : 'Save to wishlist');
  const svg = wishlistBtn.querySelector('svg');
  if (svg) {
    svg.setAttribute('fill', isSaved ? 'currentColor' : 'none');
    svg.classList.toggle('fill-current', isSaved);
  }
}

let wishlistSyncListenerAttached = false;

export function bindProductCards(root: ParentNode = document): void {
  if (!wishlistSyncListenerAttached && typeof window !== 'undefined') {
    wishlistSyncListenerAttached = true;
    window.addEventListener('satvastones:wishlist_updated', () => {
      document.querySelectorAll<HTMLElement>('.card-wishlist-btn').forEach((btn) => {
        const id = btn.dataset.wishlistId || '';
        if (id) setCardWishlistVisual(btn, isInWishlist(id));
      });
    });
  }

  root.querySelectorAll<HTMLElement>('.product-card[data-product-card]').forEach((card) => {
    if (card.dataset.bound === 'true') return;
    card.dataset.bound = 'true';

    const wishlistBtn = card.querySelector<HTMLElement>('.card-wishlist-btn');
    const addBtn = card.querySelector<HTMLElement>('.quick-add-btn');
    const cardAddBtn = card.querySelector<HTMLElement>('.card-add-bag-btn, .custom-add-to-bag');

    if (wishlistBtn) {
      const id = wishlistBtn.dataset.wishlistId || '';
      if (id) {
        setCardWishlistVisual(wishlistBtn, isInWishlist(id));
      }

      wishlistBtn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const isSaved = toggleWishlist({
          id: wishlistBtn.dataset.wishlistId || '',
          name: wishlistBtn.dataset.wishlistName || '',
          slug: wishlistBtn.dataset.wishlistSlug || '',
          sku: '',
          category: '',
          headline: '',
          description: '',
          material: '',
          finish: '',
          careInstructions: [],
          warranty: '',
          pricePaise: parseInt(wishlistBtn.dataset.wishlistPrice || '0', 10),
          rating: 5,
          reviewCount: 0,
          images: [{ url: wishlistBtn.dataset.wishlistImage || '', alt: wishlistBtn.dataset.wishlistName || '' }],
          inStock: true
        });
        setCardWishlistVisual(wishlistBtn, isSaved);
      });
    }

    if (addBtn) {
      addBtn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        addToCart({
          productId: addBtn.dataset.productId || '',
          name: addBtn.dataset.productName || '',
          slug: addBtn.dataset.productSlug || '',
          pricePaise: parseInt(addBtn.dataset.productPrice || '0', 10),
          image: addBtn.dataset.productImage || '',
          quantity: 1
        });
        addBtn.classList.add('bg-[#121212]', 'text-white');
        setTimeout(() => {
          addBtn.classList.remove('bg-[#121212]', 'text-white');
        }, 900);
      });
    }

    if (cardAddBtn) {
      cardAddBtn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        addToCart({
          productId: cardAddBtn.dataset.productId || cardAddBtn.dataset.addToBag || '',
          name: cardAddBtn.dataset.productName || cardAddBtn.dataset.name || '',
          slug: cardAddBtn.dataset.productSlug || cardAddBtn.dataset.slug || '',
          pricePaise: parseInt(cardAddBtn.dataset.productPrice || cardAddBtn.dataset.price || '0', 10),
          image: cardAddBtn.dataset.productImage || cardAddBtn.dataset.image || '',
          quantity: 1
        });
        const prev = cardAddBtn.textContent;
        cardAddBtn.textContent = 'Added';
        setTimeout(() => {
          cardAddBtn.textContent = prev || '+ Add to Bag';
        }, 900);
      });
    }
  });
}

type GridFilter = 'all' | 'bestsellers' | 'new' | string;

function filterProducts(products: Product[], filter: GridFilter): Product[] {
  if (filter === 'all') return products;
  if (filter === 'bestsellers') {
    const best = products.filter((p) => p.isBestseller);
    const rest = products.filter((p) => !p.isBestseller);
    return [...best, ...rest];
  }
  if (filter === 'new') {
    const fresh = products.filter((p) => p.isNewArrival);
    return fresh.length ? fresh : products;
  }
  return products.filter((p) => p.category === filter);
}
/**
 * Replaces every `[data-catalog-grid]` with the live catalogue.
 * Attributes: data-catalog-grid="all|bestsellers|new|<category>", data-catalog-limit="8"
 */
export async function hydrateCatalogGrids(): Promise<void> {
  const grids = Array.from(document.querySelectorAll<HTMLElement>('[data-catalog-grid]'));
  if (!grids.length) return;

  let products: Product[] = [];
  try {
    products = await ensureCatalog();
  } catch {
    return;
  }
  if (!products.length) {
    grids.forEach((grid) => {
      if (grid.dataset.catalogKeepFallback === 'true') return;
      grid.innerHTML =
        '<p class="col-span-full py-10 text-center text-[10px] uppercase tracking-[0.2em] text-[#8b837a]">The atelier catalogue is being restocked. Please check back shortly.</p>';
    });
    return;
  }

  grids.forEach((grid) => {
    const filter = (grid.dataset.catalogGrid || 'all') as GridFilter;
    const limit = Number(grid.dataset.catalogLimit) || 0;
    const exclude = new Set(
      (grid.dataset.catalogExclude || '')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean)
    );
    let filtered = filterProducts(products, filter).filter(
      (product) => !exclude.has(product.id) && !exclude.has(product.slug)
    );
    // A PDP category grid should never look thinner than the static fallback.
    if (filtered.length < 2 && exclude.size) {
      filtered = products.filter((product) => !exclude.has(product.id) && !exclude.has(product.slug));
    }
    const list = limit ? filtered.slice(0, limit) : filtered;
    if (!list.length) {
      grid.innerHTML =
        '<p class="col-span-full py-10 text-center text-[10px] uppercase tracking-[0.2em] text-[#8b837a]">No pieces in this edit yet.</p>';
      return;
    }
    grid.innerHTML = list
      .map(
        (product, index) =>
          `<div data-catalog-item style="--reveal-delay:${(index % 4) * 70}ms">${renderProductCard(product)}</div>`
      )
      .join('');
    bindProductCards(grid);
  });

  window.dispatchEvent(new CustomEvent('satvastones:catalog_hydrated'));
}

if (typeof window !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => void hydrateCatalogGrids(), { once: true });
  } else {
    void hydrateCatalogGrids();
  }
  window.addEventListener('satvastones:products_updated', () => void hydrateCatalogGrids());
}
