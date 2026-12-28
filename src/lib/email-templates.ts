// Human-designed D2C editorial email templates for Satvastones Jewellery.
// Visual architecture: crisp white masthead, Satvastones burgundy nav strip,
// soft blush-ivory hero with optional top banner slot, framed bag item card,
// alternating left/right favorites, and 4 rounded workshop proof pills.
// Zero pushy scarcity, zero em dashes, zero AI filler copy.

const SITE_URL = 'https://www.satvastones.in';

export interface EmailCartItem {
  name: string;
  pricePaise: number;
  quantity?: number;
  image?: string;
  slug?: string;
}

export interface EmailFavoriteItem {
  name: string;
  description: string;
  pricePaise: number;
  slug: string;
  image: string;
}

const DEFAULT_FAVORITES: EmailFavoriteItem[] = [
  {
    name: 'TEXT. GOLD HEART RING',
    description: 'Open adjustable band in polished gold-tone finish — neat and bright for everyday styling.',
    pricePaise: 9900,
    slug: 'textured-gold-heart-adjustable-ring',
    image:
      'https://res.cloudinary.com/dqguetjwm/image/upload/f_auto,q_auto,w_280,c_limit/v1796725780/satvastones_catalog/nk99lykh4tzzn1mf0ste.png'
  },
  {
    name: 'CLOVER HEART NECKLACE',
    description: 'Convertible two-way gold-tone pendant made to keep your everyday look polished.',
    pricePaise: 34900,
    slug: 'convertible-clover-heart-gold-necklace',
    image:
      'https://res.cloudinary.com/dqguetjwm/image/upload/f_auto,q_auto,w_280,c_limit/v1796727121/satvastones_catalog/qpvev0m9h7dvw15mdtdu.png'
  },
  {
    name: 'WHITE PEARL STUDS',
    description: 'Lightweight everyday pearl studs priced honestly at ₹99.',
    pricePaise: 9900,
    slug: 'classic-white-pearl-stud-earrings',
    image:
      'https://res.cloudinary.com/dqguetjwm/image/upload/f_auto,q_auto,w_280,c_limit/v1796628955/satvastones_catalog/lfyi1zrjtov0hgiznwog.png'
  }
];

const DEFAULT_PROOF_PILLS: Array<{ badge: string; title: string; body: string }> = [
  {
    badge: '01',
    title: 'POLISHED FINISH',
    body: 'Good everyday pieces that keep your look bright and neat — never dull out of the box.'
  },
  {
    badge: '02',
    title: 'HONEST POLICY',
    body: 'No material, colour, or shine guarantee. Keep away from water, sweat, and perfume.'
  },
  {
    badge: '03',
    title: 'ADJUSTABLE',
    body: 'Easy open-band sizing plus a simple 7-day size exchange if fit feels off.'
  },
  {
    badge: '04',
    title: 'VAPI STUDIO',
    body: 'Inspected by hand in Chala, Vapi and dispatched across India in 24 to 48 hours.'
  }
];

export interface SatvaEmailShellOptions {
  preheader: string;
  heroTitle: string;
  heroSubtitle: string;
  heroCta: { label: string; href: string };
  spotlightHeading?: string;
  greetingLine?: string;
  calmNoteParagraphs: string[];
  items?: EmailCartItem[];
  subtotalPaise?: number;
  couponCard?: { label: string; code: string; detail: string };
  bulletNotes?: string[];
  showFavorites?: boolean;
  favoritesHeading?: string;
  favoritesCta?: { headline: string; label: string; href: string };
  showProofCards?: boolean;
  proofHeading?: string;
  bottomCta?: { headline: string; subline: string; label: string; href: string };
}

function escapeEmailHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatEmailRupees(paise: number): string {
  const rupees = Math.round((Number(paise) || 0) / 100);
  return `₹${rupees.toLocaleString('en-IN')}`;
}

function sanitizeImageUrl(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('https://')) return s;
  if (s.startsWith('/')) return `${SITE_URL}${s}`;
  return '';
}

function sanitizeHref(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return SITE_URL;
  if (s.startsWith('https://') || s.startsWith('mailto:') || s.startsWith('tel:')) return s;
  if (s.startsWith('/')) return `${SITE_URL}${s}`;
  return SITE_URL;
}

