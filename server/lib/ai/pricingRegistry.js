// Pricing Registry for Multi-Provider AI Studio Models
// Canonical 100 Lunao AI credits = $1.00 USD internal provider cost ($0.01 = 1 credit).
import { getPgPool } from '../supabase.js';

export const CANONICAL_MODELS = {
  // Google Gemini (all models available across all plans)
  'gemini-3.8-flash': {
    modelId: 'gemini-3.8-flash',
    provider: 'google',
    displayName: 'Gemini 3.8 Flash',
    description: 'Flagship workhorse for real-time frontend synthesis & live DOM compilation.',
    speedTier: 'Fastest',
    reasoningTier: 'High',
    isRecommended: true,
    inputCostPerMillion: 0.075,
    outputCostPerMillion: 0.30,
    cachedReadCostPerMillion: 0.01875,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 0.15,
    outputCostPerMillionTiered: 0.60,
    effective2027: {
      inputCostPerMillion: 0.15,
      outputCostPerMillion: 0.60,
      cachedReadCostPerMillion: 0.0375,
      cacheWriteCostPerMillion: 0.0,
      inputCostPerMillionTiered: 0.30,
      outputCostPerMillionTiered: 1.20,
    },
  },
  'gemini-3-flash-preview': {
    modelId: 'gemini-3-flash-preview',
    provider: 'google',
    displayName: 'Gemini 3 Flash Preview',
    description: 'Next-gen fast multimodal HTML & UI synthesis with instant response.',
    speedTier: 'Fastest',
    reasoningTier: 'High',
    isRecommended: false,
    inputCostPerMillion: 0.075,
    outputCostPerMillion: 0.30,
    cachedReadCostPerMillion: 0.01875,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 0.15,
    outputCostPerMillionTiered: 0.60,
  },
  'gemini-3.7-flash': {
    modelId: 'gemini-3.7-flash',
    provider: 'google',
    displayName: 'Gemini 3.7 Flash',
    description: 'High-throughput Flash engine tuned for clean responsive sections.',
    speedTier: 'Fastest',
    reasoningTier: 'High',
    isRecommended: false,
    inputCostPerMillion: 0.075,
    outputCostPerMillion: 0.30,
    cachedReadCostPerMillion: 0.01875,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 0.15,
    outputCostPerMillionTiered: 0.60,
  },
  'gemini-3.6-flash': {
    modelId: 'gemini-3.6-flash',
    provider: 'google',
    displayName: 'Gemini 3.6 Flash',
    description: 'Balanced Flash speed and styling precision for rapid iterations.',
    speedTier: 'Fast',
    reasoningTier: 'High',
    isRecommended: false,
    inputCostPerMillion: 0.075,
    outputCostPerMillion: 0.30,
    cachedReadCostPerMillion: 0.01875,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 0.15,
    outputCostPerMillionTiered: 0.60,
  },
  'gemini-3.5-flash': {
    modelId: 'gemini-3.5-flash',
    provider: 'google',
    displayName: 'Gemini 3.5 Flash',
    description: 'Ultra-fast multimodal generation with exceptional latency and high accuracy.',
    speedTier: 'Fast',
    reasoningTier: 'Standard',
    isRecommended: false,
    inputCostPerMillion: 0.075,
    outputCostPerMillion: 0.30,
    cachedReadCostPerMillion: 0.01875,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 0.15,
    outputCostPerMillionTiered: 0.60,
  },
  'gemini-3.1-flash-lite': {
    modelId: 'gemini-3.1-flash-lite',
    provider: 'google',
    displayName: 'Gemini 3.1 Flash Lite',
    description: 'Ultra-low-latency light model for rapid copy, CSS, and section edits.',
    speedTier: 'Fastest',
    reasoningTier: 'Standard',
    isRecommended: false,
    inputCostPerMillion: 0.05,
    outputCostPerMillion: 0.20,
    cachedReadCostPerMillion: 0.0125,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 0.10,
    outputCostPerMillionTiered: 0.40,
  },
  'gemini-3.5-flash-lite': {
    modelId: 'gemini-3.5-flash-lite',
    provider: 'google',
    displayName: 'Gemini 3.5 Flash Lite',
    description: 'Lightweight high-speed model ideal for quick layout & text updates.',
    speedTier: 'Fastest',
    reasoningTier: 'Standard',
    isRecommended: false,
    inputCostPerMillion: 0.05,
    outputCostPerMillion: 0.20,
    cachedReadCostPerMillion: 0.0125,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 0.10,
    outputCostPerMillionTiered: 0.40,
  },
  'gemini-3.1-pro-preview': {
    modelId: 'gemini-3.1-pro-preview',
    provider: 'google',
    displayName: 'Gemini 3.1 Pro Preview',
    description: 'Heavyweight reasoning model for complex architectural refactoring and rich micro-interactions.',
    speedTier: 'Balanced',
    reasoningTier: 'Deep Reasoning',
    isRecommended: false,
    inputCostPerMillion: 1.25,
    outputCostPerMillion: 5.00,
    cachedReadCostPerMillion: 0.3125,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 2.50,
    outputCostPerMillionTiered: 10.00,
  },
  'gemini-4-neon': {
    modelId: 'gemini-4-neon',
    provider: 'google',
    displayName: 'Gemini 4 Neon',
    description: 'Most advanced Gemini 4 architecture for bespoke creative builds.',
    speedTier: 'Balanced',
    reasoningTier: 'Deep Reasoning',
    isRecommended: false,
    inputCostPerMillion: 1.25,
    outputCostPerMillion: 5.00,
    cachedReadCostPerMillion: 0.3125,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 2.50,
    outputCostPerMillionTiered: 10.00,
  },
  'gemini-4-hydrogen': {
    modelId: 'gemini-4-hydrogen',
    provider: 'google',
    displayName: 'Gemini 4 Hydrogen',
    description: 'Next-generation Gemini 4 speed engine for modern high-converting sites.',
    speedTier: 'Fast',
    reasoningTier: 'Advanced',
    isRecommended: false,
    inputCostPerMillion: 0.30,
    outputCostPerMillion: 1.20,
    cachedReadCostPerMillion: 0.075,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 0.60,
    outputCostPerMillionTiered: 2.40,
  },
  'gemini-4-argon': {
    modelId: 'gemini-4-argon',
    provider: 'google',
    displayName: 'Gemini 4 Argon',
    description: 'High-precision Gemini 4 model for structured multi-page web design.',
    speedTier: 'Balanced',
    reasoningTier: 'Deep Reasoning',
    isRecommended: false,
    inputCostPerMillion: 1.25,
    outputCostPerMillion: 5.00,
    cachedReadCostPerMillion: 0.3125,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 2.50,
    outputCostPerMillionTiered: 10.00,
  },
  'gemini-4-carbon': {
    modelId: 'gemini-4-carbon',
    provider: 'google',
    displayName: 'Gemini 4 Carbon',
    description: 'Heavyweight Gemini 4 reasoning engine for rich interactive websites.',
    speedTier: 'Balanced',
    reasoningTier: 'Deep Reasoning',
    isRecommended: false,
    inputCostPerMillion: 1.25,
    outputCostPerMillion: 5.00,
    cachedReadCostPerMillion: 0.3125,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 2.50,
    outputCostPerMillionTiered: 10.00,
  },
  'gemini-flash-latest': {
    modelId: 'gemini-flash-latest',
    provider: 'google',
    displayName: 'Gemini Flash Latest',
    description: 'Always points to Google’s latest production Flash release.',
    speedTier: 'Fastest',
    reasoningTier: 'High',
    isRecommended: false,
    inputCostPerMillion: 0.075,
    outputCostPerMillion: 0.30,
    cachedReadCostPerMillion: 0.01875,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 0.15,
    outputCostPerMillionTiered: 0.60,
  },
  'gemini-pro-latest': {
    modelId: 'gemini-pro-latest',
    provider: 'google',
    displayName: 'Gemini Pro Latest',
    description: 'Always points to Google’s latest production Pro reasoning release.',
    speedTier: 'Balanced',
    reasoningTier: 'Deep Reasoning',
    isRecommended: false,
    inputCostPerMillion: 1.25,
    outputCostPerMillion: 5.00,
    cachedReadCostPerMillion: 0.3125,
    cacheWriteCostPerMillion: 0.0,
    contextThreshold: 128000,
    inputCostPerMillionTiered: 2.50,
    outputCostPerMillionTiered: 10.00,
  },
};

