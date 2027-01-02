import type { Product } from '../types/ecommerce';
import { formatPrice } from '../data/products';
import { addToCart } from '../stores/cartStore';
import { toggleWishlist, isInWishlist } from '../stores/wishlistStore';
import { ensureCatalog } from '../stores/catalogStore';
import { resolveCompliantPricing } from '../lib/price-history';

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
  if (isOxidized && !haystack.includes('gold')) {
    return { label: 'Oxidized tone', swatch: '#b8bec6' };
  }
  if (haystack.includes('silver') && !haystack.includes('gold')) {
    return { label: 'Silver tone', swatch: '#cfd3d8' };
  }
  return { label: isRoseGold ? 'Rose-gold tone' : 'Gold tone', swatch: isRoseGold ? '#d9a594' : '#c59b38' };
}

export function renderProductCard(product: Product): string {
  const rawPrimary = product.images?.[0]?.url || '';
  const rawSecondary = product.images?.[1]?.url || rawPrimary;
  const primary = optimizedImage(rawPrimary, 360);
  const secondary = optimizedImage(rawSecondary, 360);
  const mat = formatCardMaterial(product);

  const outOfStock = product.inStock === false;
  const microTag = product.isBestseller ? 'Bestseller' : product.isNewArrival ? 'New In' : mat.label;
  const pricing = resolveCompliantPricing({
    pricePaise: product.pricePaise,
    compareAtPricePaise: product.compareAtPricePaise,
    lowestPrice30dPaise: product.lowestPrice30dPaise
  });
  const savePct = pricing.hasReal30dDiscount ? pricing.realSavePercent : 0;
  const badgeHtml = outOfStock
    ? `<span class="absolute left-2.5 top-2.5 z-10 bg-[#1B1C1B] px-2 py-0.5 font-mono text-[10.5px] uppercase text-white">Sold Out</span>`
    : savePct >= 10
      ? `<span class="absolute left-2.5 top-2.5 z-10 border border-[#310924] bg-white px-2 py-0.5 font-mono text-[10.5px] uppercase text-[#310924]">Save ${savePct}%</span>`
      : '';

  return `
<article class="product-card group relative flex flex-col justify-between border border-[#D3C2C9] bg-white" data-product-card>
  <div>
    <div class="relative aspect-square overflow-hidden border-b border-[#D3C2C9] bg-[#F6F3F1]">
      <a href="/products/${esc(product.slug)}" class="block h-full w-full" aria-label="${esc(product.name)}">
        ${badgeHtml}
        <img src="${esc(primary)}" srcset="${esc(optimizedImage(rawPrimary, 240))} 240w, ${esc(optimizedImage(rawPrimary, 360))} 360w, ${esc(optimizedImage(rawPrimary, 540))} 540w" sizes="(max-width: 640px) 46vw, (max-width: 1024px) 32vw, 300px" alt="${esc(product.images?.[0]?.alt || product.name)}" width="400" height="400" loading="lazy" decoding="async" class="product-card-image absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ease-out group-hover:opacity-0" />
        <img src="${esc(secondary)}" srcset="${esc(optimizedImage(rawSecondary, 240))} 240w, ${esc(optimizedImage(rawSecondary, 360))} 360w, ${esc(optimizedImage(rawSecondary, 540))} 540w" sizes="(max-width: 640px) 46vw, (max-width: 1024px) 32vw, 300px" alt="${esc(product.images?.[1]?.alt || product.name)}" width="400" height="400" loading="lazy" decoding="async" class="product-card-image absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-500 ease-out group-hover:opacity-100" />
      </a>
      <button
        type="button"
        data-wishlist-id="${esc(product.id)}"
        data-wishlist-name="${esc(product.name)}"
        data-wishlist-slug="${esc(product.slug)}"
        data-wishlist-price="${esc(product.pricePaise)}"
        data-wishlist-image="${esc(primary)}"
        class="card-wishlist-btn absolute right-2 top-2 z-10 flex h-10 w-10 cursor-pointer items-center justify-center rounded-[2px] border border-[#D3C2C9] bg-white/95 text-[#1B1C1B] transition-colors hover:border-[#310924] hover:text-[#310924]"
        title="Save to wishlist"
        aria-label="Save ${esc(product.name)} to wishlist"
        aria-pressed="false"
      >
        <svg class="h-4 w-4 stroke-[1.6]" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path stroke-linecap="round" stroke-linejoin="round" d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z" />
        </svg>
      </button>
    </div>

    <div class="p-3 sm:p-4">
      <div class="mb-1 flex items-center justify-between gap-2">
        <span class="font-mono text-[10.5px] uppercase tracking-[0.06em] text-[#855233]">${esc(microTag)}</span>
        <span class="flex h-3 w-3 shrink-0 items-center justify-center rounded-full border border-[#817379] p-[1.5px]" title="${esc(mat.label)}" aria-hidden="true">
          <span class="h-full w-full rounded-full" style="background:${mat.swatch}"></span>
        </span>
      </div>
      <h3 class="line-clamp-2 text-[13.5px] font-semibold leading-snug text-[#1B1C1B] sm:text-[15px]">
        <a href="/products/${esc(product.slug)}" class="hover:text-[#310924] hover:underline">${esc(product.name)}</a>
      </h3>
      <p class="mt-1 line-clamp-1 text-[11.5px] text-[#4F4349]">${esc(mat.label)} · Sheer pouch included</p>
    </div>
  </div>

  <footer class="flex flex-wrap items-center justify-between gap-2 border-t border-[#D3C2C9] p-3 pt-2.5 sm:p-4 sm:pt-3">
    <div class="min-w-0">
      <div class="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
        <span class="font-mono text-[14px] font-semibold text-[#1B1C1B] tabular-nums sm:text-[15px]">${formatPrice(product.pricePaise)}</span>
        ${
          pricing.hasMrp && pricing.compareAtPricePaise
            ? `<span class="font-mono text-[11px] text-[#6E6067] tabular-nums">MRP <span class="line-through">${formatPrice(pricing.compareAtPricePaise)}</span></span>`
            : ''
        }
      </div>
      ${
        pricing.hasMrp || pricing.hasReal30dDiscount
          ? `<p class="mt-0.5 text-[10.5px] text-[#6E6067] tabular-nums">30-day lowest: ${formatPrice(pricing.lowestPrice30dPaise)}</p>`
          : ''
      }
    </div>
    ${
      outOfStock
        ? `<span class="font-mono text-[11px] uppercase text-[#817379]">Sold Out</span>`
        : `<button
      type="button"
      data-product-id="${esc(product.id)}"
      data-product-name="${esc(product.name)}"
      data-product-slug="${esc(product.slug)}"
      data-product-price="${esc(product.pricePaise)}"
      data-product-image="${esc(primary)}"
      class="card-add-bag-btn min-h-[40px] cursor-pointer rounded-[2px] bg-[#310924] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-white transition-colors hover:bg-[#4A1E3A] sm:px-3.5"
    >
      Add to Bag
    </button>`
    }
  </footer>
</article>`;
}

const SAVED_CLASSES = ['bg-[#310924]', 'text-white', 'border-[#310924]'];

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
    const cardAddBtns = card.querySelectorAll<HTMLElement>('.card-add-bag-btn, .custom-add-to-bag');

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

    cardAddBtns.forEach((cardAddBtn) => {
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
    });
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
