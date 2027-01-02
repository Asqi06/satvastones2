import type { Product } from '../types/ecommerce';
import { getAdminProducts, syncProductsFromCloudflare, type AdminProduct } from './adminStore';

/**
 * The edge API (`/api/products`, backed by Cloudflare D1 in production) is the
 * single source of truth for the storefront catalogue. Static seed products are
 * never returned as fallbacks so shoppers can never add or pay for missing items.
 */

function adminProductToProduct(ap: AdminProduct): Product {
  const gallery = [ap.image, ...(ap.gallery || [])].filter(
    (url, index, all) => Boolean(url) && all.indexOf(url) === index
  );
  const images = gallery.map((url, index) => ({
    url,
    alt: `${ap.name}${index === 0 ? '' : ` detail ${index}`}`,
    isPrimary: index === 0
  }));
  return {
    id: ap.id,
    name: ap.name,
    slug: ap.slug,
    sku: ap.sku,
    category: ap.category as any,
    collection: ap.collection || 'atelier-curations',
    headline: ap.headline || ap.name,
    description: ap.description || ap.headline || ap.name,
    material: ap.material || 'Stainless Steel',
    finish: ap.finish || 'Gold-Tone',
    dimensions: ap.dimensions || '',
    weightGrams: ap.weightGrams,
    careInstructions:
      ap.careInstructions && ap.careInstructions.length
        ? ap.careInstructions
        : [
            'Apply perfume, deodorant, hairspray, and sanitizer before wearing',
            'Wipe dry with a soft cloth and store separately in the provided pouch'
          ],
    warranty: ap.warranty || 'Free Transit Replacement & 7-Day Size Exchange',
    pricePaise: ap.pricePaise,
    compareAtPricePaise: ap.compareAtPricePaise,
    lowestPrice30dPaise: ap.lowestPrice30dPaise,
    countryOfOrigin: ap.countryOfOrigin || 'India',
    importerDetails: ap.importerDetails,
    rating: ap.rating ?? 0,
    reviewCount: ap.reviewCount ?? 0,
    isBestseller: Boolean(ap.isBestseller),
    isNewArrival: Boolean(ap.isNewArrival),
    inStock: ap.inStock,
    images: images.length ? images : [{ url: '', alt: ap.name, isPrimary: true }]
  };
}

export function getAllCatalogProducts(): Product[] {
  if (typeof window === 'undefined') return [];

  try {
    const adminProducts = getAdminProducts();
    if (!adminProducts.length) return [];

    return adminProducts
      .filter((ap) => ap.isPublished !== false)
      .map((ap) => adminProductToProduct(ap));
  } catch {
    return [];
  }
}

let inflight: Promise<Product[]> | null = null;

/**
 * Fetch the authoritative catalogue once, cache it, and return the storefront shape.
 * Safe to call from every island; concurrent callers share a single request.
 */
export function ensureCatalog(force = false): Promise<Product[]> {
  if (typeof window === 'undefined') return Promise.resolve([]);
  if (!force && inflight) return inflight;

  inflight = syncProductsFromCloudflare()
    .then(() => getAllCatalogProducts())
    .catch(() => getAllCatalogProducts())
    .finally(() => {
      setTimeout(() => {
        inflight = null;
      }, 30_000);
    });

  return inflight;
}

/** Backwards-compatible alias used by existing pages. */
export async function syncCatalogFromCloudflare(): Promise<Product[]> {
  return ensureCatalog(true);
}

export function getProductBySlug(slug: string): Product | null {
  const all = getAllCatalogProducts();
  return all.find((p) => p.slug === slug) || null;
}

export function getProductById(id: string): Product | null {
  const all = getAllCatalogProducts();
  return all.find((p) => p.id === id) || null;
}
