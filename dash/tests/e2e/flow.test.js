// End to end: 18 generated devices through the real HTTP API, drop to Published on the fake eBay layer.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, devices, drop, waitDone } from './harness.mjs';
import { validateImei } from '../../lib/imei.js';
import { hasMetadata } from '../../lib/photos.js';
import { checkDescriptionRules } from '../../lib/description.js';

const all = devices();
let S; const cards = {}; const res = {};
const flagIds = (c) => [...(c.flags || []).map((f) => f.id)];

before(async () => {
  S = await startServer({ vision: 'fixture', publishMode: 'fake' });
  await S.staff.login(); await S.owner.login();
  // many drops in a row without waiting: drop all, then wait
  const order = [...all].sort((a, b) => (a.id === 'hard-duplicate') - (b.id === 'hard-duplicate'));
  for (const d of order) { if (d.id === 'hard-duplicate') { await S.ctx_wait?.(); for (const o of order) if (o.id === 'iphone13') await waitDone(S.app, cards[o.id]); } cards[d.id] = await drop(S.staff, d); }
  for (const d of all) res[d.id] = await waitDone(S.app, cards[d.id]);
});
after(() => S.close());

test('18 test devices all built, none failed', () => { assert.equal(all.length, 18); for (const d of all) assert.equal(res[d.id].status, 'needs_review', `${d.id}: ${res[d.id].status} ${res[d.id].error}`); });

test('login required; staff cannot publish or read the owner log', async () => {
  assert.equal((await S.anon.call('GET', '/api/cards')).status, 401);
  assert.equal((await S.staff.call('POST', '/api/publish', { ids: [cards.iphone13] })).status, 403);
  assert.equal((await S.staff.call('GET', '/api/log')).status, 403);
  assert.equal((await S.anon.call('POST', '/api/login', { name: 'owner1', password: 'wrong' })).status, 401);
});

test('clean devices: fields right, IMEI valid and read from a photo (never invented)', () => {
  for (const d of all.filter((x) => !x.hard && x.truth.identifier === 'imei')) {
    const f = res[d.id].fields;
    assert.equal(f.imei.value, d.imei, d.id); assert.ok(validateImei(f.imei.value).ok);
    assert.match(f.imei.source, /^photo|note\+photo/);
    if (d.truth.model) assert.equal(f.model.value, d.truth.model, d.id);
    if (d.truth.storage) assert.equal(f.storage.value, d.truth.storage, d.id);
    if (d.truth.condition) assert.equal(f.condition.value, d.truth.condition, d.id);
  }
  assert.equal(res.watch8.fields.serial.value, all.find((d) => d.id === 'watch8').serial);
  assert.equal(res['macbook-air'].fields.serial.value, all.find((d) => d.id === 'macbook-air').serial);
  assert.equal(res['logic-board'].fields.imei.value, null);
});

test('example note: 14 Pro 256 unlocked, cracked back, works, battery 86, paid 310', () => {
  const f = res.iphone14pro.fields;
  assert.deepEqual([f.model.value, f.storage.value, f.carrier_status.value, f.battery_health.value, f.cost.value, f.working.value], ['iPhone 14 Pro', '256GB', 'unlocked', 86, 310, true]);
  assert.deepEqual(f.defects.value, ['Cracked back glass']);
  assert.match(f.brand.flag, /inferred/i);
});

test('every card: three confirmations start unconfirmed; cannot go Ready until all three', async () => {
  const id = cards.iphone13;
  const early = await S.staff.call('POST', `/api/cards/${id}/ready`, {}); assert.equal(early.status, 400); assert.match(early.error, /Confirm the IMEI/);
  for (const what of ['identifier', 'condition']) assert.equal((await S.staff.call('POST', `/api/cards/${id}/confirm`, { what })).status, 200);
  assert.equal((await S.staff.call('POST', `/api/cards/${id}/ready`, {})).status, 400, 'price still unconfirmed');
});

test('photos: cleaned, 1600 max, no EXIF/GPS, IMEI-only photos kept out of the public set', async () => {
  const c = res.iphone14pro;
  for (const p of c.photos) { const clean = S.ctx.store.getPhoto(c.id, 'clean', p.cleanName); assert.ok(clean); assert.equal((await hasMetadata(clean)).exif, false); const orig = S.ctx.store.getPhoto(c.id, 'orig', p.name); assert.ok((await hasMetadata(orig)).exif, 'original keeps its data in the private log'); }
  assert.equal(c.photos.find((p) => p.name === 'p3.jpg').include, false); // About screen with IMEI
  const s = res.iphone13; assert.equal(s.photos.find((p) => p.role === 'identifier').include, false);
  assert.ok(c.mainPhoto);
});

