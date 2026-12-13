-- ==============================================================================
-- SATVASTONES JEWELLERY - CLOUDFLARE D1 (SQLITE) PRODUCTION SCHEMA
-- Proprietor: Anirudh A Verma | GSTIN: 24DDAPV4074H1ZF | Chala, Vapi, Gujarat 396191
-- ==============================================================================

-- 1. ORDERS TABLE
CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    order_number TEXT UNIQUE NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    customer_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    state TEXT NOT NULL,
    pincode TEXT NOT NULL,
    items_json TEXT NOT NULL,
    subtotal_paise INTEGER NOT NULL,
    shipping_paise INTEGER NOT NULL DEFAULT 0,
    discount_paise INTEGER NOT NULL DEFAULT 0,
    coupon_code TEXT,
    total_paise INTEGER NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'RAZORPAY',
    payment_status TEXT NOT NULL DEFAULT 'PAID',
    fulfillment_status TEXT NOT NULL DEFAULT 'VERIFIED',
    courier_partner TEXT,
    tracking_number TEXT,
    internal_notes TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_orders_number ON orders(order_number);
CREATE INDEX IF NOT EXISTS idx_orders_email ON orders(email);
CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(phone);
CREATE INDEX IF NOT EXISTS idx_orders_tracking ON orders(tracking_number);

-- 2. 360° UNBOXING VIDEO DAMAGE CLAIMS (Anti-Tarnish / Transit Guarantee)
CREATE TABLE IF NOT EXISTS damage_claims (
    id TEXT PRIMARY KEY,
    order_number TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    submission_date TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    video_proof_url TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
    admin_notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_claims_order ON damage_claims(order_number);
CREATE INDEX IF NOT EXISTS idx_claims_status ON damage_claims(status);

-- 3. PRODUCTS & CATALOGUE
CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    sku TEXT UNIQUE NOT NULL,
    category TEXT NOT NULL,
    headline TEXT,
    description TEXT,
    price_paise INTEGER NOT NULL,
    compare_at_price_paise INTEGER,
    image_url TEXT NOT NULL,
    gallery_json TEXT,
    material TEXT NOT NULL DEFAULT 'Stainless Steel + 18K Gold Plated (Anti-Tarnish)',
    finish TEXT NOT NULL DEFAULT 'Mirror Polished',
    tarnish_resistant INTEGER DEFAULT 1,
    waterproof_rating TEXT DEFAULT 'Water & Sweat Resistant',
    in_stock INTEGER NOT NULL DEFAULT 1,
    is_bestseller INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_products_slug ON products(slug);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);

