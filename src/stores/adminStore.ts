import { PRODUCTS, type Product } from '../data/products';

export interface AdminOrder {
  id: string;
  orderNumber: string;
  createdAt: string;
  customerName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  items: Array<{
    productId?: string;
    name: string;
    quantity: number;
    pricePaise: number;
    image: string;
    slug?: string;
    variantId?: string;
  }>;
  subtotalPaise: number;
  shippingPaise: number;
  discountPaise: number;
  totalPaise: number;
  paymentMethod: string;
  paymentStatus: 'PAID' | 'PENDING' | 'FAILED' | 'PENDING_ON_DELIVERY';
  fulfillmentStatus: 'VERIFIED' | 'PACKING_AT_VAPI' | 'DISPATCHED' | 'OUT_FOR_DELIVERY' | 'DELIVERED';
  courierPartner?: string;
  trackingNumber?: string;
  couponCode?: string;
  giftPackaging?: boolean;
  giftPackagingPaise?: number;
  giftNote?: string;
}

export interface DamageClaim {
  id: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  submissionDate: string;
  videoProofUrl: string;
  description: string;
  status: 'PENDING_REVIEW' | 'REPLACEMENT_APPROVED' | 'REJECTED';
}

export interface AdminProduct {
  id: string;
  name: string;
  slug: string;
  sku: string;
  category: string;
  pricePaise: number;
  compareAtPricePaise?: number;
  headline: string;
  image: string;
  inStock: boolean;
  material: string;
  finish: string;
  // Extended catalogue fields (stored in D1 product_meta / local dev store)
  description?: string;
  gallery?: string[];
  collection?: string;
  dimensions?: string;
  weightGrams?: number;
  careInstructions?: string[];
  warranty?: string;
  stockQuantity?: number;
  lowStockThreshold?: number;
  isBestseller?: boolean;
  isNewArrival?: boolean;
  isPublished?: boolean;
  tags?: string[];
  seoTitle?: string;
  seoDescription?: string;
  costPaise?: number;
  hsnCode?: string;
  gstRate?: number;
  sortOrder?: number;
  variants?: Array<{ id: string; title: string; sku: string; pricePaise: number; stock: number; size?: string }>;
  isDemo?: boolean;
  rating?: number;
  reviewCount?: number;
  // Google Merchant Center & Shopping Optimization fields
  brand?: string;
  productType?: string;
  color?: string;
  gender?: 'female' | 'male' | 'unisex';
  ageGroup?: 'adult' | 'kids' | 'toddler' | 'infant';
  gtin?: string;
  mpn?: string;
  condition?: 'new' | 'refurbished' | 'used';
  merchantTitle?: string;
  productHighlights?: string[];
}

export interface AdminCoupon {
  id: string;
  code: string;
  discountPercent?: number;
  flatDiscountPaise?: number;
  minOrderPaise: number;
  minPieces?: number;
  isCreatorCoupon?: boolean;
  creatorId?: string;
  overrideStackDiscount?: boolean;
  freeShipping?: boolean;
  firstOrderOnly?: boolean;
  isActive: boolean;
  description: string;
}

export interface CategoryDetail {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  image: string;
}

export interface SiteSettings {
  shippingChargePaise: number; // e.g. 4900 = ₹49
  freeShippingThresholdPaise: number; // e.g. 79900 = ₹799
  stackDiscountPercent: number; // e.g. 15%
  partialCodEnabled?: boolean;
  partialCodAdvancePercent?: number;
  codMaxDiscountPercent?: number;
  prepaidUpiBonusEnabled?: boolean;
  prepaidUpiBonusMinRupees?: number;
  prepaidUpiBonusMaxRupees?: number;
  announcementText: string;
  heroHeadline: string;
  heroTagline: string;
  heroImage: string;
  categoryImages: Record<string, string>;
  // Cloudinary credentials & config
  cloudinaryCloudName: string;
  cloudinaryUploadPreset: string;
  // Razorpay Gateway
  razorpayKeyId?: string;
  razorpayKeySecret?: string;
  // Google Single Sign-On
  googleClientId?: string;
  // Stack Studio curation: IDs of products available in Stack Studio
  stackStudioEnabledProducts: string[];
  // Editable Category details
  categories: CategoryDetail[];
  // Social Proof Toast Control (Real Orders Only)
  enableSocialProofToast?: boolean;
  // Default assumed profit margin % when a product lacks costPaise (for Creator 20% profit share)
  creatorDefaultMarginPercent?: number;
}

