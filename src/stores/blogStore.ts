import { getAdminToken } from './adminStore';
import { STATIC_JOURNAL_GUIDES } from '../data/journalGuides';

export interface BlogPost {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  coverImage: string;
  category: string;
  tags: string[];
  author: string;
  status: 'published' | 'draft';
  isFeatured: boolean;
  seoTitle?: string;
  seoDescription?: string;
  readTimeMinutes: number;
  publishedAt: string;
  createdAt?: string;
  updatedAt?: string;
  isBuiltIn?: boolean;
}

export const BLOG_CATEGORIES = [
  'Styling Guide',
  'Jewellery Care',
  'Materials & Craft',
  'Gifting',
  'Trends & Stories',
  'Behind the Atelier'
] as const;

function adminHeaders(): Record<string, string> {
  const token = getAdminToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
}

function mergeWithStaticGuides(liveBlogs: BlogPost[]): BlogPost[] {
  const seen = new Set(liveBlogs.map((b) => b.slug));
  const extra = STATIC_JOURNAL_GUIDES.filter((g) => !seen.has(g.slug));
  return [...liveBlogs, ...extra];
}

export async function fetchPublishedBlogs(): Promise<BlogPost[]> {
  try {
    const res = await fetch('/api/blogs', { headers: { Accept: 'application/json' } });
    if (!res.ok) return [...STATIC_JOURNAL_GUIDES];
    const data = await res.json();
    const live: BlogPost[] = Array.isArray(data?.blogs) ? data.blogs : [];
    return mergeWithStaticGuides(live);
  } catch {
    return [...STATIC_JOURNAL_GUIDES];
  }
}

export async function fetchBlogBySlug(slug: string): Promise<BlogPost | null> {
  try {
    const res = await fetch(`/api/blogs?slug=${encodeURIComponent(slug)}`, {
      headers: { Accept: 'application/json' }
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.blog) return data.blog;
    }
  } catch {
    /* fall back to static guides */
  }
  return STATIC_JOURNAL_GUIDES.find((g) => g.slug === slug) || null;
}

export async function fetchAllAdminBlogs(): Promise<BlogPost[]> {
  try {
    const res = await fetch('/api/blogs?all=1', {
      credentials: 'include',
      headers: adminHeaders()
    });
    if (!res.ok) {
      return STATIC_JOURNAL_GUIDES.map((g) => ({ ...g, isBuiltIn: true }));
    }
    const data = await res.json();
    const live: BlogPost[] = Array.isArray(data?.blogs) ? data.blogs : [];
    const seen = new Set(live.map((b) => b.slug));
    const builtInFallbacks: BlogPost[] = STATIC_JOURNAL_GUIDES.filter((g) => !seen.has(g.slug)).map((g) => ({
      ...g,
      isBuiltIn: true
    }));
    return [...live, ...builtInFallbacks];
  } catch {
    return STATIC_JOURNAL_GUIDES.map((g) => ({ ...g, isBuiltIn: true }));
  }
}

export async function saveAdminBlog(
  blog: Partial<BlogPost> & { title: string; content: string }
): Promise<{ ok: boolean; blog?: BlogPost; error?: string }> {
  try {
    const res = await fetch('/api/blogs', {
      method: 'POST',
      credentials: 'include',
      headers: adminHeaders(),
      body: JSON.stringify({ blog })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return { ok: true, blog: data.blog };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error while saving article.' };
  }
}

export async function deleteAdminBlog(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/blogs?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: adminHeaders()
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error while deleting article.' };
  }
}