function pillButtonHtml(label: string, href: string, variant: 'solid' | 'outline' = 'solid'): string {
  const bg = variant === 'outline' ? '#ffffff' : '#121212';
  const fg = variant === 'outline' ? '#121212' : '#ffffff';
  return `<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto;">
    <tr>
      <td align="center" style="border-radius:999px;background-color:${bg};border:1.5px solid #121212;">
        <a href="${escapeEmailHtml(sanitizeHref(href))}" style="display:inline-block;padding:12px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;line-height:1;color:${fg};text-decoration:none;">${escapeEmailHtml(label)}</a>
      </td>
    </tr>
  </table>`;
}

function renderSpotlightItemsHtml(items: EmailCartItem[], subtotalPaise?: number): string {
  if (!items.length) return '';
  return items
    .slice(0, 3)
    .map((item) => {
      const thumb = sanitizeImageUrl(item.image);
      const qty = Math.max(1, Number(item.quantity) || 1);
      const itemPrice = formatEmailRupees((Number(item.pricePaise) || 0) * qty);
      const href = item.slug ? `${SITE_URL}/products/${encodeURIComponent(item.slug)}` : `${SITE_URL}/checkout`;
      const imgCell = thumb
        ? `<img src="${escapeEmailHtml(thumb)}" alt="${escapeEmailHtml(item.name)}" width="128" height="128" style="display:block;width:128px;height:128px;object-fit:cover;border-radius:12px;background-color:#faf7f4;border:1px solid #ece2dc;" />`
        : `<div style="width:128px;height:128px;border-radius:12px;background-color:#f7ebe8;border:1px solid #e7d5d1;text-align:center;line-height:128px;font-family:Georgia,'Times New Roman',serif;font-size:20px;letter-spacing:0.1em;color:#4a090c;">S</div>`;
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 auto 16px auto;max-width:440px;">
        <tr>
          <td width="144" valign="middle" align="center" style="padding:4px 12px 4px 0;">
            <a href="${escapeEmailHtml(href)}" style="display:inline-block;text-decoration:none;">${imgCell}</a>
          </td>
          <td valign="middle" align="left" style="padding:4px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
            <a href="${escapeEmailHtml(href)}" style="font-size:15px;font-weight:700;line-height:1.35;color:#121212;text-decoration:none;">${escapeEmailHtml(item.name)}</a>
            <p style="margin:6px 0 0 0;font-size:14px;font-weight:700;color:#4a090c;">${escapeEmailHtml(itemPrice)}${qty > 1 ? ` (Qty ${qty})` : ''}</p>
            <p style="margin:4px 0 0 0;font-size:12px;color:#6b6560;">Everyday Fashion Jewellery</p>
          </td>
        </tr>
      </table>`;
    })
    .join('') +
    (typeof subtotalPaise === 'number' && subtotalPaise > 0 && items.length > 1
      ? `<p style="margin:4px 0 14px 0;text-align:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;color:#5a534e;">Bag total: <strong style="color:#121212;">${escapeEmailHtml(formatEmailRupees(subtotalPaise))}</strong></p>`
      : '');
}

function renderAlternatingFavoritesHtml(heading: string, cta: { headline: string; label: string; href: string }): string {
  const cards = DEFAULT_FAVORITES.map((fav, idx) => {
    const isEven = idx % 2 === 0;
    const price = formatEmailRupees(fav.pricePaise);
    const link = `${SITE_URL}/products/${encodeURIComponent(fav.slug)}`;
    const imageCell = `<td width="150" valign="middle" align="center" style="padding:10px;">
      <a href="${escapeEmailHtml(link)}" style="display:block;text-decoration:none;">
        <img src="${escapeEmailHtml(fav.image)}" alt="${escapeEmailHtml(fav.name)}" width="132" height="132" style="display:block;width:132px;height:132px;object-fit:cover;border-radius:12px;background-color:#faf7f4;border:1px solid #ede3dc;" />
      </a>
    </td>`;
    const textCell = `<td valign="middle" align="left" style="padding:14px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
      <p style="margin:0 0 6px 0;font-size:13px;font-weight:800;letter-spacing:0.03em;text-transform:uppercase;color:#121212;">
        <a href="${escapeEmailHtml(link)}" style="color:#121212;text-decoration:none;">${escapeEmailHtml(fav.name)}</a>
      </p>
      <p style="margin:0 0 8px 0;font-size:12.5px;line-height:1.5;color:#524b47;">${escapeEmailHtml(fav.description)}</p>
      <a href="${escapeEmailHtml(link)}" style="display:inline-block;font-size:12px;font-weight:700;color:#4a090c;text-decoration:underline;text-underline-offset:3px;">${escapeEmailHtml(price)} · View piece</a>
    </td>`;

    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px 0;background-color:#ffffff;border:1px solid #eadfd9;border-radius:14px;">
      <tr>
        ${isEven ? `${imageCell}${textCell}` : `${textCell}${imageCell}`}
      </tr>
    </table>`;
  }).join('');

  return `<tr>
    <td style="background-color:#fdf8f6;padding:30px 24px 32px 24px;border-top:1px solid #f0e4df;">
      <h2 style="margin:0 0 18px 0;text-align:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:18px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;color:#121212;">${escapeEmailHtml(heading)}</h2>
      ${cards}
      <p style="margin:20px 0 14px 0;text-align:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:800;letter-spacing:0.03em;text-transform:uppercase;line-height:1.35;color:#121212;">${escapeEmailHtml(cta.headline)}</p>
      ${pillButtonHtml(cta.label, cta.href, 'solid')}
    </td>
  </tr>`;
}