const DEFAULT_CATEGORIES_DATA: CategoryDetail[] = [
  {
    id: 'rings',
    slug: 'rings',
    name: 'Rings',
    tagline: 'Minimalist bands & statement signets',
    description: 'Anti-tarnish rings crafted in durable nickel-free stainless steel with rich 18K gold plated or silver finish.',
    image: '/images/promo/home-rings.jpg'
  },
  {
    id: 'bracelets',
    slug: 'bracelets',
    name: 'Bracelets',
    tagline: 'Delicate chains & structured cuffs',
    description: 'Built for daily wear, easy stacking, and water resistance. Anti tarnish jewellery bracelet collection for women.',
    image: '/images/promo/home-bracelets.jpg'
  },
  {
    id: 'necklaces',
    slug: 'necklaces',
    name: 'Necklaces',
    tagline: 'Refined pendants & herringbone chains',
    description: 'Graceful silhouettes that retain their luminous shine through workouts and showers. Waterproof jewellery India.',
    image: '/images/promo/home-necklaces.jpg'
  },
  {
    id: 'earrings',
    slug: 'earrings',
    name: 'Earrings',
    tagline: 'Sculptural huggies & understated studs',
    description: 'Featherlight, hypoallergenic studs and hoops that never irritate sensitive ears. 100% nickel-free.',
    image: '/images/promo/home-earrings.jpg'
  },
  {
    id: 'bangles',
    slug: 'bangles',
    name: 'Bangles',
    tagline: 'Modern minimal Kada & hinged bangles',
    description: 'Contemporary interpretations of classic Indian wrists, engineered to never discolor.',
    image: '/images/promo/home-bracelets.jpg'
  },
  {
    id: 'gift-hampers',
    slug: 'gift-hampers',
    name: 'Gift Hampers',
    tagline: 'Birthday, Best Friend & Luxury Gift Boxes · Ready to Gift',
    description: 'Curated gift hampers for girls, best friends, and girlfriends in India packed with anti-tarnish jewellery, jhumkas, hair accessories, perfumes, and chocolates.',
    image: '/images/promo/home-gift-hampers.jpg'
  },
  {
    id: 'gifts',
    slug: 'gifts',
    name: 'Gifts & Hampers',
    tagline: 'Curated Gift Hampers, Mystery Jewellery Jars & Gift Sets India',
    description: 'Shop ready-to-gift hampers, ribbon-tied Mystery Jewellery Jars, and waterproof jewellery gifts for birthdays, best friends, and girlfriends across India with COD.',
    image: '/images/promo/home-most-gifted.jpg'
  },
  {
    id: 'birthday-gift-hampers',
    slug: 'birthday-gift-hampers',
    name: 'Birthday Gift Hampers',
    tagline: 'Fairy-Light Pink Boxes, Teddy, Jewellery & Chocolates · Pan-India Delivery',
    description: 'Curated birthday gift hampers for girlfriend, best friend, and sister in India packed with fairy lights, bangles, necklaces, accessories, and treats.',
    image: '/images/promo/home-gift-hampers.jpg'
  },
  {
    id: 'best-friend-gift-hampers',
    slug: 'best-friend-gift-hampers',
    name: 'Best Friend Gift Hampers',
    tagline: 'Aesthetic Jhumka, Hair Claw, Scrunchie & Jewellery Gift Boxes',
    description: 'Aesthetic gift hampers for your best friend in India featuring jhumkas, claw clips, satin scrunchies, bracelets, and everyday waterproof jewellery.',
    image: '/images/promo/home-gift-hampers.jpg'
  },
  {
    id: 'gift-sets',
    slug: 'gift-sets',
    name: 'Gift Sets',
    tagline: 'Curated pairings in ribbon gift boxes',
    description: 'Thoughtfully paired jewellery ensembles ready for birthdays, anniversaries and self-love.',
    image: '/images/promo/home-most-gifted.jpg'
  },
  {
    id: 'jewellery-set',
    slug: 'jewellery-set',
    name: 'Jewellery Sets',
    tagline: 'Coordinated Anti-Tarnish Suites',
    description: 'Complete anti tarnish jewellery set matching necklaces, bracelets, and huggies. Ideal for daily use, festive styling, and pairing with sarees.',
    image: '/images/promo/home-stack-studio.jpg'
  },
  {
    id: 'mystery-jewellery-jar',
    slug: 'mystery-jewellery-jar',
    name: 'Mystery Jewellery Jar',
    tagline: 'Surprise Anti-Tarnish Capsule (₹599 · Free Delivery)',
    description: 'The Satvastones Mystery Jewellery Jar experience: 5+ curated pieces in the ₹599 jar and 7+ pieces in the ₹799 Deluxe jar, packed in a reusable glass jar dispatched from Vapi.',
    image: '/images/promo/home-mystery-jar.jpg'
  },
  {
    id: 'gifts-for-girlfriend-under-500',
    slug: 'gifts-for-girlfriend-under-500',
    name: 'Best Jewelry Gifts for Girlfriend Under ₹500',
    tagline: 'Birthday & Anniversary Picks · ₹99 to ₹325 · Waterproof & Skin-Safe',
    description: 'Shop practical, lasting jewellery gifts for your girlfriend or best friend under ₹500: ₹99 adjustable rings, ₹149 nickel-free earrings, ₹199 enamel heart pendants, and ₹299 bracelets. Free prepaid delivery ₹799+ & COD via WhatsApp.',
    image: '/images/promo/home-most-gifted.jpg'
  },
  {
    id: 'rings-under-100',
    slug: 'rings-under-100',
    name: 'Rings Under ₹100',
    tagline: 'All Rings ₹99 · Waterproof Stainless Steel · Adjustable Fit',
    description: 'Shop waterproof, anti-tarnish rings at ₹99 each. Built on skin-safe nickel-free stainless steel so they never turn fingers green. Save 15% on any 2+ rings.',
    image: '/images/promo/home-rings.jpg'
  },
  {
    id: 'korean-jewellery',
    slug: 'korean-jewellery',
    name: 'Korean Aesthetic Anti-Tarnish Jewellery',
    tagline: 'Seoul-Inspired Dainty Rings & Earrings · Starting at ₹99 · Waterproof',
    description: 'Shop waterproof Korean aesthetic anti-tarnish rings (₹99), floral enamel drop earrings, pavé swan studs, and delicate heart pendants in India. Hypoallergenic stainless steel with COD & 15% stack savings.',
    image: '/images/promo/home-korean-edit.jpg'
  },
  {
    id: 'anti-tarnish-jewellery',
    slug: 'anti-tarnish-jewellery',
    name: 'Anti-Tarnish Jewellery',
    tagline: '18K Gold Plated · Nickel-Free Stainless Steel · Starting at ₹99',
    description: 'Buy waterproof, sweat-proof anti-tarnish jewellery online in India from ₹99. Hypoallergenic 18K gold plated necklaces, rings, bracelets & earrings on stainless steel, with free prepaid delivery ₹799+, COD via WhatsApp & 7-day size exchanges.',
    image: '/images/promo/hero-poster.jpg'
  },
  {
    id: 'anti-tarnish-jewellery-under-250',
    slug: 'anti-tarnish-jewellery-under-250',
    name: 'Anti-Tarnish Jewellery Under ₹250',
    tagline: 'Starting at ₹99 · Waterproof & Nickel-Free Budget Edit',
    description: 'Explore affordable anti-tarnish jewellery under ₹250 in India: waterproof rings (₹99), earrings (₹99-₹199), cuffs, and daily wear stainless steel pieces with COD and 24–48h dispatch.',
    image: '/images/promo/home-earrings.jpg'
  },
  {
    id: 'daily-wear-anti-tarnish-jewellery',
    slug: 'daily-wear-anti-tarnish-jewellery',
    name: 'Daily Wear Anti-Tarnish Jewellery',
    tagline: 'Water, Sweat & Office Safe · Stainless Steel',
    description: 'Waterproof anti-tarnish jewellery for daily use in India, built on nickel-free stainless steel to handle handwashing, gym sweat, and monsoon humidity without turning skin green (apply perfume before wearing).',
    image: '/images/promo/home-materials.jpg'
  },
  {
    id: 'anti-tarnish-minimal-rings',
    slug: 'anti-tarnish-minimal-rings',
    name: 'Anti-Tarnish Minimal Rings',
    tagline: 'Starting at ₹99 · 18K Gold Plated & Silver · Waterproof & Nickel-Free',
    description: 'Minimalist anti-tarnish rings from ₹99 crafted in nickel-free stainless steel with 18K gold plated or silver finish. Daily rings for women that never turn fingers green.',
    image: '/images/promo/home-rings.jpg'
  },
  {
    id: 'bestsellers',
    slug: 'bestsellers',
    name: 'Bestsellers',
    tagline: 'Most Loved Pieces',
    description: 'Our most coveted anti-tarnish jewellery, adored across thousands of Indian homes for daily wear.',
    image: '/images/promo/hero-poster.jpg'
  },
  {
    id: 'new-arrivals',
    slug: 'new-arrivals',
    name: 'New Arrivals',
    tagline: 'Fresh Drops from Atelier',
    description: 'Discover the newest additions to our permanent anti-tarnish collection, hand-inspected in Vapi.',
    image: '/images/promo/hero-poster.jpg'
  }
];

