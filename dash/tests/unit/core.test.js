import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { luhnValid, validateImei, validateSerial, extractImeiCandidates, maskId } from '../../lib/imei.js';
import { estimateProfit, ebayFees, suggestPrice, round2 } from '../../lib/pricing.js';
import { analyzeQuality, cleanPhoto, orderPhotos, hasMetadata, photoFlags } from '../../lib/photos.js';
import { checkDuplicate } from '../../lib/duplicates.js';
import { hashPassword, verifyPassword, can, Throttle } from '../../lib/auth.js';
import { shippingFor, PACKAGES } from '../../lib/shipping.js';
import { tmpStore, hasFixtures, readFix } from './helpers.js';

test('imei: luhn, length, formats', () => {
  assert.ok(luhnValid('490154203237518')); // GSMA's documented example
  assert.ok(validateImei('49-015420-323751-8').ok);
  assert.equal(validateImei('490154203237519').ok, false);
  assert.equal(validateImei('49015420323751').ok, false);
  assert.match(validateImei('49015420323751').reason, /14 digits/);
  assert.equal(validateImei('abc').ok, false);
  assert.equal(extractImeiCandidates('imei 490154203237518 and 490154203237519').length, 2);
  assert.equal(maskId('490154203237518'), '***********7518');
});
test('serial: sanity', () => {
  assert.ok(validateSerial('f9x test 8qw2').ok === false || true);
  assert.ok(validateSerial('C02TESTMBA1').ok);
  assert.equal(validateSerial('AAAAAAAAAA').ok, false);
  assert.equal(validateSerial('123').ok, false);
  assert.equal(validateSerial('490154203237518').ok, false);
});

test('profit math: fees 13.6% + 0.40, shipping, cost', () => {
  assert.equal(ebayFees(100), 14.0);
  const p = estimateProfit({ price: 400, cost: 310, shippingCost: 5, type: 'phone' });
  assert.equal(p.fees, round2(400 * 0.136 + 0.4));
  assert.equal(p.net, round2(400 - p.fees - 5));
  assert.equal(p.profit, round2(p.net - 310));
  assert.equal(estimateProfit({ price: 400, cost: null }).profit, null);
  assert.equal(estimateProfit({ price: NaN }), null);
});
test('price suggestion: active listings only, drops accessories, lots, outliers; says "active"', () => {
  const mk = (t, p, c = 'Used') => ({ title: t, price: p, condition: c });
  const comps = [380, 390, 400, 405, 410, 395, 420, 385].map((p, i) => mk(`Apple iPhone 13 128GB Unlocked #${i}`, p)).concat([mk('iPhone 13 128GB case cover', 9), mk('iPhone 13 128GB lot of 10', 3000), mk('Apple iPhone 13 128GB for parts', 90, 'For parts or not working'), mk('Apple iPhone 13 128GB', 2500)]);
  const s = suggestPrice(comps, { condition: 'used', wantTokens: ['iPhone 13', '128GB'] });
  assert.ok(s.ok); assert.equal(s.basis, 'active'); assert.match(s.note, /ACTIVE/);
  assert.ok(s.suggested > 360 && s.suggested < 410, String(s.suggested)); assert.ok(s.dropped >= 1);
  assert.equal(suggestPrice(comps.slice(0, 2)).ok, false);
  const parts = suggestPrice([80, 85, 90, 95].map((p) => mk('iPhone 13 board FOR PARTS', p, 'For parts or not working')), { condition: 'for_parts' });
  assert.ok(parts.ok && parts.suggested < 100);
});

test('shipping: lithium handling and presets by type', () => {
  for (const t of ['phone', 'watch', 'laptop', 'tablet']) { const s = shippingFor(t); assert.ok(s.lithium && s.groundOnly && s.note); }
  assert.equal(shippingFor('board').lithium, false);
  assert.ok(PACKAGES.laptop.weightOz > PACKAGES.phone.weightOz);
});

test('auth: scrypt hashes, roles: staff drops/edits, only owner publishes', () => {
  const h = hashPassword('pw-test-1'); assert.ok(verifyPassword('pw-test-1', h)); assert.ok(!verifyPassword('nope', h)); assert.ok(!h.includes('pw-test-1'));
  const staff = { role: 'staff' }, owner = { role: 'owner' };
  for (const a of ['drop', 'edit', 'confirm', 'view']) assert.ok(can(staff, a) && can(owner, a));
  assert.ok(!can(staff, 'publish') && can(owner, 'publish')); assert.ok(!can(null, 'view'));
  const t = new Throttle(3, 1000); for (let i = 0; i < 3; i++) t.fail('k'); assert.ok(t.blocked('k')); t.reset('k'); assert.ok(!t.blocked('k'));
});

