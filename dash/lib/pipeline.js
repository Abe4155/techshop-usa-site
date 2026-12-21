// Background build of one card: read photos + note -> fields, identifiers, cleaned photos, price, flags.
import crypto from 'node:crypto';
import sharp from 'sharp';
import { parseNote } from './note.js';
import { validateImei, validateSerial, validateMeid } from './imei.js';
import { analyzeQuality, cleanPhoto, orderPhotos, photoFlags } from './photos.js';
import { normalizeCondition } from './conditions.js';
import { categoryFor } from './catalog.js';
import { suggestPrice } from './pricing.js';
import { checkDuplicate } from './duplicates.js';
import { shippingFor } from './shipping.js';
import { LocalVision } from './vision/local.js';

const norm = (s) => String(s ?? '').toLowerCase().replace(/\b(apple|iphone|samsung|galaxy|google)\b/g, '').replace(/[^a-z0-9+]/g, '');
const same = (a, b) => norm(a) === norm(b);
const field = (value, confidence, source, extra = {}) => ({ value, confidence: Math.round(confidence * 100) / 100, source, ...extra });

/** Merge note-parsed and vision values. Disagreement is flagged, never silently resolved. */
export function mergeFields(n, v, aiAvailable) {
  const out = {};
  const aiConf = Math.min(0.85, v.model_confidence || 0.75);
  const take = (key, nv, vv, eq = same) => {
    const hasN = nv !== undefined && nv !== null && nv !== '', hasV = vv !== undefined && vv !== null && vv !== '';
    if (hasN && hasV && !eq(nv, vv)) out[key] = field(nv, 0.4, 'note', { conflict: { note: String(nv), photo: String(vv), resolved: false } });
    else if (hasN) out[key] = field(nv, hasV ? Math.max(n.confidence?.[key] || 0.8, 0.95) : n.confidence?.[key] ?? 0.8, hasV ? 'note+photo' : 'note');
    else if (hasV) out[key] = field(vv, aiConf, 'photo');
    else out[key] = field(null, 0, 'none');
  };
  take('brand', n.brand, v.brand); take('model', n.model, v.model); take('storage', n.storage, v.storage, (a, b) => String(a).replace(/\s/g, '').toLowerCase() === String(b).replace(/\s/g, '').toLowerCase());
  take('color', n.color, v.color); take('carrier_status', n.carrier_status, v.carrier_status && v.carrier_status !== 'unknown' ? v.carrier_status : null, (a, b) => a === b);
  take('battery_health', n.battery_health, v.battery_health, (a, b) => Math.abs(a - b) <= 3);
  take('working', n.working, v.working, (a, b) => a === b);
  take('device_type', n.device_type, v.device_type, (a, b) => a === b);
  if (n.carrier) out.carrier = field(n.carrier, n.confidence.carrier || 0.8, 'note');
  const defects = [...new Set([...(n.defects || []), ...(v.defects || [])])];
  out.defects = field(defects, defects.length ? (n.defects?.length ? 0.88 : aiConf) : 0.5, n.defects?.length && v.defects?.length ? 'note+photo' : n.defects?.length ? 'note' : v.defects?.length ? 'photo' : 'none');
  const includes = [...new Set([...(n.includes || []), ...(v.includes || [])])];
  out.includes = field(includes, includes.length ? 0.8 : 0.4, n.includes?.length ? 'note' : v.includes?.length ? 'photo' : 'none');
  out.cost = field(n.cost ?? null, n.cost != null ? 0.9 : 0, n.cost != null ? 'note' : 'none');
  if (n.inferred_brand && out.brand.value) out.brand.flag = 'The note never says "iPhone". Apple was inferred from the model number.';
  // condition: from the note, forced to For parts if the device is not working
  let cond = n.condition || 'used';
  if (out.working.value === false && cond !== 'for_parts') cond = 'for_parts';
  out.condition = field(cond, n.condition ? 0.7 : 0.4, 'note');
  if (!aiAvailable) for (const k of ['color', 'storage']) if (out[k].source === 'none') out[k].flag = 'Not in the note and AI vision is not available. Fill it in.';
  return out;
}

