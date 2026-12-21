// TechShop Dash HTTP server. Node only, no framework.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, ROOT } from './lib/config.js';
import { LocalStore } from './lib/store/index.js';
import { DashApp, HttpError } from './lib/app.js';
import { verifyPassword, Throttle } from './lib/auth.js';
import { AnthropicVision } from './lib/vision/anthropic.js';
import { LocalVision } from './lib/vision/local.js';
import { EbayBrowse } from './lib/ebay/browse.js';
import { FakeBrowse } from './lib/ebay/fake.js';
import { Spend } from './lib/spend.js';
import { ShopFeed } from './lib/shop.js';
import { proofHtml } from './lib/proof.js';
import { learnDefaults } from './lib/defaults.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

export function buildContext(cfg, overrides = {}) {
  const store = overrides.store || new LocalStore(cfg.dataDir);
  const spend = new Spend(store);
  let vision = overrides.vision;
  if (!vision) {
    const wantAi = cfg.visionProvider === 'anthropic' || (cfg.visionProvider === 'auto' && cfg.has.anthropic);
    vision = wantAi && cfg.has.anthropic ? new AnthropicVision({ apiKey: cfg.secret('ANTHROPIC_API_KEY'), model: cfg.anthropicModel, spend, capUsd: cfg.spendCapUsd }) : new LocalVision();
  }
  let browse = overrides.browse, browseName = overrides.browseName;
  if (!browse) {
    const live = cfg.ebayData === 'live' || (cfg.ebayData === 'auto' && cfg.has.ebayApp);
    if (live) { browse = new EbayBrowse({ appId: cfg.secret('EBAY_APP_ID'), certId: cfg.secret('EBAY_CERT_ID') }); browseName = 'ebay-live'; }
    else { browse = new FakeBrowse(); browseName = 'fake-ebay'; }
  }
  return { cfg, store, vision, browse, browseName, spend };
}

