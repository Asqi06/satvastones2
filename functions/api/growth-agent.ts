// Cloudflare Worker / Pages Function: /api/growth-agent
// Admin-only dashboard API for Conversion Funnel Analytics, Autonomous Manager Controls,
// WAHA/Webhook/Email transport config, manual agent runs, and nightly owner report previews.
import { buildBagSavedStep1Email } from '../../src/lib/email-templates';
import { verifyAdminAuth } from '../../src/lib/server-auth';
import { buildBagSavedStep1Email } from '../../src/lib/email-templates';
import {
  type AisensyAutomationKey,
  buildAnalyticsSnapshot,
  dispatchEmail,
  dispatchWhatsapp,
  ensureGrowthTables,
  formatRupees,
  loadGrowthConfig,
  normalizeAisensyCampaigns,
  normalizePhone10,
  runAutonomousGrowthCycle,
  saveGrowthConfig,
  sendNightlyOwnerReport
} from '../../src/lib/growth-agent';
import { buildBagSavedStep1Email } from '../../src/lib/email-templates';
import { readJsonBody } from '../../src/lib/http';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json'
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: corsHeaders });
}

// GET /api/growth-agent?days=7
export async function onRequestGet(context: { request: Request; env: any }) {
  const { request, env } = context;
  const db = env?.DB;

  const isAdmin = await verifyAdminAuth(request, env);
  if (!isAdmin) {
    return new Response(JSON.stringify({ success: false, error: 'Unauthorized: Admin authentication required.' }), {
      status: 401,
      headers: corsHeaders
    });
  }

  if (!db) {
    return new Response(JSON.stringify({ success: false, error: 'D1 Database binding not available.' }), {
      status: 503,
      headers: corsHeaders
    });
  }

  try {
    await ensureGrowthTables(db);
    const url = new URL(request.url);
    const days = Math.max(1, Math.min(90, Number(url.searchParams.get('days')) || 7));
    const [config, analytics] = await Promise.all([
      loadGrowthConfig(db, env),
      buildAnalyticsSnapshot(db, days)
    ]);

    return new Response(
      JSON.stringify({
        success: true,
        config: {
          ...config,
          aisensyApiKeySet: Boolean(config.aisensyApiKey),
          metaAccessTokenSet: Boolean(config.metaAccessToken),
          wahaApiKeySet: Boolean(config.wahaApiKey),
          webhookSecretSet: Boolean(config.webhookSecret),
          emailApiKeySet: Boolean(config.emailApiKey),
          // Never expose raw secrets unnecessarily — send empty placeholders if env-provided
          aisensyApiKey: config.aisensyApiKey ? '••••••••' : '',
          metaAccessToken: config.metaAccessToken ? '••••••••' : '',
          wahaApiKey: config.wahaApiKey ? '••••••••' : '',
          webhookSecret: config.webhookSecret ? '••••••••' : '',
          emailApiKey: config.emailApiKey ? '••••••••' : ''
        },
        analytics
      }),
      { status: 200, headers: corsHeaders }
    );
  } catch (err: any) {
    console.error('[api/growth-agent GET]', err);
    return new Response(JSON.stringify({ success: false, error: 'Unable to load growth analytics.' }), {
      status: 500,
      headers: corsHeaders
    });
  }
}