test('hard: unreadable IMEI -> blank and flagged, digit-swapped read is rejected (never guessed)', () => {
  const c = res['hard-unreadable-imei'];
  assert.equal(c.fields.imei.value, null); assert.ok(flagIds(c).includes('identifier-missing'));
  assert.ok(c.flags.some((f) => /failed validation/.test(f.msg)));
  assert.ok(c.flags.find((f) => f.id === 'identifier-missing').level === 'block');
});
test('hard: note and photos disagree -> both shown, nothing silently chosen, blocks Ready', async () => {
  const c = res['hard-disagree'];
  assert.ok(c.fields.model.conflict && c.fields.storage.conflict);
  assert.equal(c.fields.model.conflict.note, 'iPhone 13'); assert.equal(c.fields.model.conflict.photo, 'iPhone 13 Pro');
  const g = (await S.staff.call('GET', `/api/cards/${c.id}`)); assert.ok(g.readiness.blockers.some((b) => b.id === 'conflict:model'));
  const r = await S.staff.call('POST', `/api/cards/${c.id}/resolve`, { field: 'model', choice: 'photo' }); assert.equal(r.fields.model.value, 'iPhone 13 Pro'); assert.ok(r.fields.model.conflict.resolved);
});
test('hard: blurry, dark and off-frame photos flagged', () => {
  const c = res['hard-blurry-dark']; const flags = c.photos.flatMap((p) => (p.flags || []).map((f) => f.kind));
  for (const k of ['blurry', 'dark', 'not-in-frame']) assert.ok(flags.includes(k), k);
  assert.equal(c.photos[0].name, 'p4.jpg', 'the one good photo is the main photo');
});
test('hard: personal info on a lit screen is masked in the clean photo, original untouched', async () => {
  const c = res['hard-pii']; const p = c.photos.find((x) => x.name === 'p1.jpg');
  assert.ok(p.masked >= 2); assert.ok(p.flags.some((f) => f.kind === 'pii-masked'));
  const { ocr, ocrAvailable } = await import('../../lib/vision/local.js');
  if (ocrAvailable()) {
    const orig = (await ocr(S.ctx.store.getPhoto(c.id, 'orig', 'p1.jpg'))).map((l) => l.text).join(' ');
    const clean = (await ocr(S.ctx.store.getPhoto(c.id, 'clean', p.cleanName))).map((l) => l.text).join(' ');
    assert.match(orig, /313-555-0142|jordan\.smith/); assert.doesNotMatch(clean, /313-555-0142|jordan\.smith|Jordan Smith/);
  }
});
test('hard: IMEI masked in public photos, readable in the private original', async () => {
  const c = res.iphone14pro; const p = c.photos.find((x) => x.name === 'p3.jpg'); assert.ok(p.masked >= 1);
  const { ocr, ocrAvailable } = await import('../../lib/vision/local.js');
  if (!ocrAvailable()) return;
  const digits = (b) => String.fromCharCode(...[]) + '';
  const o = (await ocr(S.ctx.store.getPhoto(c.id, 'orig', 'p3.jpg'))).map((l) => l.text).join(' ').replace(/\D/g, '');
  const k = (await ocr(S.ctx.store.getPhoto(c.id, 'clean', p.cleanName))).map((l) => l.text).join(' ').replace(/\D/g, '');
  assert.ok(o.includes(all.find((d) => d.id === 'iphone14pro').imei)); assert.ok(!k.includes(all.find((d) => d.id === 'iphone14pro').imei.slice(2, 12)));
});
test('hard: duplicate IMEI warns and blocks until acknowledged', async () => {
  const c = res['hard-duplicate']; assert.ok(c.duplicate); assert.equal(c.duplicate.hits[0].card, cards.iphone13);
  const g = await S.staff.call('GET', `/api/cards/${c.id}`); assert.ok(g.readiness.blockers.some((b) => b.id === 'duplicate'));
  const a = await S.staff.call('POST', `/api/cards/${c.id}/ack`, { key: 'duplicate' }); assert.ok(!a.readiness.blockers.some((b) => b.id === 'duplicate'));
});
test('hard: model the note does not name -> blank, blocking flag, no price search', () => {
  const c = res['hard-no-model']; assert.equal(c.fields.model.value, null); assert.ok(flagIds(c).includes('model-missing')); assert.equal(c.fields.price.value, null);
});