export function createServer(cfg, overrides = {}) {
  const ctx = buildContext(cfg, overrides);
  const app = overrides.app || new DashApp(ctx);
  const shop = new ShopFeed({ browse: ctx.browse, seller: cfg.sellerName, store: ctx.store });
  const throttle = new Throttle();
  const secure = cfg.env.COOKIE_SECURE === '1';

  const json = (res, status, obj, headers = {}) => { const b = JSON.stringify(obj); res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }); res.end(b); };
  const readBody = (req, limit = 30 * 1024 * 1024) => new Promise((resolve, reject) => { const chunks = []; let n = 0; req.on('data', (c) => { n += c.length; if (n > limit) { reject(new HttpError(413, 'Too large')); req.destroy(); } else chunks.push(c); }); req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject); });
  const readJson = async (req) => { const b = await readBody(req, 1e6); if (!b.length) return {}; try { return JSON.parse(b.toString()); } catch { throw new HttpError(400, 'Bad JSON'); } };
  const cookie = (req, n) => (req.headers.cookie || '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === n)?.[1];
  const sec = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'SAMEORIGIN' };

  function serveStatic(res, file, cache = 'no-cache') {
    try { const b = fs.readFileSync(file); res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': cache, ...sec }); res.end(b); return true; } catch { return false; }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    try {
      // ---------- public
      if (p === '/api/listings') {
        const r = await shop.query(Object.fromEntries(url.searchParams));
        return json(res, 200, r, { 'cache-control': 'public, max-age=60, stale-while-revalidate=300', 'access-control-allow-origin': '*' });
      }
      if (p === '/shop' || p === '/shop.html') return serveStatic(res, path.join(ROOT, '..', 'shop.html')) || json(res, 404, { error: 'missing' });
      if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
      if (p === '/api/health') return json(res, 200, { ok: true });
      if (req.method === 'POST' && p === '/api/login') {
        const body = await readJson(req); const key = `${req.socket.remoteAddress}|${String(body.name).toLowerCase()}`;
        if (throttle.blocked(key)) throw new HttpError(429, 'Too many tries. Wait 10 minutes.');
        const u = ctx.store.getUserByName(String(body.name || ''));
        if (!u || !verifyPassword(String(body.password || ''), u.pass)) { throttle.fail(key); throw new HttpError(401, 'Wrong name or password'); }
        throttle.reset(key);
        const token = ctx.store.createSession(u.id);
        return json(res, 200, { name: u.name, role: u.role }, { 'set-cookie': `dash=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=1209600${secure ? '; Secure' : ''}` });
      }
      // ---------- static app shell
      if (!p.startsWith('/api/') && !p.startsWith('/proof/')) {
        const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
        const file = path.join(ROOT, 'public', rel);
        if (!file.startsWith(path.join(ROOT, 'public'))) throw new HttpError(400, 'bad path');
        if (serveStatic(res, file)) return; return json(res, 404, { error: 'Not found' });
      }
      // ---------- authenticated
      const token = cookie(req, 'dash');
      const user = ctx.store.getSession(token);
      if (!user) return json(res, 401, { error: 'Sign in required' });
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const origin = req.headers.origin; if (origin && new URL(origin).host !== req.headers.host) throw new HttpError(403, 'Cross-site request blocked');
      }
      let m;
      if (p === '/api/me') return json(res, 200, { name: user.name, role: user.role, settings: settings() });
      if (req.method === 'POST' && p === '/api/logout') { ctx.store.deleteSession(token); return json(res, 200, { ok: true }, { 'set-cookie': 'dash=; Max-Age=0; Path=/' }); }
      if (p === '/api/cards' && req.method === 'GET') return json(res, 200, app.list(user, { status: url.searchParams.get('status') || undefined }));
      if (p === '/api/cards' && req.method === 'POST') return json(res, 200, app.createCard(user, await readJson(req)));
      if (p === '/api/log') { if (user.role !== 'owner') throw new HttpError(403, 'Owner only'); return json(res, 200, ctx.store.listLog().map((l) => ({ ...l, data: l.data }))); }
      if (req.method === 'POST' && p === '/api/publish') { const b = await readJson(req); return json(res, 200, await app.publish(user, b.ids || [])); }
      if (req.method === 'POST' && p === '/api/defaults/learn') { if (user.role !== 'owner') throw new HttpError(403, 'Owner only'); return json(res, 200, await learnDefaults(ctx.browse, cfg.sellerName, ctx.store)); }
      if ((m = p.match(/^\/proof\/([\w-]+)$/))) { const c = ctx.store.getCard(m[1]); if (!c) throw new HttpError(404, 'No such card'); res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...sec }); return res.end(proofHtml(c, ctx.store.getLogForCard(c.id))); }
      if ((m = p.match(/^\/api\/cards\/([\w-]+)(?:\/(.*))?$/))) {
        const id = m[1], sub = m[2] || '';
        if (!sub && req.method === 'GET') return json(res, 200, app.get(user, id));
        if (!sub && req.method === 'PATCH') return json(res, 200, app.patch(user, id, await readJson(req)));
        if (sub === 'photos' && req.method === 'POST') { const buf = await readBody(req); return json(res, 200, app.addPhoto(user, id, buf, url.searchParams.get('filename') || 'photo.jpg')); }
        if (sub === 'photos' && req.method === 'PATCH') return json(res, 200, app.setPhotos(user, id, await readJson(req)));
        if (sub === 'submit') return json(res, 200, app.submit(user, id));
        if (sub === 'reprocess') return json(res, 200, app.reprocess(user, id));
        if (sub === 'resolve') return json(res, 200, app.resolveConflict(user, id, await readJson(req)));
        if (sub === 'ack') return json(res, 200, app.ack(user, id, (await readJson(req)).key));
        if (sub === 'confirm') return json(res, 200, app.confirm(user, id, await readJson(req)));
        if (sub === 'ready') return json(res, 200, app.markReady(user, id));
        if (sub === 'verify') return json(res, 200, await app.verify(user, id));
        if (sub === 'preview') { const g = app.get(user, id); res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...sec }); return res.end(previewHtml(g)); }
        if ((m = sub.match(/^photo\/(orig|clean)\/([\w.-]+)$/))) { const b = ctx.store.getPhoto(id, m[1], m[2]); if (!b) throw new HttpError(404, 'No photo'); res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=300', ...sec }); return res.end(b); }
      }
      throw new HttpError(404, 'Not found');
    } catch (e) {
      if (e instanceof HttpError) return json(res, e.status, { error: e.message });
      console.error('server error:', e?.message);
      return json(res, 500, { error: 'Something went wrong on the server.' });
    }
  });

  function settings() {
    return { publishMode: cfg.publishMode, vision: ctx.vision.name, ebayData: ctx.browseName, keys: cfg.has, spendUsd: ctx.spend.get(), spendCapUsd: cfg.spendCapUsd, defaults: app.defaults() };
  }
  function previewHtml(g) {
    const photos = (g.photos || []).filter((p) => p.include !== false && p.cleanName);
    const l = g.listing; const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{margin:0;font:14px/1.45 Arial,sans-serif;color:#191919;background:#fff}.wrap{max-width:1100px;margin:auto;padding:12px}.top{display:grid;grid-template-columns:1fr;gap:14px}@media(min-width:720px){.top{grid-template-columns:minmax(0,1.1fr) minmax(0,1fr)}}
.main{width:100%;aspect-ratio:1;object-fit:contain;background:#f7f7f7;border:1px solid #e5e5e5}.stage .main{display:none}${photos.map((p, i) => `#g${i}:checked~.stage .m${i}{display:block}`).join('')}.th{display:flex;gap:6px;overflow:auto;margin-top:6px}.th img{width:56px;height:56px;object-fit:cover;border:1px solid #ddd;cursor:pointer}
h1{font-size:20px;line-height:1.25;margin:0 0 8px;font-weight:600}.price{font-size:26px;font-weight:700;margin:6px 0}.row{margin:4px 0;color:#444}.btn{display:block;text-align:center;border-radius:24px;padding:11px;margin:8px 0;font-weight:700;border:2px solid #3665f3}.b1{background:#3665f3;color:#fff}.b2{color:#3665f3}.desc{margin-top:16px;border-top:1px solid #ddd;padding-top:12px}.tag{background:#eef6e8;color:#2c5d14;border-radius:4px;padding:2px 6px;font-size:12px}
table.s{border-collapse:collapse;margin-top:10px}table.s td{padding:4px 14px 4px 0;vertical-align:top}table.s td:first-child{color:#767676}</style></head><body><div class="wrap">
<div class="top"><div>${photos.length ? `${photos.map((p, i) => `<input type="radio" name="g" id="g${i}" ${i === 0 ? 'checked' : ''} hidden>`).join('')}<div class="stage">${photos.map((p, i) => `<img class="main m${i}" alt="" src="/api/cards/${esc(g.id)}/photo/clean/${esc(p.cleanName)}">`).join('')}</div><div class="th">${photos.map((p, i) => `<label for="g${i}"><img alt="photo ${i + 1}" src="/api/cards/${esc(g.id)}/photo/clean/${esc(p.cleanName)}"></label>`).join('')}</div>` : '<div class="main"></div>'}</div>
<div><h1>${esc(l?.title || '')}</h1><div class="row">Condition: <b>${esc(g.fields?.condition?.value === 'for_parts' ? 'For parts or not working' : g.fields?.condition?.value === 'open_box' ? 'Open box' : g.fields?.condition?.value === 'new' ? 'New' : 'Used')}</b></div>
<div class="price">US $${Number(g.fields?.price?.value || 0).toFixed(2)}</div><div class="row">Free shipping &middot; ${esc(g.defaults?.returns?.days || 14)} day returns &middot; Ships within ${esc(g.defaults?.handlingDays)} business day</div>
<a class="btn b1">Buy It Now</a><a class="btn b2">Add to cart</a>${g.defaults?.bestOffer ? '<a class="btn b2">Make offer</a>' : ''}
<table class="s">${Object.entries(l?.specifics || {}).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table></div></div>
<div class="desc"><b>Item description from the seller</b><div style="margin-top:10px">${l?.descriptionHtml || ''}</div></div></div></body></html>`;
  }

  return { server, app, ctx, shop };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cfg = loadConfig();
  const { server, app } = createServer(cfg);
  app.resume();
  server.listen(cfg.port, '127.0.0.1', () => console.log(`TechShop Dash on http://127.0.0.1:${cfg.port}  publish=${cfg.publishMode} vision=${cfg.visionProvider}`));
}
