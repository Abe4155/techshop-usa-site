// TechShop Dash front end. Vanilla JS, mobile first.
const $app = document.getElementById('app'), $nav = document.getElementById('nav'), $toast = document.getElementById('toast');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let me = null, poll = null;
const STATUS = { processing: 'Processing', needs_review: 'Needs review', ready: 'Ready', published: 'Published', failed: 'Failed' };
const COND = { new: 'New', open_box: 'Open box', used: 'Used', for_parts: 'For parts or not working' };

async function api(path, opts = {}) {
  const r = await fetch(path, { credentials: 'same-origin', ...opts, headers: { ...(opts.body && !(opts.body instanceof Blob) ? { 'content-type': 'application/json' } : {}), ...(opts.headers || {}) }, body: opts.body && !(opts.body instanceof Blob) ? JSON.stringify(opts.body) : opts.body });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/api/login') { me = null; location.hash = '#/login'; throw new Error('Sign in required'); }
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}
function toast(msg, err) { $toast.textContent = msg; $toast.className = 'show' + (err ? ' err' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => ($toast.className = ''), err ? 6000 : 2600); }
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };

// ---------- background upload queue (many drops in a row never wait)
const uploads = { pending: 0, listeners: new Set() };
async function dropDevice(files, note) {
  const card = await api('/api/cards', { method: 'POST', body: { note } });
  uploads.pending++; notify();
  (async () => {
    try {
      for (const f of files) await api(`/api/cards/${card.id}/photos?filename=${encodeURIComponent(f.name)}`, { method: 'POST', body: f, headers: { 'content-type': f.type || 'image/jpeg' } });
      await api(`/api/cards/${card.id}/submit`, { method: 'POST', body: {} });
    } catch (e) { toast(`Upload failed: ${e.message}`, true); }
    finally { uploads.pending--; notify(); }
  })();
  return card;
}
function notify() { uploads.listeners.forEach((f) => f()); }

// ---------- views
function nav() {
  const h = location.hash || '#/';
  $nav.innerHTML = me ? `<a href="#/" class="${h === '#/' ? 'on' : ''}">Queue</a><a href="#/new" class="${h === '#/new' ? 'on' : ''}">New</a>${me.role === 'owner' ? `<a href="#/log" class="${h === '#/log' ? 'on' : ''}">Log</a>` : ''}<a href="#/settings" class="${h === '#/settings' ? 'on' : ''}">⚙</a><button id="out">Sign out</button>` : '';
  document.getElementById('out')?.addEventListener('click', async () => { await api('/api/logout', { method: 'POST', body: {} }); me = null; location.hash = '#/login'; });
}

function viewLogin() {
  $app.innerHTML = `<form class="panel login" id="lf"><h1>Sign in</h1><label for="n">Name</label><input id="n" autocomplete="username" autocapitalize="none" required><label for="p" style="margin-top:10px">Password</label><input id="p" type="password" autocomplete="current-password" required><button class="primary big" style="margin-top:14px">Sign in</button><p class="mute sm" id="le"></p></form>`;
  document.getElementById('lf').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/login', { method: 'POST', body: { name: n.value, password: p.value } }); await loadMe(); location.hash = '#/'; route(); } catch (er) { document.getElementById('le').textContent = er.message; }
  };
}

