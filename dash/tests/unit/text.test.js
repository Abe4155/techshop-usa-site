import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTitle, fitTitle, TITLE_MAX } from '../../lib/title.js';
import { buildDescription, checkDescriptionRules, sanitizeFreeText } from '../../lib/description.js';
import { conditionId, normalizeCondition, CONDITIONS, FORBIDDEN_CONDITION_IDS } from '../../lib/conditions.js';
import { parseNote } from '../../lib/note.js';

test('title: never over 80 chars, keywords first', () => {
  const t = buildTitle({ brand: 'Apple', model: 'iPhone 14 Pro Max', storage: '256GB', color: 'Deep Purple', carrier_status: 'unlocked', condition: 'used', defects: ['Cracked back glass'], device_type: 'phone', working: true });
  assert.ok(t.length <= TITLE_MAX, t);
  assert.match(t, /^Apple iPhone 14 Pro Max 256GB/);
  const long = fitTitle(['Apple', 'iPhone 14 Pro Max', '256GB'], ['x'.repeat(90)]);
  assert.ok(long.length <= 80 && long.startsWith('Apple iPhone'));
  const huge = fitTitle(['word '.repeat(40)]);
  assert.ok(huge.length <= 80 && !huge.endsWith(' '));
});
test('title: parts listing says FOR PARTS and drops filler', () => {
  const t = buildTitle({ brand: 'Apple', model: 'iPhone 12 Pro Max', device_type: 'board', condition: 'for_parts' });
  assert.match(t, /FOR PARTS/); assert.match(t, /Logic Board/);
  assert.doesNotMatch(buildTitle({ brand: 'A', model: 'M !!! WOW L@@K', condition: 'used' }), /wow|!/i);
});
test('title: no brand duplication', () => assert.equal(buildTitle({ brand: 'Apple', model: 'Apple Watch Series 8', condition: 'used' }).startsWith('Apple Watch Series 8'), true));

const base = { title: 'T', brand: 'Apple', model: 'iPhone 13', storage: '128GB', condition: 'used', condition_label: 'Used', working: true, defects: [], includes: ['Charger'] };
test('description: working items open with "Tested and working. Includes:"', () => {
  const h = buildDescription(base);
  assert.ok(h.indexOf('Tested and working. Includes:') > 0 && h.indexOf('Tested and working. Includes:') < h.indexOf('<li>Charger'));
  assert.deepEqual(checkDescriptionRules(h), []);
  assert.match(h, /#0d1520/); assert.match(h, /#3a7d1e/);
});
test('description: defective items lead with the defect, not "Tested and working"', () => {
  const h = buildDescription({ ...base, defects: ['Cracked back glass'] });
  assert.doesNotMatch(h, /Tested and working\. Includes:/);
  assert.ok(h.indexOf('Cracked back glass') < h.indexOf('<table'));
  assert.ok(h.indexOf('Condition note') < h.indexOf('Brand'));
});
test('description: parts listing gets ONE merged yellow READ BEFORE BUYING box, defect first then disclaimer', () => {
  const h = buildDescription({ ...base, condition: 'for_parts', working: false, defects: ['Board fault'], includes: [] });
  assert.equal((h.match(/READ BEFORE BUYING/g) || []).length, 1);
  assert.equal((h.match(/#fff3b0/g) || []).length, 1);
  assert.ok(h.indexOf('Board fault') < h.indexOf('technician'));
  assert.doesNotMatch(h, /Tested and working/);
});
test('description: rules checker catches scripts, links, contact info', () => {
  for (const bad of ['<script>x</script>', '<a href="x">y</a>', 'call 313-555-0142', 'mail a@b.com', '<iframe src=x>', '<img src="http://x/y.jpg">', 'see www.shop.com', '<div onclick="x()">'])
    assert.ok(checkDescriptionRules(bad).length > 0, bad);
});
test('description: free text is stripped of links, emails and phones, and html is escaped', () => {
  const dirty = 'Great! call 313-555-0142 or a@b.com see https://x.com <script>alert(1)</script>';
  const out = sanitizeFreeText(dirty);
  assert.doesNotMatch(out, /313|@|https|script/);
  const h = buildDescription({ ...base, notes: dirty, defects: ['<b>x</b> 313-555-0142'] });
  assert.deepEqual(checkDescriptionRules(h), []);
});

test('conditions: only New, Open box, Used, For parts; ids 1000/1500/3000/7000', () => {
  assert.deepEqual(Object.values(CONDITIONS).map((c) => c.id), [1000, 1500, 3000, 7000]);
  assert.throws(() => conditionId('refurbished'));
  assert.throws(() => conditionId('seller_refurbished'));
  for (const id of FORBIDDEN_CONDITION_IDS) assert.ok(!Object.values(CONDITIONS).some((c) => c.id === id));
  assert.equal(normalizeCondition('Refurbished').key, 'used');
  assert.ok(normalizeCondition('Refurbished').flag);
  assert.equal(normalizeCondition('for parts').key, 'for_parts');
  assert.equal(normalizeCondition('open box').key, 'open_box');
  assert.equal(normalizeCondition('like new').key, 'used');
});

test('note: the example note parses fully', () => {
  const p = parseNote('14 Pro 256 unlocked, cracked back, works, battery 86, paid 310');
  assert.equal(p.model, 'iPhone 14 Pro'); assert.equal(p.storage, '256GB'); assert.equal(p.carrier_status, 'unlocked');
  assert.equal(p.battery_health, 86); assert.equal(p.cost, 310); assert.deepEqual(p.defects, ['Cracked back glass']); assert.equal(p.working, true);
  assert.equal(p.inferred_brand, true); // "iPhone" was never said
});
test('note: model not named stays empty', () => { const p = parseNote('phone 128gb works paid 100'); assert.equal(p.model, undefined); assert.equal(p.cost, 100); });
test('note: not working -> for parts; imei in note is validated', () => {
  assert.equal(parseNote("iphone xr 64 won't turn on").condition, 'for_parts');
  assert.equal(parseNote('iphone 13 imei 001015838990007').imei_candidates[0].ok, true);
  assert.equal(parseNote('iphone 13 imei 001015838990008').imei_candidates[0].ok, false);
});
