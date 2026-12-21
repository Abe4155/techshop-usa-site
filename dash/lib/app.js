// Application service: everything the HTTP layer (and tests) call. No HTTP in here.
import crypto from 'node:crypto';
import { Pipeline, JobQueue } from './pipeline.js';
import { readiness, CONFIRMS } from './readiness.js';
import { buildListing } from './listing.js';
import { validateImei, validateSerial } from './imei.js';
import { ALLOWED_CONDITION_KEYS } from './conditions.js';
import { estimateProfit } from './pricing.js';
import { getDefaults } from './defaults.js';
import { can } from './auth.js';
import { FakeTrading, TradingClient, parseResponse, explainError, ENDPOINTS } from './ebay/trading.js';
import { FakePictureHost, MediaApiPictureHost } from './ebay/pictures.js';
import { checkDuplicate } from './duplicates.js';

export class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
export class PublishDisabled extends HttpError { constructor(msg) { super(403, msg); } }

const MAX_PHOTOS = 24, MAX_BYTES = 25 * 1024 * 1024;
const FIELD_KEYS = ['brand', 'model', 'storage', 'color', 'carrier_status', 'carrier', 'condition', 'defects', 'includes', 'battery_health', 'cost', 'working', 'device_type', 'price', 'imei', 'serial'];

export class DashApp {
  /** ctx: {cfg, store, vision, browse, browseName, trading?, pictures?} */
  constructor(ctx) {
    this.ctx = ctx; this.store = ctx.store; this.cfg = ctx.cfg;
    this.pipeline = new Pipeline({ store: this.store, vision: ctx.vision, browse: ctx.browse, browseName: ctx.browseName, fallbackVision: ctx.fallbackVision });
    this.queue = new JobQueue((id) => this.pipeline.process(id), ctx.concurrency || 2);
    this.fakeTrading = ctx.trading || new FakeTrading({ requiredByCategory: {} });
    this.pictures = ctx.pictures || new FakePictureHost();
  }
  defaults() { return getDefaults(this.store); }
  resume() { for (const c of this.store.listCards({ status: 'processing' })) if (c.stage !== 'uploading') this.queue.push(c.id); }

  // ---- drop
  createCard(user, { note = '' } = {}) {
    if (!can(user, 'drop')) throw new HttpError(403, 'Not allowed');
    const card = this.store.createCard({ status: 'processing', stage: 'uploading', created_by: user.name, note: String(note).slice(0, 2000), photos: [], fields: {}, flags: [], confirm: { identifier: false, condition: false, price: false }, acks: {} });
    this.store.appendLog({ card_id: card.id, kind: 'drop', data: { by: user.name } });
    return card;
  }
  addPhoto(user, cardId, buf, filename = 'photo.jpg') {
    const card = this.#card(cardId);
    if (!can(user, 'edit')) throw new HttpError(403, 'Not allowed');
    if (!buf?.length) throw new HttpError(400, 'Empty file');
    if (buf.length > MAX_BYTES) throw new HttpError(413, 'Photo is too large (25 MB max)');
    if (card.photos.length >= MAX_PHOTOS) throw new HttpError(400, `eBay allows ${MAX_PHOTOS} photos`);
    const n = card.photos.length + 1 + (card.photoSeq || 0);
    card.photoSeq = (card.photoSeq || 0) + 1;
    const name = `p${n}.${(String(filename).split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg'}`;
    this.store.putPhoto(card.id, 'orig', name, buf);
    card.photos.push({ name, include: true, bytes: buf.length });
    this.store.saveCard(card);
    return { name };
  }
  submit(user, cardId) {
    const card = this.#card(cardId);
    if (!can(user, 'drop')) throw new HttpError(403, 'Not allowed');
    if (!card.photos.length) throw new HttpError(400, 'Add at least one photo first');
    card.status = 'processing'; card.stage = 'queued'; this.store.saveCard(card);
    this.queue.push(card.id);
    return card;
  }
  reprocess(user, cardId) {
    const card = this.#card(cardId);
    if (!can(user, 'edit')) throw new HttpError(403, 'Not allowed');
    if (card.status === 'published') throw new HttpError(400, 'Published cards cannot be rebuilt');
    card.status = 'processing'; card.stage = 'queued'; this.store.saveCard(card); this.queue.push(card.id);
    return card;
  }

