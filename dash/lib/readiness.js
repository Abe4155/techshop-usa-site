// What stops a card from becoming Ready. Recomputed live from card state, so editing a field clears its blocker.
import { buildListing, missingRequired } from './listing.js';
import { validateImei, validateSerial } from './imei.js';
import { TITLE_MAX } from './title.js';
import { ALLOWED_CONDITION_KEYS } from './conditions.js';
import { checkDescriptionRules } from './description.js';

export const CONFIRMS = ['identifier', 'condition', 'price'];

export function readiness(card, defaults) {
  const blockers = [], warnings = [];
  const f = card.fields || {};
  const val = (k) => f[k]?.value;
  for (const c of CONFIRMS) if (!card.confirm?.[c]) blockers.push({ id: `confirm:${c}`, msg: `Confirm the ${c === 'identifier' ? 'IMEI or serial' : c}.` });
  for (const [k, x] of Object.entries(f)) if (x?.conflict && !x.conflict.resolved) blockers.push({ id: `conflict:${k}`, field: k, msg: `The note and the photos disagree on ${k.replace('_', ' ')}: note says "${x.conflict.note}", photos say "${x.conflict.photo}". Pick one or edit it.` });
  if (!val('model')) blockers.push({ id: 'model-missing', field: 'model', msg: 'The model is not clear. Type it in.' });
  if (!val('condition') || !ALLOWED_CONDITION_KEYS.includes(val('condition'))) blockers.push({ id: 'condition-invalid', field: 'condition', msg: 'Pick a condition: New, Open box, Used, or For parts or not working.' });
  const price = Number(val('price'));
  if (!(price > 0)) blockers.push({ id: 'price-missing', field: 'price', msg: 'Set a price.' });
  const idv = val('imei') || val('serial');
  if (!idv && !card.confirm?.identifierNone) warnings.push({ id: 'identifier-blank', msg: 'No IMEI or serial. Confirm that this item has none, or type it in.' });
  if (val('imei') && !validateImei(val('imei')).ok) blockers.push({ id: 'imei-invalid', field: 'imei', msg: 'The IMEI fails the format check.' });
  if (val('serial') && !validateSerial(val('serial')).ok) blockers.push({ id: 'serial-invalid', field: 'serial', msg: 'The serial does not look valid.' });
  if (card.duplicate && !card.acks?.duplicate) blockers.push({ id: 'duplicate', msg: card.duplicate.msg + ' Acknowledge to continue.' });
  const pub = (card.photos || []).filter((p) => p.include !== false && p.cleanName);
  if (!pub.length) blockers.push({ id: 'no-photos', msg: 'No usable photos selected for the listing.' });
  for (const p of card.photos || []) for (const fl of p.flags || []) if (!card.acks?.[`photo:${p.name}:${fl.kind}`] && p.include !== false) warnings.push({ id: `photo:${p.name}:${fl.kind}`, msg: `${p.name}: ${fl.msg}` });
  if (pub.length && pub.every((p) => p.flags?.some((x) => ['blurry', 'dark', 'not-in-frame'].includes(x.kind)))) blockers.push({ id: 'photos-bad', msg: 'Every selected photo is blurry, dark or off-frame. Retake them.' });
  let missing = [];
  try { missing = missingRequired(card); } catch { /* */ }
  if (missing.length) blockers.push({ id: 'specifics-missing', msg: `Required item specifics missing: ${missing.join(', ')}.` });
  try {
    const L = buildListing(card, defaults);
    if (L.title.length > TITLE_MAX) blockers.push({ id: 'title-long', msg: `Title is ${L.title.length} characters (max ${TITLE_MAX}).` });
    const bad = checkDescriptionRules(L.descriptionHtml); if (bad.length) blockers.push({ id: 'description-rules', msg: `Description breaks eBay rules: ${bad.join(', ')}.` });
  } catch (e) { blockers.push({ id: 'listing-build', msg: String(e.message) }); }
  return { ok: blockers.length === 0, blockers, warnings };
}
