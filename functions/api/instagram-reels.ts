// Cloudflare Worker / Pages Function: /api/instagram-reels
// Fetches live playable Instagram Reels from the Official Instagram Graph API
// (with D1 caching so media_url tokens stay fresh) AND supports owner-uploaded
// R2/Cloudinary MP4 Reels managed from /admin.
import { verifyAdminAuth } from '../../src/lib/server-auth';
import { readJsonBody, safeHttpUrl } from '../../src/lib/http';

interface Env {
  DB: any;
  INSTAGRAM_ACCESS_TOKEN?: string;
  INSTAGRAM_USER_ID?: string;
  [key: string]: any;
}

export interface InstagramReelItem {
  id: string;
  videoUrl: string;
  posterUrl?: string;
  permalink: string;
  caption: string;
  timestamp?: string;
  productSlug?: string;
  productName?: string;
  pricePaise?: number;
  source: 'instagram_api' | 'manual';
}

interface StoredReelsConfig {
  handle: string;
  accessToken: string;
  igUserId: string;
  manualReels: InstagramReelItem[];
  updatedAt?: string;
}

interface StoredReelsCache {
  reels: InstagramReelItem[];
  syncedAt: number;
  error?: string;
}

const CONFIG_KEY = 'instagram_reels_config';
const CACHE_KEY = 'instagram_reels_cache';
const CACHE_TTL_MS = 45 * 60 * 1000; // 45 min so Instagram CDN media_url tokens stay fresh

const DEFAULT_CONFIG: StoredReelsConfig = {
  handle: 'satvastonesjewellery',
  accessToken: '',
  igUserId: '',
  manualReels: []
};

const jsonHeaders = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization'
};

async function readSetting<T>(db: any, key: string): Promise<T | null> {
  if (!db) return null;
  try {
    const row: any = await db
      .prepare('SELECT value_json FROM site_settings WHERE key = ? LIMIT 1')
      .bind(key)
      .first();
    if (row?.value_json) return JSON.parse(row.value_json) as T;
  } catch {
    /* site_settings key may not exist yet */
  }
  return null;
}

async function writeSetting(db: any, key: string, value: unknown): Promise<void> {
  if (!db) return;
  await db
    .prepare(
      `INSERT INTO site_settings (key, value_json, updated_at)
       VALUES (?, ?, datetime('now', 'utc'))
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_at = datetime('now', 'utc')`
    )
    .bind(key, JSON.stringify(value))
    .run();
}

function sanitizeManualReels(raw: unknown, handle: string): InstagramReelItem[] {
  if (!Array.isArray(raw)) return [];
  const defaultProfile = `https://www.instagram.com/${encodeURIComponent(handle)}/reels/`;
  const out: InstagramReelItem[] = [];
  for (let i = 0; i < Math.min(raw.length, 24); i++) {
    const item = raw[i] as Record<string, unknown>;
    if (!item || typeof item !== 'object') continue;
    const rawVideo = String(item.videoUrl || '').trim();
    const validVideo =
      rawVideo.startsWith('/api/upload?') || rawVideo.startsWith('/videos/')
        ? rawVideo
        : safeHttpUrl(rawVideo, '');
    if (!validVideo) continue;

    const rawPoster = String(item.posterUrl || '').trim();
    const validPoster =
      rawPoster.startsWith('/api/upload?') || rawPoster.startsWith('/images/')
        ? rawPoster
        : safeHttpUrl(rawPoster, '');

    const permalink = safeHttpUrl(String(item.permalink || '').trim(), defaultProfile);
    const caption = String(item.caption || '').trim().slice(0, 180);
    const productSlug = String(item.productSlug || '').trim().replace(/^\/products\//, '').replace(/[^a-z0-9-]/gi, '');
    const productName = String(item.productName || '').trim().slice(0, 80);
    const pricePaise = Number(item.pricePaise) > 0 ? Math.round(Number(item.pricePaise)) : undefined;

    out.push({
      id: String(item.id || `manual-${i + 1}-${Date.now().toString(36)}`).slice(0, 64),
      videoUrl: validVideo,
      posterUrl: validPoster || undefined,
      permalink,
      caption,
      productSlug: productSlug || undefined,
      productName: productName || undefined,
      pricePaise,
      source: 'manual'
    });
  }
  return out;
}

async function fetchLiveInstagramReels(
  accessToken: string,
  igUserId: string,
  handle: string
): Promise<{ reels: InstagramReelItem[]; error?: string }> {
  const fields = 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp';
  const cleanUserId = igUserId.replace(/[^0-9]/g, '').trim();
  const endpoint = cleanUserId
    ? `https://graph.facebook.com/v22.0/${cleanUserId}/media?fields=${fields}&limit=18&access_token=${encodeURIComponent(accessToken)}`
    : `https://graph.instagram.com/v22.0/me/media?fields=${fields}&limit=18&access_token=${encodeURIComponent(accessToken)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const res = await fetch(endpoint, { signal: controller.signal });
    const data: any = await res.json().catch(() => null);
    if (!res.ok || !data || data.error) {
      const msg = data?.error?.message || `Instagram Graph API HTTP ${res.status}`;
      return { reels: [], error: msg };
    }

    const items = Array.isArray(data.data) ? data.data : [];
    const defaultProfile = `https://www.instagram.com/${encodeURIComponent(handle)}/reels/`;
    const reels: InstagramReelItem[] = [];

    for (const m of items) {
      if (!m || typeof m !== 'object') continue;
      const mediaType = String(m.media_type || '').toUpperCase();
      if (mediaType !== 'VIDEO') continue;
      const videoUrl = safeHttpUrl(String(m.media_url || ''), '');
      if (!videoUrl) continue;
      const posterUrl = safeHttpUrl(String(m.thumbnail_url || ''), '');
      const permalink = safeHttpUrl(String(m.permalink || ''), defaultProfile);
      const rawCaption = String(m.caption || '').replace(/\s+/g, ' ').trim();
      const caption = rawCaption.length > 140 ? `${rawCaption.slice(0, 137).trim()}...` : rawCaption;

      reels.push({
        id: String(m.id || `ig-${reels.length + 1}`),
        videoUrl,
        posterUrl: posterUrl || undefined,
        permalink,
        caption,
        timestamp: typeof m.timestamp === 'string' ? m.timestamp : undefined,
        source: 'instagram_api'
      });
    }

    return { reels };
  } catch (err: any) {
    return { reels: [], error: String(err?.message || 'Instagram API request failed') };
  } finally {
    clearTimeout(timer);
  }
}

