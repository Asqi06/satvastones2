export const MYSTERY_JAR_SOCIAL_VIDEO = {
  pinterestPinUrl: 'https://www.pinterest.com/pin/1136525656068561444/',
  pinterestBoardProfile: 'https://www.pinterest.com/satvastones/',
  editorialImage: '/images/products/mystery-jewellery-jar-deluxe-editorial.jpg',
  classicJarId: 'prod-1795778558126',
  classicJarSlug: 'anti-tarnish-mystery-jewellery-jar-gift-set',
  classicJarName: 'Mystery Jewellery Jar (5+ Everyday Pieces)',
  classicJarImage:
    'https://res.cloudinary.com/dqguetjwm/image/upload/f_auto,q_auto,w_400,c_limit/v1797164499/satvastones_catalog/nruiq1m2lulupi18qb0e.png',
  deluxeJarId: 'prod-mystery-jewellery-jar-799',
  deluxeJarSlug: 'deluxe-anti-tarnish-mystery-jewellery-jar',
  deluxeJarName: 'Deluxe Champagne Ribbon Mystery Jewellery Jar Gift Set',
  deluxeJarImage: '/images/products/mystery-jewellery-jar-deluxe-gold-ribbon.jpg',
  title: 'Satvastones Mystery Jewellery Jar (₹599 & ₹799)'
} as const;

export function renderMysteryJarVideoHtml(): string {
  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  return `<section class="border border-[#D3C2C9] bg-[#F6F3F1] p-5 sm:p-7" aria-labelledby="mystery-jar-video-heading">
  <div class="grid gap-6 lg:grid-cols-12 lg:items-center lg:gap-8">
    <div class="flex justify-center lg:col-span-4 lg:justify-start">
      <a href="/products/${esc(MYSTERY_JAR_SOCIAL_VIDEO.deluxeJarSlug)}" class="block aspect-[4/5] w-full max-w-[260px] overflow-hidden border border-[#D3C2C9] bg-[#FFFFFF]">
        <img src="${esc(MYSTERY_JAR_SOCIAL_VIDEO.editorialImage)}" alt="${esc(MYSTERY_JAR_SOCIAL_VIDEO.title)}" width="520" height="650" loading="lazy" decoding="async" class="h-full w-full object-cover transition-transform duration-500 hover:scale-[1.03]" />
      </a>
    </div>
    <div class="min-w-0 lg:col-span-8">
      <p class="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#855233]">Ready-To-Gift Keepsake · Packed in Vapi</p>
      <h2 id="mystery-jar-video-heading" class="font-display mt-1.5 text-[1.75rem] leading-tight text-[#1B1C1B] sm:text-[2.1rem]">Inside the Satvastones Mystery Jewellery Jar</h2>
      <p class="mt-2.5 text-[14px] leading-relaxed text-[#4F4349]">Every hexagonal glass jar is hand-packed at our Chala, Vapi desk with curated everyday pieces (rings, earrings, bracelets, or chains). Pick the <strong>₹599 Classic Jar (5+ pieces)</strong> or upgrade to the <strong>₹799 Deluxe Jar (7+ pieces)</strong>. Free standard shipping on orders ₹799+ after discounts (₹49 below ₹799; optional ₹69 Fast Air courier within 1 week).</p>
      <div class="mt-5 flex flex-wrap gap-2.5">
        <button type="button" data-add-to-bag="${esc(MYSTERY_JAR_SOCIAL_VIDEO.classicJarId)}" data-name="${esc(MYSTERY_JAR_SOCIAL_VIDEO.classicJarName)}" data-slug="${esc(MYSTERY_JAR_SOCIAL_VIDEO.classicJarSlug)}" data-price="59900" data-image="${esc(MYSTERY_JAR_SOCIAL_VIDEO.classicJarImage)}" class="custom-add-to-bag inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[2px] bg-[#310924] px-4 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-white transition-colors hover:bg-[#4A1E3A]">+ Add Classic Jar · ₹599</button>
        <button type="button" data-add-to-bag="${esc(MYSTERY_JAR_SOCIAL_VIDEO.deluxeJarId)}" data-name="${esc(MYSTERY_JAR_SOCIAL_VIDEO.deluxeJarName)}" data-slug="${esc(MYSTERY_JAR_SOCIAL_VIDEO.deluxeJarSlug)}" data-price="79900" data-image="${esc(MYSTERY_JAR_SOCIAL_VIDEO.deluxeJarImage)}" class="custom-add-to-bag inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-[2px] border border-[#1B1C1B] bg-[#FFFFFF] px-4 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.12em] text-[#1B1C1B] transition-colors hover:bg-[#FCF9F7]">+ Add Deluxe Jar · ₹799</button>
      </div>
      <div class="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#D3C2C9] pt-4 text-[12.5px] font-medium text-[#4F4349]">
        <a href="/collections/gifts-for-girlfriend-under-500" class="underline underline-offset-4 hover:text-[#310924]">Browse Gift Picks Under ₹500</a>
        <a href="${esc(MYSTERY_JAR_SOCIAL_VIDEO.pinterestPinUrl)}" target="_blank" rel="noopener noreferrer" class="underline underline-offset-4 hover:text-[#310924]">Save Pin on Pinterest</a>
      </div>
    </div>
  </div>
</section>`;
}