  // ---- read
  #card(id) { const c = this.store.getCard(id); if (!c) throw new HttpError(404, 'No such card'); return c; }
  list(user, { status } = {}) { if (!can(user, 'view')) throw new HttpError(403, 'No'); return this.store.listCards({ status }).map((c) => this.summary(c)); }
  summary(c) {
    const f = c.fields || {};
    return { id: c.id, status: c.status, stage: c.stage, created_by: c.created_by, created_at: c.created_at, title: f.model?.value ? [f.brand?.value, f.model?.value, f.storage?.value].filter(Boolean).join(' ') : '(reading...)', price: f.price?.value ?? null, thumb: c.mainPhoto && c.photos.find((p) => p.name === c.mainPhoto)?.cleanName || c.photos[0]?.cleanName || null, flags: (c.flags || []).filter((x) => x.level === 'block').length, warnings: (c.flags || []).filter((x) => x.level === 'warn').length, error: c.error || null, ebay: c.publish?.link || null };
  }
  get(user, id) {
    const c = this.#card(id);
    const defaults = this.defaults();
    const r = readiness(c, defaults);
    let listing = null; try { listing = buildListing(c, defaults); } catch { /* incomplete */ }
    return { ...c, readiness: r, listing: listing && { title: listing.title, titleLength: listing.title.length, categoryName: listing.categoryName, categoryId: listing.categoryId, specifics: listing.specifics, conditionId: listing.conditionId, shipping: listing.shipping, descriptionHtml: listing.descriptionHtml, handlingDays: listing.handlingDays, bestOffer: listing.bestOffer }, economics: this.economics(c), defaults, role: user.role };
  }
  economics(c) {
    const f = c.fields || {}; const price = Number(f.price?.value);
    const type = f.device_type?.value || 'phone';
    if (!(price > 0)) return null;
    const ship = c.economics?.shipEst ?? 5;
    return { ...estimateProfit({ price, cost: f.cost?.value ?? null, shippingCost: ship, type }), basis: 'Fees: 13.6% final value + 0.40 per order (assumption, check at connect). Shipping cost is a preset estimate. Price is based on active listings.', shipEst: ship };
  }

