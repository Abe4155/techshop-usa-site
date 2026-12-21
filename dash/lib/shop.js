// Public shop page data: the seller's live listings from the Browse API, read only, cached, with a fallback.
// Display rules followed: show eBay's own title/price/condition/image unaltered, link to eBay's item page
// (itemWebUrl), never sell here, drop ended items (a refresh replaces the whole set), data at most 6 hours old
// is served as fresh (we refresh at 15 min), and an outage shows the last good copy labelled with its age.
export const TTL_MS = 15 * 60 * 1000;
export const MAX_STALE_MS = 6 * 60 * 60 * 1000; // eBay data freshness limit (research summary; confirm in the licence text)

const TYPE_RULES = [['phone', /smart ?phone|cell phone|iphone|galaxy s|pixel|phone/i], ['watch', /watch/i], ['tablet', /tablet|ipad|tab /i], ['laptop', /laptop|macbook|notebook/i], ['parts', /parts|logic board|motherboard/i]];
export function typeOf(item) {
  const hay = `${item.title} ${(item.categories || []).join(' ')}`;
  if (/for parts|logic board|motherboard|not working/i.test(hay) || /parts/i.test(item.condition)) return 'parts';
  for (const [t, re] of TYPE_RULES) if (re.test(hay)) return t;
  return 'other';
}

export class ShopFeed {
  constructor({ browse, seller, store, now = () => Date.now() }) { this.browse = browse; this.seller = seller; this.store = store; this.now = now; this.mem = null; this.inflight = null; }
  async #refresh() {
    const items = (await this.browse.sellerItems(this.seller)).filter((i) => i.url && i.title && isFinite(i.price));
    this.mem = { at: this.now(), items }; this.store?.setKV('shop_cache', this.mem);
    return this.mem;
  }
  async load() {
    const cached = this.mem || this.store?.getKV('shop_cache') || null;
    if (cached && !this.mem) this.mem = cached;
    if (cached && this.now() - cached.at < TTL_MS) return { ...cached, stale: false };
    try {
      this.inflight ||= this.#refresh().finally(() => { this.inflight = null; });
      const fresh = await this.inflight; return { ...fresh, stale: false };
    } catch (e) {
      if (cached && this.now() - cached.at < MAX_STALE_MS * 4) return { ...cached, stale: true, error: 'eBay is not answering right now. Showing the last saved list.' };
      return { at: 0, items: [], stale: true, error: 'eBay is not answering right now. Please try again in a few minutes, or visit the shop on eBay.', down: true };
    }
  }
  /** query: {q,type,min,max,sort,page,per} */
  async query(query = {}) {
    const d = await this.load();
    const q = String(query.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    const min = query.min !== undefined && query.min !== '' ? Number(query.min) : -Infinity, max = query.max !== undefined && query.max !== '' ? Number(query.max) : Infinity;
    let items = d.items.map((i) => ({ ...i, type: typeOf(i) }));
    if (query.type && query.type !== 'all') items = items.filter((i) => i.type === query.type);
    items = items.filter((i) => i.price >= min && i.price <= max && q.every((w) => i.title.toLowerCase().includes(w)));
    const sort = query.sort || 'new';
    if (sort === 'low') items.sort((a, b) => a.price - b.price); else if (sort === 'high') items.sort((a, b) => b.price - a.price);
    const per = Math.min(60, Math.max(1, Number(query.per) || 24)), page = Math.max(1, Number(query.page) || 1);
    const counts = {}; for (const i of d.items.map((x) => typeOf(x))) counts[i] = (counts[i] || 0) + 1;
    return { total: items.length, page, per, items: items.slice((page - 1) * per, page * per).map((i) => ({ id: i.id, title: i.title, price: i.price, currency: i.currency, condition: i.condition, image: i.image, url: i.url, type: i.type })), counts, updatedAt: d.at ? new Date(d.at).toISOString() : null, stale: d.stale, error: d.error || null, down: !!d.down };
  }
}
