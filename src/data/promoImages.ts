// Static promotional & editorial preview images served directly from /public/images/promo/.
// To change any promotional banner or preview tile, replace the matching file in public/images/promo/
// (keeping the same filename) or update its path here. Live product changes in D1 never overwrite these.
export const PROMO_IMAGES = {
  heroPoster: '/images/promo/hero-poster.jpg',
  homeRings: '/images/promo/home-rings.jpg',
  homeEarrings: '/images/promo/home-earrings.jpg',
  homeBracelets: '/images/promo/home-bracelets.jpg',
  homeMostGifted: '/images/promo/home-most-gifted.jpg',
  homeKoreanEdit: '/images/promo/home-korean-edit.jpg',
  homeSaveWithSets: '/images/promo/home-save-with-sets.jpg',
  homeMysteryJar: '/images/promo/home-mystery-jar.jpg',
  homeNecklaces: '/images/promo/home-necklaces.jpg',
  homeVapiWorkshop: '/images/promo/home-vapi-workshop.jpg',
  homeStackStudio: '/images/promo/home-stack-studio.jpg',
  homeJournal: '/images/promo/home-journal.jpg',
  homeMaterials: '/images/promo/home-materials.jpg',
  homeGiftHampers: '/images/promo/home-gift-hampers.jpg'
} as const;

// Dedicated 1200x630 (1.91:1 landscape, center-safe for 1:1 Google Mobile SERP thumbnails)
// watermark-free Open Graph & Google Discover hero visuals in /public/images/og/.
export const OG_IMAGES = {
  home: '/images/og/og-home.jpg',
  rings: '/images/og/og-rings.jpg',
  earrings: '/images/og/og-earrings.jpg',
  bracelets: '/images/og/og-bracelets.jpg',
  bangles: '/images/og/og-bangles.jpg',
  necklaces: '/images/og/og-necklaces.jpg',
  korean: '/images/og/og-korean.jpg',
  mysteryJar: '/images/og/og-mystery-jar.jpg',
  gifts: '/images/og/og-gifts.jpg',
  giftHampers: '/images/og/og-gift-hampers.jpg'
} as const;
