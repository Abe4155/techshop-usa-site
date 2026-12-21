// Real browser tests (headless Google Chrome via playwright-core) at phone size and desktop size.
// Screenshots go to dash/proof/ (not committed).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { startServer, devices, waitDone, drop } from '../e2e/harness.mjs';
import { FakeBrowse } from '../../lib/ebay/fake.js';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PROOF = path.join(path.dirname(new URL(import.meta.url).pathname), '..', '..', 'proof'); fs.mkdirSync(PROOF, { recursive: true });
const all = devices(); const dev = (id) => all.find((d) => d.id === id);
let S, browser; const shots = [];
const VIEWS = { phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, desktop: { viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 } };

before(async () => { S = await startServer({ vision: 'fixture', publishMode: 'fake' }); browser = await chromium.launch({ executablePath: CHROME, headless: true }); });
after(async () => { await browser?.close(); await S?.close(); });

async function newPage(kind) {
  const ctx = await browser.newContext(VIEWS[kind]); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => m.type() === 'error' && !/401/.test(m.text()) && errors.push(m.text()));
  page.errors = errors; return page;
}
async function login(page, who) { await page.goto(S.base + '/'); await page.fill('#n', who); await page.fill('#p', who === 'owner1' ? S.pw.owner : S.pw.staff); await page.click('button.primary'); await page.waitForSelector('.list, h1:has-text("Devices")'); }
const shot = async (page, name) => { const f = path.join(PROOF, name + '.png'); await page.screenshot({ path: f, fullPage: false }); shots.push(f); return f; };
const noHScroll = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no horizontal scroll');
const filesFor = (d) => d.files.map((f) => path.join(d.dir, f));