const DEFAULT_SETTINGS: SiteSettings = {
  shippingChargePaise: 4900,
  freeShippingThresholdPaise: 79900,
  stackDiscountPercent: 15,
  partialCodEnabled: true,
  partialCodAdvancePercent: 30,
  codMaxDiscountPercent: 5,
  prepaidUpiBonusEnabled: true,
  prepaidUpiBonusMinRupees: 25,
  prepaidUpiBonusMaxRupees: 200,
  announcementText: 'FREE EXPRESS DELIVERY ON PREPAID ORDERS ₹799+ · AUTOMATIC 15% OFF ANY 2+ PIECES · HAND-INSPECTED & DISPATCHED FROM VAPI',
  heroHeadline: 'Anti Tarnish Jewellery That Feels Like You.',
  heroTagline: 'Waterproof, sweat-safe anti-tarnish stainless steel jewellery in 18K gold plated & silver finishes. Hand-inspected and dispatched from Vapi.',
  heroImage: '/images/promo/hero-poster.jpg',
  categoryImages: {
    rings: '/images/promo/home-rings.jpg',
    bracelets: '/images/promo/home-bracelets.jpg',
    necklaces: '/images/promo/home-necklaces.jpg',
    earrings: '/images/promo/home-earrings.jpg',
    bangles: '/images/promo/home-bracelets.jpg',
    'gift-hampers': '/images/promo/home-gift-hampers.jpg',
    gifts: '/images/promo/home-most-gifted.jpg',
    'birthday-gift-hampers': '/images/promo/home-gift-hampers.jpg',
    'best-friend-gift-hampers': '/images/promo/home-gift-hampers.jpg',
    'gift-sets': '/images/promo/home-most-gifted.jpg',
    bestsellers: '/images/promo/hero-poster.jpg',
    'new-arrivals': '/images/promo/hero-poster.jpg',
    'mystery-jewellery-jar': '/images/promo/home-mystery-jar.jpg'
  },
  cloudinaryCloudName: '',
  cloudinaryUploadPreset: '',
  razorpayKeyId: '',
  razorpayKeySecret: '',
  googleClientId: '',
  enableSocialProofToast: true,
  creatorDefaultMarginPercent: 50,
  stackStudioEnabledProducts: [
    'aura-herringbone-snake-chain',
    'elysian-croissant-dome-ring',
    'serene-molten-pearl-pendant',
    'solace-chunky-link-chain-bracelet',
    'chloe-sculptural-ribbed-huggies',
    'vesta-twisted-cable-kada-bangle',
    'mira-dual-bezel-solitaire-ring'
  ],
  categories: DEFAULT_CATEGORIES_DATA
};

