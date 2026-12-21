// eBay title builder. 80 chars max, keywords first, no filler or banned decoration.
export const TITLE_MAX = 80;
const FILLER = /\b(l@@k|wow|nr|no reserve|great deal|must see|fast ship(ping)?)\b/gi;

export function cleanTitle(s) {
  return String(s || '').replace(FILLER, '').replace(/[!*~^|<>{}[\]]/g, '').replace(/\s+/g, ' ').trim();
}

/** Trim to max by dropping optional parts from the end, never cutting mid-word, never dropping required ones. */
export function fitTitle(required, optional = [], max = TITLE_MAX) {
  const parts = [...required.filter(Boolean)];
  let title = cleanTitle(parts.join(' '));
  if (title.length > max) {
    // required alone is too long: cut at word boundary
    const words = title.split(' ');
    while (words.join(' ').length > max) words.pop();
    return words.join(' ');
  }
  for (const o of optional.filter(Boolean)) {
    const next = cleanTitle(`${title} ${o}`);
    if (next.length <= max) title = next;
  }
  return title;
}

const COND_WORD = { new: 'New', open_box: 'Open Box', used: '', for_parts: 'FOR PARTS' };

/** @param {object} f card fields (plain values) */
export function buildTitle(f) {
  const brand = f.brand || '';
  const model = f.model || '';
  const required = [brand && !model.toLowerCase().startsWith(brand.toLowerCase()) ? brand : '', model, f.storage];
  const optional = [];
  if (f.color) optional.push(f.color);
  if (f.carrier_status === 'unlocked') optional.push('Unlocked');
  else if (f.carrier_status === 'locked' && f.carrier) optional.push(f.carrier);
  else if (f.carrier_status === 'locked') optional.push('Carrier Locked');
  if (f.device_type === 'board') optional.unshift('Logic Board');
  if (f.condition === 'for_parts') optional.unshift('FOR PARTS');
  else if (COND_WORD[f.condition]) optional.push(COND_WORD[f.condition]);
  if (f.defects?.length && f.condition !== 'for_parts') {
    const d = String(f.defects[0]).replace(/^(has|with)\s+/i, '');
    if (d.length <= 22) optional.push(d.replace(/\b\w/g, (c) => c.toUpperCase()));
  }
  if (f.device_type === 'phone' && f.condition !== 'for_parts' && f.working === true) optional.push('Works');
  return fitTitle(required, optional);
}
