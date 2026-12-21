// Vercel function for the public shop page. Read only: eBay Browse API (application token), cached.
// Needs EBAY_APP_ID and EBAY_CERT_ID in the Vercel project env (names only; set by the owner).
import { ShopFeed } from '../dash/lib/shop.js';
import { EbayBrowse } from '../dash/lib/ebay/browse.js';

let feed;
export default async function handler(req, res) {
  const appId = process.env.EBAY_APP_ID, certId = process.env.EBAY_CERT_ID;
  if (!feed) {
    const browse = appId && certId ? new EbayBrowse({ appId, certId }) : { sellerItems: async () => { throw new Error('not configured'); } };
    feed = new ShopFeed({ browse, seller: process.env.EBAY_SELLER || 'techshop-usa' });
  }
  const q = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  const out = await feed.query(q);
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
  res.setHeader('Content-Type', 'application/json');
  res.status(200).send(JSON.stringify(out));
}
