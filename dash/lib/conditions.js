// The only eBay conditions this dash may use. Refurbished conditions are deliberately absent.
export const CONDITIONS = {
  new: { id: 1000, label: 'New' },
  open_box: { id: 1500, label: 'Open box' },
  used: { id: 3000, label: 'Used' },
  for_parts: { id: 7000, label: 'For parts or not working' },
};
export const ALLOWED_CONDITION_KEYS = Object.keys(CONDITIONS);
export const FORBIDDEN_CONDITION_IDS = [2000, 2010, 2020, 2030, 2500, 2750, 2990, 3010]; // refurbished/certified/seller refurbished/etc.

export function conditionId(key) {
  const c = CONDITIONS[key];
  if (!c) throw new Error(`Condition "${key}" is not allowed. Use one of: ${ALLOWED_CONDITION_KEYS.join(', ')}.`);
  return c.id;
}
export function conditionLabel(key) { return CONDITIONS[key]?.label || ''; }

/** Map free text from the note or a model to an allowed key. Anything refurb-ish maps to used + a flag. */
export function normalizeCondition(text) {
  const t = String(text || '').toLowerCase();
  if (!t.trim()) return { key: null };
  if (/for parts|not working|doesn'?t (turn|power)|dead|logic board|board only|no power|bad (board|motherboard)|activation lock(ed)?|icloud lock/.test(t)) return { key: 'for_parts' };
  if (/open[- ]box/.test(t)) return { key: 'open_box' };
  if (/\bnew\b|sealed|brand new/.test(t) && !/like new/.test(t)) return { key: 'new' };
  if (/refurb|renewed|certified/.test(t)) return { key: 'used', flag: 'Refurbished conditions are not allowed, so this was set to Used.' };
  return { key: 'used' };
}