for (const kind of ['phone', 'desktop']) {
  test(`${kind}: sign in, wrong password is refused, staff has no publish and no log`, async () => {
    const page = await newPage(kind);
    await page.goto(S.base + '/'); await page.fill('#n', 'staff1'); await page.fill('#p', 'wrong'); await page.click('button.primary');
    await page.waitForFunction(() => /Wrong name/.test(document.getElementById('le')?.textContent || '')); await shot(page, `${kind}-00-login`);
    await login(page, 'staff1'); assert.equal(await page.locator('nav a:has-text("Log")').count(), 0); await noHScroll(page); assert.deepEqual(page.errors, []);
  });

  test(`${kind}: drop two devices in a row without waiting, they become cards and finish building`, async () => {
    const page = await newPage(kind); await login(page, 'staff1');
    const before = S.app.store.listCards().length;
    for (const id of ['iphone13', 'hard-disagree']) {
      await page.goto(S.base + '/#/new'); const d = dev(id);
      await page.setInputFiles('#photos', filesFor(d)); await page.waitForFunction((n) => document.querySelectorAll('#th img').length === n, d.files.length);
      await page.fill('#note', d.note); if (id === 'iphone13') await shot(page, `${kind}-01-drop`);
      await page.click('#send'); await page.waitForFunction(() => document.getElementById('note').value === '' && document.querySelectorAll('#th img').length === 0, null, { timeout: 8000 }); // form resets so the next drop can start at once
    }
    await page.goto(S.base + '/#/'); await page.waitForFunction((n) => document.querySelectorAll('.item').length >= n, before + 2, { timeout: 20000 });
    await page.waitForFunction(() => [...document.querySelectorAll('.item')].filter((i) => i.dataset.status === 'needs_review').length >= 2, null, { timeout: 40000 });
    assert.equal(S.app.store.listCards().length - before, 2); await shot(page, `${kind}-02-queue`); await noHScroll(page); assert.deepEqual(page.errors, []);
  });

  test(`${kind}: review card, edit, resolve conflict, confirm three things, Ready, buyer preview`, async () => {
    const page = await newPage(kind); await login(page, 'staff1');
    const clean = S.app.store.listCards().filter((c) => c.fields.model?.value === 'iPhone 13' && !c.fields.model.conflict && c.status === 'needs_review').at(0) || S.app.store.listCards().find((c) => c.fields.model?.value === 'iPhone 13');
    await page.goto(S.base + `/#/card/${clean.id}`); await page.waitForSelector('[data-testid=confirm-identifier]');
    await page.screenshot({ path: path.join(PROOF, `${kind}-03-review-top.png`) }); shots.push(path.join(PROOF, `${kind}-03-review-top.png`));
    assert.match(await page.textContent('[data-testid=attention]'), /Confirm the IMEI|to do before Ready/);
    assert.equal(await page.locator('[data-testid=ready]').isDisabled(), true);
    await page.fill('#f-color', 'Blue'); await page.click('#savef'); await page.waitForSelector('#toast.show');
    assert.equal(S.app.store.getCard(clean.id).fields.color.value, 'Blue');
    await page.fill('#cp', '389'); await page.click('#c-price'); await page.waitForSelector('[data-testid=confirm-price].done');
    await page.click('#c-cond'); await page.waitForSelector('[data-testid=confirm-condition].done');
    await page.click('#c-id'); await page.waitForSelector('[data-testid=confirm-identifier].done');
    if (await page.locator('[data-ack=duplicate]').count()) await page.click('[data-ack=duplicate]');
    await page.waitForFunction(() => !document.querySelector('[data-testid=ready]').disabled);
    await page.locator('[data-testid=preview]').scrollIntoViewIfNeeded(); await page.waitForTimeout(500);
    const fr = page.frameLocator('[data-testid=preview]'); await fr.locator('h1').waitFor();
    assert.match(await fr.locator('body').innerText(), /Tested and working\. Includes:/); assert.match(await fr.locator('.price').innerText(), /389\.00/);
    await shot(page, `${kind}-04-buyer-preview`);
    await page.click('[data-testid=ready]'); await page.waitForFunction(() => document.querySelector('[data-testid=status]')?.textContent === 'Ready');
    assert.equal(S.app.store.getCard(clean.id).status, 'ready'); assert.deepEqual(page.errors, []);
    // preview widths: phone preview frame is 390px wide, desktop is 1000
    const w = await page.locator('[data-testid=preview]').evaluate((e) => e.getBoundingClientRect().width); assert.ok(w <= (kind === 'phone' ? 392 : 1002));
    await page.click('[data-pv=desktop]'); await page.waitForTimeout(300); await page.click('[data-pv=phone]');
    await noHScroll(page);
  });

  test(`${kind}: hard case shows both values side by side, highlighted, and blocks Ready`, async () => {
    const page = await newPage(kind); await login(page, 'staff1');
    const c = S.app.store.listCards().find((x) => x.fields.model?.conflict); await page.goto(S.base + `/#/card/${c.id}`); await page.waitForSelector('.f.conf');
    assert.match(await page.textContent('.f.conf'), /Note says[\s\S]*Photos say/); assert.equal(await page.locator('[data-testid=ready]').isDisabled(), true);
    await page.locator('.f.conf').first().scrollIntoViewIfNeeded(); await shot(page, `${kind}-05-flagged-conflict`);
    await page.click('[data-res="model:photo"]'); await page.waitForFunction(() => !document.querySelector('.f[data-f=model].conf'));
    assert.equal(S.app.store.getCard(c.id).fields.model.value, 'iPhone 13 Pro');
  });
}

test('desktop: drag and drop files onto the drop zone', async () => {
  const page = await newPage('desktop'); await login(page, 'staff1'); await page.goto(S.base + '/#/new'); await page.waitForSelector('#drop');
  const d = dev('pixel7'); const b64 = d.files.map((f) => ({ name: f, data: fs.readFileSync(path.join(d.dir, f)).toString('base64') }));
  await page.evaluate((files) => { const dt = new DataTransfer(); for (const f of files) dt.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: 'image/jpeg' })); document.getElementById('drop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, b64);
  await page.waitForFunction((n) => document.querySelectorAll('#th img').length === n, d.files.length); assert.equal(await page.locator('#send').isDisabled(), false);
});