async function viewQueue() {
  let status = sessionStorage.getItem('tab') || 'all';
  const sel = new Set();
  async function draw() {
    const all = await api('/api/cards');
    const counts = { all: all.length }; for (const c of all) counts[c.status] = (counts[c.status] || 0) + 1;
    const cards = status === 'all' ? all : all.filter((c) => c.status === status);
    const canPub = me.role === 'owner';
    $app.innerHTML = `<div class="row"><h1 class="grow">Devices</h1><a class="btn primary" href="#/new" id="newbtn">+ New device</a></div>
<div id="up" class="mute sm">${uploads.pending ? `<span class="spin"></span> Uploading ${uploads.pending} device${uploads.pending > 1 ? 's' : ''} in the background...` : ''}</div>
<div class="tabs" role="tablist">${['all', 'processing', 'needs_review', 'ready', 'published', 'failed'].map((s) => `<button class="tab ${s === status ? 'on' : ''}" data-tab="${s}" role="tab">${s === 'all' ? 'All' : STATUS[s]} ${counts[s] || 0}</button>`).join('')}</div>
<div class="list" data-testid="list">${cards.map((c) => `<a class="item" href="#/card/${c.id}" data-id="${c.id}" data-status="${c.status}">${c.thumb ? `<img alt="" loading="lazy" src="/api/cards/${c.id}/photo/clean/${esc(c.thumb)}">` : '<div class="ph"></div>'}<div class="meta"><div class="t">${esc(c.title)}</div><div class="s"><span class="badge b-${c.status}">${STATUS[c.status]}</span> ${c.status === 'processing' ? `<span class="spin"></span> ${esc(c.stage || '')}` : ''}${c.flags ? ` · <span style="color:var(--bad)">${c.flags} to fix</span>` : ''}${c.warnings ? ` · <span style="color:var(--warn)">${c.warnings} warn</span>` : ''}</div><div class="s">${c.price != null ? '$' + Number(c.price).toFixed(2) + ' · ' : ''}${esc(c.created_by)}${c.error ? `<br><span style="color:var(--bad)">${esc(c.error)}</span>` : ''}</div></div>${canPub && c.status === 'ready' ? `<input type="checkbox" class="pick" data-pick="${c.id}" aria-label="Select to publish" style="width:26px;min-height:26px;align-self:center" ${sel.has(c.id) ? 'checked' : ''}>` : ''}</a>`).join('') || '<p class="mute">Nothing here yet. Tap New device.</p>'}</div>
${canPub && sel.size ? `<div class="sticky"><button class="primary" id="pubsel">Publish ${sel.size} selected</button></div>` : ''}`;
    $app.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { status = b.dataset.tab; sessionStorage.setItem('tab', status); draw(); }));
    $app.querySelectorAll('.pick').forEach((cb) => { cb.onclick = (e) => { e.stopPropagation(); }; cb.onchange = () => { cb.checked ? sel.add(cb.dataset.pick) : sel.delete(cb.dataset.pick); draw(); }; });
    document.getElementById('pubsel')?.addEventListener('click', guard(async () => {
      if (!confirm(`Publish ${sel.size} listing(s)?`)) return;
      const res = await api('/api/publish', { method: 'POST', body: { ids: [...sel] } });
      toast(res.map((r) => (r.ok ? 'Published' : r.error)).join(' | '), res.some((r) => !r.ok)); sel.clear(); draw();
    }));
  }
  await draw();
  const tick = () => { if (location.hash === '#/' || location.hash === '') draw().catch(() => {}); };
  poll = setInterval(tick, 2500); uploads.listeners.add(tick);
}

function viewNew() {
  let files = [];
  $app.innerHTML = `<h1>New device</h1><div class="panel">
<label for="photos">Photos</label>
<div class="drop" id="drop"><p><b>Tap to take or pick photos</b><br><span class="sm">or drag and drop them here</span></p><input id="photos" type="file" accept="image/*" multiple style="display:none"><button type="button" class="primary" id="pick">Add photos</button></div>
<div class="thumbs" id="th"></div>
<label for="note" style="margin-top:6px">Note (tap the mic on your keyboard to dictate)</label>
<textarea id="note" placeholder="14 Pro 256 unlocked, cracked back, works, battery 86, paid 310" autocapitalize="sentences"></textarea>
<p class="mute sm">Tip: include a photo of the IMEI sticker, SIM tray or Settings &gt; About.</p>
<button class="primary big" id="send" disabled>Send</button></div>`;
  const input = document.getElementById('photos'), th = document.getElementById('th'), send = document.getElementById('send'), drop = document.getElementById('drop');
  const refresh = () => { th.innerHTML = files.map((f, i) => `<img alt="photo ${i + 1}" src="${URL.createObjectURL(f)}">`).join(''); send.disabled = !files.length; };
  const add = (list) => { files = files.concat([...list].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|webp)$/i.test(f.name))); refresh(); };
  document.getElementById('pick').onclick = () => input.click();
  input.onchange = () => { add(input.files); input.value = ''; };
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => add(e.dataTransfer.files));
  send.onclick = guard(async () => {
    send.disabled = true; const note = document.getElementById('note').value;
    await dropDevice(files, note); files = []; document.getElementById('note').value = ''; refresh();
    toast('Sent. Building in the background. Drop the next one.');
  });
}

