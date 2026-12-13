export const MYSTERY_JAR_SOCIAL_VIDEO = {
  youtubeVideoId: 'oGtPLvVeLnI',
  youtubeShortUrl: 'https://www.youtube.com/shorts/oGtPLvVeLnI',
  youtubeEmbedUrl: 'https://www.youtube-nocookie.com/embed/oGtPLvVeLnI?rel=0',
  pinterestPinUrl: 'https://www.pinterest.com/pin/1136525656068561444/',
  pinterestBoardProfile: 'https://www.pinterest.com/satvastones/',
  thumbnailUrl: [
    'https://i.ytimg.com/vi/oGtPLvVeLnI/hq2.jpg',
    'https://i.ytimg.com/vi/oGtPLvVeLnI/hqdefault.jpg'
  ],
  title: 'Mystery Jewellery Jar India | Waterproof Anti-Tarnish Gift Hampers | Satvastones',
  description:
    'Watch our Mystery Jewellery Jar preview featuring curated waterproof, nickel-free stainless steel pieces crafted in 18K gold plated and silver anti-tarnish finishes.',
  uploadDate: '2026-12-12T15:08:00+05:30',
  duration: 'PT25S'
} as const;

export function buildMysteryJarVideoSchema(pageUrl: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    '@id': `${pageUrl}#unboxing-video`,
    name: MYSTERY_JAR_SOCIAL_VIDEO.title,
    description: MYSTERY_JAR_SOCIAL_VIDEO.description,
    thumbnailUrl: [...MYSTERY_JAR_SOCIAL_VIDEO.thumbnailUrl],
    uploadDate: MYSTERY_JAR_SOCIAL_VIDEO.uploadDate,
    duration: MYSTERY_JAR_SOCIAL_VIDEO.duration,
    embedUrl: MYSTERY_JAR_SOCIAL_VIDEO.youtubeEmbedUrl,
    contentUrl: MYSTERY_JAR_SOCIAL_VIDEO.youtubeShortUrl,
    sameAs: [
      MYSTERY_JAR_SOCIAL_VIDEO.youtubeShortUrl,
      MYSTERY_JAR_SOCIAL_VIDEO.pinterestPinUrl
    ],
    publisher: {
      '@id': 'https://www.satvastones.in/#store'
    },
    potentialAction: {
      '@type': 'WatchAction',
      target: MYSTERY_JAR_SOCIAL_VIDEO.youtubeShortUrl
    }
  };
}

export function renderMysteryJarVideoHtml(): string {
  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  return `<section class="rounded-xl border border-[#e6e6e6] bg-[#faf7f4] p-5 sm:p-7" aria-labelledby="mystery-jar-video-heading">
  <div class="grid gap-6 lg:grid-cols-12 lg:items-center lg:gap-8">
    <div class="flex justify-center lg:col-span-4 lg:justify-start">
      <div class="aspect-[9/16] w-full max-w-[260px] overflow-hidden rounded-xl border border-[#dcd6cd] bg-[#121212] shadow-sm">
        <iframe src="${esc(MYSTERY_JAR_SOCIAL_VIDEO.youtubeEmbedUrl)}" title="${esc(MYSTERY_JAR_SOCIAL_VIDEO.title)}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen class="h-full w-full border-0"></iframe>
      </div>
    </div>
    <div class="min-w-0 lg:col-span-8">
      <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#4a090c]">Unboxing Preview · Classic ₹599 &amp; Deluxe ₹799 Jars</p>
      <h2 id="mystery-jar-video-heading" class="font-display mt-1.5 text-[1.6rem] leading-tight text-[#121212] sm:text-[2rem]">See Inside the Satvastones Mystery Jewellery Jar</h2>
      <p class="mt-2.5 text-[13.5px] leading-relaxed text-[#4a4a4a]">Every glass keepsake jar is packed by hand in Vapi with curated, skin-safe stainless steel jewellery built to resist water and sweat without turning fingers green. Choose the <strong>₹599 Classic Jar</strong> or upgrade to the <strong>₹799 Deluxe Champagne Ribbon Jar</strong> with complimentary Express Delivery and Cash on Delivery across India.</p>
      <div class="mt-5 flex flex-wrap gap-2.5">
        <a href="/products/deluxe-anti-tarnish-mystery-jewellery-jar" class="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#121212] px-4 py-2.5 text-[12px] font-semibold text-white transition-colors hover:bg-[#2b2b2b]">Shop Deluxe Jar (₹799)</a>
        <a href="/products/anti-tarnish-mystery-jewellery-jar-gift-set" class="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#121212] bg-white px-4 py-2.5 text-[12px] font-semibold text-[#121212] transition-colors hover:bg-[#f0ece6]">Shop Classic Jar (₹599)</a>
      </div>
      <div class="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#e5dfd6] pt-4 text-[12px] font-medium text-[#3a3a3a]">
        <a href="${esc(MYSTERY_JAR_SOCIAL_VIDEO.youtubeShortUrl)}" target="_blank" rel="noopener noreferrer" class="underline underline-offset-4 hover:text-[#4a090c]">Watch on YouTube Shorts</a>
        <a href="${esc(MYSTERY_JAR_SOCIAL_VIDEO.pinterestPinUrl)}" target="_blank" rel="noopener noreferrer" class="underline underline-offset-4 hover:text-[#4a090c]">Save Pin on Pinterest</a>
      </div>
    </div>
  </div>
</section>`;
}
