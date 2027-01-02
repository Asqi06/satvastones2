import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface ReelItem {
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

interface ApiResponse {
  success: boolean;
  handle?: string;
  profileUrl?: string;
  source?: 'instagram_api' | 'manual' | 'unconfigured';
  reels?: ReelItem[];
}

function formatINR(paise?: number): string {
  if (!paise || paise <= 0) return '';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  }).format(Math.round(paise / 100));
}

function ReelCard({
  reel,
  isUnmuted,
  onToggleMute,
  isDuplicate
}: {
  reel: ReelItem;
  isUnmuted: boolean;
  onToggleMute: () => void;
  isDuplicate: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.defaultMuted = true;
    vid.muted = !isUnmuted;
    vid.playsInline = true;
    vid.loop = true;

    const tryPlay = () => {
      const p = vid.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // If unmuted autoplay is blocked, fall back to muted autoplay so motion never stalls
          vid.muted = true;
          vid.play().catch(() => {});
        });
      }
    };

    tryPlay();

    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) tryPlay();
            else vid.pause();
          });
        },
        { threshold: 0.05 }
      );
      io.observe(vid);
      return () => io.disconnect();
    }
  }, [isUnmuted, reel.videoUrl]);

  const targetHref = reel.productSlug ? `/products/${reel.productSlug}` : reel.permalink;
  const isExternal = !reel.productSlug;

  return (
    <article
      className="group relative aspect-[9/16] w-[184px] shrink-0 overflow-hidden rounded-2xl border border-[#E6DFD8] bg-[#1B1C1B] sm:w-[208px] lg:w-[228px]"
      aria-hidden={isDuplicate ? 'true' : undefined}
    >
      <video
        ref={videoRef}
        src={reel.videoUrl}
        poster={reel.posterUrl || undefined}
        autoPlay
        muted={!isUnmuted}
        loop
        playsInline
        preload="metadata"
        className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
      />

      {/* Top row: subtle Reel label + Mute/Unmute audio toggle */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-2.5">
        <span className="inline-flex items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 text-[10.5px] font-medium text-white backdrop-blur-xs">
          <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4z" />
          </svg>
          <span>Reel</span>
        </span>

        {!isDuplicate && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onToggleMute();
            }}
            aria-label={isUnmuted ? 'Mute reel audio' : 'Unmute reel audio'}
            aria-pressed={isUnmuted}
            className="pointer-events-auto flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-xs transition-colors hover:bg-[#310924]"
          >
            {isUnmuted ? (
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 010 12.728M16.463 8.288a5.25 5.25 0 010 7.424M6.75 8.25l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" />
              </svg>
            ) : (
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M17.25 9.75L19.5 12m0 0l2.25 2.25M19.5 12l2.25-2.25M19.5 12l-2.25 2.25m-10.5-6l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" />
              </svg>
            )}
          </button>
        )}
      </div>

      {/* Bottom caption + shoppable/Instagram link */}
      <a
        href={targetHref}
        target={isExternal ? '_blank' : undefined}
        rel={isExternal ? 'noopener noreferrer' : undefined}
        tabIndex={isDuplicate ? -1 : undefined}
        className="absolute inset-x-0 bottom-0 flex flex-col justify-end bg-gradient-to-t from-black/80 via-black/35 to-transparent p-3.5 pt-12 text-white"
      >
        {reel.caption && (
          <p className="line-clamp-2 text-[12px] leading-snug text-white/95">
            {reel.caption}
          </p>
        )}
        <span className="mt-2 inline-flex w-fit items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-[#1B1C1B] transition-colors group-hover:bg-[#310924] group-hover:text-white">
          <span>
            {reel.productSlug
              ? `Shop ${reel.productName ? reel.productName.slice(0, 18) : 'piece'}${reel.pricePaise ? ` · ${formatINR(reel.pricePaise)}` : ''}`
              : 'Watch on Instagram'}
          </span>
          <span aria-hidden="true">↗</span>
        </span>
      </a>
    </article>
  );
}