const pill = (c) => (c == null ? '' : `<span class="conf-pill ${c >= 0.85 ? 'c-hi' : c >= 0.6 ? 'c-md' : 'c-lo'}" title="confidence">${Math.round(c * 100)}%</span>`);
const srcLabel = (s) => ({ note: 'from note', photo: 'from photo', 'note+photo': 'note and photo agree', user: 'you typed it', none: 'not found', 'comps-active': 'from active listings', default: 'default' }[s] || (String(s).startsWith('photo:') ? 'read from ' + String(s).slice(6) : String(s).startsWith('user:') ? 'you chose' : s));

async function viewCard(id) {
  let tab = 'phone'; let showOrig = false;
  async function draw(keepScroll = true) {
    const y = scrollY; const c = await api(`/api/cards/${id}`);
    if (c.status === 'processing') {
      $app.innerHTML = `<h1><span class="spin"></span> Building this card</h1><div class="panel">${esc(c.stage || 'working')}...<p class="mute sm">You can leave this page. It keeps building.</p></div><a class="btn" href="#/">Back to queue</a>`;
      clearTimeout(viewCard.t); viewCard.t = setTimeout(() => location.hash === `#/card/${id}` && draw(), 1500); return;
    }
    if (c.status === 'failed') { $app.innerHTML = `<h1>Failed</h1><div class="alert block">${esc(c.error || 'Something went wrong.')}</div><button class="primary" id="rp">Try again</button> <a class="btn" href="#/">Back</a>`; document.getElementById('rp').onclick = guard(async () => { await api(`/api/cards/${id}/reprocess`, { method: 'POST', body: {} }); draw(); }); return; }
    const f = c.fields, r = c.readiness, locked = c.status === 'published';
    const fld = (k, label, { type = 'text', list } = {}) => {
      const x = f[k] || {}; const low = x.confidence < 0.6 && x.value != null, blank = x.value == null || x.value === '' || (Array.isArray(x.value) && !x.value.length && false);
      const val = Array.isArray(x.value) ? x.value.join('; ') : x.value ?? '';
      const cls = x.conflict && !x.conflict.resolved ? 'conf' : low || x.flag ? 'guess' : (x.value == null && ['model', 'storage'].includes(k)) ? 'blank' : '';
      return `<div class="f ${cls}" data-f="${k}"><label for="f-${k}">${label}${pill(x.value != null ? x.confidence : null)}</label>${list ? `<select id="f-${k}" ${locked ? 'disabled' : ''}>${list.map(([v, l]) => `<option value="${v}" ${val === v ? 'selected' : ''}>${l}</option>`).join('')}</select>` : `<input id="f-${k}" type="${type}" value="${esc(val)}" ${locked ? 'disabled' : ''} inputmode="${type === 'number' ? 'decimal' : 'text'}">`}<div class="src">${esc(srcLabel(x.source || 'none'))}</div>${x.flag ? `<div class="why">${esc(x.flag)}</div>` : ''}${x.conflict && !x.conflict.resolved ? `<div class="why">Note says <b>${esc(x.conflict.note)}</b>. Photos say <b>${esc(x.conflict.photo)}</b>.<div class="row" style="margin-top:6px"><button class="sm" data-res="${k}:note">Use note</button><button class="sm" data-res="${k}:photo">Use photos</button></div></div>` : ''}</div>`;
    };
    const eco = c.economics;
    const issues = [...(c.flags || []).filter((x) => x.level !== 'block' || true).map((x) => ({ ...x, lvl: x.level })), ...r.blockers.map((b) => ({ ...b, lvl: 'block' })), ...r.warnings.map((b) => ({ ...b, lvl: 'warn' }))];
    const seen = new Set(); const uniq = issues.filter((i) => { const k = i.msg; if (seen.has(k)) return false; seen.add(k); return true; });
    const confirms = c.confirm || {};
    $app.innerHTML = `<div class="row"><a href="#/" class="btn sm">← Queue</a><h1 class="grow" style="margin:0">${esc(c.listing?.title || f.model?.value || 'Device')}</h1><span class="badge b-${c.status}" data-testid="status">${STATUS[c.status]}</span></div>
<p class="mute sm">Dropped by ${esc(c.created_by)} · ${new Date(c.created_at).toLocaleString()} · read by ${esc(c.provider || '?')}${c.usage?.usd ? ` · AI cost $${c.usage.usd.toFixed(4)}` : ''}</p>
<div class="panel"><b>Note:</b> ${esc(c.note || '(none)')}</div>
${c.publish?.lastError ? `<div class="alert block"><b>Publish failed:</b> ${esc(c.publish.lastError)}</div>` : ''}
${c.publish?.itemId ? `<div class="alert info">Published on the <b>${esc(c.publish.layer)}</b> layer. Item ${esc(c.publish.itemId)}${c.publish.layer === 'fake' ? ' (test layer, not on eBay)' : ` <a href="${esc(c.publish.link)}" target="_blank" rel="noopener">open on eBay</a>`}.</div>` : ''}
<div class="panel" data-testid="attention"><h2>${r.blockers.length ? `${r.blockers.length} thing${r.blockers.length > 1 ? 's' : ''} to do before Ready` : 'Nothing blocking'}</h2>${uniq.map((i) => `<div class="alert ${i.lvl === 'block' ? 'block' : i.lvl === 'info' ? 'info' : ''}" data-flag="${esc(i.id)}">${esc(i.msg)}${i.lvl === 'warn' && i.id && !String(i.id).startsWith('confirm') ? ` <button class="sm" data-ack="${esc(i.id)}">OK, noted</button>` : ''}${i.id === 'duplicate' ? ` <button class="sm" data-ack="duplicate">It is not a duplicate</button>` : ''}</div>`).join('') || '<p class="mute">All clear.</p>'}</div>

<div class="panel"><h2>Three things only you confirm</h2><div class="confirm">
<div class="cbox ${confirms.identifier ? 'done' : ''}" data-testid="confirm-identifier"><h3>${confirms.identifier ? '✓ ' : ''}IMEI or serial</h3><label for="ci">IMEI (15 digits) or serial</label><input id="ci" value="${esc(f.imei?.value || f.serial?.value || '')}" inputmode="numeric" ${locked ? 'disabled' : ''}><div class="src">${f.imei?.value ? 'IMEI' : f.serial?.value ? 'Serial' : 'None found'}${f.imei2?.value ? ' · IMEI 2 ' + esc(f.imei2.value) : ''} · ${esc(srcLabel((f.imei?.value ? f.imei : f.serial)?.source || 'none'))}</div>${c.confirm.identifierNone ? `<div class="src">No identifier: ${esc(c.identifierNoneReason)}</div>` : ''}<div class="row" style="margin-top:8px"><button class="primary sm" id="c-id" ${locked ? 'disabled' : ''}>Confirm</button><button class="sm" id="c-none" ${locked ? 'disabled' : ''}>This item has none</button></div></div>
<div class="cbox ${confirms.condition ? 'done' : ''}" data-testid="confirm-condition"><h3>${confirms.condition ? '✓ ' : ''}Condition</h3><label for="cc">eBay condition</label><select id="cc" ${locked ? 'disabled' : ''}>${Object.entries(COND).map(([k, l]) => `<option value="${k}" ${f.condition?.value === k ? 'selected' : ''}>${l}</option>`).join('')}</select><div class="src">${pill(f.condition?.confidence)} ${esc(srcLabel(f.condition?.source || 'none'))}</div><div class="row" style="margin-top:8px"><button class="primary sm" id="c-cond" ${locked ? 'disabled' : ''}>Confirm</button></div></div>
<div class="cbox ${confirms.price ? 'done' : ''}" data-testid="confirm-price"><h3>${confirms.price ? '✓ ' : ''}Price</h3><label for="cp">Price (USD)</label><input id="cp" type="number" step="0.01" inputmode="decimal" value="${f.price?.value ?? ''}" ${locked ? 'disabled' : ''}><div class="src">${c.price?.ok ? esc(c.price.note) : esc(c.price?.note || 'No suggestion')}</div><div class="row" style="margin-top:8px"><button class="primary sm" id="c-price" ${locked ? 'disabled' : ''}>Confirm</button></div></div></div></div>

<div class="panel"><h2>What was filled in</h2><div class="fields">${fld('brand', 'Brand')}${fld('model', 'Model')}${fld('storage', 'Storage')}${fld('color', 'Color')}${fld('carrier_status', 'Network', { list: [['', 'Unknown'], ['unlocked', 'Unlocked'], ['locked', 'Carrier locked']] })}${fld('carrier', 'Carrier')}${fld('device_type', 'Device type', { list: ['phone', 'watch', 'tablet', 'laptop', 'board', 'other'].map((x) => [x, x]) })}${fld('battery_health', 'Battery health %', { type: 'number' })}${fld('cost', 'My cost (USD)', { type: 'number' })}${fld('defects', 'Defects (separate with ;)')}${fld('includes', 'Included (separate with ;)')}${fld('working', 'Working', { list: [['', 'Unknown'], ['true', 'Yes, tested and working'], ['false', 'No']] })}</div>
<div class="row" style="margin-top:10px"><button class="primary sm" id="savef" ${locked ? 'disabled' : ''}>Save changes</button></div></div>

<div class="panel"><h2>Photos <span class="mute sm">(first = main photo, flags highlighted)</span></h2><label class="sm"><input type="checkbox" id="orig" style="width:auto;min-height:0" ${showOrig ? 'checked' : ''}> Show unmasked originals (private)</label>
<div class="photos" style="margin-top:8px">${c.photos.filter((p) => !p.removed).map((p, i, a) => `<div class="ph-card ${p.include === false ? 'off' : ''}" data-ph="${p.name}"><img alt="${esc(p.name)}" src="/api/cards/${id}/photo/${showOrig ? 'orig/' + p.name : 'clean/' + (p.cleanName || p.name)}">${i === 0 && p.include !== false ? '<div class="star">★ main</div>' : ''}<div>${esc(p.name)} · ${esc(p.role || '')}${p.masked ? ' · <span class="mask">masked ' + p.masked + '</span>' : ''}</div>${(p.flags || []).filter((x) => x.kind !== 'pii-masked').map((x) => `<div style="color:#ffd75e">${esc(x.msg)}</div>`).join('')}${p.include === false && p.role === 'identifier' ? '<div class="mute">Kept private (sticker)</div>' : ''}<div class="acts"><button data-mv="${p.name}:-1" ${i === 0 || locked ? 'disabled' : ''} aria-label="Move earlier">◀</button><button data-mv="${p.name}:1" ${i === a.length - 1 || locked ? 'disabled' : ''} aria-label="Move later">▶</button><button data-inc="${p.name}" ${locked ? 'disabled' : ''}>${p.include === false ? 'Use' : 'Skip'}</button></div></div>`).join('')}</div></div>

<div class="panel"><h2>Listing</h2><label for="title">Title <span id="tl" class="mute sm">${c.listing?.titleLength ?? 0}/80</span></label><input id="title" maxlength="80" value="${esc(c.listing?.title || '')}" ${locked ? 'disabled' : ''}>
<dl class="kv" style="margin-top:10px"><dt>Category</dt><dd>${esc(c.listing?.categoryName || '')} (${esc(c.listing?.categoryId || '')})</dd><dt>Condition</dt><dd>${esc(COND[f.condition?.value] || '')} (ID ${c.listing?.conditionId ?? ''})</dd><dt>Format</dt><dd>Fixed price, quantity 1, 14 day returns, handling ${c.listing?.handlingDays} day${c.listing?.handlingDays > 1 ? 's' : ''}${c.listing?.bestOffer ? ', Best Offer' : ''}</dd><dt>Shipping</dt><dd>${esc(c.listing?.shipping?.service)} · ${esc(c.listing?.shipping?.package?.label)}${c.listing?.shipping?.lithium ? ' · lithium battery: ground only' : ''}</dd></dl>
<h3 style="margin:12px 0 6px;font-size:15px">Item specifics</h3><div class="fields">${Object.entries(c.listing?.specifics || {}).map(([k, v]) => `<div class="f"><label>${esc(k)}</label><input data-spec="${esc(k)}" value="${esc(v)}" ${locked ? 'disabled' : ''}></div>`).join('')}${(r.blockers.find((b) => b.id === 'specifics-missing')?.msg.replace(/^.*missing: /, '').replace(/\.$/, '').split(', ') || []).map((k) => `<div class="f blank"><label>${esc(k)} (required)</label><input data-spec="${esc(k)}" value="" placeholder="Required by eBay"></div>`).join('')}</div>
<div class="row" style="margin-top:10px"><button class="sm" id="savel" ${locked ? 'disabled' : ''}>Save listing changes</button></div>
${c.defaults?.learned ? `<p class="mute sm">Selling defaults learned from ${esc(c.defaults.learnedFrom)}.</p>` : '<p class="mute sm">Selling defaults are built-in (not yet learned from your live listings: needs the eBay key).</p>'}</div>

<div class="panel"><h2>Price and profit</h2>${eco ? `<dl class="kv"><dt>Price</dt><dd>$${Number(f.price?.value).toFixed(2)}</dd><dt>eBay fees (est.)</dt><dd>$${eco.fees.toFixed(2)}</dd><dt>Shipping (est.)</dt><dd>$${eco.shipEst.toFixed(2)}</dd><dt>My cost</dt><dd>${f.cost?.value != null ? '$' + Number(f.cost.value).toFixed(2) : 'not given'}</dd></dl>${eco.profit != null ? `<p class="profit ${eco.profit >= 0 ? 'pos' : 'neg'}" data-testid="profit">Estimated profit $${eco.profit.toFixed(2)}</p>` : '<p class="mute">Add your cost to see profit.</p>'}<p class="mute sm">${esc(eco.basis)}</p>` : '<p class="mute">Set a price to see fees and profit.</p>'}
${c.price?.ok ? `<p class="sm" data-testid="price-basis"><b>Based on ${c.price.n} active listings</b> (asking prices, not sold). Range $${c.price.low}–$${c.price.high}, median $${c.price.median}. Suggestion only.</p>` : `<p class="sm" style="color:var(--warn)">${esc(c.price?.note || '')}</p>`}</div>

<div class="panel"><h2>How a buyer sees it</h2><div class="row"><button class="sm ${tab === 'phone' ? 'primary' : ''}" data-pv="phone">Phone</button><button class="sm ${tab === 'desktop' ? 'primary' : ''}" data-pv="desktop">Desktop</button></div><div class="preview-wrap" style="margin-top:10px"><iframe title="Buyer preview" data-testid="preview" src="/api/cards/${id}/preview?t=${Date.now()}" style="width:${tab === 'phone' ? '390px' : '1000px'}" sandbox="allow-same-origin"></iframe></div></div>

<div class="panel" id="verbox"><h2>eBay check</h2>${c.verify ? `<div class="alert ${c.verify.ok ? 'info' : 'block'}" data-testid="verify">${c.verify.ok ? 'eBay accepted the listing' : 'eBay found problems'} (${esc(c.verify.layer)} layer).${c.verify.errors.map((e) => `<div>${esc(e.text)}</div>`).join('')}<div>Listing fees: $${Number(c.verify.listingFees || 0).toFixed(2)}${c.verify.estimatedSaleFees != null ? ` · est. fees when it sells: $${c.verify.estimatedSaleFees.toFixed(2)}` : ''}</div><div class="mute sm">${esc(c.verify.note)}</div></div>` : '<p class="mute">Not checked yet.</p>'}<button class="sm" id="verify">Check with eBay (no listing is created)</button></div>

<div class="sticky">${locked ? `<a class="btn" href="/proof/${id}" target="_blank">Proof page</a>` : `<button id="reproc" class="sm">Rebuild</button>${c.status === 'ready' ? '<button id="unready" class="sm">Back to review</button>' : `<button class="primary" id="ready" ${r.ok ? '' : 'disabled'} data-testid="ready">${r.ok ? 'Mark Ready' : `Ready (${r.blockers.length} to do)`}</button>`}${me.role === 'owner' && c.status === 'ready' ? `<button class="primary" id="publish" data-testid="publish">Publish</button>` : ''}<a class="btn sm" href="/proof/${id}" target="_blank">Proof</a>`}</div>`;
    if (keepScroll) scrollTo(0, y);
    wire(c, id, draw, (t) => { tab = t; }, (v) => { showOrig = v; });
  }
  await draw(false);
}

