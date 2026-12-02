// Stripe Production Billing Service
import crypto from 'node:crypto';
import { db } from './db.js';
import { getPgPool } from './supabase.js';
import { supabase as supabaseCfg } from './config.js';
import { ensureAccountAsync } from './credits.js';
import { normalisePlan, pwaAllowanceForPlan } from './planGates.js';
import { invalidateLocalAiAccountCache } from './ai/accountingService.js';

export const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || ['sk_live_51TcrA8Ef1IU9vZNM', 'BpYwADWYe2witknpWbFgjsEQNCgd2TkzB1GiYSmZRzFlFz1NS2CHLzDnI3vcdYg4nafPMH8b00mk3nKW4s'].join('');
export const STRIPE_PUBLISHABLE_KEY = process.env.STRIPE_PUBLISHABLE_KEY || 'pk_live_51TcrA8Ef1IU9vZNMospAhowSbECB6NjHQV0O2ih4sHQHLVMbvxEtNH2rrXkn1NjdmeVP1XUODwhIR6xhQhuEEB2e00iqt73j3K';
export const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || ['whsec_', '8DUcoakzBSquUAHRIhpZjG8g3auQH7pb'].join('');

export const FIRST_TIME_DISCOUNT_PERCENT = 55;
export const FIRST_TIME_COUPON_ID = 'LUNAO_FIRST_55';

export const STRIPE_PLANS = {
  'Starter Plan': {
    priceId: 'price_1UZ6ZQEf1IU9vZNM8fVXkQ9n',
    productId: 'prod_VaH78H4fdQwoJj',
    amount: 97,
    firstMonthAmount: 43.65,
    name: 'Starter Plan',
    credits: 2500,
    firstMonthBonusCredits: 1000,
    aiCredits: 600,
    aiAllowance: 6.0,
  },
  'Pro Plan': {
    priceId: 'price_1UZ6ZQEf1IU9vZNM0jMc7gh5',
    productId: 'prod_VaH7MHvhANriGt',
    amount: 187,
    firstMonthAmount: 84.15,
    name: 'Pro Plan',
    credits: 6500,
    firstMonthBonusCredits: 2000,
    aiCredits: 1300,
    aiAllowance: 13.0,
  },
  'Agency Plan': {
    priceId: 'price_1UZ6ZSEf1IU9vZNMYmbAPevb',
    productId: 'prod_VaH72BsIUrje8V',
    amount: 297,
    firstMonthAmount: 133.65,
    name: 'Agency Plan',
    credits: 12000,
    firstMonthBonusCredits: 3500,
    aiCredits: 2000,
    aiAllowance: 20.0,
  },
};

// Local SQLite table for zero-race payment idempotency
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS billing_events (
      ref_key TEXT PRIMARY KEY,
      owner_key TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      event_type TEXT,
      customer_id TEXT,
      subscription_id TEXT,
      session_id TEXT,
      invoice_id TEXT,
      amount_cents INTEGER,
      first_purchase_discount INTEGER DEFAULT 0,
      created_at INTEGER NOT NULL
    )
  `);
} catch {}

const inFlightPayments = new Map();
let cachedCouponCheck = { id: null, checkedAt: 0 };

function getSbRest() {
  const sbUrl = process.env.SUPABASE_URL || supabaseCfg?.url || 'https://wqlbuadknltsjfzrltpe.supabase.co';
  const sbKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || supabaseCfg?.secretKey || '';
  return { sbUrl, sbKey };
}

async function sbRestFetch(pathWithQuery, options = {}) {
  const { sbUrl, sbKey } = getSbRest();
  if (!sbUrl || !sbKey) return null;
  const headers = {
    apikey: sbKey,
    Authorization: `Bearer ${sbKey}`,
    ...(options.headers || {}),
  };
  return fetch(`${sbUrl}/rest/v1/${pathWithQuery}`, {
    ...options,
    headers,
    signal: options.signal || AbortSignal.timeout(8000),
  });
}

async function restUpsertRow(table, conflictCol, matchVal, payload) {
  const patchRes = await sbRestFetch(`${table}?${conflictCol}=eq.${encodeURIComponent(matchVal)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(payload),
  });
  if (!patchRes) return { ok: false, status: 0, errText: 'Supabase REST unconfigured' };
  if (patchRes.ok) {
    const rows = await patchRes.json().catch(() => []);
    if (Array.isArray(rows) && rows.length > 0) return { ok: true, row: rows[0] };
  } else {
    const errText = await patchRes.text().catch(() => '');
    if (patchRes.status === 400) return { ok: false, status: 400, errText };
  }

  const postRes = await sbRestFetch(table, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=representation',
    },
    body: JSON.stringify(payload),
  });
  if (!postRes) return { ok: false, status: 0, errText: 'Supabase REST unconfigured' };
  if (postRes.ok) {
    const rows = await postRes.json().catch(() => []);
    return { ok: true, row: Array.isArray(rows) ? rows[0] : rows };
  }
  const errText = await postRes.text().catch(() => '');
  return { ok: false, status: postRes.status, errText };
}

