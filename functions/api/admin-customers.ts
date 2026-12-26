// Cloudflare Worker Endpoint: /api/admin/customers
// Admin-only manual customer directory CRUD so owners can add offline/WhatsApp customers
// and link their orders for easy self-service tracking on /account and /track-order.
import { verifyAdminAuth } from '../../src/lib/server-auth';
import { hashCustomerPassword, generateSalt } from '../../src/lib/customer-auth';
import { readJsonBody } from '../../src/lib/http';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json'
};

function normalizePhone10(raw: unknown): string {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return '';
}

function cleanOrderPhoneSql(expr: string): string {
  return `substr(replace(replace(replace(replace(replace(COALESCE(${expr},''), ' ', ''), '-', ''), '+', ''), '(', ''), ')', ''), -10)`;
}

export async function handleAdminCustomersRequest(request: Request, env: any): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const isAuth = await verifyAdminAuth(request, env);
  if (!isAuth) {
    return new Response(
      JSON.stringify({ success: false, error: 'Unauthorized: Admin authentication required.' }),
      { status: 401, headers: corsHeaders }
    );
  }

  const db = env.DB;
  if (!db) {
    return new Response(
      JSON.stringify({ success: false, error: 'Database binding "DB" is not available.' }),
      { status: 503, headers: corsHeaders }
    );
  }

  const url = new URL(request.url);

  // GET /api/admin/customers
  if (request.method === 'GET') {
    try {
      const { results: custRows } = await db
        .prepare(`
          SELECT id, full_name, email, phone, address, city, state, pincode,
                 COALESCE(auth_provider, 'password') AS auth_provider,
                 CASE WHEN LENGTH(COALESCE(password_hash, '')) > 0 THEN 1 ELSE 0 END AS has_password,
                 created_at, updated_at
          FROM customers
          ORDER BY datetime(created_at) DESC
          LIMIT 300
        `)
        .all();

      const { results: orderRows } = await db
        .prepare(`SELECT order_number, email, phone, total_paise, fulfillment_status, created_at FROM orders`)
        .all();

      const orders = (orderRows || []) as any[];
      const customers = (custRows || []).map((c: any) => {
        const cEmail = String(c.email || '').toLowerCase().trim();
        const cPhone = normalizePhone10(c.phone);
        const matched = orders.filter((o) => {
          const oEmail = String(o.email || '').toLowerCase().trim();
          const oPhone = normalizePhone10(o.phone);
          return (cEmail && oEmail === cEmail) || (cPhone.length === 10 && oPhone === cPhone);
        });
        const totalSpentPaise = matched.reduce((sum, o) => sum + (Number(o.total_paise) || 0), 0);
        return {
          id: c.id,
          fullName: c.full_name,
          email: c.email,
          phone: c.phone || '',
          address: c.address || '',
          city: c.city || '',
          state: c.state || '',
          pincode: c.pincode || '',
          authProvider: c.auth_provider || (c.has_password ? 'password' : 'admin'),
          hasPassword: Boolean(c.has_password),
          orderCount: matched.length,
          totalSpentPaise,
          lastOrderNumber: matched[0]?.order_number || '',
          createdAt: c.created_at,
          updatedAt: c.updated_at
        };
      });

      return new Response(
        JSON.stringify({ success: true, customers, count: customers.length }),
        { status: 200, headers: corsHeaders }
      );
    } catch (err: any) {
      console.error('[api/admin/customers GET]', err);
      return new Response(JSON.stringify({ success: false, error: 'Failed to load customers.' }), { status: 500, headers: corsHeaders });
    }
  }

  // POST /api/admin/customers (create) or PUT (update)
  if (request.method === 'POST' || request.method === 'PUT') {
    try {
      const data = await readJsonBody<Record<string, any>>(request, 32 * 1024);
      const id = String(data.id || '').trim();
      const fullName = String(data.fullName || '').trim();
      const email = String(data.email || '').toLowerCase().trim();
      const phone = normalizePhone10(data.phone);
      const password = String(data.password || '').trim();
      const address = String(data.address || '').trim();
      const city = String(data.city || '').trim();
      const state = String(data.state || '').trim();
      const pincode = String(data.pincode || '').replace(/[^0-9]/g, '').slice(0, 6);

      if (!fullName || fullName.length < 2) {
        return new Response(JSON.stringify({ success: false, error: 'Customer name is required.' }), { status: 400, headers: corsHeaders });
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return new Response(JSON.stringify({ success: false, error: 'A valid email address is required.' }), { status: 400, headers: corsHeaders });
      }
      if (data.phone && String(data.phone).trim() && phone.length !== 10) {
        return new Response(JSON.stringify({ success: false, error: 'Enter a valid 10-digit Indian mobile number.' }), { status: 400, headers: corsHeaders });
      }
      if (password && password.length < 8) {
        return new Response(JSON.stringify({ success: false, error: 'Initial password must be at least 8 characters.' }), { status: 400, headers: corsHeaders });
      }

      if (request.method === 'PUT' && id) {
        const conflict: any = await db
          .prepare(`SELECT id FROM customers WHERE (LOWER(email) = ? OR (length(?) = 10 AND phone = ?)) AND id != ? LIMIT 1`)
          .bind(email, phone, phone, id)
          .first();
        if (conflict) {
          return new Response(
            JSON.stringify({ success: false, error: 'Another customer already uses this email or mobile number.' }),
            { status: 409, headers: corsHeaders }
          );
        }

        if (password) {
          const salt = generateSalt();
          const hash = await hashCustomerPassword(password, salt);
          await db
            .prepare(`
              UPDATE customers
              SET full_name = ?, email = ?, phone = ?, address = ?, city = ?, state = ?, pincode = ?,
                  password_hash = ?, salt = ?, auth_provider = 'password', updated_at = datetime('now', 'utc')
              WHERE id = ?
            `)
            .bind(fullName, email, phone || null, address, city, state, pincode, hash, salt, id)
            .run();
        } else {
          await db
            .prepare(`
              UPDATE customers
              SET full_name = ?, email = ?, phone = ?, address = ?, city = ?, state = ?, pincode = ?,
                  updated_at = datetime('now', 'utc')
              WHERE id = ?
            `)
            .bind(fullName, email, phone || null, address, city, state, pincode, id)
            .run();
        }

        return new Response(
          JSON.stringify({ success: true, id, message: 'Customer updated.' }),
          { status: 200, headers: corsHeaders }
        );
      }

      // POST: Create new customer (or report conflict cleanly)
      const existing: any = await db
        .prepare(`SELECT id FROM customers WHERE LOWER(email) = ? OR (length(?) = 10 AND phone = ?) LIMIT 1`)
        .bind(email, phone, phone)
        .first();
      if (existing) {
        return new Response(
          JSON.stringify({ success: false, error: 'Customer already exists with this email or mobile number.' }),
          { status: 409, headers: corsHeaders }
        );
      }

      let passwordHash = '';
      let salt = '';
      let authProvider = 'admin';
      if (password) {
        salt = generateSalt();
        passwordHash = await hashCustomerPassword(password, salt);
        authProvider = 'password';
      }

      const newId = 'cust_' + crypto.randomUUID();
      await db
        .prepare(`
          INSERT INTO customers (id, full_name, email, phone, password_hash, salt, address, city, state, pincode, auth_provider, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'utc'), datetime('now', 'utc'))
        `)
        .bind(newId, fullName, email, phone || null, passwordHash, salt, address, city, state, pincode, authProvider)
        .run();

      // Count any pre-existing orders linked by email/phone
      const linkedRow: any = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM orders WHERE LOWER(TRIM(email)) = ? OR (length(?) = 10 AND ${cleanOrderPhoneSql('phone')} = ?)`)
        .bind(email, phone, phone)
        .first();

      return new Response(
        JSON.stringify({
          success: true,
          customer: {
            id: newId,
            fullName,
            email,
            phone,
            address,
            city,
            state,
            pincode,
            authProvider,
            hasPassword: Boolean(passwordHash),
            orderCount: Number(linkedRow?.cnt || 0)
          },
          message: `Customer saved (${Number(linkedRow?.cnt || 0)} linked orders).`
        }),
        { status: 201, headers: corsHeaders }
      );
    } catch (err: any) {
      console.error('[api/admin/customers POST/PUT]', err);
      const msg = String(err?.message || '');
      if (/UNIQUE constraint/i.test(msg)) {
        return new Response(
          JSON.stringify({ success: false, error: 'A customer with this email or mobile number already exists.' }),
          { status: 409, headers: corsHeaders }
        );
      }
      return new Response(JSON.stringify({ success: false, error: 'Failed to save customer.' }), { status: 500, headers: corsHeaders });
    }
  }

  // DELETE /api/admin/customers?id=...
  if (request.method === 'DELETE') {
    const id = (url.searchParams.get('id') || '').trim();
    if (!id) {
      return new Response(JSON.stringify({ success: false, error: 'Customer id is required.' }), { status: 400, headers: corsHeaders });
    }
    try {
      await db.prepare('DELETE FROM customers WHERE id = ?').bind(id).run();
      return new Response(JSON.stringify({ success: true, message: 'Customer removed.' }), { status: 200, headers: corsHeaders });
    } catch (err: any) {
      console.error('[api/admin/customers DELETE]', err);
      return new Response(JSON.stringify({ success: false, error: 'Failed to delete customer.' }), { status: 500, headers: corsHeaders });
    }
  }

  return new Response(JSON.stringify({ success: false, error: 'Method not allowed.' }), { status: 405, headers: corsHeaders });
}