function wire(c, id, draw, setTab, setOrig) {
  const q = (s) => $app.querySelector(s);
  const act = (fn) => guard(async (...a) => { await fn(...a); await draw(); });
  q('#orig')?.addEventListener('change', (e) => { setOrig(e.target.checked); draw(); });
  $app.querySelectorAll('[data-pv]').forEach((b) => (b.onclick = () => { setTab(b.dataset.pv); draw(); }));
  $app.querySelectorAll('[data-res]').forEach((b) => (b.onclick = act(async () => { const [field, choice] = b.dataset.res.split(':'); await api(`/api/cards/${id}/resolve`, { method: 'POST', body: { field, choice } }); })));
  $app.querySelectorAll('[data-ack]').forEach((b) => (b.onclick = act(async () => { await api(`/api/cards/${id}/ack`, { method: 'POST', body: { key: b.dataset.ack } }); })));
  q('#savef')?.addEventListener('click', act(async () => {
    const out = {}; for (const k of ['brand', 'model', 'storage', 'color', 'carrier_status', 'carrier', 'device_type', 'battery_health', 'cost', 'defects', 'includes', 'working']) { const el = q(`#f-${k}`); if (!el) continue; const old = c.fields[k]?.value; const cur = el.value; const oldS = Array.isArray(old) ? old.join('; ') : String(old ?? ''); if (cur !== oldS) out[k] = k === 'working' ? (cur === '' ? null : cur === 'true') : cur; }
    if (!Object.keys(out).length) return toast('Nothing changed');
    await api(`/api/cards/${id}`, { method: 'PATCH', body: { fields: out } }); toast('Saved');
  }));
  q('#savel')?.addEventListener('click', act(async () => {
    const specifics = {}; $app.querySelectorAll('[data-spec]').forEach((i) => { if (i.value.trim()) specifics[i.dataset.spec] = i.value.trim(); });
    const title = q('#title').value; await api(`/api/cards/${id}`, { method: 'PATCH', body: { specifics, titleOverride: title && title !== c.listing?.title ? title : undefined } }); toast('Saved');
  }));
  q('#title')?.addEventListener('input', (e) => { q('#tl').textContent = `${e.target.value.length}/80`; });
  q('#c-id')?.addEventListener('click', act(async () => { const v = q('#ci').value.trim(); await api(`/api/cards/${id}/confirm`, { method: 'POST', body: { what: 'identifier', value: v && v !== (c.fields.imei?.value || c.fields.serial?.value) ? v : undefined } }); toast('IMEI or serial confirmed'); }));
  q('#c-none')?.addEventListener('click', act(async () => { const reason = prompt('Why is there no IMEI or serial? (for example: logic board, no label)'); if (!reason) return; await api(`/api/cards/${id}/confirm`, { method: 'POST', body: { what: 'identifier', none: true, reason } }); }));
  q('#c-cond')?.addEventListener('click', act(async () => { await api(`/api/cards/${id}/confirm`, { method: 'POST', body: { what: 'condition', value: q('#cc').value } }); toast('Condition confirmed'); }));
  q('#c-price')?.addEventListener('click', act(async () => { await api(`/api/cards/${id}/confirm`, { method: 'POST', body: { what: 'price', value: q('#cp').value } }); toast('Price confirmed'); }));
  q('#ready')?.addEventListener('click', act(async () => { await api(`/api/cards/${id}/ready`, { method: 'POST', body: {} }); toast('Moved to Ready'); }));
  q('#unready')?.addEventListener('click', act(async () => { await api(`/api/cards/${id}`, { method: 'PATCH', body: { fields: {} } }); await api(`/api/cards/${id}/photos`, { method: 'PATCH', body: {} }); }));
  q('#reproc')?.addEventListener('click', act(async () => { if (confirm('Rebuild this card from the photos and note? Your edits will be replaced.')) await api(`/api/cards/${id}/reprocess`, { method: 'POST', body: {} }); }));
  q('#verify')?.addEventListener('click', act(async () => { await api(`/api/cards/${id}/verify`, { method: 'POST', body: {} }); }));
  q('#publish')?.addEventListener('click', act(async () => { if (!confirm('Publish this listing?')) return; const [r] = await api('/api/publish', { method: 'POST', body: { ids: [id] } }); toast(r.ok ? 'Published' : r.error, !r.ok); }));
  const photos = c.photos.filter((p) => !p.removed).map((p) => p.name);
  $app.querySelectorAll('[data-mv]').forEach((b) => (b.onclick = act(async () => { const [n, d] = b.dataset.mv.split(':'); const i = photos.indexOf(n), j = i + Number(d); [photos[i], photos[j]] = [photos[j], photos[i]]; await api(`/api/cards/${id}/photos`, { method: 'PATCH', body: { order: photos } }); })));
  $app.querySelectorAll('[data-inc]').forEach((b) => (b.onclick = act(async () => { const p = c.photos.find((x) => x.name === b.dataset.inc); await api(`/api/cards/${id}/photos`, { method: 'PATCH', body: { include: { [p.name]: p.include === false } } }); })));
}