// PUT /api/growth-agent (Save autonomous manager & channel configuration)
export async function onRequestPut(context: { request: Request; env: any }) {
  const { request, env } = context;
  const db = env?.DB;

  const isAdmin = await verifyAdminAuth(request, env);
  if (!isAdmin) {
    return new Response(JSON.stringify({ success: false, error: 'Unauthorized.' }), {
      status: 401,
      headers: corsHeaders
    });
  }

  if (!db) {
    return new Response(JSON.stringify({ success: false, error: 'Database unavailable.' }), {
      status: 503,
      headers: corsHeaders
    });
  }

  try {
    await ensureGrowthTables(db);
    const body = await readJsonBody<Record<string, any>>(request, 32 * 1024);
    const current = await loadGrowthConfig(db, env);

    // Keep existing secrets if the UI sent the masked placeholder
    const keepIfMasked = (incoming: unknown, existing: string) => {
      const str = String(incoming ?? '').trim();
      if (!str || str === '••••••••') return existing;
      return str;
    };

    const nextAisensyApiKey = body.clearAisensyApiKey
      ? ''
      : body.aisensyApiKey !== undefined
        ? keepIfMasked(body.aisensyApiKey, current.aisensyApiKey)
        : current.aisensyApiKey;

    const nextAisensyCampaigns =
      body.aisensyCampaigns && typeof body.aisensyCampaigns === 'object'
        ? normalizeAisensyCampaigns(body.aisensyCampaigns, body.aisensyCampaignName || current.aisensyCampaignName)
        : normalizeAisensyCampaigns(
            current.aisensyCampaigns,
            body.aisensyCampaignName !== undefined
              ? String(body.aisensyCampaignName).trim() || 'satva_cart_recovery'
              : current.aisensyCampaignName
          );

    const updated = await saveGrowthConfig(db, {
      enabled: body.enabled !== undefined ? Boolean(body.enabled) : current.enabled,
      whatsappProvider: ['copilot', 'aisensy', 'meta', 'waha', 'webhook'].includes(body.whatsappProvider)
        ? body.whatsappProvider
        : current.whatsappProvider,
      aisensyApiKey: nextAisensyApiKey,
      aisensyCampaignName:
        nextAisensyCampaigns.cartRecovery.campaignName ||
        (body.aisensyCampaignName !== undefined
          ? String(body.aisensyCampaignName).trim() || 'satva_cart_recovery'
          : current.aisensyCampaignName),
      aisensySource:
        body.aisensySource !== undefined
          ? String(body.aisensySource).trim() || 'satvastones-store'
          : current.aisensySource,
      aisensyCampaigns: nextAisensyCampaigns,
      metaPhoneNumberId:
        body.metaPhoneNumberId !== undefined ? String(body.metaPhoneNumberId).trim() : current.metaPhoneNumberId,
      metaAccessToken:
        body.metaAccessToken !== undefined
          ? keepIfMasked(body.metaAccessToken, current.metaAccessToken)
          : current.metaAccessToken,
      metaTemplateName:
        body.metaTemplateName !== undefined ? String(body.metaTemplateName).trim() || 'hello_world' : current.metaTemplateName,
      metaTemplateLang:
        body.metaTemplateLang !== undefined ? String(body.metaTemplateLang).trim() || 'en_US' : current.metaTemplateLang,
      metaWebhookVerifyToken:
        body.metaWebhookVerifyToken !== undefined
          ? String(body.metaWebhookVerifyToken).trim() || 'satvastones_wa_verify_2026'
          : current.metaWebhookVerifyToken,
      wahaBaseUrl: body.wahaBaseUrl !== undefined ? String(body.wahaBaseUrl).trim() : current.wahaBaseUrl,
      wahaApiKey: body.wahaApiKey !== undefined ? keepIfMasked(body.wahaApiKey, current.wahaApiKey) : current.wahaApiKey,
      wahaSession: body.wahaSession !== undefined ? String(body.wahaSession).trim() || 'default' : current.wahaSession,
      webhookUrl: body.webhookUrl !== undefined ? String(body.webhookUrl).trim() : current.webhookUrl,
      webhookSecret:
        body.webhookSecret !== undefined ? keepIfMasked(body.webhookSecret, current.webhookSecret) : current.webhookSecret,
      emailProvider: ['off', 'resend', 'brevo'].includes(body.emailProvider)
        ? body.emailProvider
        : current.emailProvider,
      emailApiKey: body.emailApiKey !== undefined ? keepIfMasked(body.emailApiKey, current.emailApiKey) : current.emailApiKey,
      emailFrom: body.emailFrom !== undefined ? String(body.emailFrom).trim() : current.emailFrom,
      ownerEmail: body.ownerEmail !== undefined ? String(body.ownerEmail).trim() : current.ownerEmail,
      ownerUrgentAlertsEnabled:
        body.ownerUrgentAlertsEnabled !== undefined
          ? Boolean(body.ownerUrgentAlertsEnabled)
          : current.ownerUrgentAlertsEnabled,
      urgentCartThresholdPaise:
        body.urgentCartThresholdPaise !== undefined
          ? Math.max(0, Number(body.urgentCartThresholdPaise) || 79900)
          : current.urgentCartThresholdPaise,
      dailyReportEnabled:
        body.dailyReportEnabled !== undefined ? Boolean(body.dailyReportEnabled) : current.dailyReportEnabled,
      dailyReportHourIst:
        body.dailyReportHourIst !== undefined ? Number(body.dailyReportHourIst) : current.dailyReportHourIst,
      maxDailyWhatsapp:
        body.maxDailyWhatsapp !== undefined ? Number(body.maxDailyWhatsapp) : current.maxDailyWhatsapp,
      quietHoursEnabled:
        body.quietHoursEnabled !== undefined ? Boolean(body.quietHoursEnabled) : current.quietHoursEnabled,
      checkoutAbandonDelayMins:
        body.checkoutAbandonDelayMins !== undefined
          ? Number(body.checkoutAbandonDelayMins)
          : current.checkoutAbandonDelayMins,
      exitOfferCouponCode:
        body.exitOfferCouponCode !== undefined
          ? String(body.exitOfferCouponCode).trim().toUpperCase() || 'STAY10'
          : current.exitOfferCouponCode
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Growth Manager & Informing Agent configuration saved.',
        config: {
          ...updated,
          aisensyApiKeySet: Boolean(updated.aisensyApiKey),
          metaAccessTokenSet: Boolean(updated.metaAccessToken),
          wahaApiKeySet: Boolean(updated.wahaApiKey),
          webhookSecretSet: Boolean(updated.webhookSecret),
          emailApiKeySet: Boolean(updated.emailApiKey),
          aisensyApiKey: updated.aisensyApiKey ? '••••••••' : '',
          metaAccessToken: updated.metaAccessToken ? '••••••••' : '',
          wahaApiKey: updated.wahaApiKey ? '••••••••' : '',
          webhookSecret: updated.webhookSecret ? '••••••••' : '',
          emailApiKey: updated.emailApiKey ? '••••••••' : ''
        }
      }),
      { status: 200, headers: corsHeaders }
    );
  } catch (err: any) {
    console.error('[api/growth-agent PUT]', err);
    return new Response(JSON.stringify({ success: false, error: 'Failed to save configuration.' }), {
      status: 500,
      headers: corsHeaders
    });
  }
}