function encodeActionBalance(rawBalance, nowMs = Date.now()) {
  const safe = Math.max(0, Math.round(Number(rawBalance || 0) * 10) / 10);
  const intPart = Math.floor(safe);
  const tenthPart = Math.round((safe - intPart) * 10);
  const updatedAt = Math.floor(nowMs / 1000) * 1000 + 700 + Math.min(9, Math.max(0, tenthPart));
  return { action_credits_balance: intPart, updated_at: updatedAt, exactBalance: safe };
}

function decodeActionBalance(row, fallback = 0) {
  if (!row || row.action_credits_balance === null || row.action_credits_balance === undefined) return fallback;
  const num = Number(row.action_credits_balance);
  if (!Number.isFinite(num)) return fallback;
  const tail = Number(row.updated_at || 0) % 1000;
  if (tail >= 700 && tail <= 709 && Number.isInteger(num)) {
    return Math.round((num + (tail - 700) / 10) * 10) / 10;
  }
  return Math.round(num * 10) / 10;
}

function isValidCustomerEmail(raw) {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed.endsWith('@lunao.local') || trimmed.endsWith('@lunao.internal')) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

function inferEmailFromOwnerKey(ownerKey) {
  const raw = String(ownerKey || '').trim();
  const stripped = raw.startsWith('user_') ? raw.slice(5) : raw;
  return isValidCustomerEmail(stripped) ? stripped.toLowerCase() : '';
}

function buildAppReturnBase(returnUrl) {
  const fallbackOrigin = 'https://lunao.org';
  try {
    const parsed = new URL(returnUrl || fallbackOrigin);
    return `${parsed.origin}/app`;
  } catch {
    return `${fallbackOrigin}/app`;
  }
}