const DEFAULT_COUPONS: AdminCoupon[] = [
  {
    id: 'coup-1',
    code: 'FIRSTBUY',
    flatDiscountPaise: 20000,
    minOrderPaise: 249900,
    isActive: true,
    description: 'Flat ₹200 OFF on orders above ₹2,499'
  },
  {
    id: 'coup-2',
    code: 'SATVA10',
    discountPercent: 10,
    minOrderPaise: 0,
    isActive: true,
    description: '10% OFF on all fine anti-tarnish jewellery'
  },
  {
    id: 'coup-3',
    code: 'FESTIVE15',
    discountPercent: 15,
    minOrderPaise: 299900,
    isActive: true,
    description: '15% Privilege savings on festive orders above ₹2,999'
  },
  {
    id: 'coup-welcome-15-free',
    code: 'WELCOME15FREE',
    discountPercent: 15,
    minOrderPaise: 0,
    freeShipping: true,
    firstOrderOnly: true,
    isActive: true,
    description: '15% OFF + Free Express Delivery on your first purchase'
  },
  {
    id: 'coup-stay-10',
    code: 'STAY10',
    discountPercent: 10,
    minOrderPaise: 0,
    isActive: true,
    description: 'Instant 10% OFF Checkout Save Privilege (Prepaid)'
  },
  {
    id: 'coup-stay-5',
    code: 'STAY5',
    discountPercent: 5,
    minOrderPaise: 0,
    isActive: true,
    description: '5% OFF Cart Recovery Offer (Max COD Abandonment Cap)'
  }
];

const DEFAULT_ORDERS: AdminOrder[] = [
  {
    id: 'ord-1',
    orderNumber: 'SAT-2026-784912',
    createdAt: '2026-11-14T10:30:00Z',
    customerName: 'Priya Sharma',
    email: 'priya.sharma@gmail.com',
    phone: '+91 90167 03180',
    address: 'Flat 402, Green Glen Layout, Bellandur',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560103',
    items: [
      {
        name: 'Aura Herringbone Snake Chain',
        quantity: 1,
        pricePaise: 169900,
        image: '/images/promo/home-necklaces.jpg'
      }
    ],
    subtotalPaise: 169900,
    shippingPaise: 0,
    discountPaise: 0,
    totalPaise: 169900,
    paymentMethod: 'UPI (Google Pay via Razorpay)',
    paymentStatus: 'PAID',
    fulfillmentStatus: 'DISPATCHED',
    courierPartner: 'BlueDart Air Express',
    trackingNumber: 'BLR-892147321'
  },
  {
    id: 'ord-2',
    orderNumber: 'SAT-2026-641029',
    createdAt: '2026-11-15T08:15:00Z',
    customerName: 'Sneha Patel',
    email: 'sneha.patel@yahoo.com',
    phone: '+91 97123 88410',
    address: '12 Shantiniketan Bungalows, Satellite',
    city: 'Ahmedabad',
    state: 'Gujarat',
    pincode: '380015',
    items: [
      {
        name: 'Elysian Croissant Dome Ring',
        quantity: 1,
        pricePaise: 129900,
        image: '/images/promo/home-rings.jpg'
      },
      {
        name: 'Chloe Sculptural Ribbed Huggies',
        quantity: 1,
        pricePaise: 89900,
        image: '/images/promo/home-earrings.jpg'
      }
    ],
    subtotalPaise: 219800,
    shippingPaise: 0,
    discountPaise: 0,
    totalPaise: 219800,
    paymentMethod: 'Credit Card (HDFC via Razorpay)',
    paymentStatus: 'PAID',
    fulfillmentStatus: 'PACKING_AT_VAPI',
    courierPartner: 'Delhivery Prime',
    trackingNumber: 'DEL-39102451'
  },
  {
    id: 'ord-3',
    orderNumber: 'SAT-2026-519283',
    createdAt: '2026-11-15T11:45:00Z',
    customerName: 'Ananya Sen',
    email: 'ananya.sen@gmail.com',
    phone: '+91 99031 22849',
    address: '44 Salt Lake Sector V',
    city: 'Kolkata',
    state: 'West Bengal',
    pincode: '700091',
    items: [
      {
        name: 'The Golden Hour Gifting Capsule',
        quantity: 1,
        pricePaise: 349900,
        image: '/images/promo/home-most-gifted.jpg'
      }
    ],
    subtotalPaise: 349900,
    shippingPaise: 0,
    discountPaise: 20000,
    totalPaise: 329900,
    paymentMethod: 'UPI (PhonePe via Razorpay)',
    paymentStatus: 'PAID',
    fulfillmentStatus: 'VERIFIED'
  }
];

const DEFAULT_CLAIMS: DamageClaim[] = [
  {
    id: 'claim-1',
    orderNumber: 'SAT-2026-000098',
    customerName: 'Rhea Kapoor',
    phone: '+91 98111 23456',
    submissionDate: '2026-11-13',
    videoProofUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
    description: 'Outer carton crushed in transit by courier. Unboxing video shows broken earring post.',
    status: 'REPLACEMENT_APPROVED'
  }
];

// LocalStorage Keys
const ORDERS_KEY = 'satvastones_admin_orders';
const CLAIMS_KEY = 'satvastones_admin_claims';
const PRODUCTS_KEY = 'satvastones_admin_products';
const COUPONS_KEY = 'satvastones_admin_coupons';
const SETTINGS_KEY = 'satvastones_site_settings';

// Centralized helper to retrieve the authenticated session token from either storage
export function getAdminToken(): string {
  if (typeof window === 'undefined') return '';
  return (
    (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('satvastones_admin_token') : null) ||
    (typeof localStorage !== 'undefined' ? localStorage.getItem('satvastones_admin_token') : null) ||
    ''
  );
}