export const DEFAULT_MODEL_ID = 'gemini-3.8-flash';

export function normalizeModelId(requested) {
  if (!requested) return DEFAULT_MODEL_ID;
  const raw = String(requested).trim().toLowerCase();
  if (CANONICAL_MODELS[raw]) return raw;
  if (raw.includes('4-neon')) return 'gemini-4-neon';
  if (raw.includes('4-hydrogen')) return 'gemini-4-hydrogen';
  if (raw.includes('4-argon')) return 'gemini-4-argon';
  if (raw.includes('4-carbon')) return 'gemini-4-carbon';
  if (raw.includes('3.8')) return 'gemini-3.8-flash';
  if (raw.includes('3.7')) return 'gemini-3.7-flash';
  if (raw.includes('3.6')) return 'gemini-3.6-flash';
  if (raw.includes('3.5-flash-lite')) return 'gemini-3.5-flash-lite';
  if (raw.includes('3.5')) return 'gemini-3.5-flash';
  if (raw.includes('3.1-flash-lite')) return 'gemini-3.1-flash-lite';
  if (raw.includes('3.1') || raw.includes('pro-latest')) return raw.includes('pro-latest') ? 'gemini-pro-latest' : 'gemini-3.1-pro-preview';
  if (raw.includes('3-flash-preview')) return 'gemini-3-flash-preview';
  if (raw.includes('flash-latest')) return 'gemini-flash-latest';
  if (raw.includes('pro')) return 'gemini-3.1-pro-preview';
  if (raw.includes('flash')) return 'gemini-3.8-flash';
  return DEFAULT_MODEL_ID;
}

