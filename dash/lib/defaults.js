// Learn selling defaults (best offer, returns, shipping) from the seller's own live listings. Read only.
import { BUILTIN_DEFAULTS } from './shipping.js';

export async function learnDefaults(browse, seller, store) {
  const base = { ...BUILTIN_DEFAULTS };
  try {
    const items = await browse.sellerItems(seller, { max: 200 });
    if (!items.length) throw new Error('no live listings found');
    const withBo = items.filter((i) => i.buyingOptions.includes('BEST_OFFER')).length;
    base.bestOffer = withBo / items.length >= 0.5;
    const sample = items.slice(0, 5);
    const details = [];
    for (const s of sample) { try { details.push(await browse.item(s.id)); } catch { /* skip */ } }
    const rt = details.map((d) => d.returnTerms).filter(Boolean);
    if (rt.length) {
      const days = rt.map((r) => r.returnPeriod?.value).filter(Boolean);
      // We always use 14 days (Abe's rule); record what the live ones use so a difference is visible.
      base.liveReturnDays = days.length ? Math.max(...days) : null;
    }
    const loc = details.map((d) => d.itemLocation?.postalCode).find((p) => p && !p.includes('*'));
    if (loc) base.postalCode = loc;
    base.learned = true; base.learnedFrom = `${items.length} live ${seller} listings (${withBo} with Best Offer)`;
    base.learnedAt = new Date().toISOString();
  } catch (e) { base.learned = false; base.learnError = String(e.message || e); }
  store?.setKV('defaults', base);
  return base;
}
export function getDefaults(store) { return store.getKV('defaults') || { ...BUILTIN_DEFAULTS }; }