// ==========================================
// 1. ORDERS ENGINE
// ==========================================
export function getAdminOrders(): AdminOrder[] {
  if (typeof window === 'undefined') return [];
  const stored = localStorage.getItem(ORDERS_KEY);
  if (stored === null) {
    return [];
  }
  try {
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const getOrders = getAdminOrders;

export function saveAdminOrders(orders: AdminOrder[]): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(ORDERS_KEY, JSON.stringify(orders));
  window.dispatchEvent(new CustomEvent('satvastones:orders_updated', { detail: orders }));
}

export function addAdminOrder(order: AdminOrder): void {
  const current = getAdminOrders();
  const updated = [order, ...current];
  saveAdminOrders(updated);
}

export function updateOrderStatus(
  orderNumber: string,
  newStatus: AdminOrder['fulfillmentStatus'],
  courier?: string,
  tracking?: string
): void {
  const orders = getAdminOrders();
  const updated = orders.map((o) => {
    if (o.orderNumber === orderNumber) {
      return {
        ...o,
        fulfillmentStatus: newStatus,
        ...(courier ? { courierPartner: courier } : {}),
        ...(tracking ? { trackingNumber: tracking } : {})
      };
    }
    return o;
  });
  saveAdminOrders(updated);
}

export async function deleteAdminOrder(orderNumber: string): Promise<boolean> {
  const orders = getAdminOrders();
  const updated = orders.filter((o) => o.orderNumber !== orderNumber);
  saveAdminOrders(updated);

  // Sync deletion permanently to Cloudflare D1
  if (typeof window !== 'undefined') {
    const token = getAdminToken();
    try {
      const res = await fetch(`/api/orders?orderNumber=${encodeURIComponent(orderNumber)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`
        },
        credentials: 'include'
      });
      return res.ok;
    } catch (err) {
      console.warn('Order delete D1 sync error:', err);
      return false;
    }
  }
  return true;
}

export function findOrderByRef(ref: string): AdminOrder | null {
  const q = ref.trim().toUpperCase();
  const orders = getAdminOrders();
  return (
    orders.find(
      (o) =>
        o.orderNumber.toUpperCase() === q ||
        (o.trackingNumber && o.trackingNumber.toUpperCase() === q) ||
        o.phone.replace(/[^0-9]/g, '').includes(q.replace(/[^0-9]/g, '')) ||
        o.email.toUpperCase() === q
    ) || null
  );
}

// ==========================================
// 2. PRODUCTS & INVENTORY CRUD
// ==========================================
function productToAdmin(p: Product): AdminProduct {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    sku: p.sku,
    category: p.category,
    pricePaise: p.pricePaise,
    compareAtPricePaise: p.compareAtPricePaise,
    headline: p.headline,
    image: p.images?.[0]?.url || '',
    inStock: p.inStock,
    material: p.material,
    finish: p.finish,
    description: p.description,
    gallery: (p.images || []).map((img) => img.url),
    collection: p.collection || '',
    dimensions: p.dimensions || '',
    weightGrams: p.weightGrams,
    careInstructions: p.careInstructions || [],
    warranty: p.warranty,
    isBestseller: Boolean(p.isBestseller),
    isNewArrival: Boolean(p.isNewArrival),
    isPublished: true,
    rating: p.rating,
    reviewCount: p.reviewCount
  };
}

export function getAdminProducts(): AdminProduct[] {
  if (typeof window === 'undefined') {
    return PRODUCTS.map(productToAdmin);
  }

  const stored = localStorage.getItem(PRODUCTS_KEY);
  if (stored !== null) {
    try {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) return parsed;
    } catch (_) {}
  }

  // No cache yet: nothing is invented. The catalogue is fetched from /api/products
  // by syncProductsFromCloudflare(), which is the single source of truth.
  return [];
}

export function saveAdminProducts(products: AdminProduct[]): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(PRODUCTS_KEY, JSON.stringify(products));
  window.dispatchEvent(new CustomEvent('satvastones:products_updated', { detail: products }));
}

export async function addAdminProduct(product: AdminProduct): Promise<boolean> {
  const current = getAdminProducts();
  const updated = [product, ...current];
  saveAdminProducts(updated);

  // Sync to Cloudflare D1
  if (typeof window !== 'undefined') {
    const token = getAdminToken();
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        credentials: 'include',
        body: JSON.stringify(product)
      });
      return res.ok;
    } catch (err) {
      console.warn('Product D1 sync error:', err);
      return false;
    }
  }
  return true;
}

export async function updateAdminProduct(product: AdminProduct): Promise<boolean> {
  const current = getAdminProducts();
  const updated = current.map((p) => (p.id === product.id ? product : p));
  saveAdminProducts(updated);

  // Sync to Cloudflare D1
  if (typeof window !== 'undefined') {
    const token = getAdminToken();
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        credentials: 'include',
        body: JSON.stringify(product)
      });
      return res.ok;
    } catch (err) {
      console.warn('Product D1 sync error:', err);
      return false;
    }
  }
  return true;
}

export async function deleteAdminProduct(productId: string): Promise<boolean> {
  const current = getAdminProducts();
  const updated = current.filter((p) => p.id !== productId);
  saveAdminProducts(updated);

  // Sync to Cloudflare D1
  if (typeof window !== 'undefined') {
    const token = getAdminToken();
    try {
      const res = await fetch(`/api/products?id=${encodeURIComponent(productId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`
        },
        credentials: 'include'
      });
      return res.ok;
    } catch (err) {
      console.warn('Product delete D1 sync error:', err);
      return false;
    }
  }
  return true;
}