function mergeReels(apiReels: InstagramReelItem[], manualReels: InstagramReelItem[]): InstagramReelItem[] {
  const seenVideos = new Set<string>();
  const seenPermalinks = new Set<string>();
  const merged: InstagramReelItem[] = [];
  for (const r of [...manualReels, ...apiReels]) {
    const videoKey = r.videoUrl.toLowerCase();
    const isSpecificPost = /\/(?:reel|p|tv)\/[^/?#]+/i.test(r.permalink || '');
    const permalinkKey = isSpecificPost ? r.permalink.toLowerCase() : '';
    if (seenVideos.has(videoKey) || (permalinkKey && seenPermalinks.has(permalinkKey))) continue;
    seenVideos.add(videoKey);
    if (permalinkKey) seenPermalinks.add(permalinkKey);
    merged.push(r);
  }
  return merged.slice(0, 18);
}

function maskToken(token: string): string {
  if (!token) return '';
  if (token.length <= 12) return '••••••••';
  return `${token.slice(0, 6)}••••••${token.slice(-4)}`;
}

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, { status: 204, headers: jsonHeaders });
}

export async function onRequestGet(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;
  const db = env?.DB;
  const url = new URL(request.url);
  const wantAdmin = url.searchParams.get('admin') === '1';

  const stored = (await readSetting<Partial<StoredReelsConfig>>(db, CONFIG_KEY)) || {};
  const handle = String(stored.handle || DEFAULT_CONFIG.handle).replace(/^@/, '').trim() || 'satvastonesjewellery';
  const accessToken = String(stored.accessToken || env?.INSTAGRAM_ACCESS_TOKEN || '').trim();
  const igUserId = String(stored.igUserId || env?.INSTAGRAM_USER_ID || '').trim();
  const manualReels = sanitizeManualReels(stored.manualReels, handle);
  const cache = (await readSetting<StoredReelsCache>(db, CACHE_KEY)) || null;

  if (wantAdmin) {
    const isAuth = await verifyAdminAuth(request, env);
    if (!isAuth) {
      return new Response(JSON.stringify({ success: false, error: 'Unauthorized' }), {
        status: 401,
        headers: { ...jsonHeaders, 'Cache-Control': 'no-store' }
      });
    }
    return new Response(
      JSON.stringify({
        success: true,
        handle,
        igUserId,
        hasToken: Boolean(accessToken),
        tokenPreview: maskToken(accessToken),
        tokenFromEnv: Boolean(!stored.accessToken && env?.INSTAGRAM_ACCESS_TOKEN),
        manualReels,
        cachedApiCount: Array.isArray(cache?.reels) ? cache.reels.length : 0,
        lastSyncedAt: cache?.syncedAt ? new Date(cache.syncedAt).toISOString() : null,
        lastSyncError: cache?.error || null,
        reels: mergeReels(Array.isArray(cache?.reels) ? cache.reels : [], manualReels)
      }),
      { status: 200, headers: { ...jsonHeaders, 'Cache-Control': 'no-store' } }
    );
  }

  let apiReels: InstagramReelItem[] = Array.isArray(cache?.reels) ? cache.reels : [];
  let source: 'instagram_api' | 'manual' | 'unconfigured' = 'unconfigured';

  if (accessToken) {
    const isFresh = Boolean(cache?.syncedAt && Date.now() - cache.syncedAt < CACHE_TTL_MS && apiReels.length > 0);
    if (!isFresh) {
      const synced = await fetchLiveInstagramReels(accessToken, igUserId, handle);
      if (synced.reels.length > 0) {
        apiReels = synced.reels;
        await writeSetting(db, CACHE_KEY, { reels: apiReels, syncedAt: Date.now() });
      } else if (synced.error) {
        await writeSetting(db, CACHE_KEY, {
          reels: apiReels,
          syncedAt: cache?.syncedAt || Date.now(),
          error: synced.error
        });
      }
    }
  }

  const reels = mergeReels(apiReels, manualReels);
  if (apiReels.length > 0) source = 'instagram_api';
  else if (manualReels.length > 0) source = 'manual';

  return new Response(
    JSON.stringify({
      success: true,
      handle,
      profileUrl: `https://www.instagram.com/${encodeURIComponent(handle)}/reels/`,
      source,
      reels
    }),
    {
      status: 200,
      headers: {
        ...jsonHeaders,
        'Cache-Control': 'no-cache, must-revalidate',
        'CDN-Cache-Control': 'no-store',
        'Cloudflare-CDN-Cache-Control': 'no-store'
      }
    }
  );
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;
  const db = env?.DB;

  const isAuth = await verifyAdminAuth(request, env);
  if (!isAuth) {
    return new Response(JSON.stringify({ success: false, error: 'Unauthorized: Admin authentication required.' }), {
      status: 401,
      headers: { ...jsonHeaders, 'Cache-Control': 'no-store' }
    });
  }
  if (!db) {
    return new Response(JSON.stringify({ success: false, error: 'D1 Database unavailable.' }), {
      status: 503,
      headers: { ...jsonHeaders, 'Cache-Control': 'no-store' }
    });
  }

  const body = await readJsonBody<Record<string, unknown>>(request, 65_536);
  if (!body) {
    return new Response(JSON.stringify({ success: false, error: 'Invalid JSON body.' }), {
      status: 400,
      headers: { ...jsonHeaders, 'Cache-Control': 'no-store' }
    });
  }

  const existing = (await readSetting<Partial<StoredReelsConfig>>(db, CONFIG_KEY)) || {};
  const action = String(body.action || 'save_config');

  const handle =
    String(body.handle !== undefined ? body.handle : existing.handle || DEFAULT_CONFIG.handle)
      .replace(/^@/, '')
      .replace(/[^a-zA-Z0-9._]/g, '')
      .trim() || 'satvastonesjewellery';

  const igUserId = String(body.igUserId !== undefined ? body.igUserId : existing.igUserId || '')
    .replace(/[^0-9]/g, '')
    .trim();

  let accessToken = String(existing.accessToken || '').trim();
  if (body.clearToken === true) {
    accessToken = '';
  } else if (typeof body.accessToken === 'string' && body.accessToken.trim()) {
    accessToken = body.accessToken.trim();
  }

  const manualReels =
    body.manualReels !== undefined
      ? sanitizeManualReels(body.manualReels, handle)
      : sanitizeManualReels(existing.manualReels, handle);

  if (action !== 'sync_now') {
    await writeSetting(db, CONFIG_KEY, {
      handle,
      accessToken,
      igUserId,
      manualReels,
      updatedAt: new Date().toISOString()
    });
  }

  const effectiveToken = accessToken || String(env?.INSTAGRAM_ACCESS_TOKEN || '').trim();
  let syncCount = 0;
  let syncError: string | null = null;
  let apiReels: InstagramReelItem[] = [];

  if (effectiveToken) {
    const synced = await fetchLiveInstagramReels(effectiveToken, igUserId, handle);
    apiReels = synced.reels;
    syncCount = synced.reels.length;
    syncError = synced.error || null;
    await writeSetting(db, CACHE_KEY, {
      reels: apiReels,
      syncedAt: Date.now(),
      error: syncError || undefined
    });
  } else {
    await writeSetting(db, CACHE_KEY, { reels: [], syncedAt: Date.now() });
    if (action === 'sync_now') {
      syncError = 'Add an Instagram Graph API Access Token first to sync reels automatically.';
    }
  }

  const merged = mergeReels(apiReels, manualReels);
  return new Response(
    JSON.stringify({
      success: true,
      handle,
      igUserId,
      hasToken: Boolean(effectiveToken),
      tokenPreview: maskToken(effectiveToken),
      syncedCount: syncCount,
      syncError,
      manualCount: manualReels.length,
      reels: merged
    }),
    { status: 200, headers: { ...jsonHeaders, 'Cache-Control': 'no-store' } }
  );
}
