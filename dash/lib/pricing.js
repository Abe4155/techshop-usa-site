// Price suggestion from comparable ACTIVE listings (sold data is not available to us) and profit math.
export const FEES = {
  // Assumption, from eBay seller-fee pages (Dec 2026): 13.6% final value fee for Cell Phones & Smartphones
  // without a Store, plus a per-order fee. Verify at connect time; VerifyAddFixedPriceItem returns listing fees.
  fvfRate: 0.136,
  perOrder: 0.40,
  fvfRateByType: { phone: 0.136, watch: 0.136, laptop: 0.136, tablet: 0.136, board: 0.136, other: 0.136 },
};

export function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }

export function ebayFees(price, shippingCharged = 0, type = 'phone', fees = FEES) {
  const rate = fees.fvfRateByType?.[type] ?? fees.fvfRate;
  return round2((price + shippingCharged) * rate + fees.perOrder);
}

/** profit = price + shippingCharged - fees - shippingCost - cost */
export function estimateProfit({ price, cost, shippingCost = 0, shippingCharged = 0, type = 'phone', fees = FEES }) {
  if (price == null || !isFinite(price)) return null;
  const f = ebayFees(price, shippingCharged, type, fees);
  const net = round2(price + shippingCharged - f - shippingCost);
  return { fees: f, shippingCost, net, profit: cost == null ? null : round2(net - cost), margin: cost == null || !price ? null : round2((net - cost) / price) };
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const ACCESSORY = /\b(case|cover|charger|cable|screen protector|protector|strap|band only|stand|dock|holder|skin|sticker|adapter|box only|empty box|manual|lot of|bulk|wholesale)\b/i;
const PARTS = /\b(parts|repair|broken|cracked|for parts|not working|as[- ]is|locked icloud|icloud lock|bad esn|blacklisted|read)\b/i;

/**
 * @param {Array<{title,price,condition}>} comps active listings
 * @param {{condition:string, wantTokens?:string[]}} opts
 */
export function suggestPrice(comps, { condition = 'used', wantTokens = [] } = {}) {
  const wantParts = condition === 'for_parts';
  const usable = (comps || []).filter((c) => {
    if (!isFinite(c.price) || c.price <= 0) return false;
    if (ACCESSORY.test(c.title)) return false;
    const isParts = PARTS.test(c.title) || /parts|not working/i.test(c.condition || '');
    if (wantParts !== isParts) return false;
    if (wantTokens.length) {
      const t = c.title.toLowerCase();
      const hits = wantTokens.filter((w) => t.includes(w.toLowerCase())).length;
      if (hits < Math.ceil(wantTokens.length * 0.6)) return false;
    }
    return true;
  });
  const prices = usable.map((c) => c.price).sort((a, b) => a - b);
  if (prices.length < 3) return { ok: false, basis: 'active', n: prices.length, note: 'Fewer than 3 comparable active listings found. Price it yourself.' };
  // drop outliers outside 1.5 IQR
  const q1 = quantile(prices, 0.25), q3 = quantile(prices, 0.75), iqr = q3 - q1;
  const kept = prices.filter((p) => p >= q1 - 1.5 * iqr && p <= q3 + 1.5 * iqr);
  const med = quantile(kept, 0.5);
  const low = quantile(kept, 0.25), high = quantile(kept, 0.75);
  // Active asks run above what sells; suggest slightly under the median, rounded to .99
  const suggested = Math.max(1, Math.floor(med * 0.97) - 0.01);
  return {
    ok: true, basis: 'active', n: kept.length, dropped: prices.length - kept.length,
    median: round2(med), low: round2(low), high: round2(high), suggested: round2(suggested),
    note: `Based on ${kept.length} comparable ACTIVE listings (asking prices, not sold prices). Suggestion only.`,
  };
}