export async function syncProductsFromCloudflare(): Promise<AdminProduct[]> {
  try {
    const res = await fetch('/api/products', { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Catalogue API responded ${res.status}`);
    const data = await res.json();
    if (data?.success && Array.isArray(data.products)) {
      const adminFormat: AdminProduct[] = data.products.map((p: any) => {
        const galleryUrls = Array.isArray(p.images)
          ? p.images.map((img: any) => (typeof img === 'string' ? img : img.url)).filter(Boolean)
          : Array.isArray(p.gallery)
            ? p.gallery.filter(Boolean)
            : [];
        const heroImage = p.image || p.imageUrl || galleryUrls[0] || '';
        return {
        id: p.id,
        name: p.name,
        slug: p.slug,
        sku: p.sku || `SAT-${p.id}`,
        category: p.category || 'necklaces',
        pricePaise: Number(p.pricePaise) || 0,
        compareAtPricePaise: p.compareAtPricePaise ? Number(p.compareAtPricePaise) : undefined,
        headline: p.headline || p.name,
        image: heroImage,
        material: p.material || 'Stainless Steel + 18K Gold Plated (Anti-Tarnish)',
        finish: p.finish || 'Mirror Polished',
        inStock: p.inStock !== false,
        description: p.description || '',
        gallery: galleryUrls.filter((url: string) => url !== heroImage),
        collection: p.collection || '',
        dimensions: p.dimensions || '',
        weightGrams: p.weightGrams ?? undefined,
        careInstructions: Array.isArray(p.careInstructions) ? p.careInstructions : [],
        warranty: p.warranty || '',
        stockQuantity: p.stockQuantity ?? undefined,
        lowStockThreshold: p.lowStockThreshold ?? undefined,
        isBestseller: Boolean(p.isBestseller),
        isNewArrival: Boolean(p.isNewArrival),
        isPublished: p.isPublished !== false,
        tags: Array.isArray(p.tags) ? p.tags : [],
        seoTitle: p.seoTitle || '',
        seoDescription: p.seoDescription || '',
        costPaise: Number(p.costPaise) || 0,
        hsnCode: p.hsnCode || '',
        gstRate: Number(p.gstRate) || 3,
        sortOrder: Number(p.sortOrder) || 0,
        variants: Array.isArray(p.variants) ? p.variants : [],
        isDemo: Boolean(p.isDemo),
        rating: Number(p.rating) || 4.9,
        reviewCount: Number(p.reviewCount) || 0
        };
      });
      saveAdminProducts(adminFormat);
      return adminFormat;
    }
  } catch (err) {
    console.warn('Catalogue sync failed:', err);
    window.dispatchEvent(new CustomEvent('satvastones:catalog_error', { detail: String(err) }));
  }
  return getAdminProducts();
}

/**
 * Removes the seeded demo catalogue. Keeps every product the owner created.
 * Works against the edge API first, then mirrors the change locally.
 */
export async function removeDemoProducts(): Promise<{ ok: boolean; removed: number; message: string }> {
  const local = getAdminProducts();
  const demoIds = new Set(local.filter((p) => p.isDemo).map((p) => p.id));

  try {
    const res = await fetch('/api/products/demo', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${getAdminToken()}` },
      credentials: 'include'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      return { ok: false, removed: 0, message: data.error || `Catalogue API responded ${res.status}` };
    }
    saveAdminProducts(getAdminProducts().filter((p) => !p.isDemo));
    return { ok: true, removed: Number(data.removed) || demoIds.size, message: 'Demo catalogue removed.' };
  } catch (err: any) {
    return { ok: false, removed: 0, message: err?.message || 'Could not reach the catalogue API.' };
  }
}

export function toggleAdminProductStock(productId: string): void {
  const current = getAdminProducts();
  const updated = current.map((p) => (p.id === productId ? { ...p, inStock: !p.inStock } : p));
  saveAdminProducts(updated);
}

// ==========================================
// 3. COUPONS CRUD
// ==========================================
export function getAdminCoupons(): AdminCoupon[] {
  if (typeof window === 'undefined') return DEFAULT_COUPONS;
  const stored = localStorage.getItem(COUPONS_KEY);
  if (stored === null) {
    // Match the edge API: a catalogue with no saved coupons still honours the
    // three launch offers, so the storefront discount field works out of the box.
    return DEFAULT_COUPONS;
  }
  try {
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed : DEFAULT_COUPONS;
  } catch {
    return DEFAULT_COUPONS;
  }
}

export function saveAdminCoupons(coupons: AdminCoupon[]): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(COUPONS_KEY, JSON.stringify(coupons));
  window.dispatchEvent(new CustomEvent('satvastones:coupons_updated', { detail: coupons }));
}

export function addAdminCoupon(coupon: AdminCoupon): void {
  const current = getAdminCoupons();
  const updated = [coupon, ...current];
  saveAdminCoupons(updated);

  // Sync to Cloudflare D1
  if (typeof window !== 'undefined') {
    const token = getAdminToken();
    fetch('/api/coupons', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      credentials: 'include',
      body: JSON.stringify(coupon)
    }).catch((err) => console.warn('Coupon D1 sync error:', err));
  }
}

export function updateAdminCoupon(coupon: AdminCoupon): void {
  const current = getAdminCoupons();
  const updated = current.map((c) => (c.id === coupon.id ? coupon : c));
  saveAdminCoupons(updated);

  // Sync to Cloudflare D1
  if (typeof window !== 'undefined') {
    const token = getAdminToken();
    fetch('/api/coupons', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      credentials: 'include',
      body: JSON.stringify(coupon)
    }).catch((err) => console.warn('Coupon D1 sync error:', err));
  }
}

export async function deleteAdminCoupon(couponId: string): Promise<boolean> {
  const current = getAdminCoupons();
  const updated = current.filter((c) => c.id !== couponId);
  saveAdminCoupons(updated);

  // Sync to Cloudflare D1
  if (typeof window !== 'undefined') {
    const token = getAdminToken();
    try {
      const res = await fetch(`/api/coupons?id=${encodeURIComponent(couponId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`
        },
        credentials: 'include'
      });
      return res.ok;
    } catch (err) {
      console.warn('Coupon delete D1 sync error:', err);
      return false;
    }
  }
  return true;
}