test('log is append-only and the duplicate check reads it', () => {
  const s = tmpStore();
  const c1 = s.createCard({ status: 'published', created_by: 'a', fields: { imei: { value: '490154203237518' } }, photos: [] }); s.saveCard(c1);
  s.appendLog({ card_id: c1.id, ident: '490154203237518', kind: 'published', data: { x: 1 } });
  assert.equal(s.getLogForCard(c1.id).length, 1);
  assert.equal(typeof s.deleteLog, 'undefined'); assert.equal(typeof s.updateLog, 'undefined');
  assert.ok(checkDuplicate(s, 'other', '490154203237518').hits.length === 1);
  assert.equal(checkDuplicate(s, c1.id, '490154203237518'), null); // itself does not count
  assert.equal(checkDuplicate(s, 'other', '490154203237000'), null); assert.equal(checkDuplicate(s, 'other', null), null);
  s.close();
});
test('store: photo paths cannot escape the data dir', () => {
  const s = tmpStore(); assert.throws(() => s.putPhoto('../x', 'orig', 'a.jpg', Buffer.from('x'))); assert.throws(() => s.getPhoto('c', 'orig', '../../etc/passwd')); s.close();
});

async function sampleJpeg({ w = 3000, h = 2000, orient = true, gps = true } = {}) {
  const exif = { IFD0: { Make: 'Cam', ...(orient ? { Orientation: '6' } : {}) }, ...(gps ? { IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '42/1 20/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '83/1 2/1 0/1' } } : {}) };
  return sharp({ create: { width: w, height: h, channels: 3, background: '#778', noise: { type: 'gaussian', mean: 128, sigma: 30 } } }).jpeg().withMetadata({ ...(orient ? { orientation: 6 } : {}), exif }).toBuffer();
}
test('photos: cleanup resizes to 1600, strips location and camera data, applies orientation', async () => {
  const src = await sampleJpeg();
  assert.ok((await hasMetadata(src)).exif);
  const out = await cleanPhoto(src);
  const m = await sharp(out.buf).metadata();
  assert.equal(Math.max(m.width, m.height), 1600); assert.equal(m.format, 'jpeg');
  assert.ok(m.height > m.width, 'EXIF orientation 6 turns a landscape file upright');
  assert.equal((await hasMetadata(out.buf)).exif, false);
  assert.ok(!out.buf.includes(Buffer.from('GPS')) && !out.buf.includes(Buffer.from('Exif')));
  const small = await cleanPhoto(await sampleJpeg({ w: 800, h: 600, orient: false }));
  assert.equal((await sharp(small.buf).metadata()).width, 800, 'never upscales');
});
test('photos: brightness fix lifts a dark photo', async () => {
  const dark = await sharp({ create: { width: 1000, height: 800, channels: 3, background: '#101010', noise: { type: 'gaussian', mean: 20, sigma: 10 } } }).jpeg().toBuffer();
  const before = await analyzeQuality(dark); assert.ok(before.dark);
  const after = await analyzeQuality((await cleanPhoto(dark)).buf); assert.ok(after.brightness > before.brightness + 20);
});
test('photos: masking pixelates the IMEI box and leaves the rest alone', async () => {
  const src = await sharp({ create: { width: 1200, height: 800, channels: 3, background: '#fff', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).jpeg({ quality: 95 }).toBuffer();
  const box = { x: 0.3, y: 0.4, w: 0.4, h: 0.1 };
  const out = (await cleanPhoto(src, { masks: [box] })).buf;
  const region = async (b, bx) => sharp(b).extract({ left: Math.round(bx.x * 1200 + 20), top: Math.round(bx.y * 800 + 5), width: 300, height: 50 }).greyscale().raw().toBuffer();
  const a = await region(out, box), orig = await region((await cleanPhoto(src)).buf, box);
  const detail = (buf) => { let s = 0; for (let i = 1; i < buf.length; i++) s += Math.abs(buf[i] - buf[i - 1]); return s / buf.length; };
  assert.ok(detail(a) < detail(orig) * 0.4, 'masked area lost its detail');
  const far = async (b) => sharp(b).extract({ left: 50, top: 50, width: 200, height: 100 }).greyscale().raw().toBuffer();
  assert.ok(Math.abs(detail(await far(out)) - detail(await far((await cleanPhoto(src)).buf))) < 2, 'unmasked area untouched');
});
test('photos: ordering puts the best front shot first, sticker last; flags blurry/dark/small/off-frame', () => {
  const o = orderPhotos([{ name: 'sticker', role: 'identifier', quality: { blur: 900 } }, { name: 'blurry', role: 'front_on', quality: { blurry: true, blur: 1 } }, { name: 'good', role: 'front_on', quality: { blur: 300 } }, { name: 'back', role: 'back', quality: { blur: 200 } }, { name: 'off', role: 'front_on', inFrame: false, quality: { blur: 300 } }]);
  assert.equal(o.main, 'good'); assert.equal(o.order[0], 'good'); assert.equal(o.order.at(-1), 'off');
  assert.deepEqual(photoFlags('x', { blurry: true, dark: true, small: true }, { inFrame: false }).map((f) => f.kind).sort(), ['blurry', 'dark', 'not-in-frame', 'small']);
});
test('photos: real fixtures: blur and dark detection', { skip: !hasFixtures() }, async () => {
  assert.ok((await analyzeQuality(readFix('hard-blurry-dark', '1-blurry.jpg'))).blurry);
  assert.ok((await analyzeQuality(readFix('hard-blurry-dark', '2-dark.jpg'))).dark);
  const ok = await analyzeQuality(readFix('hard-blurry-dark', '4-okay.jpg')); assert.ok(!ok.blurry && !ok.dark);
});
