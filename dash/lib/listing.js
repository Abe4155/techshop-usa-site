// Assemble the eBay listing payload from a card. Pure function: easy to unit test.
import { categoryFor } from './catalog.js';
import { conditionId, conditionLabel } from './conditions.js';
import { buildTitle } from './title.js';
import { buildDescription } from './description.js';
import { shippingFor } from './shipping.js';

const v = (card, k) => card.fields?.[k]?.value;

export function specificsFor(card) {
  const type = v(card, 'device_type') || 'phone';
  const brand = v(card, 'brand'), model = v(card, 'model');
  const s = {};
  const put = (k, val) => { if (val !== undefined && val !== null && String(val).trim() !== '') s[k] = String(val); };
  put('Brand', brand); put('Model', model);
  put('Storage Capacity', v(card, 'storage')); put('Color', v(card, 'color'));
  const cs = v(card, 'carrier_status');
  put('Network', cs === 'unlocked' ? 'Unlocked' : cs === 'locked' ? (v(card, 'carrier') || 'Carrier Locked') : null);
  if (['phone', 'tablet', 'watch'].includes(type)) put('Operating System', brand === 'Apple' ? (type === 'watch' ? 'watchOS' : 'iOS') : brand === 'Samsung' || brand === 'Google' ? (type === 'watch' ? 'Wear OS' : 'Android') : null);
  if (type === 'board') { put('Type', 'Logic Board / Motherboard'); put('Compatible Model', model); }
  const extra = card.specifics || {};
  for (const [k, e] of Object.entries(extra)) if (e?.value) s[k] = String(e.value);
  return s;
}

export function missingRequired(card) {
  const type = v(card, 'device_type') || 'phone';
  const cat = categoryFor(type, v(card, 'brand'));
  const have = specificsFor(card);
  return cat.required.filter((k) => !have[k]);
}

export function buildListing(card, defaults) {
  const f = Object.fromEntries(Object.entries(card.fields || {}).map(([k, x]) => [k, x?.value]));
  const type = f.device_type || 'phone';
  const cat = categoryFor(type, f.brand);
  const ship = shippingFor(type, f.condition);
  const title = card.titleOverride || buildTitle({ ...f, condition: f.condition });
  const specifics = specificsFor(card);
  const descriptionHtml = buildDescription({ ...f, title, condition: f.condition, condition_label: conditionLabel(f.condition), specifics, notes: card.publicNote || '' });
  const photos = (card.photos || []).filter((p) => p.include !== false && p.cleanName);
  return {
    title, descriptionHtml, categoryId: cat.id, categoryName: cat.name, specifics,
    condition: f.condition, conditionId: f.condition ? conditionId(f.condition) : null,
    conditionDescription: (f.defects || []).join('. '),
    price: Number(f.price), sku: card.id, shipping: ship,
    handlingDays: defaults.handlingDays, bestOffer: !!defaults.bestOffer, postalCode: defaults.postalCode,
    pictureNames: photos.map((p) => p.cleanName), pictureUrls: photos.map((p) => `https://pictures.invalid/${card.id}/${p.cleanName}`),
  };
}