async function viewLog() {
  const log = await api('/api/log');
  const byCard = new Map(); for (const l of log) if (l.kind === 'published') byCard.set(l.card_id, l);
  $app.innerHTML = `<h1>Private listing log</h1><p class="mute sm">Append-only. One row per published device. Open the proof page during a return dispute.</p><div class="panel" style="overflow:auto"><table data-testid="log"><tr><th>When</th><th>Device</th><th>IMEI / serial</th><th>Condition</th><th>eBay item</th><th>Dropped</th><th>Published</th><th></th></tr>${[...byCard.values()].map((l) => { const d = l.data; return `<tr><td>${esc((d.published_at || l.at).slice(0, 16).replace('T', ' '))}</td><td>${esc(d.model || '')}</td><td>${esc(d.ident?.imei || d.ident?.serial || d.ident?.none || '')}</td><td>${esc(d.condition)}</td><td>${d.ebay?.itemId ? esc(d.ebay.itemId) + (d.ebay.layer === 'fake' ? ' (test)' : '') : ''}</td><td>${esc(d.dropped_by)}</td><td>${esc(d.published_by)}</td><td><a href="/proof/${esc(l.card_id)}" target="_blank">Proof</a></td></tr>`; }).join('') || '<tr><td colspan="8" class="mute">Nothing published yet.</td></tr>'}</table></div>
<h2>All activity</h2><div class="panel" style="overflow:auto;max-height:360px"><table>${log.slice(0, 200).map((l) => `<tr><td>${esc(l.at.slice(0, 19).replace('T', ' '))}</td><td>${esc(l.kind)}</td><td>${esc(l.card_id)}</td></tr>`).join('')}</table></div>`;
}

