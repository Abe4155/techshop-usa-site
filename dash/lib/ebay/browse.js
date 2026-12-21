// eBay Browse API (public data, application token via client credentials). Read only.
const BASE = 'https://api.ebay.com';

export class EbayBrowse {
  constructor({ appId, certId, fetchImpl, base = BASE, marketplace = 'EBAY_US' }) {
    this.appId = appId; this.certId = certId; this.fetch = fetchImpl || fetch; this.base = base; this.mp = marketplace; this.tok = null;
  }
  async token() {
    if (this.tok && this.tok.exp > Date.now() + 60000) return this.tok.v;
    const r = await this.fetch(`${this.base}/identity/v1/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Basic ' + Buffer.from(`${this.appId}:${this.certId}`).toString('base64') }, body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope') });
    const j = await r.json();
    if (!r.ok) throw new Error(`eBay auth ${r.status}: ${j.error_description || j.error || 'failed'}`);
    this.tok = { v: j.access_token, exp: Date.now() + (j.expires_in || 7200) * 1000 };
    return this.tok.v;
  }
  async get(path, params = {}) {
    const url = new URL(this.base + path);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') url.searchParams.set(k, v);
    const r = await this.fetch(url, { headers: { authorization: `Bearer ${await this.token()}`, 'X-EBAY-C-MARKETPLACE-ID': this.mp } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`eBay Browse ${r.status}: ${j.errors?.[0]?.message || 'request failed'}`);
    return j;
  }
  /** Active fixed price comps for a query. */
  async comps(q, { categoryId, limit = 50 } = {}) {
    const j = await this.get('/buy/browse/v1/item_summary/search', { q, category_ids: categoryId, limit, filter: 'buyingOptions:{FIXED_PRICE},priceCurrency:USD,deliveryCountry:US' });
    return (j.itemSummaries || []).map(normSummary);
  }
  /** All live items of one seller, paged (Browse caps at 10,000 results, 200 a page). */
  async sellerItems(seller, { max = 400 } = {}) {
    const out = [];
    for (let offset = 0; offset < max; offset += 200) {
      const j = await this.get('/buy/browse/v1/item_summary/search', { q: ' ', filter: `sellers:{${seller}}`, limit: 200, offset, fieldgroups: 'EXTENDED' });
      out.push(...(j.itemSummaries || []).map(normSummary));
      if (!j.next) break;
    }
    return out;
  }
  async item(id) { return this.get(`/buy/browse/v1/item/${encodeURIComponent(id)}`); }
}

export function normSummary(s) {
  return {
    id: s.itemId, title: s.title, price: Number(s.price?.value), currency: s.price?.currency || 'USD',
    condition: s.condition || '', image: s.image?.imageUrl || s.thumbnailImages?.[0]?.imageUrl || '',
    url: s.itemWebUrl, buyingOptions: s.buyingOptions || [], categories: (s.categories || []).map((c) => c.categoryName),
    categoryIds: (s.categories || []).map((c) => c.categoryId), seller: s.seller?.username || '',
    shipping: s.shippingOptions?.[0] ? { type: s.shippingOptions[0].shippingCostType, cost: Number(s.shippingOptions[0].shippingCost?.value ?? 0) } : null,
  };
}