export function toggleCouponActive(couponId: string): void {
  const current = getAdminCoupons();
  const updated = current.map((c) => (c.id === couponId ? { ...c, isActive: !c.isActive } : c));
  saveAdminCoupons(updated);

  const toggled = updated.find((c) => c.id === couponId);
  if (toggled && typeof window !== 'undefined') {
    const token = getAdminToken();
    fetch('/api/coupons', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      credentials: 'include',
      body: JSON.stringify(toggled)
    }).catch((err) => console.warn('Coupon toggle D1 sync error:', err));
  }
}

export async function syncCouponsFromCloudflare(): Promise<AdminCoupon[]> {
  try {
    const res = await fetch('/api/coupons');
    const data = await res.json();
    if (data?.success && Array.isArray(data.coupons)) {
      saveAdminCoupons(data.coupons);
      return data.coupons;
    }
  } catch (_) {}
  return getAdminCoupons();
}

export function validateCouponCode(
  code: string,
  subtotalPaise: number,
  totalQty = 1
): {
  valid: boolean;
  discountPaise: number;
  freeShipping?: boolean;
  overrideStackDiscount?: boolean;
  needsMorePieces?: number;
  message: string;
  coupon?: AdminCoupon;
} {
  const coupons = getAdminCoupons();
  const normalized = code.trim().toUpperCase();
  const match =
    coupons.find((c) => c.code.toUpperCase() === normalized && c.isActive) ||
    DEFAULT_COUPONS.find((c) => c.code.toUpperCase() === normalized && c.isActive);

  if (!match) {
    return {
      valid: false,
      discountPaise: 0,
      freeShipping: false,
      overrideStackDiscount: false,
      message: 'Invalid or expired coupon code. Try FIRSTBUY or SATVA10'
    };
  }

  const minPieces = Math.max(1, Number(match.minPieces || 1));
  if (totalQty < minPieces) {
    const remaining = minPieces - Math.max(0, totalQty);
    const offerText = match.discountPercent ? ` (${match.discountPercent}% OFF)` : '';
    return {
      valid: false,
      discountPaise: 0,
      freeShipping: false,
      overrideStackDiscount: false,
      needsMorePieces: remaining,
      coupon: match,
      message: `Add ${remaining} more ${remaining === 1 ? 'piece' : 'pieces'} (min ${minPieces} pcs) to activate ${match.code}${offerText}.`
    };
  }

  if (match.minOrderPaise && subtotalPaise < match.minOrderPaise) {
    const minRupees = Math.round(match.minOrderPaise / 100);
    return {
      valid: false,
      discountPaise: 0,
      freeShipping: false,
      overrideStackDiscount: false,
      coupon: match,
      message: `Minimum order of ₹${minRupees.toLocaleString('en-IN')} required for coupon ${match.code}.`
    };
  }

  let discount = 0;
  if (match.discountPercent) {
    discount = Math.round((subtotalPaise * (match.discountPercent / 100)) / 100) * 100;
  } else if (match.flatDiscountPaise) {
    discount = Math.min(subtotalPaise, match.flatDiscountPaise);
  }

  const freeShipping = Boolean(match.freeShipping || normalized === 'WELCOME15FREE');
  const overrideStackDiscount = Boolean(match.overrideStackDiscount || match.isCreatorCoupon);

  return {
    valid: true,
    discountPaise: discount,
    freeShipping,
    overrideStackDiscount,
    message: match.description || `Coupon ${match.code} applied successfully!`,
    coupon: match
  };
}

// ==========================================
// 4. SITE SETTINGS & PRICING CONFIG
// ==========================================
const isMockUnsplashUrl = (url: unknown): boolean =>
  typeof url === 'string' && /images\.unsplash\.com|unsplash\.com/i.test(url);

function defaultCategoryImageForSlug(slug: string): string {
  const fromDef = DEFAULT_CATEGORIES_DATA.find((c) => c.slug === slug)?.image;
  return fromDef || DEFAULT_SETTINGS.categoryImages[slug] || '/images/promo/hero-poster.jpg';
}

function mergeCategoriesWithDefaults(savedCategories: unknown, savedImages?: Record<string, string>): CategoryDetail[] {
  const savedList = Array.isArray(savedCategories) ? (savedCategories as CategoryDetail[]) : [];
  const merged: CategoryDetail[] = [];
  const seen = new Set<string>();

  for (const cat of savedList) {
    if (!cat?.slug || seen.has(cat.slug)) continue;
    seen.add(cat.slug);
    const rawOverride = savedImages?.[cat.slug];
    const cleanOverride = rawOverride && !isMockUnsplashUrl(rawOverride) ? rawOverride : '';
    const cleanCatImg = cat.image && !isMockUnsplashUrl(cat.image) ? cat.image : '';
    const finalImg = cleanCatImg || cleanOverride || defaultCategoryImageForSlug(cat.slug);
    merged.push({ ...cat, image: finalImg });
  }
  for (const def of DEFAULT_CATEGORIES_DATA) {
    if (seen.has(def.slug)) continue;
    seen.add(def.slug);
    const rawOverride = savedImages?.[def.slug];
    const cleanOverride = rawOverride && !isMockUnsplashUrl(rawOverride) ? rawOverride : '';
    merged.push(cleanOverride ? { ...def, image: cleanOverride } : { ...def });
  }
  return merged;
}

function sanitizeCategoryImagesMap(rawMap: unknown): Record<string, string> {
  const result: Record<string, string> = { ...DEFAULT_SETTINGS.categoryImages };
  if (rawMap && typeof rawMap === 'object') {
    for (const [slug, url] of Object.entries(rawMap as Record<string, unknown>)) {
      if (typeof url === 'string' && url.trim() && !isMockUnsplashUrl(url)) {
        result[slug] = url.trim();
      }
    }
  }
  return result;
}

