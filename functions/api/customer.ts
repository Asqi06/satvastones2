// Cloudflare Pages / Worker Function: /api/customer/*
// Handles Customer Registration, Login, Verified Google OAuth Sign-In,
// Profile/Phone/Address Updates, and Personal Order History.
import {
  hashCustomerPassword,
  verifyCustomerPassword,
  generateSalt,
  createCustomerToken,
  verifyCustomerToken,
  checkCustomerRateLimit,
  recordCustomerFailure,
  clearCustomerFailure,
  isCustomerAuthConfigured
} from '../../src/lib/customer-auth';
import { isRateLimited, readJsonBody } from '../../src/lib/http';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json'
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

function normalizePhone10(raw: unknown): string {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return '';
}

function formatCustomerRow(row: any) {
  return {
    id: String(row.id || ''),
    fullName: String(row.full_name || '').trim(),
    email: String(row.email || '').toLowerCase().trim(),
    phone: row.phone ? normalizePhone10(row.phone) : '',
    address: String(row.address || ''),
    city: String(row.city || ''),
    state: String(row.state || ''),
    pincode: String(row.pincode || ''),
    authProvider: String(row.auth_provider || (row.password_hash ? 'password' : 'google'))
  };
}

function makeSessionHeaders(token: string): Headers {
  const headers = new Headers(corsHeaders);
  headers.append(
    'Set-Cookie',
    `satva_customer_session=${token}; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000; Path=/`
  );
  return headers;
}

async function resolveGoogleClientId(env: any, db: any): Promise<string> {
  if (typeof env?.GOOGLE_CLIENT_ID === 'string' && env.GOOGLE_CLIENT_ID.trim()) {
    return env.GOOGLE_CLIENT_ID.trim();
  }
  try {
    const row: any = await db
      .prepare("SELECT value_json FROM site_settings WHERE key = 'global_config' LIMIT 1")
      .first();
    if (row?.value_json) {
      const parsed = JSON.parse(row.value_json);
      if (typeof parsed?.googleClientId === 'string' && parsed.googleClientId.trim()) {
        return parsed.googleClientId.trim();
      }
    }
  } catch {
    /* ignore */
  }
  return '';
}

// Helper to authenticate customer from request
async function getAuthCustomer(request: Request, env: any) {
  const authHeader = request.headers.get('Authorization') || '';
  let token = '';

  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  } else {
    const cookieHeader = request.headers.get('Cookie') || '';
    const match = cookieHeader.match(/satva_customer_session=([^;]+)/);
    if (match) token = match[1].trim();
  }

  if (!token) return null;
  const result = await verifyCustomerToken(token, env?.CUSTOMER_SESSION_SECRET);
  return result.valid && result.customer ? result.customer : null;
}

// Verify Google ID token strictly via Google's official tokeninfo endpoint
async function verifyGoogleIdToken(credential: string, expectedClientId: string): Promise<{
  email: string;
  name: string;
  sub: string;
} | null> {
  if (!credential || credential.split('.').length !== 3) return null;
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
      { headers: { Accept: 'application/json' } }
    );
    if (!res.ok) return null;
    const info: any = await res.json();
    const audOk = String(info?.aud || '') === expectedClientId;
    const iss = String(info?.iss || '');
    const issOk = iss === 'accounts.google.com' || iss === 'https://accounts.google.com';
    const verified = info?.email_verified === true || String(info?.email_verified) === 'true';
    const expSec = Number(info?.exp || 0);
    const notExpired = expSec > Math.floor(Date.now() / 1000);
    const email = String(info?.email || '').toLowerCase().trim();
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

    if (!audOk || !issOk || !verified || !notExpired || !emailOk) {
      return null;
    }

    const rawName = String(info?.name || info?.given_name || '').trim();
    return {
      email,
      name: rawName || email.split('@')[0],
      sub: String(info?.sub || '')
    };
  } catch {
    return null;
  }
}