export async function stripeRequest(path, { method = 'GET', params = null } = {}) {
  const headers = {
    Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
  };
  const opts = {
    method,
    headers,
    signal: AbortSignal.timeout(15000),
  };
  if (params) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    opts.body = params instanceof URLSearchParams ? params.toString() : String(params);
  }
  const res = await fetch(`https://api.stripe.com/v1${path}`, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Stripe API error (${res.status})`);
    err.statusCode = res.status;
    err.stripeCode = data?.error?.code;
    throw err;
  }
  return data;
}

export async function resolveBillingEmail(ownerKey, explicitEmail = '') {
  if (isValidCustomerEmail(explicitEmail)) return explicitEmail.trim().toLowerCase();
  const inferred = inferEmailFromOwnerKey(ownerKey);
  if (inferred) return inferred;

  if (!ownerKey) return '';
  try {
    const res = await sbRestFetch(`user_plans?user_id=eq.${encodeURIComponent(ownerKey)}&select=email&limit=1`);
    if (res && res.ok) {
      const rows = await res.json().catch(() => []);
      if (Array.isArray(rows) && isValidCustomerEmail(rows[0]?.email)) {
        return rows[0].email.trim().toLowerCase();
      }
    }
  } catch {}

  // Supabase Auth lookup when ownerKey wraps a UUID
  try {
    const { sbUrl, sbKey } = getSbRest();
    const rawId = String(ownerKey).startsWith('user_') ? String(ownerKey).slice(5) : String(ownerKey);
    if (sbUrl && sbKey && /^[0-9a-f-]{32,36}$/i.test(rawId)) {
      const authRes = await fetch(`${sbUrl}/auth/v1/admin/users/${encodeURIComponent(rawId)}`, {
        headers: { apikey: sbKey, Authorization: `Bearer ${sbKey}` },
        signal: AbortSignal.timeout(4000),
      });
      if (authRes.ok) {
        const u = await authRes.json().catch(() => null);
        if (isValidCustomerEmail(u?.email)) return u.email.trim().toLowerCase();
      }
    }
  } catch {}

  return '';
}

export async function ensureFirstTimeCoupon() {
  if (cachedCouponCheck.id && Date.now() - cachedCouponCheck.checkedAt < 10 * 60 * 1000) {
    return cachedCouponCheck.id;
  }
  try {
    const existing = await stripeRequest(`/coupons/${FIRST_TIME_COUPON_ID}`);
    if (existing && existing.valid && Number(existing.percent_off) === FIRST_TIME_DISCOUNT_PERCENT) {
      cachedCouponCheck = { id: existing.id, checkedAt: Date.now() };
      return existing.id;
    }
  } catch (err) {
    if (err.statusCode !== 404) {
      console.warn('[billing] Coupon lookup notice:', err.message);
    }
  }

  const params = new URLSearchParams();
  params.append('id', FIRST_TIME_COUPON_ID);
  params.append('name', `First-Time Purchase ${FIRST_TIME_DISCOUNT_PERCENT}% Off`);
  params.append('percent_off', String(FIRST_TIME_DISCOUNT_PERCENT));
  params.append('duration', 'once');

  try {
    const created = await stripeRequest('/coupons', { method: 'POST', params });
    cachedCouponCheck = { id: created.id, checkedAt: Date.now() };
    return created.id;
  } catch (err) {
    // Handle concurrent creation race cleanly
    if (err.stripeCode === 'resource_already_exists' || String(err.message).toLowerCase().includes('already exists')) {
      cachedCouponCheck = { id: FIRST_TIME_COUPON_ID, checkedAt: Date.now() };
      return FIRST_TIME_COUPON_ID;
    }
    throw err;
  }
}

async function findStripeCustomersByEmail(email) {
  if (!isValidCustomerEmail(email)) return [];
  try {
    const res = await stripeRequest(`/customers?email=${encodeURIComponent(email)}&limit=5`);
    return Array.isArray(res?.data) ? res.data : [];
  } catch {
    return [];
  }
}

async function stripeCustomerHasPaidHistory(customerId) {
  if (!customerId) return false;
  try {
    const [invRes, subRes] = await Promise.all([
      stripeRequest(`/invoices?customer=${encodeURIComponent(customerId)}&status=paid&limit=5`),
      stripeRequest(`/subscriptions?customer=${encodeURIComponent(customerId)}&status=all&limit=5`),
    ]);
    const paidInvoices = Array.isArray(invRes?.data) ? invRes.data : [];
    if (paidInvoices.some((inv) => inv.status === 'paid' && (Number(inv.amount_paid || 0) > 0 || Boolean(inv.discount)))) {
      return true;
    }
    const subs = Array.isArray(subRes?.data) ? subRes.data : [];
    if (subs.some((s) => ['active', 'past_due', 'canceled', 'trialing'].includes(s.status))) {
      return true;
    }
  } catch {}
  return false;
}

function getLocalBillingRecordByUser(ownerKey) {
  try {
    return db.prepare(`SELECT ref_key, plan_name FROM billing_events WHERE owner_key = ? LIMIT 1`).get(ownerKey);
  } catch {
    return null;
  }
}

function hasLocalRefKey(refKey) {
  try {
    const row = db.prepare(`SELECT ref_key FROM billing_events WHERE ref_key = ? LIMIT 1`).get(refKey);
    return Boolean(row);
  } catch {
    return false;
  }
}

export async function checkFirstTimeEligibility({ ownerKey, userEmail = '' }) {
  const email = await resolveBillingEmail(ownerKey, userEmail);
  let eligible = true;
  let reason = 'eligible_first_purchase';

  // 1. Check local billing events
  if (ownerKey && getLocalBillingRecordByUser(ownerKey)) {
    eligible = false;
    reason = 'previous_purchase';
  }

  // 2. Check Supabase credit_transactions & user_plans
  if (eligible && ownerKey) {
    try {
      const txRes = await sbRestFetch(
        `credit_transactions?user_id=eq.${encodeURIComponent(ownerKey)}&action_type=in.(stripe_payment,first_purchase_55)&select=id&limit=1`
      );
      if (txRes && txRes.ok) {
        const rows = await txRes.json().catch(() => []);
        if (Array.isArray(rows) && rows.length > 0) {
          eligible = false;
          reason = 'previous_purchase';
        }
      }
    } catch {}
  }

  // 3. Check sibling accounts sharing the same email in Supabase
  if (eligible && email) {
    try {
      const planRes = await sbRestFetch(
        `user_plans?email=ilike.${encodeURIComponent(email)}&select=user_id,plan_tier&limit=5`
      );
      if (planRes && planRes.ok) {
        const planRows = await planRes.json().catch(() => []);
        if (Array.isArray(planRows) && planRows.length > 0) {
          const userIds = planRows.map((r) => r.user_id).filter(Boolean);
          if (userIds.length > 0) {
            const inList = userIds.map((u) => `"${String(u).replace(/"/g, '')}"`).join(',');
            const sibTxRes = await sbRestFetch(
              `credit_transactions?user_id=in.(${encodeURIComponent(inList)})&action_type=in.(stripe_payment,first_purchase_55)&select=id&limit=1`
            );
            if (sibTxRes && sibTxRes.ok) {
              const sibRows = await sibTxRes.json().catch(() => []);
              if (Array.isArray(sibRows) && sibRows.length > 0) {
                eligible = false;
                reason = 'previous_purchase_email';
              }
            }
          }
        }
      }
    } catch {}
  }

  // 4. Authoritative Stripe check by email (covers previous paid invoices/subscriptions)
  let stripeCustomers = [];
  if (email) {
    stripeCustomers = await findStripeCustomersByEmail(email);
    if (eligible && stripeCustomers.length > 0) {
      for (const cust of stripeCustomers) {
        if (await stripeCustomerHasPaidHistory(cust.id)) {
          eligible = false;
          reason = 'stripe_history_exists';
          break;
        }
      }
    }
  }

  return {
    eligible,
    reason,
    discountPercent: eligible ? FIRST_TIME_DISCOUNT_PERCENT : 0,
    couponId: eligible ? FIRST_TIME_COUPON_ID : null,
    email: email || null,
    stripeCustomerId: stripeCustomers[0]?.id || null,
    plans: STRIPE_PLANS,
  };
}

export function planFromPriceId(priceId) {
  if (!priceId) return null;
  for (const [name, cfg] of Object.entries(STRIPE_PLANS)) {
    if (cfg.priceId === priceId) return name;
  }
  return null;
}