export function getSiteSettings(): SiteSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  const stored = localStorage.getItem(SETTINGS_KEY);
  if (!stored) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(DEFAULT_SETTINGS));
    return DEFAULT_SETTINGS;
  }
  try {
    const parsed = JSON.parse(stored);
    let changed = false;

    // Strip any legacy mock Unsplash URLs cached in localStorage
    if (!parsed.heroImage || isMockUnsplashUrl(parsed.heroImage)) {
      parsed.heroImage = DEFAULT_SETTINGS.heroImage;
      changed = true;
    }

    const sanitizedImages = sanitizeCategoryImagesMap(parsed.categoryImages);
    if (JSON.stringify(sanitizedImages) !== JSON.stringify(parsed.categoryImages || {})) {
      parsed.categoryImages = sanitizedImages;
      changed = true;
    }

    if (parsed.categories && Array.isArray(parsed.categories)) {
      parsed.categories = parsed.categories.map((c: any) => {
        if (c?.image && isMockUnsplashUrl(c.image)) {
          changed = true;
          return { ...c, image: defaultCategoryImageForSlug(c.slug) };
        }
        return c;
      });
    }

    const mergedCategories = mergeCategoriesWithDefaults(parsed.categories, parsed.categoryImages);
    if (!parsed.categories || mergedCategories.length !== parsed.categories.length) {
      changed = true;
    }

    const merged = { ...DEFAULT_SETTINGS, ...parsed, categoryImages: sanitizedImages, categories: mergedCategories };
    if (changed) {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
    }
    return merged;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSiteSettings(settings: SiteSettings): void {
  void saveSiteSettingsAsync(settings);
}

export async function saveSiteSettingsAsync(settings: SiteSettings): Promise<boolean> {
  if (typeof window === 'undefined') return true;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  window.dispatchEvent(new CustomEvent('satvastones:settings_updated', { detail: settings }));

  // Sync to Cloudflare D1
  const token = getAdminToken();
  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      credentials: 'include',
      body: JSON.stringify(settings)
    });
    return res.ok;
  } catch (err) {
    console.warn('Settings D1 sync error:', err);
    return false;
  }
}

export async function syncSiteSettingsFromCloudflare(): Promise<SiteSettings> {
  try {
    const res = await fetch('/api/settings');
    const data = await res.json();
    if (data?.success && data.settings) {
      const sanitizedHero =
        data.settings.heroImage && !isMockUnsplashUrl(data.settings.heroImage)
          ? data.settings.heroImage
          : DEFAULT_SETTINGS.heroImage;
      const sanitizedImages = sanitizeCategoryImagesMap(data.settings.categoryImages);
      const mergedCategories = mergeCategoriesWithDefaults(
        data.settings.categories,
        sanitizedImages
      );
      const merged = {
        ...getSiteSettings(),
        ...data.settings,
        heroImage: sanitizedHero,
        categoryImages: sanitizedImages,
        categories: mergedCategories
      };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
      window.dispatchEvent(new CustomEvent('satvastones:settings_updated', { detail: merged }));
      return merged;
    }
  } catch (_) {}
  return getSiteSettings();
}

export function updateAdminCategory(slug: string, details: Partial<CategoryDetail>): void {
  void updateAdminCategoryAsync(slug, details);
}

export async function updateAdminCategoryAsync(slug: string, details: Partial<CategoryDetail>): Promise<boolean> {
  const settings = getSiteSettings();
  const currentCats = mergeCategoriesWithDefaults(settings.categories, settings.categoryImages);
  const exists = currentCats.some((c) => c.slug === slug);
  const updatedCategories = exists
    ? currentCats.map((cat) => (cat.slug === slug ? { ...cat, ...details } : cat))
    : [
        ...currentCats,
        {
          id: slug,
          slug,
          name: details.name || slug,
          tagline: details.tagline || '',
          description: details.description || '',
          image: details.image || ''
        }
      ];
  const updatedImages = { ...settings.categoryImages };
  if (details.image !== undefined) {
    updatedImages[slug] = details.image;
  }
  return saveSiteSettingsAsync({
    ...settings,
    categories: updatedCategories,
    categoryImages: updatedImages
  });
}

export function toggleStackStudioProduct(productId: string): void {
  const settings = getSiteSettings();
  const current = settings.stackStudioEnabledProducts || [];
  const exists = current.includes(productId);
  const updated = exists ? current.filter((id) => id !== productId) : [...current, productId];
  saveSiteSettings({
    ...settings,
    stackStudioEnabledProducts: updated
  });
}

export function updateCloudinaryConfig(cloudName: string, uploadPreset: string): void {
  const settings = getSiteSettings();
  saveSiteSettings({
    ...settings,
    cloudinaryCloudName: cloudName,
    cloudinaryUploadPreset: uploadPreset
  });
}

// ==========================================
// 5. 360° VIDEO CLAIMS
// ==========================================
export function getDamageClaims(): DamageClaim[] {
  if (typeof window === 'undefined') return DEFAULT_CLAIMS;
  const stored = localStorage.getItem(CLAIMS_KEY);
  if (!stored) {
    localStorage.setItem(CLAIMS_KEY, JSON.stringify(DEFAULT_CLAIMS));
    return DEFAULT_CLAIMS;
  }
  try {
    return JSON.parse(stored);
  } catch {
    return DEFAULT_CLAIMS;
  }
}

export function saveDamageClaims(claims: DamageClaim[]): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(CLAIMS_KEY, JSON.stringify(claims));
}

export function updateClaimStatus(claimId: string, status: DamageClaim['status']): void {
  const claims = getDamageClaims();
  const updated = claims.map((c) => (c.id === claimId ? { ...c, status } : c));
  saveDamageClaims(updated);
}
