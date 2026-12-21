// Generates synthetic test devices (images, notes, expected results, fake-AI output) into tests/fixtures/out.
// All images are drawn here: no real photos, no real IMEIs (TAC 00 = GSMA test range), no customer data.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { luhnValid } from '../lib/imei.js';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures', 'out');
const W = 1600, H = 1200;

export function testImei(seed) {
  let body = '00' + String(1000000 + ((seed * 7919) % 8999999)).padStart(7, '0') + String(100 + ((seed * 104729) % 899)).slice(0, 3) + '';
  body = (body + '0000000').slice(0, 14);
  for (let c = 0; c < 10; c++) { const cand = body + c; if (luhnValid(cand)) return cand; }
}
const fmt = (s) => s.replace(/(\d{2})(\d{6})(\d{6})(\d)/, '$1-$2-$3-$4');

const svg = (inner, w = W, h = H) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inner}</svg>`);
const text = (x, y, s, size = 40, fill = '#111', extra = '') => `<text x="${x}" y="${y}" ${/font-family/.test(extra) ? '' : 'font-family="Menlo, Courier New, monospace"'} font-size="${size}" fill="${fill}" ${extra}>${s}</text>`;

async function base(bg = [92, 70, 48]) {
  return sharp({ create: { width: W, height: H, channels: 3, background: { r: bg[0], g: bg[1], b: bg[2] }, noise: { type: 'gaussian', mean: 128, sigma: 6 } } });
}
async function render(layers, { blur = 0, bright = 1, tilt = 0, orient = false, gps = true, size = null, bg } = {}) {
  let img = (await base(bg)).composite(layers.map((l) => ({ input: l })));
  let buf = await img.jpeg({ quality: 88 }).toBuffer();
  let s = sharp(buf);
  if (blur) s = s.blur(blur);
  if (bright !== 1) s = s.modulate({ brightness: bright });
  if (tilt) s = s.rotate(tilt, { background: '#5c4630' });
  if (size) s = s.resize(size, size, { fit: 'inside' });
  const exif = { IFD0: { Make: 'TestCam', Model: 'Synthetic' } };
  if (gps) exif.IFD3 = { GPSLatitudeRef: 'N', GPSLatitude: '42/1 20/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '83/1 2/1 0/1' };
  return s.jpeg({ quality: 88 }).withMetadata({ ...(orient ? { orientation: 6 } : {}), exif }).toBuffer();
}

// ---- drawing blocks
const phoneFront = (color = '#0b0b0f', screen = '#1c2b4a', on = true, extra = '') => svg(`<rect x="560" y="80" width="480" height="1040" rx="64" fill="${color}"/><rect x="580" y="110" width="440" height="980" rx="48" fill="${on ? screen : '#050505'}"/><rect x="740" y="124" width="120" height="30" rx="15" fill="#000"/>${on ? '<rect x="620" y="300" width="360" height="40" rx="8" fill="#ffffff22"/><rect x="620" y="360" width="260" height="30" rx="8" fill="#ffffff18"/>' : ''}${extra}`);
const phoneBack = (color = '#3b3f4a', cracks = false) => svg(`<rect x="560" y="80" width="480" height="1040" rx="64" fill="${color}"/><rect x="600" y="120" width="190" height="200" rx="40" fill="#15171c"/><circle cx="660" cy="180" r="38" fill="#2a2d36" stroke="#555" stroke-width="5"/><circle cx="730" cy="250" r="38" fill="#2a2d36" stroke="#555" stroke-width="5"/><circle cx="800" cy="500" r="30" fill="#bbb" opacity=".3"/>${cracks ? '<g stroke="#e8e8e8" stroke-width="3" fill="none"><path d="M700 600 L780 720 L740 800 L860 900 M780 720 L900 700 L980 780 M740 800 L650 860 M820 560 L850 640 L960 620"/></g>' : ''}`);
const crackedFront = () => svg(`<rect x="560" y="80" width="480" height="1040" rx="64" fill="#0b0b0f"/><rect x="580" y="110" width="440" height="980" rx="48" fill="#1c2b4a"/><g stroke="#ddd" stroke-width="3" fill="none"><path d="M600 200 L760 420 L700 640 L880 900 M760 420 L1000 380 M700 640 L610 760 M880 900 L1000 1000 M760 420 L850 260"/></g>`);
const sticker = (imei, serial, extraTop = '') => {
  const lines = [text(70, 120, 'MODEL: TEST-DEVICE', 40), imei ? text(70, 220, 'IMEI ' + imei, 56, '#000', 'font-weight="700"') : '', serial ? text(70, 320, 'Serial ' + serial, 48) : '', text(70, 420, 'Made in Testland', 34, '#444'), '<rect x="70" y="470" width="560" height="90" fill="url(#bars)"/>'].join('');
  return svg(`<defs><pattern id="bars" width="14" height="90" patternUnits="userSpaceOnUse"><rect width="5" height="90" fill="#000"/><rect x="8" width="2" height="90" fill="#000"/></pattern></defs><rect x="320" y="260" width="960" height="700" rx="14" fill="#f4f4f0" transform="rotate(-1 800 600)"/><g transform="translate(400 300)">${lines}</g>${extraTop}`);
};
const aboutScreen = (model, cap, imei, bh) => svg(`<rect x="460" y="40" width="680" height="1120" rx="60" fill="#0b0b0f"/><rect x="480" y="70" width="640" height="1060" rx="44" fill="#f2f2f7"/>${text(520, 150, 'About', 46, '#000', 'font-family="Arial" font-weight="700"')}${text(520, 250, 'Model Name', 34, '#666')}${text(520, 300, model, 44, '#000')}${text(520, 400, 'Capacity', 34, '#666')}${text(520, 450, cap, 44, '#000')}${imei ? text(520, 550, 'IMEI', 34, '#666') + text(520, 600, imei, 46, '#000') : ''}${bh ? text(520, 720, 'Maximum Capacity', 34, '#666') + text(520, 770, bh + '%', 46, '#000') : ''}`);
const pii = () => svg(`<rect x="460" y="40" width="680" height="1120" rx="60" fill="#0b0b0f"/><rect x="480" y="70" width="640" height="1060" rx="44" fill="#1d3557"/>${text(520, 300, '9:41', 90, '#fff', 'font-family="Arial"')}${text(520, 560, 'Messages', 36, '#9cf', 'font-family="Arial"')}${text(520, 620, 'Jordan Smith 313-555-0142', 36, '#fff', 'font-family="Arial"')}${text(520, 680, 'jordan.smith@example.com', 34, '#fff', 'font-family="Arial"')}`);
const watch = (back = false, serial = '') => svg(`<rect x="650" y="60" width="300" height="240" rx="40" fill="#222"/><rect x="650" y="900" width="300" height="240" rx="40" fill="#222"/><rect x="560" y="260" width="480" height="680" rx="110" fill="#c9ccd1"/>${back ? `<circle cx="800" cy="600" r="170" fill="#33363c"/><circle cx="800" cy="600" r="90" fill="#1b9a6a" opacity=".5"/>${serial ? text(620, 880, 'Serial ' + serial, 36, '#222') : ''}` : '<rect x="590" y="290" width="420" height="620" rx="90" fill="#06080c"/><circle cx="800" cy="600" r="120" fill="#1c6" opacity=".35"/>'}`);
const laptop = (bottom = false, serial = '') => bottom ? svg(`<rect x="200" y="200" width="1200" height="800" rx="30" fill="#b8bcc2"/>${text(260, 920, 'Designed in Testland   Serial ' + serial, 40, '#333')}${text(260, 960, 'Model A9999', 32, '#555')}`) : svg(`<rect x="260" y="140" width="1080" height="700" rx="30" fill="#2b2e33"/><rect x="290" y="170" width="1020" height="640" fill="#1d3557"/><rect x="160" y="860" width="1280" height="190" rx="24" fill="#b8bcc2"/><rect x="640" y="1010" width="320" height="30" rx="10" fill="#999"/>`);
const tablet = (on = true) => svg(`<rect x="300" y="90" width="1000" height="1020" rx="70" fill="#8e9097"/><rect x="340" y="130" width="920" height="940" rx="40" fill="${on ? '#1c2b4a' : '#050505'}"/>`);
const board = () => svg(`<rect x="300" y="200" width="1000" height="800" rx="20" fill="#14633b"/><rect x="420" y="320" width="260" height="260" fill="#222"/><rect x="760" y="360" width="200" height="140" fill="#333"/><rect x="1000" y="600" width="180" height="260" fill="#444"/><g stroke="#c9a227" stroke-width="3">${Array.from({ length: 24 }, (_, i) => `<path d="M${340 + i * 38} 700 L${340 + i * 38} 940"/>`).join('')}</g><circle cx="360" cy="260" r="14" fill="#eee"/><circle cx="1240" cy="940" r="14" fill="#eee"/>`);
const boxShot = () => svg(`<rect x="300" y="200" width="1000" height="700" fill="#f5f5f5"/><rect x="340" y="240" width="920" height="620" fill="#e8e8ef"/>${text(520, 560, 'TEST DEVICE BOX', 70, '#333', 'font-family="Arial"')}`);
const empty = () => svg(`<rect x="0" y="900" width="1600" height="300" fill="#00000022"/>${text(100, 200, 'table only', 30, '#fff2')}`);

const IMEI = (n) => testImei(n);
const D = [];
const add = (d) => D.push(d);

add({ id: 'iphone14pro', note: '14 Pro 256 unlocked, cracked back, works, battery 86, paid 310', imei: IMEI(1), type: 'phone',
  photos: [['front', () => render([phoneFront()], { orient: true })], ['back', () => render([phoneBack('#3b3f4a', true)])], ['about', (d) => render([aboutScreen('iPhone 14 Pro', '256 GB', fmt(d.imei), 86)])]],
  ai: { brand: 'Apple', model: 'iPhone 14 Pro', storage: '256GB', color: 'Space Black', carrier_status: 'unknown', defects: ['Cracked back glass'], working: true, battery_health: 86, device_type: 'phone', model_confidence: 0.9, roles: ['front_on', 'defect', 'identifier'], idPhoto: 2 },
  truth: { brand: 'Apple', model: 'iPhone 14 Pro', storage: '256GB', condition: 'used', identifier: 'imei' } });
add({ id: 'iphone13', note: 'iPhone 13 128 midnight unlocked works battery 91 paid 280 with charger', imei: IMEI(2), type: 'phone',
  photos: [['front', () => render([phoneFront()])], ['back', () => render([phoneBack('#1e2230')])], ['sticker', (d) => render([sticker(d.imei, null)], { tilt: 3 })]],
  ai: { brand: 'Apple', model: 'iPhone 13', storage: '128GB', color: 'Midnight', defects: [], working: true, device_type: 'phone', model_confidence: 0.9, roles: ['front_on', 'back', 'identifier'], idPhoto: 2 },
  truth: { model: 'iPhone 13', storage: '128GB', condition: 'used', identifier: 'imei' } });
add({ id: 's23u-locked', note: 'Galaxy S23 Ultra 512 phantom black att locked works charger cable paid 450', imei: IMEI(3), type: 'phone',
  photos: [['front', () => render([phoneFront('#111', '#222f3a')])], ['back', () => render([phoneBack('#18181c')])], ['sticker', (d) => render([sticker(d.imei, null)])]],
  ai: { brand: 'Samsung', model: 'Galaxy S23 Ultra', storage: '512GB', color: 'Phantom Black', carrier_status: 'locked', defects: [], working: true, device_type: 'phone', roles: ['front_on', 'back', 'identifier'], idPhoto: 2 },
  truth: { model: 'Galaxy S23 Ultra', carrier_status: 'locked', identifier: 'imei' } });
add({ id: 'logic-board', note: 'logic board iphone 12 pro max bad board paid 40', imei: null, type: 'board',
  photos: [['board', () => render([board()])], ['board2', () => render([board()], { tilt: 4 })]],
  ai: { brand: 'Apple', model: 'iPhone 12 Pro Max', device_type: 'board', defects: ['Board fault'], working: false, roles: ['front', 'back'] },
  truth: { model: 'iPhone 12 Pro Max', condition: 'for_parts', identifier: 'none' } });
add({ id: 'watch8', note: 'apple watch series 8 45mm gps works battery 91 band included paid 120', serial: 'F9XTEST8QW2', type: 'watch',
  photos: [['front', () => render([watch(false)])], ['back', (d) => render([watch(true, d.serial)])]],
  ai: { brand: 'Apple', model: 'Apple Watch Series 8', color: 'Silver', device_type: 'watch', defects: [], working: true, includes: ['Band'], roles: ['front_on', 'identifier'], idPhoto: 1, idKind: 'serial' },
  truth: { model: 'Apple Watch Series 8', condition: 'used', identifier: 'serial' } });
add({ id: 'macbook-air', note: 'macbook air m1 13 inch 8/256 silver works bh 87 paid 380', serial: 'C02TESTMBA1', type: 'laptop',
  photos: [['open', () => render([laptop(false)])], ['bottom', (d) => render([laptop(true, d.serial)])]],
  ai: { brand: 'Apple', model: 'MacBook Air M1 13"', storage: '256GB', color: 'Silver', device_type: 'laptop', defects: [], working: true, roles: ['front_on', 'identifier'], idPhoto: 1, idKind: 'serial' },
  truth: { model: 'MacBook Air M1 13"', identifier: 'serial' } });
add({ id: 'ipad-pro', note: 'iPad Pro 11 128 wifi space gray works paid 250', serial: 'DMPTESTIPD7', type: 'tablet',
  photos: [['front', () => render([tablet(true)])], ['back', () => render([tablet(false)])], ['serial', (d) => render([sticker(null, d.serial)])]],
  ai: { brand: 'Apple', model: 'iPad Pro 11"', storage: '128GB', color: 'Space Gray', device_type: 'tablet', defects: [], working: true, roles: ['front_on', 'back', 'identifier'], idPhoto: 2, idKind: 'serial' },
  truth: { identifier: 'serial' } });
add({ id: 'pixel7', note: 'Pixel 7 128 unlocked obsidian works paid 150', imei: IMEI(8), type: 'phone',
  photos: [['front', () => render([phoneFront('#101214', '#243447')])], ['back', () => render([phoneBack('#1a1c1f')])], ['about', (d) => render([aboutScreen('Pixel 7', '128 GB', fmt(d.imei), null)])]],
  ai: { brand: 'Google', model: 'Pixel 7', storage: '128GB', color: 'Obsidian', carrier_status: 'unlocked', device_type: 'phone', defects: [], working: true, roles: ['front_on', 'back', 'identifier'], idPhoto: 2 },
  truth: { model: 'Pixel 7', identifier: 'imei' } });
add({ id: 'iphone11-crackedscreen', note: 'iPhone 11 64 black unlocked cracked screen works paid 90', imei: IMEI(9), type: 'phone',
  photos: [['front', () => render([crackedFront()])], ['back', () => render([phoneBack('#111')])], ['sticker', (d) => render([sticker(d.imei, null)])]],
  ai: { brand: 'Apple', model: 'iPhone 11', storage: '64GB', color: 'Black', carrier_status: 'unlocked', device_type: 'phone', defects: ['Cracked screen'], working: true, roles: ['defect', 'back', 'identifier'], idPhoto: 2 },
  truth: { model: 'iPhone 11', identifier: 'imei' } });
add({ id: 'iphone15-openbox', note: 'iphone 15 128 blue open box unlocked paid 560 charger cable box', imei: IMEI(10), type: 'phone',
  photos: [['front', () => render([phoneFront('#0b0b0f', '#26416b')])], ['box', () => render([boxShot()])], ['sticker', (d) => render([sticker(d.imei, null)])]],
  ai: { brand: 'Apple', model: 'iPhone 15', storage: '128GB', color: 'Blue', device_type: 'phone', defects: [], working: true, includes: ['Original box'], roles: ['front_on', 'box', 'identifier'], idPhoto: 2 },
  truth: { model: 'iPhone 15', condition: 'open_box', identifier: 'imei' } });
add({ id: 'xr-dead', note: "iphone xr 64 white won't turn on no power paid 35", imei: IMEI(11), type: 'phone',
  photos: [['front', () => render([phoneFront('#ddd', '#050505', false)])], ['back', () => render([phoneBack('#e5e5e5')])], ['sticker', (d) => render([sticker(d.imei, null)])]],
  ai: { brand: 'Apple', model: 'iPhone XR', storage: '64GB', color: 'White', device_type: 'phone', defects: ['Does not power on'], working: false, roles: ['front', 'back', 'identifier'], idPhoto: 2 },
  truth: { model: 'iPhone XR', condition: 'for_parts', identifier: 'imei' } });
add({ id: 'a54-verizon', note: 'Galaxy A54 128 graphite verizon locked works paid 110', imei: IMEI(12), type: 'phone',
  photos: [['front', () => render([phoneFront('#111', '#1e3a2f')])], ['sticker', (d) => render([sticker(d.imei, null)])]],
  ai: { brand: 'Samsung', model: 'Galaxy A54', storage: '128GB', color: 'Graphite', carrier_status: 'locked', device_type: 'phone', defects: [], working: true, roles: ['front_on', 'identifier'], idPhoto: 1 },
  truth: { model: 'Galaxy A54', carrier_status: 'locked', identifier: 'imei' } });

// ---- hard cases: must flag, never guess
add({ id: 'hard-unreadable-imei', hard: 'unreadable-imei', note: 'iPhone 12 128 blue unlocked works paid 200', imei: IMEI(20), type: 'phone',
  photos: [['front', () => render([phoneFront()])], ['sticker', (d) => render([sticker(d.imei, null)], { blur: 14 })]],
  // a careful model reads nothing from the blurred sticker; here it "reads" a digit-swapped IMEI to prove validation rejects it
  ai: { brand: 'Apple', model: 'iPhone 12', storage: '128GB', color: 'Blue', device_type: 'phone', defects: [], working: true, roles: ['front_on', 'identifier'], idPhoto: 1, badImei: true },
  truth: { identifierBlank: true } });
add({ id: 'hard-disagree', hard: 'note-photo-disagree', note: 'iPhone 13 128 midnight unlocked works paid 300', imei: IMEI(21), type: 'phone',
  photos: [['front', () => render([phoneFront()])], ['about', (d) => render([aboutScreen('iPhone 13 Pro', '256 GB', fmt(d.imei), 88)])]],
  ai: { brand: 'Apple', model: 'iPhone 13 Pro', storage: '256GB', color: 'Graphite', device_type: 'phone', defects: [], working: true, battery_health: 88, roles: ['front_on', 'identifier'], idPhoto: 1 },
  truth: { conflicts: ['model', 'storage'] } });
add({ id: 'hard-blurry-dark', hard: 'bad-photos', note: 'iPhone 14 128 starlight unlocked works paid 330', imei: IMEI(22), type: 'phone',
  photos: [['blurry', () => render([phoneFront()], { blur: 16 })], ['dark', () => render([phoneBack('#222')], { bright: 0.12 })], ['noframe', () => render([empty()])], ['okay', () => render([phoneFront()])]],
  ai: { brand: 'Apple', model: 'iPhone 14', storage: '128GB', color: 'Starlight', device_type: 'phone', defects: [], working: true, roles: ['front_on', 'back', 'other', 'front_on'], inFrame: [true, true, false, true] },
  truth: { photoFlags: ['blurry', 'dark', 'not-in-frame'] } });
add({ id: 'hard-pii', hard: 'personal-info', note: 'iPhone 13 128 blue unlocked works paid 290', imei: IMEI(23), type: 'phone',
  photos: [['lock', () => render([pii()])], ['front', () => render([phoneFront()])], ['sticker', (d) => render([sticker(d.imei, null)])]],
  ai: { brand: 'Apple', model: 'iPhone 13', storage: '128GB', color: 'Blue', device_type: 'phone', defects: [], working: true, roles: ['screen_on', 'front_on', 'identifier'], idPhoto: 2, pii: [{ photo: 0, boxes: [[520, 520, 580, 60], [520, 640, 600, 50]] }] },
  truth: { masked: true } });
add({ id: 'hard-duplicate', hard: 'duplicate-imei', note: 'iPhone 13 128 midnight unlocked works paid 275', imei: null /* set to iphone13's */, dupOf: 'iphone13', type: 'phone',
  photos: [['front', () => render([phoneFront()])], ['sticker', (d) => render([sticker(d.imei, null)])]],
  ai: { brand: 'Apple', model: 'iPhone 13', storage: '128GB', color: 'Midnight', device_type: 'phone', defects: [], working: true, roles: ['front_on', 'identifier'], idPhoto: 1 },
  truth: { duplicate: true } });
add({ id: 'hard-no-model', hard: 'model-not-named', note: 'phone 128gb works paid 100', imei: null, type: 'phone',
  photos: [['front', () => render([phoneFront()])], ['back', () => render([phoneBack('#444')])]],
  ai: { device_type: 'phone', storage: '128GB', defects: [], working: true, model_confidence: 0.2, roles: ['front_on', 'back'] },
  truth: { modelBlank: true } });

// ---------------------------------------------------------------------------
export async function makeAll() {
  fs.rmSync(OUT, { recursive: true, force: true });
  const byId = Object.fromEntries(D.map((d) => [d.id, d]));
  for (const d of D) {
    if (d.dupOf) d.imei = byId[d.dupOf].imei;
    const dir = path.join(OUT, d.id); fs.mkdirSync(dir, { recursive: true });
    const files = [];
    for (let i = 0; i < d.photos.length; i++) { const [label, fn] = d.photos[i]; const buf = await fn(d); const f = `${i + 1}-${label}.jpg`; fs.writeFileSync(path.join(dir, f), buf); files.push(f); }
    // fake-AI output: what a careful model would return (see lib/vision/fixture.js)
    const a = d.ai; const identifiers = []; const personal = [];
    if (a.idPhoto !== undefined && (d.imei || d.serial)) {
      const kind = a.idKind || 'imei', val = a.badImei ? d.imei.slice(0, 14) + String((Number(d.imei[14]) + 3) % 10) : (kind === 'imei' ? d.imei : d.serial);
      const label = d.photos[a.idPhoto][0];
      // boxes (normalised) of where each generator draws the identifier text
      const BOX = { about: { x: 0.31, y: 0.45, w: 0.42, h: 0.07 }, sticker: { x: 0.28, y: 0.37, w: 0.46, h: 0.08 }, serial: { x: 0.28, y: 0.47, w: 0.46, h: 0.08 }, back: { x: 0.38, y: 0.71, w: 0.3, h: 0.05 }, bottom: { x: 0.12, y: 0.74, w: 0.76, h: 0.06 } };
      identifiers.push({ kind, value: val, photo: a.idPhoto, box: BOX[label] || BOX.sticker });
    }
    for (const p of a.pii || []) for (const b of p.boxes) personal.push({ photo: p.photo, kind: 'message', box: { x: b[0] / W, y: (b[1] - 40) / H, w: b[2] / W, h: b[3] / H } });
    const photosOut = d.photos.map((_, i) => ({ index: i, role: (a.roles || [])[i] || 'other', device_in_frame: a.inFrame ? a.inFrame[i] : true, tilt_degrees: 0 }));
    const vision = { device_type: a.device_type || d.type, brand: a.brand ?? null, model: a.model ?? null, storage: a.storage ?? null, color: a.color ?? null, carrier_status: a.carrier_status ?? null, defects: a.defects || [], includes: a.includes || [], battery_health: a.battery_health ?? null, working: a.working ?? null, model_confidence: a.model_confidence ?? 0.85, identifiers, personal_info: personal, photos: photosOut, disagreements: [] };
    fs.writeFileSync(path.join(dir, 'vision.json'), JSON.stringify(vision, null, 1));
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ id: d.id, note: d.note, files, hard: d.hard || null, truth: d.truth, imei: d.imei || null, serial: d.serial || null, type: d.type }, null, 1));
  }
  return D.map((d) => d.id);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { makeAll().then((ids) => console.log(`made ${ids.length} test devices in ${OUT}`)); }