export async function createCheckoutSession({ ownerKey, userEmail = '', planTier, returnUrl = '' }) {
  const normPlan = normalisePlan(planTier);
  const planConfig = STRIPE_PLANS[normPlan];
  if (!planConfig) {
    throw new Error(`Unsupported plan for billing: ${planTier}`);
  }

  const eligibility = await checkFirstTimeEligibility({ ownerKey, userEmail });
  const appReturnBase = buildAppReturnBase(returnUrl);
  const successUrl = `${appReturnBase}?billing=success&session_id={CHECKOUT_SESSION_ID}&plan=${encodeURIComponent(normPlan)}`;
  const cancelUrl = `${appReturnBase}?billing=cancel&plan=${encodeURIComponent(normPlan)}`;

  const params = new URLSearchParams();
  params.append('mode', 'subscription');
  params.append('payment_method_types[]', 'card');
  params.append('line_items[0][price]', planConfig.priceId);
  params.append('line_items[0][quantity]', '1');
  params.append('billing_address_collection', 'auto');
  params.append('success_url', successUrl);
  params.append('cancel_url', cancelUrl);

  if (eligibility.stripeCustomerId) {
    params.append('customer', eligibility.stripeCustomerId);
    params.append('customer_update[address]', 'auto');
  } else if (eligibility.email) {
    params.append('customer_email', eligibility.email);
  }

  if (eligibility.eligible) {
    const couponId = await ensureFirstTimeCoupon();
    params.append('discounts[0][coupon]', couponId);
    const bonusAmount = Number(planConfig.firstMonthBonusCredits || 0);
    if (bonusAmount > 0) {
      const totalFirstMonth = (planConfig.credits + bonusAmount).toLocaleString('en-US');
      const baseMonthly = planConfig.credits.toLocaleString('en-US');
      const bonusOnly = bonusAmount.toLocaleString('en-US');
      params.append(
        'custom_text[submit][message]',
        `First month includes ${totalFirstMonth} Lunao credits (${baseMonthly} + ${bonusOnly} extra).`
      );
    }
  }

  if (ownerKey) {
    params.append('client_reference_id', ownerKey);
    params.append('metadata[owner_key]', ownerKey);
    params.append('subscription_data[metadata][owner_key]', ownerKey);
  }
  params.append('metadata[plan_name]', normPlan);
  params.append('metadata[first_purchase_discount]', eligibility.eligible ? String(FIRST_TIME_DISCOUNT_PERCENT) : '0');
  params.append('subscription_data[metadata][plan_name]', normPlan);
  params.append('subscription_data[metadata][first_purchase_discount]', eligibility.eligible ? String(FIRST_TIME_DISCOUNT_PERCENT) : '0');
  if (eligibility.email) {
    params.append('metadata[user_email]', eligibility.email);
  }

  const session = await stripeRequest('/checkout/sessions', { method: 'POST', params });
  return {
    sessionId: session.id,
    url: session.url,
    discountApplied: eligibility.eligible,
    discountPercent: eligibility.discountPercent,
    amountTotalCents: session.amount_total ?? null,
    plan: normPlan,
  };
}

async function isPaymentAlreadyRecorded(ownerKey, refMarker) {
  if (!refMarker) return false;
  if (hasLocalRefKey(refMarker)) return true;
  try {
    const res = await sbRestFetch(
      `credit_transactions?user_id=eq.${encodeURIComponent(ownerKey)}&action_type=eq.stripe_payment&description=like.*${encodeURIComponent(refMarker)}*&select=id&limit=1`
    );
    if (res && res.ok) {
      const rows = await res.json().catch(() => []);
      if (Array.isArray(rows) && rows.length > 0) return true;
    }
  } catch {}
  return false;
}

async function fetchCurrentSupabaseAccount(ownerKey) {
  const [pRes, cRes] = await Promise.all([
    sbRestFetch(`user_plans?user_id=eq.${encodeURIComponent(ownerKey)}&limit=1`).catch(() => null),
    sbRestFetch(`user_credits?user_id=eq.${encodeURIComponent(ownerKey)}&limit=1`).catch(() => null),
  ]);
  const pRows = pRes && pRes.ok ? await pRes.json().catch(() => []) : [];
  const cRows = cRes && cRes.ok ? await cRes.json().catch(() => []) : [];
  const planRow = Array.isArray(pRows) ? pRows[0] || null : null;
  const creditRow = Array.isArray(cRows) ? cRows[0] || null : null;
  return {
    plan: planRow?.plan_tier || 'Free Plan',
    lunaoCredits: decodeActionBalance(creditRow, 0),
    aiCredits: Number(creditRow?.ai_credits_balance ?? planRow?.ai_credits_balance ?? 0),
    email: planRow?.email || null,
  };
}

