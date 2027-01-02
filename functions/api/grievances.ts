// Cloudflare Worker / Pages Function: /api/grievances
// Formal Consumer Grievance Redressal API compliant with India's
// Consumer Protection (E-Commerce) (Amendment) Rules, 2026 [G.S.R. 789(E)]:
//  - Records complaints verbatim in Cloudflare D1 (`grievances`)
//  - Issues unique ticket ID, 48-hour acknowledgement & 30-day resolution deadlines
//  - Sends & returns an exact copy of the complaint as recorded
import { clientIp, escapeHtml, isRateLimited, readJsonBody } from '../../src/lib/http';
import { verifyAdminAuth } from '../../src/lib/server-auth';
import { dispatchEmail, loadGrowthConfig } from '../../src/lib/growth-agent';

interface Env {
  DB: any;
  [key: string]: any;
}

const jsonHeaders = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store'
};

const ensuredGrievanceDbs = new WeakSet<object>();

async function ensureGrievancesTable(db: any): Promise<void> {
  if (!db) return;
  if (typeof db === 'object' && ensuredGrievanceDbs.has(db)) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS grievances (
        id TEXT PRIMARY KEY,
        ticket_number TEXT UNIQUE NOT NULL,
        complainant_name TEXT NOT NULL,
        email TEXT NOT NULL,
        phone TEXT,
        order_ref TEXT,
        category TEXT NOT NULL,
        subject TEXT NOT NULL,
        complaint_text TEXT NOT NULL,
        recorded_copy_text TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'RECORDED_ACKNOWLEDGED',
        email_copy_sent INTEGER NOT NULL DEFAULT 0,
        ack_deadline_at TEXT NOT NULL,
        resolution_deadline_at TEXT NOT NULL,
        user_agent TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
      )`
    )
    .run();
  if (typeof db === 'object') ensuredGrievanceDbs.add(db);
}

function formatIstTimestamp(date: Date): string {
  return (
    date.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    }) + ' IST'
  );
}

function buildRecordedCopyText(params: {
  ticketNumber: string;
  recordedAtIst: string;
  recordedAtIso: string;
  ackDeadlineIst: string;
  resolutionDeadlineIst: string;
  name: string;
  email: string;
  phone: string;
  orderRef: string;
  category: string;
  subject: string;
  complaintText: string;
}): string {
  return [
    '====================================================================',
    'SATVASTONES JEWELLERY - RECORDED CONSUMER GRIEVANCE COPY',
    'Issued under Consumer Protection (E-Commerce) (Amendment) Rules, 2026',
    '====================================================================',
    `Ticket Number        : ${params.ticketNumber}`,
    `Recorded Timestamp   : ${params.recordedAtIst} (${params.recordedAtIso})`,
    `Acknowledgement SLA  : Within 48 hours (by ${params.ackDeadlineIst})`,
    `Resolution SLA       : Within 30 days (by ${params.resolutionDeadlineIst})`,
    '--------------------------------------------------------------------',
    'COMPLAINANT DETAILS',
    `Full Name            : ${params.name}`,
    `Email Address        : ${params.email}`,
    `Phone / WhatsApp     : ${params.phone || 'Not provided'}`,
    `Order Reference      : ${params.orderRef || 'Not applicable / General'}`,
    `Grievance Category   : ${params.category}`,
    `Subject              : ${params.subject}`,
    '--------------------------------------------------------------------',
    'EXACT COMPLAINT AS RECORDED (VERBATIM)',
    params.complaintText,
    '--------------------------------------------------------------------',
    'DESIGNATED GRIEVANCE OFFICER',
    'Name                 : Anirudh A Verma (Proprietor & Grievance Officer)',
    'Legal Entity         : Satvastones Jewellery (Sole Proprietorship)',
    'GSTIN                : 24DDAPV4074H1ZF',
    'Address              : Chala, Vapi, Gujarat 396191, India',
    'Grievance Email      : grievance@satvastones.in (CC: support@satvastones.in)',
    'Helpline             : +91 90167 03180 (Mon-Sat, 10:00 AM - 7:00 PM IST)',
    '--------------------------------------------------------------------',
    'EXTERNAL ESCALATION (NATIONAL CONSUMER HELPLINE)',
    'Toll-Free Helpline   : 1915 or 1800-11-4000 | WhatsApp: 8800001915',
    'Portal               : https://consumerhelpline.gov.in/',
    '===================================================================='
  ].join('\n');
}

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, { status: 204 });
}

export async function onRequestGet(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;
  const isAdmin = await verifyAdminAuth(request, env);
  if (!isAdmin) {
    return new Response(JSON.stringify({ success: false, error: 'Unauthorized: Admin authentication required.' }), {
      status: 401,
      headers: jsonHeaders
    });
  }
  if (!env?.DB) {
    return new Response(JSON.stringify({ success: false, error: 'Database unavailable.' }), {
      status: 503,
      headers: jsonHeaders
    });
  }
  try {
    await ensureGrievancesTable(env.DB);
    const { results } = await env.DB.prepare(
      `SELECT id, ticket_number, complainant_name, email, phone, order_ref, category, subject,
              complaint_text, status, email_copy_sent, ack_deadline_at, resolution_deadline_at, created_at
       FROM grievances
       ORDER BY created_at DESC
       LIMIT 200`
    ).all();
    return new Response(JSON.stringify({ success: true, grievances: results || [] }), {
      status: 200,
      headers: jsonHeaders
    });
  } catch (err) {
    console.error('[api/grievances GET]', err);
    return new Response(JSON.stringify({ success: false, error: 'Unable to fetch grievances.' }), {
      status: 500,
      headers: jsonHeaders
    });
  }
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  const ip = clientIp(request);
  if (await isRateLimited(`grievance:${ip}`, 8, 600_000)) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Too many submissions. Please email grievance@satvastones.in or call +91 90167 03180.'
      }),
      { status: 429, headers: jsonHeaders }
    );
  }

  const body = await readJsonBody<Record<string, unknown>>(request, 24_576);
  if (!body) {
    return new Response(JSON.stringify({ success: false, error: 'Invalid JSON request body.' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const name = String(body.name || '').trim().slice(0, 120);
  const email = String(body.email || '').trim().toLowerCase().slice(0, 160);
  const phone = String(body.phone || '').replace(/[^0-9+\-\s]/g, '').trim().slice(0, 20);
  const orderRef = String(body.orderRef || '').trim().slice(0, 64);
  const allowedCategories = new Set([
    'Order Delivery / Delay',
    'Transit Damage / Replacement',
    'Size Exchange / Return',
    'Payment / Billing / GST Invoice',
    'Pricing / Discount Transparency',
    'Personal Data / DPDP Privacy',
    'Other Consumer Grievance'
  ]);
  const rawCategory = String(body.category || '').trim();
  const category = allowedCategories.has(rawCategory) ? rawCategory : 'Other Consumer Grievance';
  const subject = String(body.subject || '').trim().slice(0, 180);
  const complaintText = String(body.complaintText || '').trim().slice(0, 4000);
  const consent = Boolean(body.consent);

  if (!name) {
    return new Response(JSON.stringify({ success: false, error: 'Please enter your full name.' }), {
      status: 400,
      headers: jsonHeaders
    });
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return new Response(JSON.stringify({ success: false, error: 'Please enter a valid email address so we can send your recorded copy.' }), {
      status: 400,
      headers: jsonHeaders
    });
  }
  if (!subject || subject.length < 4) {
    return new Response(JSON.stringify({ success: false, error: 'Please enter a brief subject for your grievance.' }), {
      status: 400,
      headers: jsonHeaders
    });
  }
  if (!complaintText || complaintText.length < 10) {
    return new Response(JSON.stringify({ success: false, error: 'Please describe your complaint (at least 10 characters).' }), {
      status: 400,
      headers: jsonHeaders
    });
  }
  if (!consent) {
    return new Response(JSON.stringify({ success: false, error: 'Please confirm consent to record and process your grievance.' }), {
      status: 400,
      headers: jsonHeaders
    });
  }

  const now = new Date();
  const ackDeadline = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const resolutionDeadline = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const yyyymmdd = now.toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const ticketNumber = `GRV-${yyyymmdd}-${rand}`;
  const id = `grv-${now.getTime().toString(36)}-${rand.toLowerCase()}`;

  const recordedAtIst = formatIstTimestamp(now);
  const ackDeadlineIst = formatIstTimestamp(ackDeadline);
  const resolutionDeadlineIst = formatIstTimestamp(resolutionDeadline);

  const recordedCopyText = buildRecordedCopyText({
    ticketNumber,
    recordedAtIst,
    recordedAtIso: now.toISOString(),
    ackDeadlineIst,
    resolutionDeadlineIst,
    name,
    email,
    phone,
    orderRef,
    category,
    subject,
    complaintText
  });

  let emailCopySent = false;
  let emailDeliveryNote = 'Download or print your exact recorded copy below. Our Grievance Officer will also respond to your email within 48 hours.';

  try {
    if (env?.DB) {
      await ensureGrievancesTable(env.DB);
      await env.DB.prepare(
        `INSERT INTO grievances (
          id, ticket_number, complainant_name, email, phone, order_ref,
          category, subject, complaint_text, recorded_copy_text,
          status, email_copy_sent, ack_deadline_at, resolution_deadline_at, user_agent
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'RECORDED_ACKNOWLEDGED', 0, ?, ?, ?)`
      )
        .bind(
          id,
          ticketNumber,
          name,
          email,
          phone || null,
          orderRef || null,
          category,
          subject,
          complaintText,
          recordedCopyText,
          ackDeadline.toISOString(),
          resolutionDeadline.toISOString(),
          (request.headers.get('User-Agent') || '').slice(0, 240)
        )
        .run();

      // Dispatch exact verbatim recorded copy via configured transactional email provider (if enabled)
      try {
        const growthConfig = await loadGrowthConfig(env.DB, env);
        const emailHtml = `
          <div style="font-family: Arial, sans-serif; color: #1b1c1b; max-width: 640px; margin: 0 auto; line-height: 1.6;">
            <h2 style="margin-bottom: 4px;">Recorded Grievance Copy (${escapeHtml(ticketNumber)})</h2>
            <p style="font-size: 13px; color: #4f4349; margin-top: 0;">
              Issued under India's Consumer Protection (E-Commerce) (Amendment) Rules, 2026. Below is the exact verbatim copy of your complaint as recorded by Satvastones Jewellery.
            </p>
            <pre style="white-space: pre-wrap; background: #f6f3f1; border: 1px solid #d3c2c9; padding: 14px; font-size: 12px; line-height: 1.55;">${escapeHtml(recordedCopyText)}</pre>
            <p style="font-size: 12px; color: #4f4349;">
              Grievance Officer: Anirudh A Verma | grievance@satvastones.in | +91 90167 03180<br/>
              National Consumer Helpline: 1915 | https://consumerhelpline.gov.in/
            </p>
          </div>
        `;
        const mailRes = await dispatchEmail(env.DB, growthConfig, {
          to: email,
          recipientName: name,
          subject: `[${ticketNumber}] Exact Recorded Copy of Your Grievance - Satvastones Jewellery`,
          html: emailHtml,
          text: recordedCopyText,
          channel: 'email',
          triggerType: 'grievance_recorded_copy'
        });
        if (mailRes.status === 'SENT') {
          emailCopySent = true;
          emailDeliveryNote = `An exact copy of your recorded complaint has been emailed to ${email}, and is also ready to download or print below.`;
          await env.DB.prepare('UPDATE grievances SET email_copy_sent = 1 WHERE id = ?').bind(id).run();
        }
      } catch {
        /* fallback: buyer still gets immediate exact recorded copy & download/print receipt */
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        ticketNumber,
        recordedAtIst,
        ackDeadlineIst,
        resolutionDeadlineIst,
        emailCopySent,
        emailDeliveryNote,
        recordedCopyText
      }),
      { status: 201, headers: jsonHeaders }
    );
  } catch (err) {
    console.error('[api/grievances POST]', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Unable to record grievance right now. Please email grievance@satvastones.in or call +91 90167 03180.'
      }),
      { status: 500, headers: jsonHeaders }
    );
  }
}