function renderProofCardsHtml(heading: string): string {
  const pills = DEFAULT_PROOF_PILLS.map(
    (p) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 10px 0;background-color:#ffffff;border:1px solid #ecdcd7;border-radius:14px;">
      <tr>
        <td width="64" align="center" valign="middle" style="background-color:#f3dedb;border-radius:13px 0 0 13px;padding:14px 8px;">
          <div style="width:36px;height:36px;border-radius:999px;background-color:#4a090c;color:#ffffff;font-family:Georgia,'Times New Roman',serif;font-size:13px;font-weight:700;line-height:36px;text-align:center;margin:0 auto;">${escapeEmailHtml(p.badge)}</div>
        </td>
        <td valign="middle" align="left" style="padding:13px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
          <p style="margin:0 0 3px 0;font-size:12.5px;font-weight:800;letter-spacing:0.05em;text-transform:uppercase;color:#121212;">${escapeEmailHtml(p.title)}</p>
          <p style="margin:0;font-size:12.5px;line-height:1.45;color:#524b47;">${escapeEmailHtml(p.body)}</p>
        </td>
      </tr>
    </table>`
  ).join('');

  return `<tr>
    <td style="background-color:#f7ebe8;padding:30px 24px 28px 24px;border-top:1px solid #eddcd7;">
      <h2 style="margin:0 0 18px 0;text-align:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:18px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;line-height:1.3;color:#121212;">${escapeEmailHtml(heading)}</h2>
      ${pills}
    </td>
  </tr>`;
}

/** Shared human-crafted D2C HTML builder safe across Gmail, Apple Mail, and mobile clients. */
export function renderSatvaEmailHtml(opts: SatvaEmailShellOptions): string {

  const bulletsHtml = opts.bulletNotes?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:14px auto 16px auto;max-width:440px;background-color:#faf7f4;border:1px solid #ede2dc;border-radius:12px;">
         <tr><td style="padding:14px 18px;text-align:left;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
           ${opts.bulletNotes
             .map(
               (note, i) =>
                 `<p style="margin:${i === opts.bulletNotes!.length - 1 ? '0' : '0 0 8px 0'};font-size:13px;line-height:1.55;color:#3d3834;"><span style="color:#4a090c;font-weight:700;padding-right:6px;">&#8226;</span>${escapeEmailHtml(note)}</p>`
             )
             .join('')}
         </td></tr>
       </table>`
    : '';

  const couponHtml = opts.couponCard
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px auto;max-width:420px;background-color:#fdf8f6;border:1px dashed #b99b6b;border-radius:12px;">
         <tr><td align="center" style="padding:14px 18px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
           <p style="margin:0 0 4px 0;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#4a090c;">${escapeEmailHtml(opts.couponCard.label)}</p>
           <p style="margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:19px;font-weight:800;letter-spacing:0.12em;color:#121212;">${escapeEmailHtml(opts.couponCard.code)}</p>
           <p style="margin:6px 0 0 0;font-size:12.5px;line-height:1.45;color:#524b47;">${escapeEmailHtml(opts.couponCard.detail)}</p>
         </td></tr>
       </table>`
    : '';

  const notesHtml = opts.calmNoteParagraphs
    .map(
      (p) =>
        `<p style="margin:0 auto 12px auto;max-width:430px;text-align:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.65;color:#4a433f;">${escapeEmailHtml(p)}</p>`
    )
    .join('');

  const favoritesSection = opts.showFavorites
    ? renderAlternatingFavoritesHtml(
        opts.favoritesHeading || 'CUSTOMER FAVORITES',
        opts.favoritesCta || {
          headline: 'ONE BAG. AUTOMATIC 15% OFF ON 2+.',
          label: 'VIEW COLLECTION',
          href: `${SITE_URL}/collections/bestsellers`
        }
      )
    : '';

  const proofSection = opts.showProofCards
    ? renderProofCardsHtml(opts.proofHeading || 'WHY SHOP WITH SATVASTONES')
    : '';

  const bottomCtaSection = opts.bottomCta
    ? `<tr>
        <td style="background-color:#ffffff;padding:28px 24px;text-align:center;border-top:1px solid #f0e4df;">
          <p style="margin:0 0 4px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:17px;font-weight:800;letter-spacing:0.03em;text-transform:uppercase;color:#121212;">${escapeEmailHtml(opts.bottomCta.headline)}</p>
          <p style="margin:0 0 18px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;color:#524b47;">${escapeEmailHtml(opts.bottomCta.subline)}</p>
          ${pillButtonHtml(opts.bottomCta.label, opts.bottomCta.href, 'solid')}
        </td>
      </tr>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeEmailHtml(opts.heroTitle)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f2e9e5;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeEmailHtml(opts.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f2e9e5;padding:20px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e7d9d4;">
          <!-- Brand Wordmark Header -->
          <tr>
            <td align="center" style="background-color:#ffffff;padding:20px 16px 16px 16px;">
              <a href="${SITE_URL}" style="font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:700;letter-spacing:0.12em;color:#121212;text-decoration:none;">SATVASTONES</a>
            </td>
          </tr>
          <!-- Compact 3-Link Strip -->
          <tr>
            <td align="center" style="background-color:#4a090c;padding:9px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:11px;font-weight:600;letter-spacing:0.11em;text-transform:uppercase;color:#ffffff;">
              <a href="${SITE_URL}/collections/rings-under-100" style="color:#ffffff;text-decoration:none;padding:0 10px;">RINGS ₹99</a>
              <span style="color:#d6a9a7;">|</span>
              <a href="${SITE_URL}/collections/bestsellers" style="color:#ffffff;text-decoration:none;padding:0 10px;">BEST SELLERS</a>
              <span style="color:#d6a9a7;">|</span>
              <a href="${SITE_URL}/collections/mystery-jewellery-jar" style="color:#ffffff;text-decoration:none;padding:0 10px;">MYSTERY JAR</a>
            </td>
          </tr>
          <!-- Soft Hero Band -->
          <tr>
            <td align="center" style="background-color:#f7ebe8;padding:34px 24px 30px 24px;">
              <h1 style="margin:0 0 12px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:26px;font-weight:800;letter-spacing:0.02em;line-height:1.18;text-transform:uppercase;color:#121212;">${escapeEmailHtml(opts.heroTitle)}</h1>
              <p style="margin:0 auto 22px auto;max-width:420px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14.5px;line-height:1.6;color:#3d3532;">${escapeEmailHtml(opts.heroSubtitle)}</p>
              ${pillButtonHtml(opts.heroCta.label, opts.heroCta.href, 'solid')}
            </td>
          </tr>
          <!-- Spotlight Section -->
          <tr>
            <td align="center" style="background-color:#ffffff;padding:30px 24px 24px 24px;">
              ${
                opts.spotlightHeading
                  ? `<h2 style="margin:0 0 20px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:18px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;color:#121212;">${escapeEmailHtml(opts.spotlightHeading)}</h2>`
                  : ''
              }
              ${
                opts.greetingLine
                  ? `<p style="margin:0 0 12px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14.5px;font-weight:600;color:#121212;">${escapeEmailHtml(opts.greetingLine)}</p>`
                  : ''
              }
              ${renderSpotlightItemsHtml(opts.items || [], opts.subtotalPaise)}
              ${notesHtml}
              ${bulletsHtml}
              ${couponHtml}
            </td>
          </tr>
          ${favoritesSection}
          ${proofSection}
          ${bottomCtaSection}
          <!-- Editorial Studio Sign-off -->
          <tr>
            <td align="center" style="background-color:#faf7f4;padding:20px 24px;border-top:1px solid #ede2dc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
              <p style="margin:0 0 6px 0;font-size:12.5px;font-weight:700;color:#121212;">Satvastones Jewellery · Chala, Vapi</p>
              <p style="margin:0;font-size:11.5px;line-height:1.55;color:#6e6761;">
                Everyday fashion jewellery · 7-day size exchange · Free Prepaid shipping ₹799+ after discounts<br />
                Questions? Reply directly or <a href="https://wa.me/919016703180" style="color:#4a090c;text-decoration:underline;">WhatsApp +91 90167 03180</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export interface EmailRenderOutput {
  subject: string;
  preheader: string;
  html: string;
  text: string;
}

/** Step 1 (15m): Calm saved-bag email matching the structured visual D2C card layout. */
export function buildBagSavedStep1Email(opts: {
  name: string;
  items: EmailCartItem[];
  subtotalPaise: number;
  couponCode?: string;
  discountPercent?: number;
  isCodAbandoner?: boolean;
}): EmailRenderOutput {
  const firstName = (opts.name || 'there').trim() || 'there';
  const pct = opts.isCodAbandoner ? Math.min(5, opts.discountPercent || 5) : opts.discountPercent || 10;
  const code = opts.isCodAbandoner ? 'STAY5' : opts.couponCode || 'STAY10';
  const subject = 'Saved in your Satvastones bag';
  const preheader = 'Kept your pieces together whenever you are ready.';
  const html = renderSatvaEmailHtml({
    preheader,
    heroTitle: 'SAVED IN YOUR BAG',
    heroSubtitle: 'No rush at all. If you stepped away while checking sizes or gifting, your pieces are right here.',
    heroCta: { label: 'RETURN TO MY BAG', href: `${SITE_URL}/checkout` },
    spotlightHeading: 'YOUR SAVED SELECTION',
    greetingLine: `Hi ${firstName},`,
    items: opts.items,
    subtotalPaise: opts.subtotalPaise,
    calmNoteParagraphs: [
      opts.isCodAbandoner
        ? `Switch to UPI Only or Razorpay with code ${code} to unlock ${pct}% off (or pick 2+ pieces for 15% off + free standard delivery ₹799+ after discounts).`
        : `Whenever you feel like picking these up, code ${code} takes ${pct}% off on UPI Only or Razorpay. Picking any 2+ pieces applies 15% off automatically.`
    ],
    couponCard: {
      label: `SAVED BAG CODE (${pct}% OFF · PREPAID)`,
      code,
      detail: 'Applies on UPI Only and Razorpay checkout. Free standard delivery ₹799+ after discounts (optional ₹69 Fast Air courier within 1 week).'
    },
    showFavorites: true,
    favoritesHeading: 'OFTEN PAIRED FOR 15% OFF',
    favoritesCta: {
      headline: 'ADD ANY SECOND PIECE. UNLOCK 15% OFF.',
      label: 'OPEN BUILD A SET',
      href: `${SITE_URL}/stack-builder`
    },
    showProofCards: true,
    proofHeading: 'FOUR THINGS ABOUT OUR VAPI STUDIO',
    bottomCta: {
      headline: 'READY WHEN YOU ARE',
      subline: 'Your bag stays saved here with zero pressure.',
      label: 'VIEW MY BAG',
      href: `${SITE_URL}/checkout`
    }
  });
  const text = `Hi ${firstName},\n\nWe saved your Satvastones bag whenever you are ready: ${SITE_URL}/checkout\n\nCode ${code} takes ${pct}% off on UPI Only or Razorpay (free standard delivery ₹799+ after discounts; optional ₹69 Fast Air courier within 1 week).`;
  return { subject, preheader, html, text };
}

/** Step 2 (6h): Answers fit & care questions cleanly. */
export function buildFitAndCareStep2Email(opts: {
  name: string;
  items: EmailCartItem[];
  subtotalPaise: number;
  couponCode?: string;
  discountPercent?: number;
  isCodAbandoner?: boolean;
}): EmailRenderOutput {
  const firstName = (opts.name || 'there').trim() || 'there';
  const pct = opts.isCodAbandoner ? Math.min(5, opts.discountPercent || 5) : opts.discountPercent || 10;
  const code = opts.isCodAbandoner ? 'STAY5' : opts.couponCode || 'STAY10';
  const subject = 'A quick note on sizing & care';
  const preheader = 'Two things most shoppers check before ordering.';
  const html = renderSatvaEmailHtml({
    preheader,
    heroTitle: 'FIT & CARE NOTES',
    heroSubtitle: 'Most shoppers pause over two questions: ring sizing and simple care habits.',
    heroCta: { label: 'OPEN MY BAG', href: `${SITE_URL}/checkout` },
    spotlightHeading: 'STILL IN YOUR BAG',
    greetingLine: `Hi ${firstName},`,
    items: opts.items,
    subtotalPaise: opts.subtotalPaise,
    calmNoteParagraphs: ['Here is the honest Vapi workshop summary before you decide:'],
    bulletNotes: [
      'Adjustable open rings fit most Indian fingers comfortably, with a 7-day size exchange included.',
      'Keep perfumes and sprays off plated finishes and wipe dry after wear (no colour or shine warranty).'
    ],
    couponCard: {
      label: `STILL ACTIVE (${pct}% OFF · PREPAID)`,
      code,
      detail: `${pct}% off on UPI Only or Razorpay checkout (free standard delivery ₹799+ after discounts; optional ₹69 Fast Air courier within 1 week).`
    },
    showFavorites: false,
    showProofCards: true,
    proofHeading: 'CHECKED BY HAND IN VAPI',
    bottomCta: {
      headline: 'NEED HELP WITH A RING SIZE?',
      subline: 'Reply to this email or message us directly on WhatsApp.',
      label: 'RETURN TO BAG',
      href: `${SITE_URL}/checkout`
    }
  });
  const text = `Hi ${firstName},\n\nQuick answers:\n- Adjustable fit + 7-day size exchange\n- Keep perfumes off plating and store dry in the included pouch\n\nBag & ${code} (${pct}% off on Prepaid): ${SITE_URL}/checkout`;
  return { subject, preheader, html, text };
}

/** Step 3 (24h): Calm, zero-pressure close promising no more follow-ups. */
export function buildRespectfulCloseStep3Email(opts: {
  name: string;
  items: EmailCartItem[];
  subtotalPaise: number;
  couponCode?: string;
  discountPercent?: number;
  isCodAbandoner?: boolean;
}): EmailRenderOutput {
  const firstName = (opts.name || 'there').trim() || 'there';
  const pct = opts.isCodAbandoner ? Math.min(5, opts.discountPercent || 5) : opts.discountPercent || 10;
  const code = opts.isCodAbandoner ? 'STAY5' : opts.couponCode || 'STAY10';
  const subject = 'Leaving this here if you still want it';
  const preheader = 'Last note from us on your saved bag.';
  const html = renderSatvaEmailHtml({
    preheader,
    heroTitle: 'LEAVING THIS HERE',
    heroSubtitle: 'We will not keep filling your inbox after this note. Your pieces stay ready whenever you want them.',
    heroCta: { label: 'OPEN SAVED BAG', href: `${SITE_URL}/checkout` },
    spotlightHeading: 'YOUR SAVED ITEMS',
    greetingLine: `Hi ${firstName},`,
    items: opts.items,
    subtotalPaise: opts.subtotalPaise,
    calmNoteParagraphs: [
      `Code ${code} (${pct}% off on UPI Only or Razorpay) remains active if you decide to pick these up later this week.`
    ],
    showFavorites: true,
    favoritesHeading: 'OR EXPLORE UNDER ₹250',
    favoritesCta: {
      headline: 'EVERYDAY STAPLES STARTING AT ₹99.',
      label: 'BROWSE ALL PIECES',
      href: `${SITE_URL}/collections/anti-tarnish-jewellery-under-250`
    },
    showProofCards: false
  });
  const text = `Hi ${firstName},\n\nLast note from us. Code ${code} (${pct}% off on Prepaid) stays active if you want it later: ${SITE_URL}/checkout`;
  return { subject, preheader, html, text };
}

/** Browse follow-up: helpful close-up notes + favorite pairing suggestions. */
export function buildBrowseNoteEmail(opts: {
  name?: string;
  productName: string;
  productSlug: string;
  pricePaise: number;
  image?: string;
  couponCode?: string;
}): EmailRenderOutput {
  const firstName = (opts.name || 'there').trim() || 'there';
  const code = opts.couponCode || 'SATVA10';
  const prodUrl = `${SITE_URL}/products/${encodeURIComponent(opts.productSlug)}`;
  const subject = `Notes on ${opts.productName}`;
  const preheader = 'Quick material details plus our 15% set pairing.';
  const html = renderSatvaEmailHtml({
    preheader,
    heroTitle: 'A CLOSER LOOK',
    heroSubtitle: 'Sharing the quick material and care notes on the piece you were checking out.',
    heroCta: { label: 'VIEW PIECE DETAILS', href: prodUrl },
    spotlightHeading: 'THE PIECE YOU OPENED',
    greetingLine: `Hi ${firstName},`,
    items: [{ name: opts.productName, pricePaise: opts.pricePaise, quantity: 1, image: opts.image, slug: opts.productSlug }],
    calmNoteParagraphs: [
      'Good everyday pieces that keep your look polished and bright. No material, colour, or shine guarantee — keep away from water, sweat, and perfume.'
    ],
    couponCard: {
      label: 'OPTIONAL CODE',
      code,
      detail: '10% off a single piece, or add any 2 pieces for 15% off automatically.'
    },
    showFavorites: true,
    favoritesHeading: 'EASY EVERYDAY PAIRINGS',
    favoritesCta: {
      headline: 'PAIR 2 PIECES. SAVE 15% AUTOMATICALLY.',
      label: 'BUILD A SET',
      href: `${SITE_URL}/stack-builder`
    },
    showProofCards: false
  });
  const text = `Hi ${firstName},\n\nQuick notes on ${opts.productName} (${prodUrl}): good everyday jewellery that keeps your look polished and bright (no material, colour, or shine guarantee). Pair 2+ on Prepaid for 15% off automatically, or use ${code}.`;
  return { subject, preheader, html, text };
}

/** First-visit / Newsletter Welcome email. */
export function buildWelcomeNoteEmail(opts: {
  name?: string;
  couponCode?: string;
}): EmailRenderOutput {
  const firstName = (opts.name || 'there').trim() || 'there';
  const code = opts.couponCode || 'KHUSH10';
  const isWelcomeFree = code.toUpperCase() === 'WELCOME15FREE';
  const perkSummary = isWelcomeFree
    ? '15% off plus Free Express Delivery on your first order.'
    : '10% off your bag whenever you feel like picking something out.';
  const subject = isWelcomeFree
    ? 'Your Satvastones first-order offer (WELCOME15FREE)'
    : 'Welcome to Satvastones (+ 10% off when you are ready)';
  const preheader = 'Honest everyday jewellery packed by hand in Chala, Vapi.';
  const html = renderSatvaEmailHtml({
    preheader,
    heroTitle: 'GLAD YOU ARE HERE',
    heroSubtitle: 'Everyday gold-tone and silver-tone jewellery hand-checked in Chala, Vapi.',
    heroCta: { label: 'BROWSE BESTSELLERS', href: `${SITE_URL}/collections/bestsellers` },
    spotlightHeading: 'HONEST QUALITY, NO FAKE GUARANTEES',
    greetingLine: `Hi ${firstName},`,
    calmNoteParagraphs: [
      'We pack good, polished everyday pieces from ₹99 without unproven claims or fake lifetime shine promises. Keep pieces away from water, sweat, and perfume and wipe dry after wear to keep them looking neat.'
    ],
    couponCard: {
      label: 'YOUR SAVED CODE',
      code,
      detail: perkSummary
    },
    showFavorites: true,
    favoritesHeading: 'GOOD PLACES TO START',
    favoritesCta: {
      headline: 'PICK ANY 2 PIECES FOR 15% OFF.',
      label: 'EXPLORE RINGS ₹99',
      href: `${SITE_URL}/collections/rings-under-100`
    },
    showProofCards: true,
    proofHeading: 'WHAT EVERY PIECE INCLUDES'
  });
  const text = `Hi ${firstName},\n\nWelcome to Satvastones. Code ${code} gives ${perkSummary} Browse when ready: ${SITE_URL}/collections/bestsellers`;
  return { subject, preheader, html, text };
}

/** Transactional Order Placed & Care Reminder email. */
export function buildOrderConfirmedEmail(opts: {
  name: string;
  orderNumber: string;
  items: EmailCartItem[];
  totalPaise: number;
  paymentMethod: string;
}): EmailRenderOutput {
  const firstName = (opts.name || 'there').trim() || 'there';
  const trackUrl = `${SITE_URL}/track-order?ref=${encodeURIComponent(opts.orderNumber)}`;
  const subject = `Order confirmed (#${opts.orderNumber}) · Satvastones`;
  const preheader = 'We are inspecting and packing your pieces in Vapi now.';
  const html = renderSatvaEmailHtml({
    preheader,
    heroTitle: `ORDER #${opts.orderNumber} CONFIRMED`,
    heroSubtitle: `Thank you, ${firstName}. Your pieces are being inspected by hand in Chala, Vapi for dispatch within 24 to 48 hours.`,
    heroCta: { label: 'TRACK MY ORDER', href: trackUrl },
    spotlightHeading: 'WHAT WE ARE PACKING',
    items: opts.items,
    subtotalPaise: opts.totalPaise,
    calmNoteParagraphs: [`Payment mode: ${opts.paymentMethod}. Expected arrival: 1 to 2 days in Gujarat, 2 to 4 days across India.`],
    couponCard: {
      label: 'ONE CARE HABIT FOR LONG SHINE',
      code: 'SPRAY FIRST',
      detail: 'Apply perfume and sanitizer first, let dry 30 seconds, then wear your jewellery.'
    },
    showFavorites: false,
    showProofCards: true,
    proofHeading: 'WHY SHOP WITH SATVASTONES'
  });
  const text = `Hi ${firstName},\n\nOrder #${opts.orderNumber} confirmed (${formatEmailRupees(opts.totalPaise)}). Dispatches in 24-48h from Vapi. Track anytime: ${trackUrl}`;
  return { subject, preheader, html, text };
}