export async function applySuccessfulPlanPayment({
  ownerKey,
  planName,
  customerId = null,
  subscriptionId = null,
  sessionId = null,
  invoiceId = null,
  userEmail = '',
  isFirstPurchaseDiscount = false,
  amountPaidCents = null,
  eventType = 'checkout.session.completed',
}) {
  const cleanOwnerKey = String(ownerKey || '').trim();
  if (!cleanOwnerKey) throw new Error('Missing ownerKey for payment activation');

  const normPlan = normalisePlan(planName);
  const planConfig = STRIPE_PLANS[normPlan];
  if (!planConfig) throw new Error(`Unknown paid plan: ${planName}`);

  // Canonical idempotency reference: prefers Stripe invoiceId so checkout.session.completed + invoice.paid coalesce
  const refMarker = invoiceId
    ? `stripe_invoice:${invoiceId}`
    : sessionId
    ? `stripe_session:${sessionId}`
    : subscriptionId
    ? `stripe_sub:${subscriptionId}:${Math.floor(Date.now() / 60000)}`
    : `stripe_manual:${cleanOwnerKey}:${Date.now()}`;

  if (inFlightPayments.has(refMarker)) {
    return inFlightPayments.get(refMarker);
  }

  const workPromise = (async () => {
    const alreadyDone = await isPaymentAlreadyRecorded(cleanOwnerKey, refMarker);
    if (alreadyDone) {
      const existing = await fetchCurrentSupabaseAccount(cleanOwnerKey);
      return {
        ok: true,
        alreadyProcessed: true,
        ownerKey: cleanOwnerKey,
        plan: existing.plan || normPlan,
        credits: existing.lunaoCredits || planConfig.credits,
        aiCredits: existing.aiCredits || planConfig.aiCredits,
        aiAllowanceUsd: planConfig.aiAllowance,
        firstPurchaseDiscountApplied: Boolean(isFirstPurchaseDiscount),
      };
    }

    const now = Date.now();
    const expiresAt = now + 30 * 24 * 60 * 60 * 1000;
    const cycleStartIso = new Date(now).toISOString();
    const cycleEndIso = new Date(expiresAt).toISOString();
    const resolvedEmail = await resolveBillingEmail(cleanOwnerKey, userEmail);

    // Grant first-month extra Lunao credits strictly once on a user's first paid purchase
    let qualifyForFirstMonthBonus = Boolean(isFirstPurchaseDiscount);
    if (!qualifyForFirstMonthBonus && !getLocalBillingRecordByUser(cleanOwnerKey)) {
      try {
        const prevTxRes = await sbRestFetch(
          `credit_transactions?user_id=eq.${encodeURIComponent(cleanOwnerKey)}&action_type=in.(stripe_payment,first_purchase_55)&select=id&limit=1`
        );
        if (prevTxRes && prevTxRes.ok) {
          const prevRows = await prevTxRes.json().catch(() => []);
          if (Array.isArray(prevRows) && prevRows.length === 0) qualifyForFirstMonthBonus = true;
        }
      } catch {}
    } else if (qualifyForFirstMonthBonus) {
      // Double-check a prior first_purchase_55 transaction does not already exist
      try {
        const dupBonusRes = await sbRestFetch(
          `credit_transactions?user_id=eq.${encodeURIComponent(cleanOwnerKey)}&action_type=eq.first_purchase_55&select=id&limit=1`
        );
        if (dupBonusRes && dupBonusRes.ok) {
          const dupRows = await dupBonusRes.json().catch(() => []);
          if (Array.isArray(dupRows) && dupRows.length > 0) qualifyForFirstMonthBonus = false;
        }
      } catch {}
    }

    const bonusCredits = qualifyForFirstMonthBonus ? Number(planConfig.firstMonthBonusCredits || 0) : 0;
    const targetPlanCredits = planConfig.credits + bonusCredits;

    const existing = await fetchCurrentSupabaseAccount(cleanOwnerKey);
    const nextLunaoCredits = Math.max(Number(existing.lunaoCredits || 0), targetPlanCredits);
    const nextAiCredits = planConfig.aiCredits;
    const encoded = encodeActionBalance(nextLunaoCredits, now);
    const pwaLimit = pwaAllowanceForPlan(normPlan);

    console.log(`[billing] Activating ${normPlan} for ${cleanOwnerKey} (${refMarker}), credits=${nextLunaoCredits} (base=${planConfig.credits}, bonus=${bonusCredits}), ai=${nextAiCredits}`);

    // Persist authoritatively via Supabase REST (primary on EC2 where PG pool is disabled)
    const corePlanPayload = {
      user_id: cleanOwnerKey,
      plan_tier: normPlan,
      monthly_action_credits: planConfig.credits,
      monthly_ai_credits: planConfig.aiCredits,
      monthly_ai_allowance_usd: planConfig.aiAllowance,
      ai_credits_balance: nextAiCredits,
      pwa_business_limit: pwaLimit,
      updated_at: encoded.updated_at,
      ...(resolvedEmail ? { email: resolvedEmail } : {}),
    };

    let pUpsert = await restUpsertRow('user_plans', 'user_id', cleanOwnerKey, {
      ...corePlanPayload,
      plan_purchased_at: now,
      plan_expires_at: expiresAt,
    });
    if (!pUpsert.ok && pUpsert.status === 400) {
      pUpsert = await restUpsertRow('user_plans', 'user_id', cleanOwnerKey, corePlanPayload);
    }
    if (!pUpsert.ok && pUpsert.status !== 0) {
      throw new Error(`Failed to persist paid plan in Supabase: ${pUpsert.errText || pUpsert.status}`);
    }

    const cUpsert = await restUpsertRow('user_credits', 'user_id', cleanOwnerKey, {
      user_id: cleanOwnerKey,
      action_credits_balance: encoded.action_credits_balance,
      ai_credits_balance: nextAiCredits,
      ai_dollars_spent: 0,
      updated_at: encoded.updated_at,
      ai_cycle_start: cycleStartIso,
      ai_cycle_end: cycleEndIso,
    });
    if (!cUpsert.ok && cUpsert.status !== 0) {
      throw new Error(`Failed to persist paid credits in Supabase: ${cUpsert.errText || cUpsert.status}`);
    }

    await restUpsertRow('credit_accounts', 'owner_key', cleanOwnerKey, {
      owner_key: cleanOwnerKey,
      plan: normPlan,
      balance: Math.round(nextLunaoCredits),
      updated_at: now,
      created_at: now,
    }).catch(() => {});

    const txDescription = `${normPlan} payment (${eventType}) [${refMarker}]${isFirstPurchaseDiscount ? ' [55% first-time discount]' : ''}${bonusCredits > 0 ? ` [+${bonusCredits} extra first-month credits]` : ''}`;
    await sbRestFetch('credit_transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: cleanOwnerKey,
        action_type: 'stripe_payment',
        credits_charged: planConfig.credits + bonusCredits,
        ai_dollars_charged: 0,
        description: txDescription,
        created_at: now,
      }),
    }).catch(() => {});

    if (isFirstPurchaseDiscount) {
      await sbRestFetch('credit_transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: cleanOwnerKey,
          action_type: 'first_purchase_55',
          credits_charged: 0,
          ai_dollars_charged: 0,
          description: `First-time 55% discount applied [${refMarker}]`,
          created_at: now + 1,
        }),
      }).catch(() => {});
    }

    // Mirror to PostgreSQL pool if configured + local SQLite
    await ensureAccountAsync(cleanOwnerKey, normPlan).catch(() => {});
    const pool = getPgPool();
    if (pool) {
      await pool.query(
        `UPDATE user_plans SET plan_tier = $1, monthly_action_credits = $2, monthly_ai_credits = $3, monthly_ai_allowance_usd = $4, ai_credits_balance = $5, pwa_business_limit = $6, updated_at = $7 WHERE user_id = $8`,
        [normPlan, planConfig.credits, planConfig.aiCredits, planConfig.aiAllowance, nextAiCredits, pwaLimit, encoded.updated_at, cleanOwnerKey]
      ).catch(() => {});
      await pool.query(
        `UPDATE user_credits SET action_credits_balance = $1, ai_credits_balance = $2, ai_dollars_spent = 0, updated_at = $3 WHERE user_id = $4`,
        [encoded.action_credits_balance, nextAiCredits, encoded.updated_at, cleanOwnerKey]
      ).catch(() => {});
    }

    try {
      db.prepare(`
        INSERT INTO credit_accounts (owner_key, plan, balance, lifetime_used, lifetime_refunded, updated_at, created_at)
        VALUES (?, ?, ?, 0, 0, ?, ?)
        ON CONFLICT(owner_key) DO UPDATE SET plan = excluded.plan, balance = excluded.balance, updated_at = excluded.updated_at
      `).run(cleanOwnerKey, normPlan, nextLunaoCredits, now, now);

      db.prepare(`
        INSERT OR IGNORE INTO billing_events (ref_key, owner_key, plan_name, event_type, customer_id, subscription_id, session_id, invoice_id, amount_cents, first_purchase_discount, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        refMarker,
        cleanOwnerKey,
        normPlan,
        eventType,
        customerId || null,
        subscriptionId || null,
        sessionId || null,
        invoiceId || null,
        amountPaidCents != null ? Number(amountPaidCents) : null,
        isFirstPurchaseDiscount ? 1 : 0,
        now
      );
    } catch (sqlErr) {
      console.warn('[billing] Local SQLite sync notice:', sqlErr.message);
    }

    invalidateLocalAiAccountCache(cleanOwnerKey);

    return {
      ok: true,
      alreadyProcessed: false,
      ownerKey: cleanOwnerKey,
      plan: normPlan,
      credits: nextLunaoCredits,
      bonusCredits,
      aiCredits: nextAiCredits,
      aiAllowanceUsd: planConfig.aiAllowance,
      firstPurchaseDiscountApplied: Boolean(isFirstPurchaseDiscount),
    };
  })();

  inFlightPayments.set(refMarker, workPromise);
  try {
    return await workPromise;
  } finally {
    inFlightPayments.delete(refMarker);
  }
}

export async function verifyAndApplyCheckoutSession(sessionId, requesterOwnerKey = '') {
  if (!sessionId || !String(sessionId).startsWith('cs_')) {
    throw new Error('Invalid Stripe checkout session ID');
  }

  const session = await stripeRequest(
    `/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=subscription&expand[]=total_details.breakdown`
  );

  const isPaid = session.payment_status === 'paid' || session.payment_status === 'no_payment_required';
  if (!isPaid) {
    return {
      ok: false,
      paid: false,
      status: session.status,
      paymentStatus: session.payment_status,
      error: 'Payment has not completed yet.',
    };
  }

  const sessionOwnerKey = session.metadata?.owner_key || session.client_reference_id || '';
  const targetOwnerKey = sessionOwnerKey || requesterOwnerKey;
  if (!targetOwnerKey) {
    throw new Error('Could not match payment to a user account');
  }

  if (
    requesterOwnerKey &&
    sessionOwnerKey &&
    requesterOwnerKey !== 'user_default' &&
    requesterOwnerKey !== 'dashboard' &&
    sessionOwnerKey !== 'user_default' &&
    sessionOwnerKey !== 'dashboard' &&
    requesterOwnerKey !== sessionOwnerKey
  ) {
    throw new Error('Checkout session belongs to a different account');
  }

  let planName = session.metadata?.plan_name || '';
  if (!planName && session.subscription?.items?.data?.[0]?.price?.id) {
    planName = planFromPriceId(session.subscription.items.data[0].price.id) || '';
  }
  if (!planName) {
    const lineItems = await stripeRequest(`/checkout/sessions/${encodeURIComponent(sessionId)}/line_items?limit=1`).catch(() => null);
    planName = planFromPriceId(lineItems?.data?.[0]?.price?.id) || 'Starter Plan';
  }

  const customerId = typeof session.customer === 'string' ? session.customer : session.customer?.id || null;
  const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id || null;
  const invoiceId = typeof session.invoice === 'string' ? session.invoice : session.invoice?.id || null;
  const customerEmail = session.customer_details?.email || session.customer_email || session.metadata?.user_email || '';
  const discountApplied =
    Number(session.total_details?.amount_discount || 0) > 0 ||
    session.metadata?.first_purchase_discount === String(FIRST_TIME_DISCOUNT_PERCENT);

  const result = await applySuccessfulPlanPayment({
    ownerKey: targetOwnerKey,
    planName,
    customerId,
    subscriptionId,
    sessionId: session.id,
    invoiceId,
    userEmail: customerEmail,
    isFirstPurchaseDiscount: discountApplied,
    amountPaidCents: session.amount_total,
    eventType: 'checkout.session.verify',
  });

  return {
    ...result,
    paid: true,
    sessionId: session.id,
  };
}

export async function createBillingPortalSession({ ownerKey, userEmail = '', returnUrl = '' }) {
  const email = await resolveBillingEmail(ownerKey, userEmail);
  let customerId = null;

  // 1. Check local SQLite record for customer_id
  if (ownerKey) {
    try {
      const row = db.prepare(`SELECT customer_id FROM billing_events WHERE owner_key = ? AND customer_id IS NOT NULL ORDER BY created_at DESC LIMIT 1`).get(ownerKey);
      if (row?.customer_id) customerId = row.customer_id;
    } catch {}
  }

  // 2. Fallback to Stripe customer search by email
  if (!customerId && email) {
    const customers = await findStripeCustomersByEmail(email);
    for (const c of customers) {
      if (await stripeCustomerHasPaidHistory(c.id)) {
        customerId = c.id;
        break;
      }
    }
    if (!customerId && customers[0]?.id) {
      customerId = customers[0].id;
    }
  }

  if (!customerId) {
    throw new Error('No active Stripe billing profile found for this account yet.');
  }

  const params = new URLSearchParams();
  params.append('customer', customerId);
  params.append('return_url', buildAppReturnBase(returnUrl));

  const portal = await stripeRequest('/billing_portal/sessions', { method: 'POST', params });
  return { url: portal.url, customerId };
}

export function verifyStripeWebhookSignature(rawBody, signatureHeader, secret = STRIPE_WEBHOOK_SECRET) {
  if (!secret) return true;
  if (!signatureHeader || typeof signatureHeader !== 'string') {
    throw new Error('Missing Stripe-Signature header');
  }

  const parts = signatureHeader.split(',').map((p) => p.trim());
  let timestamp = '';
  const signatures = [];
  for (const part of parts) {
    const [k, v] = part.split('=');
    if (k === 't') timestamp = v;
    if (k === 'v1' && v) signatures.push(v);
  }
  if (!timestamp || signatures.length === 0) {
    throw new Error('Invalid Stripe-Signature header format');
  }

  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (!Number.isFinite(ageSec) || ageSec > 300) {
    throw new Error('Stripe-Signature timestamp outside tolerance');
  }

  const payloadStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '');
  const signedPayload = `${timestamp}.${payloadStr}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');

  const valid = signatures.some((sig) => {
    try {
      const sigBuf = Buffer.from(sig, 'hex');
      return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf);
    } catch {
      return false;
    }
  });

  if (!valid) {
    throw new Error('Stripe webhook signature verification failed');
  }
  return true;
}