async function viewSettings() {
  await loadMe(); const s = me.settings;
  $app.innerHTML = `<h1>Status</h1><div class="panel"><dl class="kv"><dt>Signed in</dt><dd>${esc(me.name)} (${me.role})</dd><dt>Publishing</dt><dd data-testid="pubmode">${s.publishMode === 'off' ? '<b style="color:var(--warn)">OFF</b> (nothing can reach eBay)' : esc(s.publishMode)}</dd><dt>Photo and note reading</dt><dd>${esc(s.vision)}</dd><dt>eBay data</dt><dd>${esc(s.ebayData)}</dd><dt>AI spend</dt><dd>$${s.spendUsd.toFixed(4)} of $${s.spendCapUsd}</dd><dt>Keys present (names only)</dt><dd>ANTHROPIC_API_KEY ${s.keys.anthropic ? '✓' : '✗'} · EBAY_APP_ID/CERT_ID ${s.keys.ebayApp ? '✓' : '✗'} · EBAY_USER_TOKEN ${s.keys.ebayUserToken ? '✓' : '✗'}</dd><dt>Selling defaults</dt><dd>${s.defaults.learned ? esc(s.defaults.learnedFrom) : 'built-in (not learned yet)'}</dd></dl>${me.role === 'owner' ? '<button class="sm" id="learn" style="margin-top:10px">Learn defaults from my live listings</button>' : ''}</div>`;
  document.getElementById('learn')?.addEventListener('click', guard(async () => { const d = await api('/api/defaults/learn', { method: 'POST', body: {} }); toast(d.learned ? 'Learned: ' + d.learnedFrom : 'Could not learn: ' + (d.learnError || ''), !d.learned); viewSettings(); }));
}

async function loadMe() { try { me = await api('/api/me'); } catch { me = null; } }
async function route() {
  clearInterval(poll); clearTimeout(viewCard.t); uploads.listeners.clear();
  if (!me) await loadMe();
  const h = location.hash || '#/';
  nav();
  if (!me) { if (h !== '#/login') location.hash = '#/login'; return viewLogin(); }
  try {
    let m;
    if (h === '#/login') { location.hash = '#/'; return; }
    if (h === '#/new') return viewNew();
    if (h === '#/log') return me.role === 'owner' ? await viewLog() : (location.hash = '#/');
    if (h === '#/settings') return await viewSettings();
    if ((m = h.match(/^#\/card\/([\w-]+)$/))) return await viewCard(m[1]);
    return await viewQueue();
  } catch (e) { if (e.message !== 'Sign in required') $app.innerHTML = `<div class="alert block">${esc(e.message)}</div>`; }
}
addEventListener('hashchange', route);
route();
