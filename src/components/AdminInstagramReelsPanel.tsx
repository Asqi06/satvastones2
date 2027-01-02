import React, { useEffect, useState } from 'react';
import type { ReelItem } from './InstagramReelsMarquee';

function getAdminToken(): string {
  try {
    return (
      sessionStorage.getItem('satvastones_admin_token') ||
      localStorage.getItem('satvastones_admin_token') ||
      ''
    );
  } catch {
    return '';
  }
}

export default function AdminInstagramReelsPanel() {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [handle, setHandle] = useState('satvastonesjewellery');
  const [igUserId, setIgUserId] = useState('');
  const [accessTokenInput, setAccessTokenInput] = useState('');
  const [hasToken, setHasToken] = useState(false);
  const [tokenPreview, setTokenPreview] = useState('');
  const [tokenFromEnv, setTokenFromEnv] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [cachedApiCount, setCachedApiCount] = useState(0);
  const [manualReels, setManualReels] = useState<ReelItem[]>([]);
  const [livePreviewReels, setLivePreviewReels] = useState<ReelItem[]>([]);
  const [feedback, setFeedback] = useState<{ msg: string; isError: boolean } | null>(null);

  // Add manual reel form fields
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [newPosterUrl, setNewPosterUrl] = useState('');
  const [newPermalink, setNewPermalink] = useState('');
  const [newCaption, setNewCaption] = useState('');
  const [newProductSlug, setNewProductSlug] = useState('');
  const [newProductName, setNewProductName] = useState('');
  const [newPriceRupees, setNewPriceRupees] = useState('');

  const loadConfig = async () => {
    const token = getAdminToken();
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/instagram-reels?admin=1', {
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include'
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) return;
      setHandle(data.handle || 'satvastonesjewellery');
      setIgUserId(data.igUserId || '');
      setHasToken(Boolean(data.hasToken));
      setTokenPreview(data.tokenPreview || '');
      setTokenFromEnv(Boolean(data.tokenFromEnv));
      setLastSyncedAt(data.lastSyncedAt || null);
      setLastSyncError(data.lastSyncError || null);
      setCachedApiCount(Number(data.cachedApiCount) || 0);
      setManualReels(Array.isArray(data.manualReels) ? data.manualReels : []);
      setLivePreviewReels(Array.isArray(data.reels) ? data.reels : []);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const btn = document.getElementById('tab-btn-reels');
    const onOpen = () => void loadConfig();
    btn?.addEventListener('click', onOpen);
    void loadConfig();
    return () => btn?.removeEventListener('click', onOpen);
  }, []);

  const persistConfig = async (
    nextManualReels: ReelItem[],
    opts?: { clearToken?: boolean; action?: 'save_config' | 'sync_now' }
  ) => {
    const token = getAdminToken();
    if (!token) {
      setFeedback({ msg: 'Please sign in as admin first.', isError: true });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/instagram-reels', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        credentials: 'include',
        body: JSON.stringify({
          action: opts?.action || 'save_config',
          handle,
          igUserId,
          accessToken: accessTokenInput.trim() || undefined,
          clearToken: opts?.clearToken === true,
          manualReels: nextManualReels
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setFeedback({ msg: data?.error || 'Could not save Instagram Reels settings.', isError: true });
        return;
      }

      setAccessTokenInput('');
      setHasToken(Boolean(data.hasToken));
      setTokenPreview(data.tokenPreview || '');
      setLastSyncError(data.syncError || null);
      setCachedApiCount(Number(data.syncedCount) || 0);
      setLastSyncedAt(new Date().toISOString());
      setManualReels(nextManualReels);
      setLivePreviewReels(Array.isArray(data.reels) ? data.reels : nextManualReels);

      if (data.syncError) {
        setFeedback({ msg: `Saved, but Instagram sync returned: ${data.syncError}`, isError: true });
      } else if (data.hasToken) {
        setFeedback({
          msg: `Saved & synced! ${data.syncedCount} live Instagram Reels + ${data.manualCount} uploaded reels active on homepage.`,
          isError: false
        });
      } else {
        setFeedback({
          msg: `Saved! ${data.manualCount} reel(s) active on the homepage marquee.`,
          isError: false
        });
      }
    } catch {
      setFeedback({ msg: 'Network error while saving Instagram Reels settings.', isError: true });
    } finally {
      setSaving(false);
    }
  };

  const handleVideoUpload = async (file: File) => {
    const token = getAdminToken();
    if (!token) {
      setFeedback({ msg: 'Please sign in as admin first.', isError: true });
      return;
    }
    setUploading(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
        body: fd
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data?.url) {
        setFeedback({ msg: data?.error || 'Upload failed. Ensure file is MP4 or WebM under 25 MB.', isError: true });
        return;
      }
      setNewVideoUrl(data.url);
      setFeedback({ msg: `Uploaded to Cloudflare R2 (${Math.round((data.size || 0) / 1024)} KB). Fill caption/link and click Add Reel.`, isError: false });
    } catch {
      setFeedback({ msg: 'Network error while uploading video.', isError: true });
    } finally {
      setUploading(false);
    }
  };

  const handleAddManualReel = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = newVideoUrl.trim();
    if (!cleanUrl) {
      setFeedback({ msg: 'Upload an MP4/WebM file or paste a direct video URL first.', isError: true });
      return;
    }
    const priceNum = Number(newPriceRupees);
    const nextItem: ReelItem = {
      id: `manual-${Date.now().toString(36)}`,
      videoUrl: cleanUrl,
      posterUrl: newPosterUrl.trim() || undefined,
      permalink: newPermalink.trim() || `https://www.instagram.com/${handle}/reels/`,
      caption: newCaption.trim(),
      productSlug: newProductSlug.trim().replace(/^\/products\//, '') || undefined,
      productName: newProductName.trim() || undefined,
      pricePaise: Number.isFinite(priceNum) && priceNum > 0 ? Math.round(priceNum * 100) : undefined,
      source: 'manual'
    };
    const nextList = [...manualReels, nextItem];
    await persistConfig(nextList);
    setNewVideoUrl('');
    setNewPosterUrl('');
    setNewPermalink('');
    setNewCaption('');
    setNewProductSlug('');
    setNewProductName('');
    setNewPriceRupees('');
  };

  const handleRemoveManualReel = async (id: string) => {
    const nextList = manualReels.filter((r) => r.id !== id);
    await persistConfig(nextList);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-gray-200 pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#855233]">Homepage Auto-Playing Reels Marquee</p>
          <h2 className="mt-1 text-lg font-bold text-gray-900">Instagram Reels Auto-Sync &amp; Reel Manager</h2>
          <p className="mt-0.5 text-xs text-gray-500">
            Connect your official Instagram Graph API token to auto-fetch live Reels from @{handle}, or upload MP4 Reels directly to Cloudflare R2.
          </p>
        </div>
        <button
          type="button"
          disabled={saving || loading}
          onClick={() => void persistConfig(manualReels, { action: 'sync_now' })}
          className="min-h-[40px] cursor-pointer rounded-lg border border-gray-900 bg-white px-4 text-xs font-semibold text-gray-900 transition-colors hover:bg-gray-900 hover:text-white disabled:opacity-50"
        >
          {saving ? 'Syncing...' : 'Sync Now from Instagram'}
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-xs font-medium ${
            feedback.isError
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {feedback.msg}
        </div>
      )}

      {/* Section 1: Official Instagram Graph API Auto-Sync */}
      <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-gray-900">1. Official Instagram Graph API Auto-Sync</h3>
            <p className="text-xs text-gray-500">
              Automatically fetches playable .mp4 Reels every 45 minutes from @{handle}. New Reels appear on your homepage automatically.
            </p>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
              hasToken ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
            }`}
          >
            {hasToken ? `Connected (${tokenPreview || 'Active'})` : 'Token Not Connected'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="ig-handle-input" className="mb-1 block text-xs font-semibold text-gray-700">
              Instagram Handle
            </label>
            <input
              id="ig-handle-input"
              type="text"
              value={handle}
              onChange={(e) => setHandle(e.target.value.replace(/^@/, ''))}
              placeholder="satvastonesjewellery"
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900"
            />
          </div>

          <div>
            <label htmlFor="ig-token-input" className="mb-1 block text-xs font-semibold text-gray-700">
              Long-Lived Access Token {hasToken && <span className="font-normal text-gray-400">(leave blank to keep saved)</span>}
            </label>
            <input
              id="ig-token-input"
              type="password"
              value={accessTokenInput}
              onChange={(e) => setAccessTokenInput(e.target.value)}
              placeholder={hasToken ? tokenPreview : 'Paste IGAA... or EAA... token'}
              className="font-code w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900"
            />
          </div>

          <div>
            <label htmlFor="ig-userid-input" className="mb-1 block text-xs font-semibold text-gray-700">
              IG Business Account ID <span className="font-normal text-gray-400">(optional)</span>
            </label>
            <input
              id="ig-userid-input"
              type="text"
              value={igUserId}
              onChange={(e) => setIgUserId(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="Leave blank for IG Login me/media"
              className="font-code w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-gray-500">
            {lastSyncedAt && <span>Last synced: {new Date(lastSyncedAt).toLocaleString('en-IN')} · </span>}
            <span>Cached IG Reels: <strong>{cachedApiCount}</strong></span>
            {tokenFromEnv && <span> · Using Cloudflare secret</span>}
            {lastSyncError && <span className="block text-red-700">Last error: {lastSyncError}</span>}
          </div>

          <div className="flex flex-wrap gap-2">
            {hasToken && !tokenFromEnv && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void persistConfig(manualReels, { clearToken: true })}
                className="min-h-[38px] cursor-pointer rounded-lg border border-red-300 bg-white px-3.5 text-xs font-semibold text-red-700 hover:bg-red-50"
              >
                Disconnect Token
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void persistConfig(manualReels)}
              className="min-h-[38px] cursor-pointer rounded-lg bg-[#310924] px-4 text-xs font-semibold text-white hover:bg-[#4A1E3A] disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save & Sync Instagram'}
            </button>
          </div>
        </div>

        <details className="rounded-lg border border-gray-200 bg-white p-3 text-xs text-gray-600">
          <summary className="cursor-pointer font-semibold text-gray-900">
            How to get a free Instagram Access Token in 2 minutes
          </summary>
          <ol className="mt-2 list-decimal space-y-1 pl-4 leading-relaxed">
            <li>Switch <strong>@satvastonesjewellery</strong> to a free <strong>Instagram Professional (Business or Creator)</strong> account in Instagram Settings.</li>
            <li>Open <strong>developers.facebook.com</strong> → Create App → Select <strong>Business</strong> → Add <strong>Instagram API with Instagram Login</strong>.</li>
            <li>Under <strong>API Setup with Instagram Login</strong> → add <strong>@satvastonesjewellery</strong> as tester/account → click <strong>Generate Token</strong> (grants <code>instagram_business_basic</code>).</li>
            <li>Paste that token above (leaving IG Business Account ID blank) and click <strong>Save &amp; Sync Instagram</strong>. All your Reels will start auto-playing on the homepage immediately.</li>
          </ol>
        </details>
      </div>

      {/* Section 2: Direct R2 / MP4 Upload & Shoppable Pinned Reels */}
      <form onSubmit={handleAddManualReel} className="rounded-xl border border-gray-200 bg-white p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-gray-900">2. Upload MP4 Reel Directly (Instant Auto-Play or Shoppable Pin)</h3>
          <p className="text-xs text-gray-500">
            Works immediately even without an Instagram token, and lets you tag a specific Satvastones product on any Reel.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-gray-700">Upload Reel Video (.mp4 / .webm, max 25 MB)</label>
            <input
              type="file"
              accept="video/mp4,video/webm"
              disabled={uploading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleVideoUpload(f);
              }}
              className="block w-full cursor-pointer rounded-lg border border-gray-300 bg-gray-50 px-3 py-1.5 text-xs text-gray-700"
            />
            {uploading && <p className="mt-1 text-[11px] font-medium text-[#310924]">Uploading video to Cloudflare R2...</p>}
          </div>

          <div>
            <label htmlFor="reel-video-url" className="mb-1 block text-xs font-semibold text-gray-700">Or Direct MP4 Video URL *</label>
            <input
              id="reel-video-url"
              type="text"
              required
              value={newVideoUrl}
              onChange={(e) => setNewVideoUrl(e.target.value)}
              placeholder="/api/upload?key=... or https://res.cloudinary.com/.../reel.mp4"
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900"
            />
          </div>

          <div>
            <label htmlFor="reel-permalink" className="mb-1 block text-xs font-semibold text-gray-700">Instagram Reel URL (optional)</label>
            <input
              id="reel-permalink"
              type="url"
              value={newPermalink}
              onChange={(e) => setNewPermalink(e.target.value)}
              placeholder="https://www.instagram.com/reel/..."
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900"
            />
          </div>

          <div>
            <label htmlFor="reel-caption" className="mb-1 block text-xs font-semibold text-gray-700">Short Caption (optional)</label>
            <input
              id="reel-caption"
              type="text"
              maxLength={140}
              value={newCaption}
              onChange={(e) => setNewCaption(e.target.value)}
              placeholder="Packing a ₹599 Mystery Jewellery Jar in Vapi"
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900"
            />
          </div>

          <div>
            <label htmlFor="reel-slug" className="mb-1 block text-xs font-semibold text-gray-700">Tag Product Slug (optional — makes Reel shoppable)</label>
            <input
              id="reel-slug"
              type="text"
              value={newProductSlug}
              onChange={(e) => setNewProductSlug(e.target.value)}
              placeholder="anti-tarnish-mystery-jewellery-jar-gift-set"
              className="font-code w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="reel-prod-name" className="mb-1 block text-xs font-semibold text-gray-700">Product Label</label>
              <input
                id="reel-prod-name"
                type="text"
                value={newProductName}
                onChange={(e) => setNewProductName(e.target.value)}
                placeholder="Mystery Jar"
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900"
              />
            </div>
            <div>
              <label htmlFor="reel-prod-price" className="mb-1 block text-xs font-semibold text-gray-700">Price (₹)</label>
              <input
                id="reel-prod-price"
                type="number"
                min={1}
                value={newPriceRupees}
                onChange={(e) => setNewPriceRupees(e.target.value)}
                placeholder="599"
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs text-gray-900"
              />
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving || uploading}
          className="min-h-[40px] cursor-pointer rounded-lg bg-[#310924] px-5 text-xs font-semibold text-white hover:bg-[#4A1E3A] disabled:opacity-50"
        >
          + Add Reel to Homepage Marquee
        </button>
      </form>

      {/* Section 3: Active Reels List */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-gray-900">
          Active Homepage Reels ({livePreviewReels.length})
        </h3>
        {livePreviewReels.length === 0 ? (
          <p className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-6 text-center text-xs text-gray-500">
            No Reels active yet. Connect your Instagram Access Token above or upload your first MP4 Reel to start the homepage marquee.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
            {livePreviewReels.map((r) => (
              <div key={r.id} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                <div className="relative aspect-[9/16] bg-black">
                  <video src={r.videoUrl} poster={r.posterUrl} muted loop autoPlay playsInline className="h-full w-full object-cover" />
                  <span className="absolute left-2 top-2 rounded bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">
                    {r.source === 'instagram_api' ? 'IG Live' : 'Uploaded'}
                  </span>
                </div>
                <div className="space-y-1.5 p-2.5 text-[11px]">
                  <p className="line-clamp-2 text-gray-800">{r.caption || 'Instagram Reel'}</p>
                  {r.source === 'manual' && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveManualReel(r.id)}
                      className="cursor-pointer text-[11px] font-semibold text-red-600 hover:underline"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