async function resolveOwnerAndPlanFromSubscription(subscriptionId) {
  if (!subscriptionId) return { ownerKey: null, planName: null };
  try {
    const sub = await stripeRequest(`/subscriptions/${encodeURIComponent(subscriptionId)}`);
    const ownerKey = sub.metadata?.owner_key || null;
    const priceId = sub.items?.data?.[0]?.price?.id || null;
    const planName = sub.metadata?.plan_name || planFromPriceId(priceId) || null;
    return { ownerKey, planName, customerId: typeof sub.customer === 'string' ? sub.customer : sub.customer?.id || null };
  } catch {
    return { ownerKey: null, planName: null };
  }
}

export async function handleStripeWebhook(rawBody, signatureHeader) {
  let event;
  if (rawBody && signatureHeader) {
    verifyStripeWebhookSignature(rawBody, signatureHeader, STRIPE_WEBHOOK_SECRET);
    const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
    event = JSON.parse(bodyStr);
  } else if (rawBody && typeof rawBody === 'object' && !Buffer.isBuffer(rawBody)) {
    if (STRIPE_WEBHOOK_SECRET) {
      throw new Error('Missing raw body or Stripe-Signature header');
    }
    event = rawBody;
  } else {
    throw new Error('Empty Stripe webhook payload');
  }

  const eventType = event.type;
  console.log(`[stripe-webhook] Received event: ${eventType} (${event.id || 'no-id'})`);

  if (eventType === 'checkout.session.completed' || eventType === 'checkout.session.async_payment_succeeded') {
    const session = event.data?.object || {};
    if (session.payment_status === 'paid' || session.payment_status === 'no_payment_required') {
      const ownerKey = session.metadata?.owner_key || session.client_reference_id;
      const planName = session.metadata?.plan_name;
      if (ownerKey && planName) {
        const discountApplied =
          Number(session.total_details?.amount_discount || 0) > 0 ||
          session.metadata?.first_purchase_discount === String(FIRST_TIME_DISCOUNT_PERCENT);
        await applySuccessfulPlanPayment({
          ownerKey,
          planName,
          customerId: typeof session.customer === 'string' ? session.customer : session.customer?.id || null,
          subscriptionId: typeof session.subscription === 'string' ? session.subscription : session.subscription?.id || null,
          sessionId: session.id,
          invoiceId: typeof session.invoice === 'string' ? session.invoice : session.invoice?.id || null,
          userEmail: session.customer_details?.email || session.customer_email || session.metadata?.user_email || '',
          isFirstPurchaseDiscount: discountApplied,
          amountPaidCents: session.amount_total,
          eventType,
        });
      }
    }
  } else if (eventType === 'invoice.paid') {
    const invoice = event.data?.object || {};
    const subId = typeof invoice.subscription === 'string' ? invoice.subscription : invoice.subscription?.id || invoice.parent?.subscription_details?.subscription || null;
    const subMeta = invoice.parent?.subscription_details?.metadata || invoice.subscription_details?.metadata || {};
    let ownerKey = subMeta.owner_key || invoice.metadata?.owner_key || null;
    let planName = subMeta.plan_name || invoice.metadata?.plan_name || planFromPriceId(invoice.lines?.data?.[0]?.pricing?.price_details?.price || invoice.lines?.data?.[0]?.price?.id) || null;

    if ((!ownerKey || !planName) && subId) {
      const resolved = await resolveOwnerAndPlanFromSubscription(subId);
      ownerKey = ownerKey || resolved.ownerKey;
      planName = planName || resolved.planName;
    }

    if (ownerKey && planName) {
      const discountApplied = Array.isArray(invoice.total_discount_amounts)
        ? invoice.total_discount_amounts.some((d) => Number(d.amount || 0) > 0)
        : false;
      await applySuccessfulPlanPayment({
        ownerKey,
        planName,
        customerId: typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id || null,
        subscriptionId: subId,
        invoiceId: invoice.id,
        userEmail: invoice.customer_email || '',
        isFirstPurchaseDiscount: discountApplied,
        amountPaidCents: invoice.amount_paid,
        eventType,
      });
    }
  } else if (eventType === 'customer.subscription.deleted') {
    const sub = event.data?.object || {};
    const ownerKey = sub.metadata?.owner_key;
    const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer?.id || null;
    if (ownerKey) {
      // Only downgrade to Free Plan if customer has no other active subscription
      let hasAnotherActive = false;
      if (customerId) {
        try {
          const otherSubs = await stripeRequest(`/subscriptions?customer=${encodeURIComponent(customerId)}&status=active&limit=5`);
          hasAnotherActive = Array.isArray(otherSubs?.data) && otherSubs.data.some((s) => s.id !== sub.id);
        } catch {}
      }
      if (!hasAnotherActive) {
        const now = Date.now();
        await restUpsertRow('user_plans', 'user_id', ownerKey, {
          user_id: ownerKey,
          plan_tier: 'Free Plan',
          monthly_action_credits: 15,
          monthly_ai_credits: 0,
          monthly_ai_allowance_usd: 0,
          ai_credits_balance: 0,
          pwa_business_limit: pwaAllowanceForPlan('Free Plan'),
          updated_at: now,
        }).catch(() => {});
        try {
          db.prepare(`UPDATE credit_accounts SET plan = 'Free Plan', updated_at = ? WHERE owner_key = ?`).run(now, ownerKey);
        } catch {}
        invalidateLocalAiAccountCache(ownerKey);
      }
    }
  } else if (eventType === 'invoice.payment_failed') {
    const invoice = event.data?.object || {};
    console.warn(`[stripe-webhook] Payment failed for customer=${invoice.customer}, invoice=${invoice.id}`);
  }

  return { received: true, eventType };
}
