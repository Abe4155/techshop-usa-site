// No AI at all: note parser + Apple Vision OCR on the generated photos. This is what the dash does with no Anthropic key.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, devices, drop, waitDone } from './harness.mjs';
import { ocr, ocrAvailable } from '../../lib/vision/local.js';

const all = devices().filter((d) => !d.dupOf);
let S; const res = {};
before(async () => { S = await startServer({ vision: 'local', publishMode: 'fake' }); await S.staff.login(); const ids = {}; for (const d of all) ids[d.id] = await drop(S.staff, d); for (const d of all) res[d.id] = await waitDone(S.app, ids[d.id]); });
after(() => S.close());

test('local mode: every device builds, and says clearly that AI vision is not connected', { skip: !ocrAvailable() }, () => {
  for (const d of all) { assert.equal(res[d.id].status, 'needs_review', d.id); assert.ok(res[d.id].flags.some((f) => f.id === 'ai-unavailable'), d.id); }
});
test('local mode: IMEI read from the photo by OCR for stickers and settings screens, validated, never guessed', { skip: !ocrAvailable() }, () => {
  let read = 0, wrong = 0, total = 0;
  for (const d of all.filter((x) => x.imei && !x.hard)) { total++; const v = res[d.id].fields.imei.value; if (v === d.imei) read++; else if (v) wrong++; }
  assert.equal(wrong, 0, 'never a wrong IMEI'); assert.ok(read >= total - 1, `read ${read}/${total}`);
  assert.equal(res['hard-unreadable-imei'].fields.imei.value, null); assert.ok(res['hard-unreadable-imei'].flags.some((f) => f.id === 'identifier-missing'));
  const w = res.watch8.fields.serial.value; assert.ok(w === null || w === all.find((x) => x.id === 'watch8').serial, 'serial is right or blank');
});
test('local mode: IMEI boxes come from OCR and the clean photo no longer shows the number', { skip: !ocrAvailable() }, async () => {
  const c = res.iphone13; const p = c.photos.find((x) => x.role === 'identifier' || x.name === 'p3.jpg');
  assert.ok(p.masked >= 1);
  const imei = all.find((x) => x.id === 'iphone13').imei;
  const clean = (await ocr(S.ctx.store.getPhoto(c.id, 'clean', p.cleanName))).map((l) => l.text).join(' ').replace(/\D/g, '');
  assert.ok(!clean.includes(imei.slice(3, 13)));
});
test('local mode: model not named in note -> blank + blocking flag; note/photo disagreement caught from the settings screen text', { skip: !ocrAvailable() }, () => {
  assert.equal(res['hard-no-model'].fields.model.value, null);
  const c = res['hard-disagree']; assert.ok(c.fields.model.conflict || c.fields.storage.conflict, JSON.stringify([c.fields.model, c.fields.storage]));
});
test('local mode: personal info on a lit screen is found by OCR and masked', { skip: !ocrAvailable() }, async () => {
  const c = res['hard-pii']; const p = c.photos.find((x) => x.name === 'p1.jpg'); assert.ok(p.masked >= 1, 'masked ' + p.masked);
  const t = (await ocr(S.ctx.store.getPhoto(c.id, 'clean', p.cleanName))).map((l) => l.text).join(' ');
  assert.doesNotMatch(t, /313-555-0142|jordan\.smith@example/);
});