export async function handleCustomerRequest(request: Request, env: any): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const db = env.DB;

  if (!db) {
    return new Response(
      JSON.stringify({ success: false, error: 'Database binding "DB" is not available.' }),
      { status: 503, headers: corsHeaders }
    );
  }

  // Customer sessions require their own signing secret.
  if (!isCustomerAuthConfigured(env?.CUSTOMER_SESSION_SECRET)) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Customer accounts are not configured. Set the CUSTOMER_SESSION_SECRET secret (32+ characters) for this deployment.'
      }),
      { status: 503, headers: corsHeaders }
    );
  }

  const clientIp =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    '127.0.0.1';

  // ----------------------------------------------------
  // 1. REGISTER: POST /api/customer/register
  // ----------------------------------------------------
  if (pathname === '/api/customer/register' && request.method === 'POST') {
    if (isRateLimited(`register:${clientIp}`, 8, 15 * 60 * 1000)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Too many registration attempts. Please try again in 15 minutes.' }),
        { status: 429, headers: corsHeaders }
      );
    }
    try {
      const data = await readJsonBody<Record<string, any>>(request, 32 * 1024);
      const fullName = String(data.fullName || '').trim();
      const email = String(data.email || '').toLowerCase().trim();
      const phone = normalizePhone10(data.phone);
      const password = String(data.password || '').trim();
      const address = String(data.address || '').trim();
      const city = String(data.city || '').trim();
      const state = String(data.state || '').trim();
      const pincode = String(data.pincode || '').replace(/[^0-9]/g, '').slice(0, 6);

      if (!fullName || fullName.length < 2) {
        return new Response(JSON.stringify({ success: false, error: 'Please enter your full name.' }), { status: 400, headers: corsHeaders });
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return new Response(JSON.stringify({ success: false, error: 'Please enter a valid email address.' }), { status: 400, headers: corsHeaders });
      }
      if (!phone || phone.length !== 10) {
        return new Response(JSON.stringify({ success: false, error: 'Please enter a valid 10-digit Indian mobile number.' }), { status: 400, headers: corsHeaders });
      }
      if (!password || password.length < 8) {
        return new Response(JSON.stringify({ success: false, error: 'Password must be at least 8 characters long.' }), { status: 400, headers: corsHeaders });
      }

      const existing: any = await db
        .prepare(`SELECT id, email, phone, password_hash, auth_provider FROM customers WHERE LOWER(email) = ? OR phone = ? LIMIT 1`)
        .bind(email, phone)
        .first();

      if (existing) {
        // Allow a customer previously added by Admin (passwordless) with matching email to claim their account cleanly
        const isAdminUnclaimed =
          existing.email?.toLowerCase() === email &&
          (!existing.password_hash || existing.auth_provider === 'admin');
        if (!isAdminUnclaimed) {
          return new Response(
            JSON.stringify({
              success: false,
              error: 'An account with this email or mobile number already exists. Please sign in.'
            }),
            { status: 409, headers: corsHeaders }
          );
        }

        const salt = generateSalt();
        const passwordHash = await hashCustomerPassword(password, salt);
        await db
          .prepare(`
            UPDATE customers
            SET full_name = ?, phone = COALESCE(NULLIF(?, ''), phone), password_hash = ?, salt = ?,
                address = CASE WHEN ? != '' THEN ? ELSE address END,
                city = CASE WHEN ? != '' THEN ? ELSE city END,
                state = CASE WHEN ? != '' THEN ? ELSE state END,
                pincode = CASE WHEN ? != '' THEN ? ELSE pincode END,
                auth_provider = 'password',
                updated_at = datetime('now', 'utc')
            WHERE id = ?
          `)
          .bind(
            fullName, phone, passwordHash, salt,
            address, address, city, city, state, state, pincode, pincode,
            existing.id
          )
          .run();

        const updated: any = await db.prepare('SELECT * FROM customers WHERE id = ? LIMIT 1').bind(existing.id).first();
        const customerObj = formatCustomerRow(updated);
        const token = await createCustomerToken(customerObj, env?.CUSTOMER_SESSION_SECRET);
        return new Response(
          JSON.stringify({
            success: true,
            customer: customerObj,
            token,
            message: 'Account activated successfully! Your past orders are linked.'
          }),
          { status: 200, headers: makeSessionHeaders(token) }
        );
      }

      const salt = generateSalt();
      const passwordHash = await hashCustomerPassword(password, salt);
      const id = 'cust_' + crypto.randomUUID();

      await db
        .prepare(`
          INSERT INTO customers (id, full_name, email, phone, password_hash, salt, address, city, state, pincode, auth_provider, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'password', datetime('now', 'utc'), datetime('now', 'utc'))
        `)
        .bind(id, fullName, email, phone, passwordHash, salt, address, city, state, pincode)
        .run();

      const customerObj = { id, fullName, email, phone, address, city, state, pincode, authProvider: 'password' };
      const token = await createCustomerToken(customerObj, env?.CUSTOMER_SESSION_SECRET);

      return new Response(
        JSON.stringify({
          success: true,
          customer: customerObj,
          token,
          message: 'Account created successfully! Welcome to Satvastones.'
        }),
        { status: 201, headers: makeSessionHeaders(token) }
      );
    } catch (err: any) {
      console.error('[api/customer/register]', err);
      const msg = String(err?.message || '');
      if (/UNIQUE constraint/i.test(msg)) {
        return new Response(
          JSON.stringify({ success: false, error: 'An account with this email or mobile number already exists. Please sign in.' }),
          { status: 409, headers: corsHeaders }
        );
      }
      return new Response(JSON.stringify({ success: false, error: 'Registration failed. Please try again.' }), { status: 500, headers: corsHeaders });
    }
  }

  // ----------------------------------------------------
  // 2. GOOGLE OAUTH: POST /api/customer/google
  // ----------------------------------------------------
  if (pathname === '/api/customer/google' && request.method === 'POST') {
    if (isRateLimited(`google-auth:${clientIp}`, 20, 15 * 60 * 1000)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Too many sign-in attempts. Please wait a few minutes.' }),
        { status: 429, headers: corsHeaders }
      );
    }
    try {
      const data = await readJsonBody<Record<string, any>>(request, 16 * 1024);
      const credential = String(data.credential || '').trim();
      if (!credential) {
        return new Response(JSON.stringify({ success: false, error: 'Missing Google sign-in token.' }), { status: 400, headers: corsHeaders });
      }

      const clientId = await resolveGoogleClientId(env, db);
      if (!clientId) {
        return new Response(
          JSON.stringify({ success: false, error: 'Google Sign-In is not configured for this store yet. Please sign in with email and password.' }),
          { status: 503, headers: corsHeaders }
        );
      }

      const googleProfile = await verifyGoogleIdToken(credential, clientId);
      if (!googleProfile) {
        return new Response(
          JSON.stringify({ success: false, error: 'Google sign-in could not be verified. Please try again or use email & password.' }),
          { status: 401, headers: corsHeaders }
        );
      }

      let row: any = await db
        .prepare('SELECT * FROM customers WHERE LOWER(email) = ? LIMIT 1')
        .bind(googleProfile.email)
        .first();

      if (!row) {
        const id = 'cust_' + crypto.randomUUID();
        await db
          .prepare(`
            INSERT INTO customers (id, full_name, email, phone, password_hash, salt, address, city, state, pincode, auth_provider, created_at, updated_at)
            VALUES (?, ?, ?, NULL, '', '', '', '', '', '', 'google', datetime('now', 'utc'), datetime('now', 'utc'))
          `)
          .bind(id, googleProfile.name, googleProfile.email)
          .run();
        row = await db.prepare('SELECT * FROM customers WHERE id = ? LIMIT 1').bind(id).first();
      } else if (!String(row.full_name || '').trim() && googleProfile.name) {
        await db
          .prepare(`UPDATE customers SET full_name = ?, updated_at = datetime('now', 'utc') WHERE id = ?`)
          .bind(googleProfile.name, row.id)
          .run();
        row.full_name = googleProfile.name;
      }

      const customerObj = formatCustomerRow(row);
      const token = await createCustomerToken(customerObj, env?.CUSTOMER_SESSION_SECRET);

      return new Response(
        JSON.stringify({
          success: true,
          customer: customerObj,
          token,
          needsPhone: !customerObj.phone,
          message: `Signed in as ${customerObj.fullName || customerObj.email}.`
        }),
        { status: 200, headers: makeSessionHeaders(token) }
      );
    } catch (err: any) {
      console.error('[api/customer/google]', err);
      return new Response(
        JSON.stringify({ success: false, error: 'Unable to complete Google sign-in. Please try again.' }),
        { status: 500, headers: corsHeaders }
      );
    }
  }

  // ----------------------------------------------------
  // 3. LOGIN: POST /api/customer/login
  // ----------------------------------------------------
  if (pathname === '/api/customer/login' && request.method === 'POST') {
    const rateStatus = checkCustomerRateLimit(clientIp);
    if (!rateStatus.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Too many failed login attempts. Please retry in ${rateStatus.waitMinutes || 15} minutes.`,
          locked: true
        }),
        { status: 429, headers: corsHeaders }
      );
    }

    try {
      const data = await readJsonBody<Record<string, any>>(request, 16 * 1024);
      const identifier = String(data.identifier || '').trim();
      const password = String(data.password || '').trim();

      if (!identifier || !password) {
        return new Response(JSON.stringify({ success: false, error: 'Email/Phone and password are required.' }), { status: 400, headers: corsHeaders });
      }

      const cleanPhone = normalizePhone10(identifier);

      const row: any = await db
        .prepare(`
          SELECT * FROM customers
          WHERE LOWER(email) = ? OR (length(?) = 10 AND phone = ?)
          LIMIT 1
        `)
        .bind(identifier.toLowerCase(), cleanPhone, cleanPhone)
        .first();

      if (!row) {
        recordCustomerFailure(clientIp);
        return new Response(
          JSON.stringify({ success: false, error: 'Invalid email, mobile number, or password.' }),
          { status: 401, headers: corsHeaders }
        );
      }

      if (!row.password_hash || !row.salt) {
        if (row.auth_provider === 'google') {
          return new Response(
            JSON.stringify({
              success: false,
              error: 'This account uses Google Sign-In. Please click "Continue with Google" to sign in.'
            }),
            { status: 401, headers: corsHeaders }
          );
        }
        return new Response(
          JSON.stringify({
            success: false,
            error: 'No password has been set for this account yet. Please use "Create account" with the same email or click "Continue with Google".'
          }),
          { status: 401, headers: corsHeaders }
        );
      }

      const isValid = await verifyCustomerPassword(password, row.salt, row.password_hash);
      if (!isValid) {
        const failStatus = recordCustomerFailure(clientIp);
        return new Response(
          JSON.stringify({
            success: false,
            error: `Invalid email, mobile number, or password. ${failStatus.remaining} attempts remaining.`
          }),
          { status: 401, headers: corsHeaders }
        );
      }

      clearCustomerFailure(clientIp);

      const customerObj = formatCustomerRow(row);
      const token = await createCustomerToken(customerObj, env?.CUSTOMER_SESSION_SECRET);

      return new Response(
        JSON.stringify({
          success: true,
          customer: customerObj,
          token,
          message: `Welcome back, ${customerObj.fullName}!`
        }),
        { status: 200, headers: makeSessionHeaders(token) }
      );
    } catch {
      return new Response(JSON.stringify({ success: false, error: 'Authentication failed.' }), { status: 500, headers: corsHeaders });
    }
  }

  // ----------------------------------------------------
  // 4. PROFILE: GET /api/customer/profile
  // ----------------------------------------------------
  if (pathname === '/api/customer/profile' && request.method === 'GET') {
    const auth = await getAuthCustomer(request, env);
    if (!auth) {
      return new Response(JSON.stringify({ success: false, error: 'Please sign in to view your profile.' }), { status: 401, headers: corsHeaders });
    }

    const row: any = await db.prepare('SELECT * FROM customers WHERE id = ? LIMIT 1').bind(auth.id).first();
    if (!row) {
      return new Response(JSON.stringify({ success: false, error: 'Customer not found.' }), { status: 404, headers: corsHeaders });
    }

    return new Response(
      JSON.stringify({
        success: true,
        customer: formatCustomerRow(row)
      }),
      { status: 200, headers: corsHeaders }
    );
  }

  // ----------------------------------------------------
  // 5. UPDATE PROFILE/PHONE/ADDRESS: PUT /api/customer/profile
  // ----------------------------------------------------
  if (pathname === '/api/customer/profile' && request.method === 'PUT') {
    const auth = await getAuthCustomer(request, env);
    if (!auth) {
      return new Response(JSON.stringify({ success: false, error: 'Unauthorized.' }), { status: 401, headers: corsHeaders });
    }

    try {
      const data = await readJsonBody<Record<string, any>>(request, 16 * 1024);
      const current: any = await db.prepare('SELECT * FROM customers WHERE id = ? LIMIT 1').bind(auth.id).first();
      if (!current) {
        return new Response(JSON.stringify({ success: false, error: 'Customer not found.' }), { status: 404, headers: corsHeaders });
      }

      const fullName = String(data.fullName !== undefined ? data.fullName : current.full_name || auth.name).trim();
      const rawPhoneProvided = data.phone !== undefined;
      const phone = rawPhoneProvided ? normalizePhone10(data.phone) : (current.phone ? normalizePhone10(current.phone) : '');
      const address = String(data.address !== undefined ? data.address : current.address || '').trim();
      const city = String(data.city !== undefined ? data.city : current.city || '').trim();
      const state = String(data.state !== undefined ? data.state : current.state || '').trim();
      const pincode = String(data.pincode !== undefined ? data.pincode : current.pincode || '').replace(/[^0-9]/g, '').slice(0, 6);

      if (!fullName || fullName.length < 2) {
        return new Response(JSON.stringify({ success: false, error: 'Please enter your full name.' }), { status: 400, headers: corsHeaders });
      }
      if (rawPhoneProvided && String(data.phone).trim() !== '' && phone.length !== 10) {
        return new Response(JSON.stringify({ success: false, error: 'Please enter a valid 10-digit Indian mobile number.' }), { status: 400, headers: corsHeaders });
      }

      if (phone) {
        const conflict: any = await db
          .prepare('SELECT id FROM customers WHERE phone = ? AND id != ? LIMIT 1')
          .bind(phone, auth.id)
          .first();
        if (conflict) {
          return new Response(
            JSON.stringify({ success: false, error: 'This mobile number is already linked to another account.' }),
            { status: 409, headers: corsHeaders }
          );
        }
      }

      await db
        .prepare(`
          UPDATE customers
          SET full_name = ?, phone = ?, address = ?, city = ?, state = ?, pincode = ?, updated_at = datetime('now', 'utc')
          WHERE id = ?
        `)
        .bind(fullName, phone || null, address, city, state, pincode, auth.id)
        .run();

      const updated: any = await db.prepare('SELECT * FROM customers WHERE id = ? LIMIT 1').bind(auth.id).first();
      const customerObj = formatCustomerRow(updated);
      const token = await createCustomerToken(customerObj, env?.CUSTOMER_SESSION_SECRET);

      return new Response(
        JSON.stringify({
          success: true,
          message: 'Profile & delivery address updated successfully.',
          customer: customerObj,
          token
        }),
        { status: 200, headers: makeSessionHeaders(token) }
      );
    } catch (err: any) {
      console.error('[api/customer/profile PUT]', err);
      return new Response(JSON.stringify({ success: false, error: 'Unable to update profile.' }), { status: 500, headers: corsHeaders });
    }
  }

  // ----------------------------------------------------
  // 6. CUSTOMER ORDERS: GET /api/customer/orders
  // ----------------------------------------------------
  if (pathname === '/api/customer/orders' && request.method === 'GET') {
    const auth = await getAuthCustomer(request, env);
    if (!auth) {
      return new Response(JSON.stringify({ success: false, error: 'Please sign in to view your order history.' }), { status: 401, headers: corsHeaders });
    }

    try {
      // Read latest email/phone from DB so newly linked phone numbers show orders immediately
      const dbCust: any = await db
        .prepare('SELECT email, phone FROM customers WHERE id = ? LIMIT 1')
        .bind(auth.id)
        .first();
      const email = String(dbCust?.email || auth.email || '').toLowerCase().trim();
      const phone = normalizePhone10(dbCust?.phone || auth.phone || '');

      const { results } = await db
        .prepare(`
          SELECT * FROM orders
          WHERE (length(?) > 0 AND LOWER(TRIM(email)) = ?)
             OR (length(?) = 10 AND substr(replace(replace(replace(replace(replace(COALESCE(phone,''), ' ', ''), '-', ''), '+', ''), '(', ''), ')', ''), -10) = ?)
          ORDER BY datetime(created_at) DESC
          LIMIT 50
        `)
        .bind(email, email, phone, phone)
        .all();

      const orders = (results || []).map((row: any) => {
        let items: any[] = [];
        try {
          items = JSON.parse(row.items_json || '[]');
        } catch {}

        return {
          id: row.id,
          orderNumber: row.order_number,
          createdAt: row.created_at,
          customerName: row.customer_name,
          email: row.email,
          phone: row.phone,
          address: row.address,
          city: row.city,
          state: row.state,
          pincode: row.pincode,
          items,
          subtotalPaise: row.subtotal_paise,
          shippingPaise: row.shipping_paise,
          discountPaise: row.discount_paise,
          totalPaise: row.total_paise,
          paymentMethod: row.payment_method,
          paymentStatus: row.payment_status,
          fulfillmentStatus: row.fulfillment_status,
          courierPartner: row.courier_partner || '',
          trackingNumber: row.tracking_number || null
        };
      });

      return new Response(
        JSON.stringify({ success: true, orders, count: orders.length }),
        { status: 200, headers: corsHeaders }
      );
    } catch (err: any) {
      console.error('[api/customer/orders GET]', err);
      return new Response(JSON.stringify({ success: false, error: 'Unable to load orders.' }), { status: 500, headers: corsHeaders });
    }
  }

  // ----------------------------------------------------
  // 7. LOGOUT: POST /api/customer/logout
  // ----------------------------------------------------
  if (pathname === '/api/customer/logout') {
    if (request.method !== 'POST') {
      return new Response(
        JSON.stringify({ success: false, error: 'Method Not Allowed. Use POST to sign out.' }),
        { status: 405, headers: { ...corsHeaders, Allow: 'POST, OPTIONS' } }
      );
    }
    const responseHeaders = new Headers(corsHeaders);
    responseHeaders.append(
      'Set-Cookie',
      `satva_customer_session=; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Path=/`
    );

    return new Response(
      JSON.stringify({ success: true, message: 'Signed out successfully.' }),
      { status: 200, headers: responseHeaders }
    );
  }

  return new Response(JSON.stringify({ error: 'Endpoint not found' }), { status: 404, headers: corsHeaders });
}
