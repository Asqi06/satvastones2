export interface RecentlyViewedItem {
  id: string;
  name: string;
  slug: string;
  pricePaise: number;
  compareAtPricePaise?: number;
  image: string;
  finish?: string;
  category?: string;
  viewedAt: number;
}

const STORAGE_KEY = 'satvastones_recently_viewed_v1';
const MAX_ITEMS = 8;

export function getRecentlyViewed(excludeProductId?: string): RecentlyViewedItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RecentlyViewedItem => Boolean(item && item.id && item.slug && item.name))
      .filter((item) => !excludeProductId || item.id !== excludeProductId);
  } catch {
    return [];
  }
}

export function recordRecentlyViewed(item: Omit<RecentlyViewedItem, 'viewedAt'>): void {
  if (typeof window === 'undefined' || !item?.id || !item?.slug) return;
  try {
    const current = getRecentlyViewed();
    const deduped = current.filter((entry) => entry.id !== item.id);
    const next: RecentlyViewedItem[] = [{ ...item, viewedAt: Date.now() }, ...deduped].slice(0, MAX_ITEMS);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('satvastones:recently_viewed_updated', { detail: next }));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}