-- 4. COUPONS & DISCOUNTS
CREATE TABLE IF NOT EXISTS coupons (
    id TEXT PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    discount_percent INTEGER,
    flat_discount_paise INTEGER,
    min_order_paise INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    description TEXT,
    usage_limit INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

-- 4B. EXTENDED COUPON RULES & CREATOR ATTRIBUTION META
CREATE TABLE IF NOT EXISTS coupon_meta (
    coupon_id TEXT PRIMARY KEY,
    min_pieces INTEGER NOT NULL DEFAULT 1,
    is_creator_coupon INTEGER NOT NULL DEFAULT 0,
    creator_id TEXT,
    override_stack_discount INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

-- 4C. CREATORS & AFFILIATE PARTNERS
CREATE TABLE IF NOT EXISTS creators (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    handle TEXT,
    phone TEXT,
    email TEXT,
    upi_id TEXT,
    coupon_code TEXT UNIQUE NOT NULL,
    commission_percent REAL NOT NULL DEFAULT 20.0,
    discount_percent INTEGER NOT NULL DEFAULT 10,
    min_pieces INTEGER NOT NULL DEFAULT 2,
    access_pin_hash TEXT NOT NULL,
    access_pin_salt TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_creators_code ON creators(coupon_code);

-- 4D. CREATOR ORDER COMMISSIONS & TRANSPARENT PROFIT LEDGER
CREATE TABLE IF NOT EXISTS creator_commissions (
    id TEXT PRIMARY KEY,
    creator_id TEXT NOT NULL,
    creator_code TEXT NOT NULL,
    order_id TEXT NOT NULL,
    order_number TEXT UNIQUE NOT NULL,
    order_created_at TEXT NOT NULL,
    customer_city TEXT,
    item_count INTEGER NOT NULL,
    gross_subtotal_paise INTEGER NOT NULL,
    discount_paise INTEGER NOT NULL,
    net_order_paise INTEGER NOT NULL,
    estimated_cost_paise INTEGER NOT NULL DEFAULT 0,
    estimated_profit_paise INTEGER NOT NULL DEFAULT 0,
    commission_percent REAL NOT NULL DEFAULT 20.0,
    commission_paise INTEGER NOT NULL DEFAULT 0,
    is_estimated INTEGER NOT NULL DEFAULT 1,
    margin_percent_used REAL NOT NULL DEFAULT 50.0,
    order_payment_status TEXT NOT NULL DEFAULT 'PENDING',
    order_fulfillment_status TEXT NOT NULL DEFAULT 'VERIFIED',
    payout_status TEXT NOT NULL DEFAULT 'PENDING',
    payout_reference TEXT,
    paid_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_creator_commissions_creator ON creator_commissions(creator_id, created_at);
CREATE INDEX IF NOT EXISTS idx_creator_commissions_order ON creator_commissions(order_number);

-- 5. SITE CONFIGURATION & SETTINGS
CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

-- 6. AUDIT & ADMIN LOGS
CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    action TEXT NOT NULL,
    target_entity TEXT NOT NULL,
    target_id TEXT,
    actor TEXT NOT NULL DEFAULT 'admin',
    details_json TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

-- 7. DPDP ACT 2023 & DPDP RULES 2025: CONSENT LOGS (Mandatory 1-Year Minimum Retention)
CREATE TABLE IF NOT EXISTS consent_logs (
    id TEXT PRIMARY KEY,
    consent_id TEXT UNIQUE NOT NULL,
    timestamp_utc TEXT NOT NULL,
    categories_accepted TEXT NOT NULL, -- JSON array of accepted categories e.g. ["necessary","analytics"]
    policy_version TEXT NOT NULL DEFAULT '2026.1-DPDP',
    session_hash TEXT NOT NULL, -- Anonymized cryptographic hash of session/IP
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_consent_id ON consent_logs(consent_id);
CREATE INDEX IF NOT EXISTS idx_consent_time ON consent_logs(timestamp_utc);

-- 8. DPDP ACT 2023: USER PRIVACY RIGHTS REQUESTS & GRIEVANCE REDRESSAL (SLA: 48h Ack, 1 Month Resolution)
CREATE TABLE IF NOT EXISTS privacy_requests (
    id TEXT PRIMARY KEY,
    ticket_number TEXT UNIQUE NOT NULL,
    request_type TEXT NOT NULL, -- 'ACCESS', 'CORRECTION', 'ERASURE', 'WITHDRAW_CONSENT', 'NOMINEE'
    patron_name TEXT NOT NULL,
    patron_email TEXT NOT NULL,
    patron_phone TEXT NOT NULL,
    details_json TEXT,
    status TEXT NOT NULL DEFAULT 'ACKNOWLEDGED', -- 'ACKNOWLEDGED', 'IN_REVIEW', 'COMPLETED', 'REJECTED'
    acknowledged_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    sla_due_date TEXT NOT NULL, -- Statutory resolution deadline (1 month from receipt)
    resolution_notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_privacy_ticket ON privacy_requests(ticket_number);
CREATE INDEX IF NOT EXISTS idx_privacy_email ON privacy_requests(patron_email);
CREATE INDEX IF NOT EXISTS idx_privacy_status ON privacy_requests(status);

-- 9. CUSTOMERS TABLE (Secure Personal Accounts & Address Book)
CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    phone TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    address TEXT,
    city TEXT,
    state TEXT,
    pincode TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);

-- 10. BLOGS / EDITORIAL JOURNAL TABLE
CREATE TABLE IF NOT EXISTS blogs (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    excerpt TEXT,
    content TEXT NOT NULL,
    cover_image TEXT,
    category TEXT NOT NULL DEFAULT 'Styling Guide',
    tags_json TEXT DEFAULT '[]',
    author TEXT NOT NULL DEFAULT 'Satvastones Editorial',
    status TEXT NOT NULL DEFAULT 'published',
    is_featured INTEGER NOT NULL DEFAULT 0,
    seo_title TEXT,
    seo_description TEXT,
    read_time_minutes INTEGER NOT NULL DEFAULT 4,
    published_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_blogs_slug ON blogs(slug);
CREATE INDEX IF NOT EXISTS idx_blogs_status ON blogs(status);
CREATE INDEX IF NOT EXISTS idx_blogs_category ON blogs(category);
CREATE INDEX IF NOT EXISTS idx_blogs_published ON blogs(published_at);

-- 11. WHATSAPP PROMOTIONAL OPT-IN LEADS & DPDP CONSENT REGISTER
CREATE TABLE IF NOT EXISTS whatsapp_leads (
    id TEXT PRIMARY KEY,
    customer_id TEXT,
    full_name TEXT,
    email TEXT,
    whatsapp_number TEXT UNIQUE NOT NULL,
    promo_consent INTEGER NOT NULL DEFAULT 0, -- 1 = Consented for promotional WhatsApp messages, 0 = Declined
    consent_text TEXT NOT NULL,
    consent_timestamp_utc TEXT NOT NULL,
    policy_version TEXT NOT NULL DEFAULT '2026.1-DPDP',
    coupon_code TEXT,
    first_order_used INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'welcome_popup',
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_wa_leads_consent ON whatsapp_leads(promo_consent);
CREATE INDEX IF NOT EXISTS idx_wa_leads_email ON whatsapp_leads(email);

-- 12. CONVERSION FUNNEL EVENTS (Customer Intent & Interaction Analytics)
CREATE TABLE IF NOT EXISTS funnel_events (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    customer_id TEXT,
    email TEXT,
    whatsapp_number TEXT,
    event_type TEXT NOT NULL,
    page_path TEXT,
    product_id TEXT,
    product_slug TEXT,
    product_name TEXT,
    value_paise INTEGER NOT NULL DEFAULT 0,
    metadata_json TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_funnel_type_time ON funnel_events(event_type, created_at);
CREATE INDEX IF NOT EXISTS idx_funnel_product ON funnel_events(product_slug, event_type);
CREATE INDEX IF NOT EXISTS idx_funnel_session ON funnel_events(session_id);

-- 13. LIVE ABANDONED CARTS & CHECKOUT RECOVERY STATE
CREATE TABLE IF NOT EXISTS abandoned_carts (
    id TEXT PRIMARY KEY,
    session_id TEXT UNIQUE NOT NULL,
    customer_id TEXT,
    full_name TEXT,
    email TEXT,
    whatsapp_number TEXT,
    items_json TEXT NOT NULL DEFAULT '[]',
    subtotal_paise INTEGER NOT NULL DEFAULT 0,
    stage TEXT NOT NULL DEFAULT 'CART_ACTIVE',
    checkout_fields_json TEXT,
    exit_offer_shown INTEGER NOT NULL DEFAULT 0,
    exit_offer_accepted INTEGER NOT NULL DEFAULT 0,
    recovery_step INTEGER NOT NULL DEFAULT 0,
    last_reminded_at TEXT,
    urgent_alert_sent INTEGER NOT NULL DEFAULT 0,
    recovered_order_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_abandoned_stage ON abandoned_carts(stage, updated_at);

-- 14. AUTONOMOUS AGENT OUTREACH & OWNER INFORMING LOGS
CREATE TABLE IF NOT EXISTS agent_outreach_logs (
    id TEXT PRIMARY KEY,
    channel TEXT NOT NULL,
    provider TEXT NOT NULL,
    trigger_type TEXT NOT NULL,
    recipient_name TEXT,
    recipient_contact TEXT NOT NULL,
    coupon_code TEXT,
    subject TEXT,
    message_body TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'QUEUED',
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE INDEX IF NOT EXISTS idx_outreach_time ON agent_outreach_logs(created_at);

-- ==============================================================================
-- INITIAL SEED DATA
-- ==============================================================================

-- Seed Active Promotional Coupons
INSERT OR IGNORE INTO coupons (id, code, discount_percent, flat_discount_paise, min_order_paise, is_active, description) VALUES
('coup-1', 'FIRSTBUY', NULL, 20000, 249900, 1, 'Flat ₹200 OFF on orders above ₹2,499'),
('coup-2', 'SATVA10', 10, NULL, 0, 1, '10% OFF on all fine anti-tarnish jewellery'),
('coup-3', 'FESTIVE15', 15, NULL, 299900, 1, '15% Privilege savings on festive orders above ₹2,999'),
('coup-welcome-15-free', 'WELCOME15FREE', 15, NULL, 0, 1, '15% OFF + Free Express Delivery on your first purchase (WhatsApp Welcome Offer)'),
('coup-stay-10', 'STAY10', 10, NULL, 0, 1, 'Instant 10% OFF Checkout Save Privilege');

-- Seed Global Site Settings (Pricing, Announcement Bar, Dispatch Timings)
INSERT OR IGNORE INTO site_settings (key, value_json) VALUES
('global_config', '{
  "shippingChargePaise": 4900,
  "freeShippingThresholdPaise": 49900,
  "stackDiscountPercent": 15,
  "announcementText": "SAVE 15% AUTOMATICALLY ON ANY 2+ PIECES IN STACK STUDIO · COMPLIMENTARY EXPRESS SHIPPING ON ORDERS ABOVE ₹499 · HAND-INSPECTED & DISPATCHED FROM VAPI IN 24–48 HOURS · NICKEL-FREE STAINLESS STEEL",
  "heroHeadline": "Jewellery that feels like you.",
  "heroTagline": "Waterproof, sweat-safe anti-tarnish stainless steel jewellery in 18K gold plated & silver finishes. Hand-inspected and dispatched from our Vapi store location.",
  "cloudinaryCloudName": "",
  "cloudinaryUploadPreset": "",
  "creatorDefaultMarginPercent": 50,
  "stackStudioEnabledProducts": ["prod-1", "prod-2", "prod-3", "prod-4", "prod-5", "prod-6", "prod-7"]
}');
