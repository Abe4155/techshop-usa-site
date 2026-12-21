// Test harness: a real server on a random port, temp data dir, fake eBay, fixture "AI" or local OCR.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadConfig } from '../../lib/config.js';
import { createServer } from '../../server.js';
import { FixtureVision } from '../../lib/vision/fixture.js';
import { LocalVision } from '../../lib/vision/local.js';
import { FakeBrowse } from '../../lib/ebay/fake.js';
import { hashPassword } from '../../lib/auth.js';

export const FIX = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'fixtures', 'out');
export const devices = () => fs.readdirSync(FIX).filter((d) => fs.existsSync(path.join(FIX, d, 'meta.json'))).map((id) => ({ ...JSON.parse(fs.readFileSync(path.join(FIX, id, 'meta.json'), 'utf8')), dir: path.join(FIX, id), vision: JSON.parse(fs.readFileSync(path.join(FIX, id, 'vision.json'), 'utf8')) }));

export async function startServer({ vision = 'fixture', publishMode = 'fake', browse, port = 0, env = {} } = {}) {
  const all = devices();
  const byNote = new Map(all.map((d) => [d.note, d.vision]));
  const cfg = loadConfig({ DASH_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'dash-e2e-')), PUBLISH_MODE: publishMode, ANTHROPIC_API_KEY: '', EBAY_APP_ID: '', EBAY_CERT_ID: '', ...env });
  const v = vision === 'fixture' ? new FixtureVision((photos, note) => byNote.get(note)) : vision === 'local' ? new LocalVision() : vision;
  const s = createServer(cfg, { vision: v, browse: browse || new FakeBrowse(), browseName: 'fake-ebay' });
  const pw = { owner: crypto.randomBytes(9).toString('base64url'), staff: crypto.randomBytes(9).toString('base64url') };
  s.ctx.store.createUser({ name: 'owner1', role: 'owner', pass: hashPassword(pw.owner) });
  s.ctx.store.createUser({ name: 'staff1', role: 'staff', pass: hashPassword(pw.staff) });
  await new Promise((r) => s.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.server.address().port}`;
  const client = (name, password) => {
    let cookie = '';
    const call = async (method, p, body, raw = false) => {
      const r = await fetch(base + p, { method, headers: { ...(cookie ? { cookie } : {}), ...(body && !Buffer.isBuffer(body) ? { 'content-type': 'application/json' } : {}) }, body: body && !Buffer.isBuffer(body) ? JSON.stringify(body) : body });
      const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      if (raw) return r;
      const j = await r.json().catch(() => ({})); return { ...j, status: r.status, cardStatus: j.status, _json: j };
    };
    return { call, login: () => call('POST', '/api/login', { name, password }), get cookie() { return cookie; } };
  };
  return { ...s, base, cfg, pw, owner: client('owner1', pw.owner), staff: client('staff1', pw.staff), anon: client('x', 'y'), close: () => new Promise((r) => { s.server.close(() => r()); s.server.closeAllConnections?.(); s.ctx.store.close?.(); }) };
}

/** Drop one fixture device through the real API as `who`. Returns card id. */
export async function drop(who, d, { submit = true } = {}) {
  const { id } = (await who.call('POST', '/api/cards', { note: d.note }))._json;
  for (const f of d.files) await who.call('POST', `/api/cards/${id}/photos?filename=${encodeURIComponent(f)}`, fs.readFileSync(path.join(d.dir, f)));
  if (submit) await who.call('POST', `/api/cards/${id}/submit`, {});
  return id;
}
export async function waitDone(app, id, ms = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const c = app.ctx.store.getCard(id); if (c && c.status !== 'processing') return c; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('timeout waiting for ' + id);
}