  // ---- edit
  patch(user, id, body) {
    if (!can(user, 'edit')) throw new HttpError(403, 'Not allowed');
    const c = this.#card(id);
    if (c.status === 'published') throw new HttpError(400, 'Published cards are locked');
    const touched = new Set();
    for (const [k, raw] of Object.entries(body.fields || {})) {
      if (!FIELD_KEYS.includes(k)) throw new HttpError(400, `Unknown field ${k}`);
      let val = raw;
      if (k === 'imei' && val) { const r = validateImei(val); if (!r.ok) throw new HttpError(400, `IMEI rejected: ${r.reason}`); val = r.value; }
      if (k === 'serial' && val) { const r = validateSerial(val); if (!r.ok) throw new HttpError(400, `Serial rejected: ${r.reason}`); val = r.value; }
      if (k === 'condition' && !ALLOWED_CONDITION_KEYS.includes(val)) throw new HttpError(400, 'Condition must be New, Open box, Used or For parts or not working');
      if (['price', 'cost'].includes(k) && val !== null && val !== '') { val = Number(val); if (!isFinite(val) || val < 0 || val > 100000) throw new HttpError(400, `${k} is not a valid amount`); }
      if (val === '') val = null;
      if (['defects', 'includes'].includes(k) && typeof val === 'string') val = val.split(/\n|;/).map((s) => s.trim()).filter(Boolean);
      if (k === 'battery_health' && val != null) val = Number(val);
      c.fields[k] = { value: val, confidence: 1, source: 'user', edited: true };
      touched.add(k);
    }
    for (const [k, raw] of Object.entries(body.specifics || {})) { c.specifics = c.specifics || {}; c.specifics[String(k).slice(0, 60)] = { value: String(raw).slice(0, 120), source: 'user' }; }
    if ('titleOverride' in body) c.titleOverride = body.titleOverride ? String(body.titleOverride).slice(0, 200) : null;
    if ('publicNote' in body) c.publicNote = String(body.publicNote || '').slice(0, 800);
    if (touched.has('imei') || touched.has('serial')) { c.confirm.identifier = false; c.duplicate = checkDuplicate(this.store, c.id, c.fields.imei?.value || c.fields.serial?.value); c.acks.duplicate = false; }
    if (touched.has('condition')) c.confirm.condition = false;
    if (touched.has('price')) c.confirm.price = false;
    if (c.status === 'ready') c.status = 'needs_review';
    this.store.saveCard(c);
    this.store.appendLog({ card_id: c.id, kind: 'edit', data: { by: user.name, fields: [...touched] } });
    return this.get(user, id);
  }
  resolveConflict(user, id, { field, choice, value }) {
    const c = this.#card(id); const f = c.fields[field];
    if (!f?.conflict) throw new HttpError(400, 'No conflict on that field');
    const v = choice === 'photo' ? f.conflict.photo : choice === 'note' ? f.conflict.note : value;
    if (v === undefined || v === '') throw new HttpError(400, 'Pick note, photo, or type a value');
    c.fields[field] = { ...f, value: field === 'battery_health' ? Number(v) : field === 'working' ? String(v) === 'true' : v, source: `user:${choice}`, confidence: 1, conflict: { ...f.conflict, resolved: true, chosen: choice } };
    if (c.status === 'ready') c.status = 'needs_review';
    this.store.saveCard(c); this.store.appendLog({ card_id: c.id, kind: 'resolve', data: { by: user.name, field, choice } });
    return this.get(user, id);
  }
  ack(user, id, key) { const c = this.#card(id); c.acks = c.acks || {}; c.acks[key] = true; this.store.saveCard(c); return this.get(user, id); }
  setPhotos(user, id, { order, include, remove }) {
    if (!can(user, 'edit')) throw new HttpError(403, 'Not allowed');
    const c = this.#card(id);
    if (c.status === 'published') throw new HttpError(400, 'Published cards are locked');
    if (order) { const rank = new Map(order.map((n, i) => [n, i])); c.photos.sort((a, b) => (rank.get(a.name) ?? 99) - (rank.get(b.name) ?? 99)); c.mainPhoto = c.photos.find((p) => p.include !== false)?.name || c.photos[0]?.name; }
    if (include) for (const [n, v] of Object.entries(include)) { const p = c.photos.find((x) => x.name === n); if (p) p.include = !!v; }
    if (remove) for (const n of remove) { const p = c.photos.find((x) => x.name === n); if (p) { p.include = false; p.removed = true; } }
    if (c.status === 'ready') c.status = 'needs_review';
    this.store.saveCard(c); return this.get(user, id);
  }

  // ---- confirm / ready
  confirm(user, id, { what, value, none, reason }) {
    if (!can(user, 'confirm')) throw new HttpError(403, 'Not allowed');
    const c = this.#card(id);
    if (!CONFIRMS.includes(what)) throw new HttpError(400, 'Unknown confirmation');
    if (what === 'identifier') {
      const imei = c.fields.imei?.value, serial = c.fields.serial?.value;
      if (value) { if (validateImei(value).ok) c.fields.imei = { value: validateImei(value).value, confidence: 1, source: 'user', edited: true }; else if (validateSerial(value).ok) c.fields.serial = { value: validateSerial(value).value, confidence: 1, source: 'user', edited: true }; else throw new HttpError(400, 'That is not a valid IMEI (15 digits, check digit) or serial.'); }
      else if (none) { if (!String(reason || '').trim()) throw new HttpError(400, 'Say why there is no IMEI or serial (for example: logic board, no label).'); c.confirm.identifierNone = true; c.identifierNoneReason = String(reason).slice(0, 200); }
      else if (!imei && !serial) throw new HttpError(400, 'There is no IMEI or serial to confirm. Type one, or confirm that there is none.');
      c.confirm.identifier = true;
      c.duplicate = checkDuplicate(this.store, c.id, c.fields.imei?.value || c.fields.serial?.value);
      if (!c.duplicate) c.acks.duplicate = false;
    } else if (what === 'condition') {
      const cond = value || c.fields.condition?.value; if (!ALLOWED_CONDITION_KEYS.includes(cond)) throw new HttpError(400, 'Pick an allowed condition first');
      c.fields.condition = { ...c.fields.condition, value: cond, confidence: 1, source: 'user', edited: true }; c.confirm.condition = true;
    } else {
      const p = Number(value ?? c.fields.price?.value); if (!(p > 0)) throw new HttpError(400, 'Set a price first');
      c.fields.price = { ...c.fields.price, value: p, confidence: 1, source: 'user', edited: true }; c.confirm.price = true;
    }
    this.store.saveCard(c);
    this.store.appendLog({ card_id: c.id, ident: c.fields.imei?.value || c.fields.serial?.value || null, kind: 'confirm', data: { by: user.name, what, none: !!none } });
    return this.get(user, id);
  }
  markReady(user, id) {
    if (!can(user, 'confirm')) throw new HttpError(403, 'Not allowed');
    const c = this.#card(id); const r = readiness(c, this.defaults());
    if (!r.ok) throw new HttpError(400, 'Not ready: ' + r.blockers.map((b) => b.msg).join(' | '));
    c.status = 'ready'; this.store.saveCard(c);
    this.store.appendLog({ card_id: c.id, ident: c.fields.imei?.value || c.fields.serial?.value || null, kind: 'ready', data: { by: user.name } });
    return this.get(user, id);
  }

  // ---- eBay verify + publish
  #layer() {
    const mode = this.cfg.publishMode;
    if (mode === 'production') {
      if (!this.cfg.allowRealPublish || !this.cfg.has.ebayUserToken) throw new PublishDisabled('Real publishing is blocked: it needs ALLOW_REAL_PUBLISH=yes and the connected seller token. Not done in this build.');
      const e = this.cfg.env; return { trading: new TradingClient({ endpoint: ENDPOINTS.production, token: this.cfg.secret('EBAY_USER_TOKEN'), devId: this.cfg.secret('EBAY_DEV_ID'), appId: this.cfg.secret('EBAY_APP_ID'), certId: this.cfg.secret('EBAY_CERT_ID') }), pictures: new MediaApiPictureHost({ token: this.cfg.secret('EBAY_USER_TOKEN') }), label: 'production' };
    }
    if (mode === 'sandbox') {
      if (!this.cfg.has.sandbox || !this.cfg.secret('EBAY_SANDBOX_USER_TOKEN')) throw new HttpError(400, 'Sandbox keys or token are not on this machine. Nothing was sent to eBay.');
      return { trading: new TradingClient({ endpoint: ENDPOINTS.sandbox, token: this.cfg.secret('EBAY_SANDBOX_USER_TOKEN'), devId: this.cfg.secret('EBAY_SANDBOX_DEV_ID'), appId: this.cfg.secret('EBAY_SANDBOX_APP_ID'), certId: this.cfg.secret('EBAY_SANDBOX_CERT_ID') }), pictures: this.pictures, label: 'sandbox' };
    }
    return { trading: this.fakeTrading, pictures: this.pictures, label: 'fake' };
  }
  async #prepare(c, layer) {
    const L = buildListing(c, this.defaults());
    L.pictureUrls = [];
    for (const n of L.pictureNames) { const buf = this.store.getPhoto(c.id, 'clean', n); L.pictureUrls.push(await layer.pictures.upload(c.id, n, buf)); }
    return L;
  }
  async verify(user, id) {
    if (!can(user, 'edit')) throw new HttpError(403, 'Not allowed');
    const c = this.#card(id); const layer = this.#layer();
    const L = await this.#prepare(c, layer);
    const res = await layer.trading.verify(L);
    const econ = this.economics(c);
    const out = { layer: layer.label, ok: res.ack === 'Success' || res.ack === 'Warning', ack: res.ack, errors: res.errors.map((e) => ({ code: e.code, text: explainError(e) })), fees: res.fees, listingFees: res.fees.reduce((a, f) => a + f.amount, 0), estimatedSaleFees: econ?.fees ?? null, note: 'eBay verify returns listing fees only. The final value fee is charged when the item sells and is estimated here.' };
    c.verify = { ...out, at: new Date().toISOString() }; this.store.saveCard(c);
    return out;
  }
  async publish(user, ids) {
    if (!can(user, 'publish')) throw new HttpError(403, 'Only the owner can publish.');
    if (this.cfg.publishMode === 'off') throw new PublishDisabled('Publishing is switched OFF in this build (PUBLISH_MODE=off). Verify still works on the fake layer.');
    const layer = this.#layer();
    const results = [];
    for (const id of ids) {
      const c = this.#card(id);
      try {
        if (c.status !== 'ready') throw new Error(`Card is ${c.status}, not Ready.`);
        const r = readiness(c, this.defaults()); if (!r.ok) throw new Error('Not ready: ' + r.blockers[0].msg);
        const L = await this.#prepare(c, layer);
        const v = await layer.trading.verify(L);
        if (v.ack === 'Failure') throw Object.assign(new Error(v.errors.map(explainError).join(' ')), { ebay: v.errors });
        const a = await layer.trading.add(L);
        if (a.ack === 'Failure' || !a.itemId) throw Object.assign(new Error(a.errors.map(explainError).join(' ') || 'eBay did not return an item number.'), { ebay: a.errors });
        const link = layer.label === 'fake' ? `https://www.ebay.com/itm/${a.itemId}` : `https://www.ebay.com/itm/${a.itemId}`;
        c.status = 'published'; c.publish = { itemId: a.itemId, link, layer: layer.label, by: user.name, at: new Date().toISOString(), fees: a.fees };
        this.store.saveCard(c);
        this.store.appendLog({ card_id: c.id, ident: c.fields.imei?.value || c.fields.serial?.value || null, kind: 'published', data: this.proofSnapshot(c) });
        results.push({ id, ok: true, itemId: a.itemId, link, layer: layer.label });
      } catch (e) {
        c.publish = { ...(c.publish || {}), lastError: String(e.message), at: new Date().toISOString() };
        // keep the card exactly where it was; show eBay's reason in plain words
        this.store.saveCard(c);
        this.store.appendLog({ card_id: c.id, kind: 'publish-failed', data: { by: user.name, error: String(e.message) } });
        results.push({ id, ok: false, error: String(e.message) });
      }
    }
    return results;
  }

  /** Private proof record written at publish time. Photo hashes tie the originals to the sale. */
  proofSnapshot(c) {
    const f = c.fields;
    return {
      ident: { imei: f.imei?.value || null, imei2: f.imei2?.value || null, serial: f.serial?.value || null, none: c.confirm?.identifierNone ? c.identifierNoneReason : null },
      condition: f.condition?.value, model: f.model?.value, price: f.price?.value,
      originals: c.photos.map((p) => ({ name: p.name, sha256: p.sha256, bytes: p.bytes })), cleaned: c.photos.filter((p) => p.cleanName).map((p) => ({ name: p.cleanName, masked: p.masked || 0, public: p.include !== false })),
      ebay: { itemId: c.publish?.itemId, link: c.publish?.link, layer: c.publish?.layer }, dropped_by: c.created_by, dropped_at: c.created_at, published_by: c.publish?.by, published_at: c.publish?.at,
    };
  }
}