async function orientedJpeg(buf) { return sharp(buf, { failOn: 'none' }).rotate().jpeg({ quality: 90 }).toBuffer(); }

export class Pipeline {
  /** ctx: {store, vision, browse, getDefaults, fallbackVision?} */
  constructor(ctx) { this.ctx = ctx; this.fallback = ctx.fallbackVision || new LocalVision(); }

  async process(cardId) {
    const { store } = this.ctx;
    const card = store.getCard(cardId);
    if (!card) return;
    const flags = []; const logs = [];
    try {
      card.status = 'processing'; card.stage = 'analyzing photos'; store.saveCard(card);
      const originals = [];
      for (const p of card.photos) { const buf = store.getPhoto(cardId, 'orig', p.name); if (!buf) continue; originals.push({ meta: p, buf }); }
      if (!originals.length) throw new Error('No readable photos were uploaded.');
      // 1. oriented copies + quality
      const items = [];
      for (const o of originals) {
        let oriented, q;
        try { oriented = await orientedJpeg(o.buf); q = await analyzeQuality(o.buf); } catch { o.meta.flags = [{ photo: o.meta.name, kind: 'unreadable', msg: 'This file could not be read as an image.' }]; o.meta.include = false; continue; }
        items.push({ meta: o.meta, buf: o.buf, oriented, q });
      }
      if (!items.length) throw new Error('None of the uploaded files could be read as images.');
      // 2. extraction
      card.stage = 'reading photos and note'; store.saveCard(card);
      const noteParsed = parseNote(card.note);
      let vis, aiAvailable = true;
      const photosIn = items.map((x) => ({ name: x.meta.name, buf: x.oriented }));
      try { vis = await this.ctx.vision.extract({ note: card.note, photos: photosIn }); }
      catch (e) {
        aiAvailable = false;
        flags.push({ id: 'ai-failed', level: 'warn', msg: `AI photo reading failed (${String(e.message).slice(0, 140)}). Used the note and on-device text reading only. Check every field.` });
        vis = await this.fallback.extract({ note: card.note, photos: photosIn });
      }
      if (/^(local|none)/.test(vis.provider)) { aiAvailable = false; if (!flags.some((f) => f.id === 'ai-failed')) flags.push({ id: 'ai-unavailable', level: 'warn', msg: 'AI photo reading is not connected (no Anthropic key). Appearance fields come from your note only; check every field.' }); }
      // 3. merge
      const fields = mergeFields(noteParsed, vis, aiAvailable);
      for (const d of vis.disagreements || []) { const k = (d.field || '').toLowerCase().replace(/\s+/g, '_'); if (fields[k] && !fields[k].conflict && d.note && d.photos) fields[k].conflict = { note: d.note, photo: d.photos, resolved: false }; }
      // 4. identifiers (never invented: valid IMEI only, from the note or legible in a photo)
      const idBoxes = [];
      const photoImeis = [], photoSerials = [], rejected = [];
      for (const id of vis.identifiers || []) {
        const photoName = items[id.photo]?.meta.name;
        if (id.box && photoName) idBoxes.push({ photo: photoName, box: id.box });
        if (id.kind === 'imei') { const r = validateImei(id.value); r.ok ? photoImeis.push({ ...r, photo: photoName }) : rejected.push({ kind: 'IMEI', photo: photoName, reason: r.reason }); }
        else if (id.kind === 'meid') { const r = validateMeid(id.value); if (r.ok) photoSerials.push({ ...r, photo: photoName, meid: true }); }
        else { const r = validateSerial(id.value); r.ok ? photoSerials.push({ ...r, photo: photoName }) : rejected.push({ kind: 'serial', photo: photoName, reason: r.reason }); }
      }
      const noteImei = (noteParsed.imei_candidates || []).find((c) => c.ok);
      const uniqPhoto = [...new Map(photoImeis.map((x) => [x.value, x])).values()];
      let imei = null;
      if (noteImei && uniqPhoto.length && !uniqPhoto.some((x) => x.value === noteImei.value)) {
        imei = field(noteImei.value, 0.4, 'note', { conflict: { note: noteImei.value, photo: uniqPhoto.map((x) => x.value).join(' / '), resolved: false } });
      } else if (uniqPhoto.length) imei = field(uniqPhoto[0].value, 0.9, `photo:${uniqPhoto[0].photo}`, noteImei ? {} : {});
      else if (noteImei) imei = field(noteImei.value, 0.85, 'note');
      if (uniqPhoto.length > 1) fields.imei2 = field(uniqPhoto[1].value, 0.9, `photo:${uniqPhoto[1].photo}`);
      fields.imei = imei || field(null, 0, 'none');
      const ser = photoSerials[0]?.value || noteParsed.serial || null;
      fields.serial = ser ? field(ser, photoSerials[0] ? 0.85 : 0.8, photoSerials[0] ? `photo:${photoSerials[0].photo}` : 'note') : field(null, 0, 'none');
      if (!fields.imei.value && !fields.serial.value) flags.push({ id: 'identifier-missing', level: 'block', field: 'imei', msg: 'No IMEI or serial could be read from the photos or note. It is left blank. Add a photo of the sticker, SIM tray or Settings > About, or type it in.' });
      for (const r of rejected) flags.push({ id: `identifier-rejected:${r.photo}:${r.kind}`, level: 'warn', field: 'imei', msg: `A ${r.kind} was read in ${r.photo} but failed validation (${r.reason}). It was NOT used.` });
      if (noteParsed.imei_candidates?.some((c) => !c.ok)) flags.push({ id: 'note-imei-invalid', level: 'warn', field: 'imei', msg: 'An IMEI typed in the note fails the format check and was not used.' });
      // 5. model not named
      if (!fields.model.value) flags.push({ id: 'model-missing', level: 'block', field: 'model', msg: 'The note does not name the model and the photos do not show it. Type the model in.' });
      // 6. cleaned photos
      card.stage = 'cleaning photos'; store.saveCard(card);
      const piiBoxes = (vis.personal_info || []).map((p) => ({ photo: items[p.photo]?.meta.name, box: p.box, kind: p.kind })).filter((x) => x.photo && x.box);
      const rolesByName = {};
      for (const pi of vis.photos || []) if (items[pi.index]) rolesByName[items[pi.index].meta.name] = pi;
      const ordered = [];
      for (const it of items) {
        const m = it.meta, role = rolesByName[m.name] || {};
        const masks = [...idBoxes, ...piiBoxes].filter((b) => b.photo === m.name).map((b) => b.box);
        const cl = await cleanPhoto(it.buf, { masks, tiltDegrees: role.tilt_degrees || 0, quality: it.q });
        const cleanName = `c-${m.name.replace(/\.[^.]+$/, '')}.jpg`;
        store.putPhoto(cardId, 'clean', cleanName, cl.buf);
        m.cleanName = cleanName; m.q = it.q; m.role = role.role || 'other'; m.inFrame = role.device_in_frame ?? null;
        m.masked = masks.length; m.steps = cl.steps; m.sha256 = crypto.createHash('sha256').update(it.buf).digest('hex');
        m.flags = photoFlags(m.name, it.q, { inFrame: role.device_in_frame });
        if (m.role === 'identifier') m.include = false; // sticker photos stay in the private log only
        if (masks.length && piiBoxes.some((b) => b.photo === m.name)) m.flags.push({ photo: m.name, kind: 'pii-masked', msg: 'Personal info on the screen was masked. Check the result.' });
        ordered.push({ name: m.name, role: m.role, quality: it.q, inFrame: m.inFrame });
      }
      const ord = orderPhotos(ordered.filter((o) => card.photos.find((p) => p.name === o.name)?.include !== false));
      const rank = new Map(ord.order.map((n, i) => [n, i]));
      card.photos.sort((a, b) => (rank.get(a.name) ?? 99) - (rank.get(b.name) ?? 99));
      card.mainPhoto = ord.main;
      // 7. price from comparable ACTIVE listings
      card.stage = 'pricing'; store.saveCard(card);
      const type = fields.device_type.value || 'phone';
      fields.device_type = fields.device_type.value ? fields.device_type : field(type, 0.3, 'default');
      const cat = categoryFor(type, fields.brand.value);
      card.economics = { shipEst: shippingFor(type, fields.condition.value).package.est };
      card.price = { basis: 'active', ok: false };
      if (fields.model.value) {
        const q = [fields.brand.value && !String(fields.model.value).toLowerCase().includes(String(fields.brand.value).toLowerCase()) ? fields.brand.value : '', fields.model.value, fields.storage.value, fields.condition.value === 'for_parts' ? 'for parts' : ''].filter(Boolean).join(' ');
        try {
          const comps = await this.ctx.browse.comps(q, { categoryId: cat.id });
          const tokens = String(fields.model.value).split(/\s+/).filter((t) => t.length > 1).concat(fields.storage.value ? [fields.storage.value] : []);
          card.price = { ...suggestPrice(comps, { condition: fields.condition.value, wantTokens: tokens }), query: q, source: this.ctx.browseName || 'ebay' };
        } catch (e) { card.price = { ok: false, basis: 'active', note: `Could not read comparable listings (${String(e.message).slice(0, 100)}). Price it yourself.` }; }
      } else card.price = { ok: false, basis: 'active', note: 'No model, so no comparable listings were searched.' };
      fields.price = card.price.ok ? field(card.price.suggested, Math.min(0.7, 0.3 + card.price.n * 0.03), 'comps-active', { flag: 'Suggestion from active listings, not sold prices. Confirm it.' }) : field(null, 0, 'none', { flag: card.price.note });
      // 8. duplicate check
      const ident = fields.imei.value || fields.serial.value;
      card.duplicate = checkDuplicate(store, cardId, ident);
      if (card.duplicate) flags.push({ id: 'duplicate', level: 'block', msg: card.duplicate.msg });
      // 9. photo-level flags to card flags
      for (const p of card.photos) for (const fl of p.flags || []) flags.push({ id: `photo:${p.name}:${fl.kind}`, level: fl.kind === 'pii-masked' ? 'info' : 'warn', msg: `${p.name}: ${fl.msg}` });
      card.fields = { ...(card.fields || {}), ...fields };
      card.flags = flags;
      card.confirm = { identifier: false, condition: false, price: false };
      card.acks = {};
      card.usage = vis.usage; card.provider = vis.provider; card.aiAvailable = aiAvailable;
      card.status = 'needs_review'; card.stage = 'done'; card.error = null;
      store.saveCard(card);
      store.appendLog({ card_id: cardId, ident, kind: 'processed', data: { provider: vis.provider, usd: vis.usage?.usd || 0, flags: flags.map((f) => f.id) } });
    } catch (e) {
      const c = store.getCard(cardId) || card;
      c.status = 'failed'; c.stage = 'failed'; c.error = String(e.message || e); store.saveCard(c);
    }
  }
}

/** Small job queue: N at a time, so many drops in a row never block the phone. */
export class JobQueue {
  constructor(fn, concurrency = 2) { this.fn = fn; this.c = concurrency; this.q = []; this.running = 0; this.idleResolvers = []; }
  push(id) { if (!this.q.includes(id)) this.q.push(id); this.#pump(); }
  #pump() { while (this.running < this.c && this.q.length) { const id = this.q.shift(); this.running++; this.fn(id).catch(() => {}).finally(() => { this.running--; this.#pump(); if (!this.running && !this.q.length) { this.idleResolvers.splice(0).forEach((r) => r()); } }); } }
  idle() { return this.running || this.q.length ? new Promise((r) => this.idleResolvers.push(r)) : Promise.resolve(); }
}
