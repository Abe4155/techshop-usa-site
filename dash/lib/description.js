// Description HTML template: dark navy (#0d1520) and green (#3a7d1e), inline styles only.
// Inside eBay's rules: no scripts, iframes, forms, external links, external CSS/fonts, or contact info.
export const NAVY = '#0d1520';
export const GREEN = '#3a7d1e';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Strip anything eBay forbids from free text a human typed (links, emails, phones). */
export function sanitizeFreeText(s) {
  return String(s ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+|www\.\S+/gi, '')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '')
    .replace(/(\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, '')
    .replace(/\s+/g, ' ').trim();
}

const DISCLAIMER = 'This item is sold for parts or repair to a qualified technician only. It is sold as is, may not power on, and may not be repairable. Check the photos and the defect above before you buy.';

/**
 * @param {object} f fields: title, condition, working, defects[], includes[], battery_health, model, storage, color,
 *   carrier_status, carrier, notes, device_type, specifics{}
 */
export function buildDescription(f) {
  const defects = (f.defects || []).map(sanitizeFreeText).filter(Boolean);
  const includes = (f.includes || []).map(sanitizeFreeText).filter(Boolean);
  const partsListing = f.condition === 'for_parts';
  const defective = defects.length > 0 || partsListing || f.working === false;
  const rows = [];
  const add = (k, v) => { if (v !== undefined && v !== null && String(v).trim() !== '') rows.push([k, v]); };
  add('Brand', f.brand); add('Model', f.model); add('Storage', f.storage); add('Color', f.color);
  add('Network', f.carrier_status === 'unlocked' ? 'Unlocked' : f.carrier_status === 'locked' ? (f.carrier ? `Locked to ${f.carrier}` : 'Carrier locked') : '');
  if (f.battery_health) add('Battery health', `${Number(f.battery_health)}%`);
  add('Condition', f.condition_label);
  for (const [k, v] of Object.entries(f.specifics || {})) if (!['Brand', 'Model', 'Storage Capacity', 'Color'].includes(k)) add(k, v);

  let lead;
  if (partsListing && defective) {
    // ONE merged yellow READ BEFORE BUYING box: defect first, then the technician-only disclaimer.
    const defectLine = defects.length ? defects.join('. ') + '.' : 'This item has a fault. See the photos.';
    lead = `<div style="background:#fff3b0;border:2px solid #d4a500;color:#2b2200;border-radius:8px;padding:14px;margin:0 0 16px;font-size:16px;line-height:1.5">
<div style="font-weight:700;font-size:17px;margin-bottom:6px">READ BEFORE BUYING</div>
<div style="font-weight:600;margin-bottom:6px">${esc(defectLine)}</div>
<div>${esc(DISCLAIMER)}</div></div>`;
  } else if (defective) {
    lead = `<div style="background:#1b2a3d;border-left:5px solid #d9a400;border-radius:6px;padding:12px 14px;margin:0 0 16px;font-size:16px;line-height:1.5">
<b>Condition note:</b> ${esc(defects.join('. ') + (defects.length ? '.' : ''))}${f.working === false && !defects.length ? ' This item has a fault. See the photos.' : ''}</div>
<p style="margin:0 0 10px;font-size:16px;line-height:1.5">${f.working ? 'Otherwise tested and working.' : ''}</p>`;
  } else {
    lead = `<p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#8fd16a">Tested and working. Includes:</p>`;
  }
  const incl = (!partsListing && !defective) || includes.length
    ? `<ul style="margin:6px 0 16px;padding-left:22px;font-size:16px;line-height:1.7">${(includes.length ? includes : ['The item shown in the photos']).map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`
    : '';
  const inclLabel = defective && includes.length ? `<p style="margin:12px 0 0;font-weight:700;color:#8fd16a">Includes:</p>` : '';
  const table = rows.length
    ? `<table style="width:100%;border-collapse:collapse;margin:8px 0 16px;font-size:15px">${rows.map(([k, v]) => `<tr><td style="padding:8px 10px;border-bottom:1px solid #22344a;color:#9fb3c8;width:40%">${esc(k)}</td><td style="padding:8px 10px;border-bottom:1px solid #22344a;font-weight:600">${esc(v)}</td></tr>`).join('')}</table>`
    : '';
  const notes = f.notes ? `<p style="font-size:15px;line-height:1.55;margin:0 0 14px">${esc(sanitizeFreeText(f.notes))}</p>` : '';
  const ship = `<div style="border-top:1px solid #22344a;margin-top:16px;padding-top:12px;font-size:14px;line-height:1.55;color:#c3d0de">
<b style="color:#8fd16a">Shipping:</b> Ships within the handling time shown on the listing. Items with lithium batteries ship by ground service only.<br>
<b style="color:#8fd16a">Returns:</b> 14 day returns accepted.<br>
Please read the full description and look at all photos. The photos show the exact item you will receive.</div>`;
  return `<div style="max-width:760px;margin:0 auto;background:${NAVY};color:#eef3f8;font-family:Arial,Helvetica,sans-serif;padding:18px;border-radius:10px">
<h2 style="margin:0 0 14px;font-size:20px;line-height:1.3;color:#fff;border-bottom:3px solid ${GREEN};padding-bottom:10px">${esc(f.title || '')}</h2>
${lead}${inclLabel}${incl}${notes}${table}${ship}</div>`;
}

/** Hard checks against eBay description rules. Returns a list of violations (empty = ok). */
export function checkDescriptionRules(html) {
  const bad = [];
  if (/<\s*(script|iframe|object|embed|form|input|link|meta|style|base)\b/i.test(html)) bad.push('active or external content tag');
  if (/\son[a-z]+\s*=/i.test(html)) bad.push('inline event handler');
  if (/javascript:/i.test(html)) bad.push('javascript: url');
  if (/<a\b|href\s*=/i.test(html)) bad.push('link');
  if (/https?:\/\/|www\./i.test(html.replace(/xmlns="[^"]*"/g, ''))) bad.push('outside url');
  if (/[\w.+-]+@[\w-]+\.[\w.-]+/.test(html)) bad.push('email address');
  if (/(\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/.test(html)) bad.push('phone number');
  if (/<img\b[^>]*src\s*=\s*["']?(?!data:)/i.test(html)) bad.push('external image');
  if (html.length > 500000) bad.push('too long');
  return bad;
}
