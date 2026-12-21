// Proof page for one device: IMEI, dates, who, original photos. Authenticated, printable.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function proofHtml(card, logEntries) {
  const f = card.fields || {}; const pub = card.publish || {};
  const row = (k, v) => `<tr><th>${esc(k)}</th><td>${esc(v ?? '')}</td></tr>`;
  const imgs = card.photos.map((p) => `<figure><img src="/api/cards/${esc(card.id)}/photo/orig/${esc(p.name)}" alt="Original ${esc(p.name)}"><figcaption>${esc(p.name)}<br><small>sha256 ${esc((p.sha256 || '').slice(0, 16))}...</small></figcaption></figure>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Proof ${esc(card.id)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;background:#fff;color:#111;margin:0;padding:20px;max-width:900px;margin:auto}h1{font-size:20px;border-bottom:3px solid #3a7d1e;padding-bottom:8px}table{border-collapse:collapse;width:100%;margin:10px 0}th,td{border:1px solid #ccc;padding:6px 10px;text-align:left}th{width:34%;background:#f2f5f8}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}figure{margin:0}img{width:100%;border:1px solid #ccc}small{color:#555}.priv{background:#fff3b0;padding:6px 10px;border-radius:6px;font-size:13px}@media print{.priv{display:none}}</style></head><body>
<h1>Device proof record</h1><p class="priv">Private. Contains the unmasked IMEI/serial and original photos. Do not post publicly.</p>
<table>${row('Record', card.id)}${row('Device', [f.brand?.value, f.model?.value, f.storage?.value, f.color?.value].filter(Boolean).join(' '))}${row('IMEI', f.imei?.value || '')}${row('IMEI 2', f.imei2?.value || '')}${row('Serial', f.serial?.value || '')}${row('No identifier because', card.confirm?.identifierNone ? card.identifierNoneReason : '')}${row('Condition sold as', f.condition?.value)}${row('Dropped by', card.created_by)}${row('Dropped at', card.created_at)}${row('Status', card.status)}${row('eBay item', pub.itemId || '')}${row('eBay link', pub.link || '')}${row('Listing layer', pub.layer || '')}${row('Published by', pub.by || '')}${row('Published at', pub.at || '')}</table>
<h2>Original photos (unmasked)</h2><div class="g">${imgs}</div>
<h2>History</h2><table>${logEntries.map((l) => `<tr><td>${esc(l.at)}</td><td>${esc(l.kind)}</td><td>${esc(l.data?.by || '')}</td></tr>`).join('')}</table></body></html>`;
}