/**
 * Retrieve rate card for a model at a given point in time (defaults to Date.now()).
 * Accurately handles effective date thresholds (e.g. Gemini 3.8 Flash rate change on Jan 1, 2027).
 */
export async function getModelRates(modelId, targetDate = new Date()) {
  const normId = normalizeModelId(modelId);
  const targetTime = targetDate instanceof Date ? targetDate.getTime() : new Date(targetDate).getTime();

  // Try DB query first
  const pool = getPgPool();
  if (pool) {
    try {
      const { rows } = await pool.query(
        `SELECT * FROM ai_model_pricing 
         WHERE model_id = $1 
           AND effective_from <= $2 
           AND (effective_until IS NULL OR effective_until >= $2)
         ORDER BY effective_from DESC 
         LIMIT 1`,
        [normId, new Date(targetTime).toISOString()]
      );

      if (rows && rows.length > 0) {
        const r = rows[0];
        return {
          modelId: r.model_id,
          provider: r.provider,
          displayName: r.display_name,
          description: r.description,
          speedTier: r.speed_tier,
          reasoningTier: r.reasoning_tier,
          isRecommended: r.is_recommended,
          inputCostPerMillion: Number(r.input_cost_per_million),
          outputCostPerMillion: Number(r.output_cost_per_million),
          cachedReadCostPerMillion: Number(r.cached_read_cost_per_million || 0),
          cacheWriteCostPerMillion: Number(r.cache_write_cost_per_million || 0),
          contextThreshold: Number(r.context_threshold || 128000),
          inputCostPerMillionTiered: Number(r.input_cost_per_million_tiered || r.input_cost_per_million),
          outputCostPerMillionTiered: Number(r.output_cost_per_million_tiered || r.output_cost_per_million),
          effectiveFrom: r.effective_from,
          effectiveUntil: r.effective_until,
        };
      }
    } catch (err) {
      console.warn('[pricingRegistry] DB lookup failed, falling back to static:', err.message);
    }
  }

  // Static fallback
  const base = CANONICAL_MODELS[normId] || CANONICAL_MODELS[DEFAULT_MODEL_ID];
  const jan1_2027 = new Date('2027-01-01T00:00:00Z').getTime();

  if (normId === 'gemini-3.8-flash' && targetTime >= jan1_2027 && base.effective2027) {
    return {
      ...base,
      ...base.effective2027,
      effectiveFrom: '2027-01-01T00:00:00Z',
      effectiveUntil: null,
    };
  }

  return {
    ...base,
    effectiveFrom: '2020-01-01T00:00:00Z',
    effectiveUntil: normId === 'gemini-3.8-flash' ? '2026-12-31T23:59:59Z' : null,
  };
}