/** Post-Delivery Review Request email (sent automatically 2–14 days after delivery, zero spam). */
export function buildReviewRequestEmail(opts: {
  name: string;
  orderNumber: string;
  city?: string;
  itemName: string;
  itemSlug: string;
  itemImage?: string;
  itemPricePaise?: number;
}): EmailRenderOutput {
  const firstName = (opts.name || 'there').trim().split(/\s+/)[0] || 'there';
  const params = new URLSearchParams({
    review: '1',
    order: opts.orderNumber,
    name: opts.name.trim()
  });
  if (opts.city?.trim()) params.set('city', opts.city.trim());
  const reviewUrl = `${SITE_URL}/products/${encodeURIComponent(opts.itemSlug)}?${params.toString()}#reviews`;
  const subject = `How did you like your ${opts.itemName}?`;
  const preheader = 'A quick 30-second honest note helps fellow shoppers in India.';
  const html = renderSatvaEmailHtml({
    preheader,
    heroTitle: 'HOW ARE YOU LIKING IT?',
    heroSubtitle: `Hope your order #${opts.orderNumber} reached you safely. If you have 30 seconds, an honest review (and optional wear photo) helps new shoppers choose with confidence.`,
    heroCta: { label: 'LEAVE AN HONEST REVIEW', href: reviewUrl },
    spotlightHeading: 'YOUR DELIVERED PIECE',
    greetingLine: `Hi ${firstName},`,
    items: [
      {
        name: opts.itemName,
        pricePaise: Number(opts.itemPricePaise || 0),
        quantity: 1,
        image: opts.itemImage,
        slug: opts.itemSlug
      }
    ],
    calmNoteParagraphs: [
      'Your order number is already pre-filled so your review earns the Verified Buyer badge automatically once approved.',
      'Not happy with fit or arrived damaged? Simply reply to this email or WhatsApp +91 90167 03180 and we will help immediately.'
    ],
    showFavorites: false,
    showProofCards: false
  });
  const text = `Hi ${firstName},\n\nHope your Satvastones order #${opts.orderNumber} (${opts.itemName}) reached you safely! Could you share a quick honest review? Your order number is pre-filled for the Verified Buyer badge:\n${reviewUrl}\n\nNeed help with fit or anything? Reply or WhatsApp +91 90167 03180.`;
  return { subject, preheader, html, text };
}