test('price: suggestion says it is based on active listings; profit shown when cost given', async () => {
  const g = await S.staff.call('GET', `/api/cards/${cards.iphone14pro}`);
  assert.equal(g.price.basis, 'active'); assert.match(g.price.note, /ACTIVE/); assert.ok(g.economics.profit != null && g.economics.fees > 0);
  assert.equal(g.fields.price.flag.includes('not sold'), true);
});

test('logic board: for parts, merged READ BEFORE BUYING box, no identifier needed once explained', async () => {
  const g = await S.staff.call('GET', `/api/cards/${cards['logic-board']}`);
  assert.equal(g.fields.condition.value, 'for_parts'); assert.equal((g.listing.descriptionHtml.match(/READ BEFORE BUYING/g) || []).length, 1);
  assert.match(g.listing.title, /FOR PARTS/); assert.ok(g.listing.title.length <= 80);
  assert.equal((await S.staff.call('POST', `/api/cards/${g.id}/confirm`, { what: 'identifier' })).status, 400);
  assert.equal((await S.staff.call('POST', `/api/cards/${g.id}/confirm`, { what: 'identifier', none: true })).status, 400, 'a reason is required');
  assert.equal((await S.staff.call('POST', `/api/cards/${g.id}/confirm`, { what: 'identifier', none: true, reason: 'logic board, no label' })).status, 200);
});

test('every listing: title <= 80, description inside eBay rules, allowed condition ids only, lithium handling', async () => {
  for (const d of all) {
    const g = await S.staff.call('GET', `/api/cards/${cards[d.id]}`); if (!g.listing) continue;
    assert.ok(g.listing.title.length <= 80, d.id); assert.deepEqual(checkDescriptionRules(g.listing.descriptionHtml), [], d.id);
    if (g.listing.conditionId) assert.ok([1000, 1500, 3000, 7000].includes(g.listing.conditionId), d.id);
    const t = g.fields.device_type.value; if (['phone', 'watch', 'tablet', 'laptop'].includes(t)) assert.ok(g.listing.shipping.lithium && g.listing.shipping.groundOnly, d.id);
    if (g.fields.working?.value && !(g.fields.defects.value || []).length && g.fields.condition.value !== 'for_parts') assert.match(g.listing.descriptionHtml, /Tested and working\. Includes:/, d.id);
  }
});

test('full flow on a clean device: edit -> confirm x3 -> Ready -> verify -> staff blocked -> owner publishes -> log + proof', async () => {
  const id = cards.iphone14pro;
  const bad = await S.staff.call('PATCH', `/api/cards/${id}`, { fields: { imei: '123456789012345' } }); assert.equal(bad.status, 400); assert.match(bad.error, /check digit/);
  assert.equal((await S.staff.call('PATCH', `/api/cards/${id}`, { fields: { condition: 'refurbished' } })).status, 400);
  const ed = await S.staff.call('PATCH', `/api/cards/${id}`, { fields: { price: 449, color: 'Deep Purple' } }); assert.equal(ed.fields.price.value, 449); assert.equal(ed.fields.price.source, 'user');
  for (const what of ['identifier', 'condition', 'price']) assert.equal((await S.staff.call('POST', `/api/cards/${id}/confirm`, { what })).status, 200);
  const rd = await S.staff.call('POST', `/api/cards/${id}/ready`, {}); assert.equal(rd.status, 200); assert.equal(rd.status, 200);
  assert.equal(S.app.store.getCard(id).status, 'ready');
  const v = await S.staff.call('POST', `/api/cards/${id}/verify`, {}); assert.equal(v.status, 200); assert.ok(v.ok); assert.equal(v.layer, 'fake'); assert.ok(Array.isArray(v.fees));
  assert.equal((await S.staff.call('POST', '/api/publish', { ids: [id] })).status, 403);
  const pub = await S.owner.call('POST', '/api/publish', { ids: [id] }); assert.equal(pub.status, 200); assert.ok(pub._json[0].ok, JSON.stringify(pub._json));
  const card = S.app.store.getCard(id); assert.equal(card.status, 'published'); assert.equal(card.publish.layer, 'fake'); assert.equal(card.publish.by, 'owner1');
  const log = await S.owner.call('GET', '/api/log'); const entry = log._json.find((l) => l.kind === 'published' && l.card_id === id);
  assert.equal(entry.data.ident.imei, all.find((d) => d.id === 'iphone14pro').imei); assert.equal(entry.data.dropped_by, 'staff1'); assert.equal(entry.data.published_by, 'owner1'); assert.equal(entry.data.originals.length, 3); assert.match(entry.data.originals[0].sha256, /^[0-9a-f]{64}$/);
  const proof = await (await S.owner.call('GET', `/proof/${id}`, null, true)).text(); assert.match(proof, new RegExp(entry.data.ident.imei)); assert.match(proof, /photo\/orig\/p1/);
  assert.equal((await S.staff.call('PATCH', `/api/cards/${id}`, { fields: { price: 1 } })).status, 400, 'published cards are locked');
});