/**
 * Calculate actual USD cost & credit consumption from token metadata.
 * Sub-cent precise decimal calculation:
 *   cost_usd = sum(tokens * rate / 1,000,000)
 *   credits  = cost_usd * 100
 */
export async function calculateUsageCost(modelId, tokenUsage = {}, targetDate = new Date()) {
  const rates = await getModelRates(modelId, targetDate);

  const inputTokens = Math.max(0, parseInt(tokenUsage.inputTokens || tokenUsage.promptTokens || 0, 10));
  const candidateTokens = Math.max(0, parseInt(tokenUsage.outputTokens || tokenUsage.candidatesTokens || 0, 10));
  const thoughtTokens = Math.max(0, parseInt(tokenUsage.thoughtTokens || tokenUsage.thoughtsTokens || 0, 10));
  const outputTokens = candidateTokens + thoughtTokens;
  const cachedReadTokens = Math.max(0, parseInt(tokenUsage.cachedReadTokens || tokenUsage.cachedTokens || 0, 10));
  const cacheWriteTokens = Math.max(0, parseInt(tokenUsage.cacheWriteTokens || 0, 10));
  const totalTokens = Math.max(inputTokens + outputTokens, parseInt(tokenUsage.totalTokens || 0, 10));

  // Determine tiered rates if context length exceeds threshold
  const isOverContextThreshold = inputTokens > rates.contextThreshold;
  const activeInputRate = isOverContextThreshold ? rates.inputCostPerMillionTiered : rates.inputCostPerMillion;
  const activeOutputRate = isOverContextThreshold ? rates.outputCostPerMillionTiered : rates.outputCostPerMillion;

  // Sub-cent USD calculations
  const inputCostUsd = (inputTokens * activeInputRate) / 1000000;
  const outputCostUsd = (outputTokens * activeOutputRate) / 1000000;
  const cachedReadCostUsd = (cachedReadTokens * rates.cachedReadCostPerMillion) / 1000000;
  const cacheWriteCostUsd = (cacheWriteTokens * rates.cacheWriteCostPerMillion) / 1000000;

  const totalCostUsd = inputCostUsd + outputCostUsd + cachedReadCostUsd + cacheWriteCostUsd;

  // 100 Lunao AI credits = $1.00 USD (exact 1 credit = $0.01)
  const credits = totalCostUsd * 100;

  return {
    modelId: rates.modelId,
    provider: rates.provider,
    totalCostUsd: Number(totalCostUsd.toFixed(8)),
    credits: Number(credits.toFixed(4)),
    inputTokens,
    outputTokens,
    thoughtTokens,
    cachedReadTokens,
    cacheWriteTokens,
    totalTokens,
    rates,
    breakdown: {
      inputCostUsd: Number(inputCostUsd.toFixed(8)),
      outputCostUsd: Number(outputCostUsd.toFixed(8)),
      cachedReadCostUsd: Number(cachedReadCostUsd.toFixed(8)),
      cacheWriteCostUsd: Number(cacheWriteCostUsd.toFixed(8)),
      isOverContextThreshold,
    },
  };
}

/**
 * Return list of all available models grouped for the frontend Studio UI.
 */
export async function listStudioModels() {
  const models = [];
  for (const id of Object.keys(CANONICAL_MODELS)) {
    const rate = await getModelRates(id);
    models.push({
      id: rate.modelId,
      provider: rate.provider,
      providerLabel: 'Google Gemini',
      displayName: rate.displayName,
      description: rate.description,
      speedTier: rate.speedTier,
      reasoningTier: rate.reasoningTier,
      isRecommended: rate.isRecommended,
      contextThreshold: rate.contextThreshold,
    });
  }
  return models;
}
