// Fake eBay layer. Responses follow the documented shapes (Browse itemSummaries, Trading XML Ack/Fees).
// Used for comps, the shop page and Trading verify/add when no keys or flag says so.
import { normSummary } from './browse.js';

function seedRand(seed) { let s = [...String(seed)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7); return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

/** Deterministic comparable active listings around a base price, shaped like Browse itemSummaries. */
export function fakeComps(query, { base = 400, n = 14, parts = false } = {}) {
  const r = seedRand(query);
  const items = [];
  for (let i = 0; i < n; i++) {
    const price = Math.round(base * (0.82 + r() * 0.4) * 100) / 100;
    items.push({ itemId: `v1|${1000 + i}|0`, title: `${query} ${['Unlocked', 'Used', 'Good Condition', 'Tested'][i % 4]}${parts ? ' FOR PARTS' : ''}`, price: { value: String(price), currency: 'USD' }, condition: parts ? 'For parts or not working' : 'Used', itemWebUrl: `https://www.ebay.com/itm/${1000 + i}`, image: { imageUrl: 'https://i.ebayimg.com/images/g/fake/s-l225.jpg' }, buyingOptions: ['FIXED_PRICE'] });
  }
  items.push({ itemId: 'v1|9001|0', title: `${query} case cover`, price: { value: '9.99', currency: 'USD' }, condition: 'New', itemWebUrl: 'https://www.ebay.com/itm/9001', buyingOptions: ['FIXED_PRICE'] });
  items.push({ itemId: 'v1|9002|0', title: `${query} lot of 10 wholesale`, price: { value: String(base * 8), currency: 'USD' }, condition: 'Used', itemWebUrl: 'https://www.ebay.com/itm/9002', buyingOptions: ['FIXED_PRICE'] });
  return items.map(normSummary);
}

export const FAKE_SHOP = [
  ['Apple iPhone 14 Pro 256GB Unlocked Space Black Used Works', 589.99, 'Used', 'Cell Phones & Smartphones'],
  ['Apple iPhone 13 128GB Unlocked Midnight Used', 389.0, 'Used', 'Cell Phones & Smartphones'],
  ['Samsung Galaxy S23 Ultra 256GB Phantom Black AT&T Locked', 479.5, 'Used', 'Cell Phones & Smartphones'],
  ['Apple Watch Series 8 45mm GPS Aluminum Used', 189.0, 'Used', 'Smart Watches'],
  ['Apple MacBook Air M1 13" 256GB 8GB Silver Used', 529.0, 'Used', 'Apple Laptops'],
  ['Apple iPad Pro 11 128GB WiFi Space Gray Used', 349.0, 'Used', 'iPads, Tablets & eReaders'],
  ['iPhone 12 Pro Max Logic Board 128GB FOR PARTS', 79.99, 'For parts or not working', 'Cell Phone & Smartphone Parts'],
  ['Google Pixel 7 128GB Unlocked Obsidian Used', 229.0, 'Used', 'Cell Phones & Smartphones'],
  ['Apple iPhone 15 128GB Unlocked Blue New Open Box', 649.0, 'Open box', 'Cell Phones & Smartphones'],
  ['Samsung Galaxy Tab S8 128GB WiFi Graphite Used', 299.0, 'Used', 'iPads, Tablets & eReaders'],
].map(([title, price, condition, cat], i) => ({ itemId: `v1|${5000 + i}|0`, title, price: { value: String(price), currency: 'USD' }, condition, itemWebUrl: `https://www.ebay.com/itm/${5000 + i}`, image: { imageUrl: `https://i.ebayimg.com/images/g/fake${i}/s-l500.jpg` }, buyingOptions: ['FIXED_PRICE'], categories: [{ categoryName: cat, categoryId: String(i) }], seller: { username: 'techshop-usa' } })).map(normSummary);

export class FakeBrowse {
  constructor({ shop = FAKE_SHOP, fail = false, base } = {}) { this.shop = shop; this.fail = fail; this.base = base; this.calls = 0; }
  async comps(q, o = {}) { this.calls++; if (this.fail) throw new Error('eBay Browse 503: simulated outage'); return fakeComps(q, { base: this.base || 400, parts: /parts|board/i.test(q) }); }
  async sellerItems() { this.calls++; if (this.fail) throw new Error('eBay Browse 503: simulated outage'); return this.shop; }
  async item() { return { returnTerms: { returnsAccepted: true, returnPeriod: { value: 30, unit: 'DAY' }, returnShippingCostPayer: 'BUYER' }, buyingOptions: ['FIXED_PRICE', 'BEST_OFFER'], itemLocation: { postalCode: '48***', country: 'US' }, shippingOptions: [{ shippingCostType: 'FIXED', shippingCost: { value: '0.00' }, shippingServiceCode: 'USPSGroundAdvantage', minEstimatedDeliveryDate: null }] }; }
}