test('publish: OFF by default build flag refuses; fake errors are shown in plain words and the card stays', async () => {
  const off = await startServer({ vision: 'fixture', publishMode: 'off' }); await off.owner.login(); await off.staff.login();
  const d = all.find((x) => x.id === 'iphone13'); const id = await drop(off.staff, d); await waitDone(off.app, id);
  for (const what of ['identifier', 'condition', 'price']) await off.staff.call('POST', `/api/cards/${id}/confirm`, { what });
  assert.equal((await off.staff.call('POST', `/api/cards/${id}/ready`, {})).status, 200);
  const p = await off.owner.call('POST', '/api/publish', { ids: [id] }); assert.equal(p.status, 403); assert.match(p.error, /switched OFF/);
  assert.equal((await off.staff.call('POST', `/api/cards/${id}/verify`, {})).layer, 'fake', 'verify still works');
  await off.close();
  // failure path on the fake layer
  S.app.fakeTrading.failNext = { code: 21919303, short: 'x', long: 'The item specific Color is missing.' };
  const id2 = cards.iphone13; await S.staff.call('POST', `/api/cards/${id2}/ack`, { key: 'duplicate' }); for (const w of ['identifier', 'condition', 'price']) await S.staff.call('POST', `/api/cards/${id2}/confirm`, { what: w });
  const r = await S.staff.call('POST', `/api/cards/${id2}/ready`, {}); assert.equal(r.status, 200);
  const out = await S.owner.call('POST', '/api/publish', { ids: [id2] }); assert.equal(out._json[0].ok, false); assert.match(out._json[0].error, /item specific/i);
  assert.equal(S.app.store.getCard(id2).status, 'ready'); assert.match(S.app.store.getCard(id2).publish.lastError, /item specific/i);
});

test('production mode is blocked without ALLOW_REAL_PUBLISH and a token', async () => {
  const prod = await startServer({ vision: 'fixture', publishMode: 'production' }); await prod.owner.login();
  const d = all.find((x) => x.id === 'pixel7'); await prod.staff.login(); const id = await drop(prod.staff, d); await waitDone(prod.app, id);
  for (const w of ['identifier', 'condition', 'price']) await prod.staff.call('POST', `/api/cards/${id}/confirm`, { what: w });
  await prod.staff.call('POST', `/api/cards/${id}/ready`, {});
  const p = await prod.owner.call('POST', '/api/publish', { ids: [id] }); assert.equal(p.status, 403); assert.match(p.error, /blocked/);
  assert.equal(prod.app.store.getCard(id).status, 'ready'); await prod.close();
});

test('security: no secrets in any API output; cross-site POST refused; bad photo path refused', async () => {
  const me = await S.owner.call('GET', '/api/me'); assert.doesNotMatch(JSON.stringify(me._json), /sk-ant|api_key|EBAY_USER_TOKEN=/i); assert.equal(typeof me._json.settings.keys.anthropic, 'boolean');
  const r = await fetch(S.base + '/api/cards', { method: 'POST', headers: { cookie: S.owner.cookie, origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' }); assert.equal(r.status, 403);
  assert.equal((await S.owner.call('GET', `/api/cards/${cards.iphone13}/photo/orig/..%2F..%2Fx`, null, true)).status, 404);
});