export default function InstagramReelsMarquee() {
  const [reels, setReels] = useState<ReelItem[]>([]);
  const [handle, setHandle] = useState('satvastonesjewellery');
  const [profileUrl, setProfileUrl] = useState('https://www.instagram.com/satvastonesjewellery/reels/');
  const [loading, setLoading] = useState(true);
  const [paused, setPaused] = useState(false);
  const [unmutedKey, setUnmutedKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/instagram-reels', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data: ApiResponse) => {
        if (cancelled || !data?.success) return;
        if (data.handle) setHandle(data.handle);
        if (data.profileUrl) setProfileUrl(data.profileUrl);
        if (Array.isArray(data.reels)) setReels(data.reels);
      })
      .catch(() => {
        /* graceful fallback to profile CTA strip */
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Ensure each marquee half has at least 6 cards so wide desktop screens never show a trailing gap
  const trackItems = useMemo(() => {
    if (!reels.length) return [];
    const list: Array<{ reel: ReelItem; copyIdx: number }> = [];
    const minPerTrack = Math.max(reels.length, 6);
    let idx = 0;
    while (list.length < minPerTrack) {
      const reel = reels[idx % reels.length];
      list.push({ reel, copyIdx: Math.floor(idx / reels.length) });
      idx += 1;
    }
    return list;
  }, [reels]);

  const durationSec = Math.max(26, trackItems.length * 5.5);

  if (loading) {
    return (
      <section className="border-y border-[#EAE3DC] bg-[#FAF7F4] py-8 sm:py-10" aria-label="Satvastones Instagram Reels">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-12">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-[#855233]">@{handle}</p>
              <h2 className="font-display mt-1 text-2xl leading-tight text-[#1B1C1B] sm:text-3xl">
                Watch on Instagram Reels
              </h2>
            </div>
            <span className="text-xs text-[#6E6067]">Loading reels...</span>
          </div>
        </div>
      </section>
    );
  }

  // Honest unconfigured state (zero fabricated videos per antislop R-38)
  if (!reels.length) {
    return (
      <section className="border-y border-[#EAE3DC] bg-[#FAF7F4] py-7 sm:py-9" aria-label="Satvastones Instagram Reels">
        <div className="mx-auto flex max-w-[1440px] flex-col items-start justify-between gap-4 px-4 sm:flex-row sm:items-center sm:px-6 lg:px-12">
          <div>
            <p className="text-xs font-medium text-[#855233]">@{handle} · Instagram Reels</p>
            <h2 className="font-display mt-1 text-2xl leading-tight text-[#1B1C1B] sm:text-[28px]">
              Styled in real daylight on Instagram
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#4F4349] sm:text-sm">
              Watch our latest Mystery Jar unboxings, ring stacks, and daily wear try-ons on @{handle}.
            </p>
          </div>
          <a
            href={profileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-[#310924] bg-white px-5 py-2.5 text-xs font-semibold text-[#310924] transition-colors hover:bg-[#310924] hover:text-white"
          >
            <span>Watch @{handle} Reels</span>
            <span aria-hidden="true">↗</span>
          </a>
        </div>
      </section>
    );
  }

  return (
    <section
      className="overflow-hidden border-y border-[#EAE3DC] bg-[#FAF7F4] py-9 sm:py-12"
      aria-label={`Live Instagram Reels from @${handle}`}
    >
      <div className="mx-auto mb-6 flex flex-wrap items-end justify-between gap-3 px-4 sm:px-6 lg:max-w-[1440px] lg:px-12">
        <div>
          <p className="text-xs font-medium text-[#855233]">@{handle} · Live Reels</p>
          <h2 className="font-display mt-1 text-2xl leading-tight tracking-[-0.015em] text-[#1B1C1B] sm:text-3xl">
            Styled on Instagram
          </h2>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-pressed={paused}
            aria-label={paused ? 'Resume auto-scrolling reels' : 'Pause auto-scrolling reels'}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-[#D3C2C9] bg-white px-3.5 text-xs font-medium text-[#1B1C1B] transition-colors hover:border-[#310924] hover:text-[#310924]"
          >
            {paused ? (
              <>
                <svg className="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M8 5v14l11-7z" />
                </svg>
                <span>Resume scroll</span>
              </>
            ) : (
              <>
                <svg className="h-3.5 w-3.5" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                </svg>
                <span>Pause</span>
              </>
            )}
          </button>

          <a
            href={profileUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#310924] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#4A1E3A]"
          >
            <span>Follow @{handle}</span>
            <span aria-hidden="true">↗</span>
          </a>
        </div>
      </div>

      {/* Auto-scrolling seamless marquee (pauses on hover, focus-within, manual Pause button, or reduced-motion) */}
      <div className={`reels-marquee-viewport ${paused ? 'is-paused' : ''}`}>
        <div
          className="reels-marquee-track"
          style={{ ['--reels-duration' as any]: `${durationSec}s` }}
        >
          <div className="reels-marquee-group">
            {trackItems.map(({ reel, copyIdx }, idx) => {
              const key = `a-${reel.id}-${copyIdx}-${idx}`;
              return (
                <ReelCard
                  key={key}
                  reel={reel}
                  isDuplicate={false}
                  isUnmuted={unmutedKey === key}
                  onToggleMute={() => setUnmutedKey((cur) => (cur === key ? null : key))}
                />
              );
            })}
          </div>
          <div className="reels-marquee-group" aria-hidden="true">
            {trackItems.map(({ reel, copyIdx }, idx) => {
              const key = `b-${reel.id}-${copyIdx}-${idx}`;
              return (
                <ReelCard
                  key={key}
                  reel={reel}
                  isDuplicate={true}
                  isUnmuted={false}
                  onToggleMute={() => {}}
                />
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