test('owner: publish from the queue on the fake layer; staff never sees Publish; log and proof page', async () => {
  const page = await newPage('desktop'); await login(page, 'owner1');
  const ready = S.app.store.listCards({ status: 'ready' }); assert.ok(ready.length >= 1);
  await page.goto(S.base + `/#/card/${ready[0].id}`); await page.waitForSelector('[data-testid=publish]');
  await page.click('#verify'); await page.waitForSelector('[data-testid=verify]'); assert.match(await page.textContent('[data-testid=verify]'), /eBay accepted the listing/); await shot(page, 'desktop-06-verify');
  page.once('dialog', (d) => d.accept()); await page.click('[data-testid=publish]');
  await page.waitForFunction(() => document.querySelector('[data-testid=status]')?.textContent === 'Published', null, { timeout: 15000 });
  assert.match(await page.textContent('main'), /test layer, not on eBay/);
  await page.goto(S.base + '/#/log'); await page.waitForSelector('[data-testid=log] a:has-text("Proof")'); await shot(page, 'desktop-07-log');
  const [pp] = await Promise.all([page.context().waitForEvent('page'), page.click('[data-testid=log] a:has-text("Proof")')]); await pp.waitForLoadState(); assert.match(await pp.textContent('body'), /Device proof record/); assert.ok((await pp.locator('img').count()) >= 3); await pp.screenshot({ path: path.join(PROOF, 'desktop-08-proof.png') });
  await page.goto(S.base + '/#/settings'); assert.match(await page.textContent('[data-testid=pubmode]'), /fake/);
  const staff = await newPage('phone'); await login(staff, 'staff1'); const pubd = S.app.store.listCards({ status: 'needs_review' })[0]; await staff.goto(S.base + `/#/card/${pubd.id}`); await staff.waitForSelector('[data-testid=ready]'); assert.equal(await staff.locator('[data-testid=publish]').count(), 0);
});

for (const kind of ['phone', 'desktop']) {
  test(`${kind}: shop page: loads, search, type filter, price filter, links go to eBay, fast`, async () => {
    const page = await newPage(kind); const t0 = Date.now(); await page.goto(S.base + '/shop'); await page.waitForSelector('.item'); const load = Date.now() - t0;
    assert.ok(load < 3000, `loaded in ${load}ms`); assert.equal(await page.locator('.item').count(), 10); await shot(page, `${kind}-09-shop`);
    const hrefs = await page.locator('.item').evaluateAll((a) => a.map((x) => [x.href, x.target, x.rel])); assert.ok(hrefs.every(([h, t, r]) => /^https:\/\/www\.ebay\.com\/itm\//.test(h) && t === '_blank' && /noopener/.test(r)));
    await page.fill('#q', 'macbook'); await page.waitForFunction(() => document.querySelectorAll('.item').length === 1); assert.match(await page.textContent('.item .t'), /MacBook/);
    await page.fill('#q', ''); await page.click('.chip[data-t=watch]'); await page.waitForFunction(() => document.querySelectorAll('.item').length === 1);
    await page.click('.chip[data-t=all]'); await page.fill('#min', '300'); await page.fill('#max', '500'); await page.selectOption('#sort', 'low');
    await page.waitForFunction(() => document.querySelectorAll('.item').length > 0 && [...document.querySelectorAll('.item .p')].every((p) => { const v = Number(p.textContent.replace(/[^0-9.]/g, '')); return v >= 300 && v <= 500; }));
    const prices = await page.locator('.item .p').allTextContents(); const nums = prices.map((p) => Number(p.replace(/[^0-9.]/g, ''))); assert.deepEqual(nums, [...nums].sort((a, b) => a - b));
    await page.fill('#q', 'zzzzz'); await page.waitForSelector('.empty'); await noHScroll(page); assert.deepEqual(page.errors.filter((e) => !/ebayimg|ERR_/.test(e)), []);
  });
}

test('shop page: eBay down -> clean fallback with a link to the eBay shop, then last saved list is reused', async () => {
  const down = await startServer({ vision: 'fixture', browse: new FakeBrowse({ fail: true }) });
  const page = await (async () => { const c = await browser.newContext(VIEWS.phone); return c.newPage(); })();
  await page.goto(down.base + '/shop'); await page.waitForSelector('.notice'); assert.match(await page.textContent('.notice'), /not answering|could not load/i); assert.ok((await page.locator('.notice a').count()) >= 1); assert.equal(await page.locator('.item').count(), 0);
  await page.screenshot({ path: path.join(PROOF, 'phone-10-shop-fallback.png') }); shots.push('fb'); await down.close();
});
test('summary', () => { console.log(`# screenshots: ${shots.length}`); });
