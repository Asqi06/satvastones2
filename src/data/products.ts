import type { Product } from '../types/ecommerce';

export function formatPrice(paise: number): string {
  const rupees = Math.round(paise / 100);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  }).format(rupees);
}

export const PRODUCTS: Product[] = [
  {
    id: 'prod-001',
    name: 'Aura Herringbone Snake Chain',
    slug: 'aura-herringbone-snake-chain',
    sku: 'SAT-NK-001',
    category: 'necklaces',
    collection: 'everyday-luxury',
    headline: 'Silky smooth liquid gold finish that lays flush against your collarbone',
    description: 'The Aura Snake Chain pairs smooth flat-link drape with clean everyday styling. Hand-checked in Vapi in a polished gold-tone finish; keep away from water, sweat, and perfume. No material, colour, or shine guarantee.',
    material: 'Everyday Gold-Tone Fashion Metal',
    finish: 'High Polish Liquid Gleam',
    dimensions: '40cm length + 5cm extender chain (3mm width)',
    weightGrams: 8.4,
    careInstructions: [
      'Remove before bathing, swimming, workouts, or heavy sweat',
      'Apply perfume, deodorant, and sanitizer before wearing so sprays stay off the finish',
      'Wipe dry and store in the included drawstring pouch'
    ],
    warranty: 'Free Transit Replacement & 7-Day Size Exchange',
    pricePaise: 34900,
    compareAtPricePaise: 49900,
    rating: 0,
    reviewCount: 0,
    isBestseller: true,
    isNewArrival: false,
    inStock: true,
    images: [
      {
        url: '/images/promo/home-necklaces.jpg',
        alt: 'Aura Herringbone Snake Chain in warm gold tone on minimalist background',
        isPrimary: true
      },
      {
        url: '/images/promo/home-materials.jpg',
        alt: 'Aura Herringbone Chain macro clasp and link details'
      }
    ]
  },
  {
    id: 'prod-002',
    name: 'Elysian Croissant Dome Ring',
    slug: 'elysian-croissant-dome-ring',
    sku: 'SAT-RG-002',
    category: 'rings',
    collection: 'sculpted-forms',
    headline: 'French vintage inspired ribbed croissant silhouette with organic curves',
    description: 'Fluted contours that catch light from every angle. The Elysian Ring delivers substantial presence with a hollowed comfort-fit interior so you can wear it continuously without finger fatigue.',
    material: 'Everyday Gold-Tone Fashion Metal',
    finish: 'Micro-ribbed satin and mirror contrast',
    dimensions: 'Band width 7mm tapered to 4mm at base',
    weightGrams: 5.2,
    careInstructions: [
      'Keep away from water, sweat, sanitizer, and perfume to preserve the finish',
      'Store in individual SatvaStones pouch when not worn'
    ],
    warranty: 'Free Transit Replacement & 7-Day Size Exchange',
    pricePaise: 14900,
    compareAtPricePaise: 19900,
    rating: 0,
    reviewCount: 0,
    isBestseller: true,
    isNewArrival: false,
    inStock: true,
    images: [
      {
        url: '/images/promo/home-rings.jpg',
        alt: 'Elysian Croissant Dome Ring in golden sunlight',
        isPrimary: true
      },
      {
        url: '/images/promo/home-materials.jpg',
        alt: 'Elysian Croissant Ring side view'
      }
    ]
  },
  {
    id: 'prod-003',
    name: 'Serene Molten Pearl Pendant',
    slug: 'serene-molten-pearl-pendant',
    sku: 'SAT-NK-003',
    category: 'necklaces',
    collection: 'coastal-memories',
    headline: 'Organic freeform Baroque freshwater pearl cradled in molten golden bezel',
    description: 'Each natural freshwater pearl is distinct. Set inside an intentionally irregular organic rim, suspended from a delicate rope chain that glimmers subtly.',
    material: 'Faux Pearl Accent + Everyday Gold-Tone Metal',
    finish: 'Organic Molten Gold-Tone Texture',
    dimensions: '45cm + 5cm extender; Pearl ~10-12mm',
    weightGrams: 6.8,
    careInstructions: [
      'Avoid spraying perfume directly onto the natural pearl or gold bezel',
      'Gently wipe with soft cloth after daily wear'
    ],
    warranty: 'Free Transit Replacement & 7-Day Size Exchange',
    pricePaise: 29900,
    compareAtPricePaise: 39900,
    rating: 0,
    reviewCount: 0,
    isBestseller: true,
    isNewArrival: true,
    inStock: true,
    images: [
      {
        url: '/images/promo/home-necklaces.jpg',
        alt: 'Serene Molten Pearl Pendant hanging elegantly',
        isPrimary: true
      },
      {
        url: '/images/promo/home-most-gifted.jpg',
        alt: 'Close-up of pearl surface and molten gold frame'
      }
    ]
  },
  {
    id: 'prod-004',
    name: 'Solace Chunky Link Chain Bracelet',
    slug: 'solace-chunky-link-chain-bracelet',
    sku: 'SAT-BR-004',
    category: 'bracelets',
    collection: 'modern-architect',
    headline: 'Substantial interlocking oval links with secure custom lobster lock',
    description: 'A confident everyday staple. Balances clean lines with bold proportions. Heavy enough to feel luxurious, yet engineered with hollow-core steel links to remain comfortable all day.',
    material: 'Everyday Gold-Tone Fashion Metal',
    finish: 'Mirror Polished',
    dimensions: '17cm length + 3cm extender',
    weightGrams: 11.5,
    careInstructions: [
      'Keep away from water, sweat, and sprays; wipe dry after wear',
      'Store dry in the included SatvaStones pouch'
    ],
    warranty: 'Free Transit Replacement & 7-Day Size Exchange',
    pricePaise: 24900,
    compareAtPricePaise: 34900,
    rating: 0,
    reviewCount: 0,
    isBestseller: true,
    isNewArrival: false,
    inStock: true,
    images: [
      {
        url: '/images/promo/home-bracelets.jpg',
        alt: 'Solace Chunky Link Chain Bracelet lying on warm stone',
        isPrimary: true
      },
      {
        url: '/images/promo/home-stack-studio.jpg',
        alt: 'Solace Bracelet clasp detail'
      }
    ]
  },
  {
    id: 'prod-005',
    name: 'Chloe Sculptural Ribbed Huggies',
    slug: 'chloe-sculptural-ribbed-huggies',
    sku: 'SAT-ER-005',
    category: 'earrings',
    collection: 'sculpted-forms',
    headline: 'Snug-fitting chunky huggie hoops with satisfying click-lock closure',
    description: 'Designed to wear through busy days in India. The Chloe Huggies feature an ergonomic curved post that slides smoothly through pierced lobes and snaps shut securely.',
    material: 'Everyday Gold-Tone Fashion Metal',
    finish: 'Fluted Ribbon Polish',
    dimensions: '14mm outer diameter, 6mm width',
    weightGrams: 4.1,
    careInstructions: [
      'Wipe posts gently after wear and store dry in your pouch',
      'Spray perfume and hairspray before wearing'
    ],
    warranty: 'Free Transit Damage Replacement (48h Unboxing Video)',
    pricePaise: 14900,
    compareAtPricePaise: 19900,
    rating: 0,
    reviewCount: 0,
    isBestseller: true,
    isNewArrival: false,
    inStock: true,
    images: [
      {
        url: '/images/promo/home-earrings.jpg',
        alt: 'Chloe Sculptural Ribbed Huggie Earrings pair',
        isPrimary: true
      },
      {
        url: '/images/promo/home-journal.jpg',
        alt: 'Chloe Huggies hinge mechanism macro'
      }
    ]
  },
  {
    id: 'prod-006',
    name: 'Vesta Twisted Cable Kada Bangle',
    slug: 'vesta-twisted-cable-kada-bangle',
    sku: 'SAT-BG-006',
    category: 'bangles',
    collection: 'heritage-reimagined',
    headline: 'Architectural twisted rope motif with rounded finial ends',
    description: 'A contemporary Indian staple. Easily slip on and adjust to your wrist size. Strong shape retention that will not deform with regular wear.',
    material: 'Everyday Gold-Tone Fashion Metal',
    finish: 'Braided Cable High Gloss',
    dimensions: '60mm internal diameter (flexible fit)',
    weightGrams: 14.2,
    careInstructions: [
      'Adjust gently by pressing inwards or outwards',
      'Keep away from water, sweat, perfume, lotion, and deodorant sprays'
    ],
    warranty: 'Free Transit Replacement & 7-Day Size Exchange',
    pricePaise: 24900,
    compareAtPricePaise: 34900,
    rating: 0,
    reviewCount: 0,
    isBestseller: false,
    isNewArrival: true,
    inStock: true,
    images: [
      {
        url: '/images/promo/home-bracelets.jpg',
        alt: 'Vesta Twisted Cable Kada Bangle styled on cream marble',
        isPrimary: true
      },
      {
        url: '/images/promo/home-stack-studio.jpg',
        alt: 'Vesta Kada finial end detail'
      }
    ]
  },
  {
    id: 'prod-007',
    name: 'Mira Dual Bezel Solitaire Ring',
    slug: 'mira-dual-bezel-solitaire-ring',
    sku: 'SAT-RG-007',
    category: 'rings',
    collection: 'everyday-luxury',
    headline: 'Clean 5A Cubic Zirconia stone held in a low-profile protective bezel',
    description: 'Engineered for active lifestyles. The flush bezel setting ensures the brilliant stone never catches on knit sweaters, hair, or pockets.',
    material: 'Everyday Gold-Tone Metal + Cubic Zirconia Accent',
    finish: 'Polished Gold-Tone',
    dimensions: 'Band 2mm, Bezel 6mm',
    weightGrams: 3.2,
    careInstructions: [
      'Buff gently with a dry soft cloth to keep the stone bright',
      'Keep water, sanitizer, and perfume sprays off the finish'
    ],
    warranty: 'Free Transit Replacement & 7-Day Size Exchange',
    pricePaise: 9900,
    compareAtPricePaise: 14900,
    rating: 0,
    reviewCount: 0,
    isBestseller: false,
    isNewArrival: true,
    inStock: true,
    images: [
      {
        url: '/images/promo/home-rings.jpg',
        alt: 'Mira Dual Bezel Solitaire Ring on soft linen',
        isPrimary: true
      },
      {
        url: '/images/promo/home-materials.jpg',
        alt: 'Mira Ring facet reflection'
      }
    ]
  },
  {
    id: 'prod-008',
    name: 'The Golden Hour Gifting Capsule',
    slug: 'the-golden-hour-gifting-capsule',
    sku: 'SAT-GS-008',
    category: 'gift-sets',
    collection: 'curated-sets',
    headline: 'Our bestselling Aura Snake Chain paired with the Chloe Huggies in a luxury keepsake box',
    description: 'Our signature coordinated pairing. Ships in a velvet-lined chocolate drawer box with satin pull-tab, storage pouch, and custom gifting message.',
    material: 'Everyday Gold-Tone Fashion Metal',
    finish: 'Mirror Polish Ensembles',
    dimensions: 'Necklace 40+5cm, Earrings 14mm',
    weightGrams: 12.5,
    careInstructions: [
      'Keep away from water, sweat, and perfume; wipe dry after wear',
      'Includes 2 individual storage pouches'
    ],
    warranty: 'Free Transit Damage Replacement (48h Unboxing Video)',
    pricePaise: 49900,
    compareAtPricePaise: 64900,
    rating: 0,
    reviewCount: 0,
    isBestseller: true,
    isNewArrival: true,
    inStock: true,
    images: [
      {
        url: '/images/promo/home-most-gifted.jpg',
        alt: 'The Golden Hour Gifting Capsule in luxury presentation box',
        isPrimary: true
      },
      {
        url: '/images/promo/home-mystery-jar.jpg',
        alt: 'Contents of the gifting capsule displayed'
      }
    ]
  },
  {
    id: 'prod-009',
    name: 'The Mystery Jewellery Jar',
    slug: 'the-mystery-jewellery-jar',
    sku: 'SAT-MJ-009',
    category: 'mystery-jewellery-jar',
    collection: 'viral-curations',
    headline: 'Keepsake glass jar packed with curated everyday jewellery essentials',
    description: 'Unbox your curated mix with the SatvaStones Mystery Jewellery Jar. Hand-assembled at our Vapi workshop in Gujarat, each ribbon-tied glass keepsake jar contains wearable everyday jewellery pieces such as adjustable rings, studs, or bracelets. Keep away from water, sweat, and perfume; no material, colour, or shine guarantee.',
    material: 'Mixed Everyday Fashion Jewellery',
    finish: 'Gold-Tone & Silver-Tone Finishes',
    dimensions: 'Keepsake Jar with Individually Pouched Pieces',
    weightGrams: 28.5,
    careInstructions: [
      'Remove before bathing, swimming, or heavy sweat',
      'Spray perfume, deodorant, and sanitizer before wearing',
      'Store pieces in their dedicated pouches'
    ],
    warranty: 'Free Transit Damage Replacement (48h Unboxing Video)',
    pricePaise: 59900,
    compareAtPricePaise: 74900,
    rating: 0,
    reviewCount: 0,
    isBestseller: true,
    isNewArrival: true,
    inStock: true,
    images: [
      {
        url: '/images/promo/home-mystery-jar.jpg',
        alt: 'The Mystery Jewellery Jar by SatvaStones with surprise everyday jewellery pieces',
        isPrimary: true
      },
      {
        url: '/images/promo/home-most-gifted.jpg',
        alt: 'Mystery Jewellery Jar unpackaged pouches and gold-tone everyday jewellery'
      }
    ]
  },
  {
    id: 'prod-010',
    name: 'Royal Heirloom Jewellery Set',
    slug: 'royal-heirloom-anti-tarnish-jewellery-set',
    sku: 'SAT-SET-010',
    category: 'jewellery-set',
    collection: 'curated-sets',
    headline: 'Coordinated 3-piece necklace, bracelet, and huggie set designed for saree styling and daily wear',
    description: 'Pair your everyday wardrobe and traditional Indian sarees with the Royal Heirloom Jewellery Set. This coordinated trio features a flat herringbone chain, an interlocking link bracelet, and comfort-fit fluted huggie earrings in polished gold-tone fashion metal. Keep dry and store in pouches; no material, colour, or shine guarantee.',
    material: 'Everyday Gold-Tone Fashion Metal',
    finish: 'Liquid Gold-Tone Polish',
    dimensions: 'Necklace 40+5cm, Bracelet 17+3cm, Huggies 14mm',
    weightGrams: 24.0,
    careInstructions: [
      'Ideal companion for cotton, organza, and festive silk sarees',
      'Apply perfume and body mist before wearing so sprays stay off the finish',
      'Wipe gently with a dry soft cloth and store in individual pouches'
    ],
    warranty: 'Free Transit Replacement & 7-Day Size Exchange',
    pricePaise: 54900,
    compareAtPricePaise: 74900,
    rating: 0,
    reviewCount: 0,
    isBestseller: true,
    isNewArrival: true,
    inStock: true,
    images: [
      {
        url: '/images/promo/home-stack-studio.jpg',
        alt: 'Royal Heirloom Jewellery Set laid out on fine silk saree',
        isPrimary: true
      },
      {
        url: '/images/promo/home-materials.jpg',
        alt: 'Matching necklace and bracelet details of everyday jewellery set'
      }
    ]
  }
];

export const REVIEWS: any[] = [];