// POST /api/growth-agent (Execute manual actions: run_cycle, send_daily_report, test_whatsapp, test_email, nudge_cart)
export async function onRequestPost(context: { request: Request; env: any }) {
  const { request, env } = context;
  const db = env?.DB;

  const isAdmin = await verifyAdminAuth(request, env);
  if (!isAdmin) {
    return new Response(JSON.stringify({ success: false, error: 'Unauthorized.' }), {
      status: 401,
      headers: corsHeaders
    });
  }

  if (!db) {
    return new Response(JSON.stringify({ success: false, error: 'Database unavailable.' }), {
      status: 503,
      headers: corsHeaders
    });
  }

  try {
    await ensureGrowthTables(db);
    const body = await readJsonBody<Record<string, any>>(request, 16 * 1024);
    const action = String(body.action || '').trim();
    const config = await loadGrowthConfig(db, env);

    if (action === 'run_cycle') {
      const summary = await runAutonomousGrowthCycle(db, env, {
        manual: true,
        bypassQuietHours: Boolean(body.bypassQuietHours)
      });
      return new Response(JSON.stringify({ success: true, summary }), { status: 200, headers: corsHeaders });
    }

    if (action === 'send_daily_report') {
      const report = await sendNightlyOwnerReport(db, env, true);
      return new Response(JSON.stringify({ success: true, report }), { status: 200, headers: corsHeaders });
    }

    if (action === 'test_whatsapp') {
      const phone = normalizePhone10(body.phone || '');
      const validKeys: AisensyAutomationKey[] = [
        'cartRecovery',
        'welcomeOffer',
        'browseRecovery',
        'orderConfirmed',
        'orderShipped'
      ];
      const automationKey: AisensyAutomationKey = validKeys.includes(body.automationKey)
        ? body.automationKey
        : 'cartRecovery';

      const incomingKey = String(body.apiKey || '').trim();
      const aisensyOverride =
        body.campaignName !== undefined ||
        body.paramMapping !== undefined ||
        body.mediaUrl !== undefined ||
        (incomingKey && incomingKey !== '••••••••')
          ? {
              apiKey: incomingKey && incomingKey !== '••••••••' ? incomingKey : undefined,
              campaignName: body.campaignName !== undefined ? String(body.campaignName).trim() : undefined,
              paramMapping: body.paramMapping !== undefined ? String(body.paramMapping).trim() : undefined,
              mediaUrl: body.mediaUrl !== undefined ? String(body.mediaUrl).trim() : undefined
            }
          : undefined;

      const sampleCoupon =
        automationKey === 'welcomeOffer'
          ? 'WELCOME15FREE'
          : automationKey === 'browseRecovery'
            ? 'SATVA10'
            : config.exitOfferCouponCode || 'STAY10';

      const testConfig =
        body.whatsappProvider && ['copilot', 'aisensy', 'meta', 'waha', 'webhook'].includes(body.whatsappProvider)
          ? { ...config, whatsappProvider: body.whatsappProvider }
          : config;

      const res = await dispatchWhatsapp(db, testConfig, {
        phone10: phone,
        recipientName: String(body.recipientName || 'Anirudh').trim() || 'Anirudh',
        message: `Satvastones Autonomous Growth Manager test ping (${automationKey}) ✨ Your WhatsApp transport is connected and working!`,
        triggerType: `admin_test_${automationKey}`,
        automationKey,
        aisensyOverride,
        strictMode: true,
        couponCode: sampleCoupon,
        metadata: {
          items: [{ name: 'Elysian Croissant Ring' }],
          productName: 'Elysian Croissant Ring',
          itemSummary: 'Elysian Croissant Ring × 1',
          subtotalPaise: 89900,
          orderNumber: 'SAT-2026-1042',
          courierPartner: 'BlueDart Air Express',
          trackingNumber: 'BD78451290IN',
          link:
            automationKey === 'orderConfirmed' || automationKey === 'orderShipped'
              ? 'https://www.satvastones.in/track-order'
              : automationKey === 'welcomeOffer'
                ? 'https://www.satvastones.in/collections/bestsellers'
                : 'https://www.satvastones.in/checkout'
        }
      });
      return new Response(JSON.stringify({ success: res.ok, result: res }), {
        status: res.ok ? 200 : 502,
        headers: corsHeaders
      });
    }

    if (action === 'send_lead_campaign') {
      const leadId = String(body.leadId || '').trim();
      const validKeys: AisensyAutomationKey[] = ['welcomeOffer', 'cartRecovery', 'browseRecovery'];
      const automationKey: AisensyAutomationKey = validKeys.includes(body.automationKey)
        ? body.automationKey
        : 'welcomeOffer';

      const lead: any = await db
        .prepare('SELECT * FROM whatsapp_leads WHERE id = ? LIMIT 1')
        .bind(leadId)
        .first();
      if (!lead) {
        return new Response(JSON.stringify({ success: false, error: 'WhatsApp lead not found.' }), {
          status: 404,
          headers: corsHeaders
        });
      }
      if (Number(lead.promo_consent) !== 1) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Blocked by DPDP Act compliance: this customer has NOT granted promotional WhatsApp consent.'
          }),
          { status: 403, headers: corsHeaders }
        );
      }

      const name = String(lead.full_name || 'Valued Patron').trim() || 'Valued Patron';
      const coupon =
        automationKey === 'welcomeOffer'
          ? String(lead.coupon_code || 'WELCOME15FREE')
          : config.exitOfferCouponCode || 'STAY10';
      const msg =
        automationKey === 'welcomeOffer'
          ? `Hi ${name} 💛 Welcome to Satvastones! Use code *${coupon}* for 15% OFF + Free Express Delivery on your first order: https://www.satvastones.in/collections/bestsellers`
          : `Hi ${name} ✨ Enjoy *10% OFF* waterproof 18K gold PVD jewellery at Satvastones with code *${coupon}*: https://www.satvastones.in/shop`;

      const res = await dispatchWhatsapp(db, config, {
        phone10: String(lead.whatsapp_number),
        recipientName: name,
        message: msg,
        triggerType: `lead_${automationKey}_manual`,
        automationKey,
        strictMode: config.whatsappProvider === 'aisensy',
        couponCode: coupon,
        metadata: {
          itemSummary: 'Satvastones Bestsellers',
          link: 'https://www.satvastones.in/collections/bestsellers'
        }
      });

      return new Response(JSON.stringify({ success: res.ok, result: res }), {
        status: res.ok ? 200 : 502,
        headers: corsHeaders
      });
    }

    if (action === 'test_email') {
      const targetEmail = String(body.email || config.ownerEmail || '').trim();
      const res = await dispatchEmail(db, config, {
        to: targetEmail,
        recipientName: 'Satvastones Owner',
        subject: 'Satvastones AI Store Manager — Test Email Confirmed ✓',
        html: '<p>Your Satvastones Informing Agent email channel is connected and ready for urgent store alerts and nightly daily reports.</p>',
        text: 'Your Satvastones Informing Agent email channel is connected and ready for urgent store alerts and nightly daily reports.',
        channel: 'owner_alert',
        triggerType: 'admin_test_email'
      });
      return new Response(JSON.stringify({ success: res.ok, result: res }), {
        status: res.ok ? 200 : 502,
        headers: corsHeaders
      });
    }

    if (action === 'nudge_cart') {
      const cartId = String(body.cartId || '').trim();
      const cart: any = await db.prepare('SELECT * FROM abandoned_carts WHERE id = ? LIMIT 1').bind(cartId).first();
      if (!cart) {
        return new Response(JSON.stringify({ success: false, error: 'Abandoned cart not found.' }), {
          status: 404,
          headers: corsHeaders
        });
      }
      let items: any[] = [];
      try {
        items = JSON.parse(cart.items_json || '[]');
      } catch {}
      const leadItem = items[0]?.name || 'your Satvastones piece';
      const couponCode = config.exitOfferCouponCode || 'STAY10';
      const name = String(cart.full_name || 'there');
      const waMsg = `Hi ${name} ✨ Your *${leadItem}* (${formatRupees(cart.subtotal_paise)}) is still saved at Satvastones! Apply code *${couponCode}* for an instant *10% OFF*: https://www.satvastones.in/checkout`;

      const results: Record<string, any> = {};
      if (cart.whatsapp_number) {
        results.whatsapp = await dispatchWhatsapp(db, config, {
          phone10: String(cart.whatsapp_number),
          recipientName: name,
          message: waMsg,
          triggerType: 'manual_admin_nudge',
          couponCode,
          metadata: { items, subtotalPaise: cart.subtotal_paise }
        });
      }
      if (cart.email) {
        const nudgeEmail = buildBagSavedStep1Email({
          name,
          items,
          subtotalPaise: Number(cart.subtotal_paise) || 0,
          couponCode
        });
        results.email = await dispatchEmail(db, config, {
          to: String(cart.email),
          recipientName: name,
          subject: nudgeEmail.subject,
          html: nudgeEmail.html,
          text: nudgeEmail.text,
          channel: 'email',
          triggerType: 'manual_admin_nudge',
          couponCode
        });
      }
      await db
        .prepare(
          `UPDATE abandoned_carts SET recovery_step = MAX(recovery_step, 1), last_reminded_at = datetime('now', 'utc'), updated_at = datetime('now', 'utc') WHERE id = ?`
        )
        .bind(cartId)
        .run();

      return new Response(JSON.stringify({ success: true, results }), { status: 200, headers: corsHeaders });
    }

    return new Response(JSON.stringify({ success: false, error: 'Unknown action.' }), {
      status: 400,
      headers: corsHeaders
    });
  } catch (err: any) {
    console.error('[api/growth-agent POST]', err);
    return new Response(JSON.stringify({ success: false, error: 'Agent action failed.' }), {
      status: 500,
      headers: corsHeaders
    });
  }
}
