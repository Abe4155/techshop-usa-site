// Deterministic parser for the short note ("14 Pro 256 unlocked, cracked back, works, battery 86, paid 310").
// It is the cross-check for the vision model, and the whole extractor when no AI key exists.
import { detectModel, COLORS, CARRIERS, KNOWN_STORAGE } from './catalog.js';
import { extractImeiCandidates } from './imei.js';

const DEFECT_PATTERNS = [
  [/cracked\s+(?:back|rear)(?:\s*glass)?|back\s*glass\s*(?:is\s*)?(?:cracked|broken)|broken\s+back/i, 'Cracked back glass'],
  [/cracked\s+(?:screen|front|glass|lcd|display)|(?:screen|display)\s*(?:is\s*)?(?:cracked|broken)|broken\s+screen/i, 'Cracked screen'],
  [/cracked\s+camera\s*lens|camera\s*lens\s*(?:is\s*)?cracked/i, 'Cracked camera lens'],
  [/no\s*face\s*id|face\s*id\s*(?:not working|broken|(?:doesn'?t|does not) work)/i, 'Face ID not working'],
  [/(?:bad|weak|low|service)\s*battery|battery\s*service/i, 'Battery needs service'],
  [/burn[- ]?in|screen\s*burn/i, 'Screen burn-in'],
  [/lines?\s*on\s*(?:the\s*)?(?:screen|display)|dead\s*pixels?|green\s*line|pink\s*line/i, 'Display lines or dead pixels'],
  [/(?:won'?t|will not|doesn'?t|does not)\s*charge|charging\s*port\s*(?:bad|broken|issue)/i, 'Does not charge'],
  [/no\s*(?:power|signal|service)|(?:won'?t|will not|doesn'?t|does not)\s*(?:turn|power)\s*on|dead\b/i, 'Does not power on'],
  [/dent(?:s|ed)?\b|bent\s*frame|bent\b/i, 'Dented or bent frame'],
  [/heavy\s*scratch(?:es)?|deep\s*scratch(?:es)?/i, 'Heavy scratches'],
  [/water\s*damage|liquid\s*damage/i, 'Water damage'],
  [/activation\s*lock(?:ed)?|icloud\s*lock(?:ed)?|mdm\b/i, 'Activation locked'],
  [/bad\s*(?:logic\s*)?board|board\s*(?:is\s*)?(?:bad|dead)|(?:no\s*)?(?:bootloop|boot loop|stuck on (?:apple )?logo)/i, 'Board fault'],
  [/speaker\s*(?:bad|broken|not working)|no\s*sound/i, 'Speaker not working'],
  [/mic(?:rophone)?\s*(?:bad|broken|not working)/i, 'Microphone not working'],
  [/(?:back\s*)?camera\s*(?:bad|broken|not working|blurry)/i, 'Camera not working'],
];

const INCLUDE_PATTERNS = [
  [/\bcharger\b|\bbrick\b|\bpower adapter\b|\bmagsafe\b/i, 'Charger'], [/\bcable\b|\bcord\b|\busb-?c cable\b/i, 'Cable'],
  [/\boriginal box\b|\bwith box\b|\bin box\b|\bbox\b(?!\s*only)/i, 'Original box'], [/\bcase\b/i, 'Case'],
  [/\bband\b|\bstrap\b/i, 'Band'], [/\bsim\s*tool\b|\bsim ejector\b/i, 'SIM tool'], [/\bpencil\b/i, 'Apple Pencil'], [/\bkeyboard\b/i, 'Keyboard'],
];

export function parseNote(note) {
  const t = String(note || '');
  const out = { raw: t, confidence: {} };
  const set = (k, v, c = 0.9) => { out[k] = v; out.confidence[k] = c; };

  const m = detectModel(t);
  if (m) { set('brand', m.brand, m.inferred ? 0.55 : 0.92); set('model', m.model, m.inferred ? 0.6 : 0.92); out.device_type = m.type; out.confidence.device_type = 0.9; if (m.inferred) out.inferred_brand = true; }

  let s = t.match(/(\d{1,4})\s*(tb|gb|g)\b/i);
  if (s) { let n = Number(s[1]); if (/tb/i.test(s[2])) n *= 1024; if (KNOWN_STORAGE.includes(n)) set('storage', n >= 1024 ? `${n / 1024}TB` : `${n}GB`, 0.92); }
  else if (m && (s = t.replace(/\b(?:battery(?:\s*health)?|bh|batt|paid|cost|bought)\s*\$?\d+/gi, ' ').match(/\b(64|128|256|512|1024)\b(?!\s*%)/))) set('storage', `${s[1]}GB`, 0.6);

  const low = t.toLowerCase();
  const color = COLORS.filter((c) => new RegExp(`\\b${c}\\b`).test(low)).sort((a, b) => b.length - a.length)[0];
  if (color) set('color', color.replace(/\b\w/g, (c) => c.toUpperCase()).replace('Grey', 'Gray'), 0.9);

  if (/factory\s*unlocked|\bunlocked\b|\bcarrier\s*free\b|\bfully\s*unlocked\b/i.test(t) && !/\bnot\s*unlocked\b/i.test(t)) set('carrier_status', 'unlocked', 0.92);
  else if (/(?:carrier\s*)?locked\b|\bat&t\b|\bverizon\b|\bt-?mobile\b|\bsprint\b|\bmetro\b|\bcricket\b/i.test(t) && !/icloud|activation/i.test(t)) {
    set('carrier_status', 'locked', 0.85);
    const c = Object.keys(CARRIERS).find((k) => new RegExp(`\\b${k.replace('&', '&')}\\b`, 'i').test(t));
    if (c) set('carrier', CARRIERS[c], 0.85);
  }

  const b = t.match(/\b(?:battery(?:\s*health)?|bh|batt)\s*(?:is|at|:)?\s*(\d{2,3})\s*%?|\b(\d{2,3})\s*%\s*(?:battery|bh|health)/i);
  if (b) { const v = Number(b[1] || b[2]); if (v >= 30 && v <= 100) set('battery_health', v, 0.92); }

  const cost = t.match(/\b(?:paid|cost|bought(?:\s*for)?|bought at|purchase[d]?(?:\s*for)?|buy(?:\s*in)?)\s*(?:me\s*)?\$?\s*(\d{1,5}(?:\.\d{1,2})?)/i) || t.match(/\$\s*(\d{1,5}(?:\.\d{1,2})?)\s*(?:paid|cost)/i);
  if (cost) set('cost', Number(cost[1]), 0.9);

  const defects = DEFECT_PATTERNS.filter(([re]) => re.test(t)).map(([, d]) => d);
  if (defects.length) set('defects', [...new Set(defects)], 0.88);

  const incl = INCLUDE_PATTERNS.filter(([re]) => re.test(t)).map(([, d]) => d);
  if (incl.length) set('includes', incl, 0.8);

  const dead = /\b(?:won'?t|will not|doesn'?t|does not)\s*(?:turn|power)\s*on\b|\bdead\b|\bno power\b|for parts|not working|\bbad board\b|logic board/i.test(t);
  if (dead) set('working', false, 0.9);
  else if (/\bworks?\b|\bworking\b|\btested\b|\bfully functional\b|\ball good\b/i.test(t)) set('working', true, 0.85);

  if (/logic\s*board|motherboard|board only|\bmlb\b/i.test(t)) { out.device_type = 'board'; out.confidence.device_type = 0.9; }

  if (dead || /for parts|not working|logic board|mdm|activation lock|icloud lock|bad board|dead/i.test(t)) set('condition', 'for_parts', 0.85);
  else if (/open[- ]box/i.test(t)) set('condition', 'open_box', 0.85);
  else if (/\bbrand new\b|\bsealed\b|\bnew in box\b|\bnib\b/i.test(t)) set('condition', 'new', 0.85);
  else if (t.trim()) set('condition', 'used', 0.7);

  out.imei_candidates = extractImeiCandidates(t);
  const ser = t.match(/\b(?:serial|sn|s\/n)\s*(?:#|:|is)?\s*([A-Z0-9]{8,14})\b/i);
  if (ser) out.serial = ser[1].toUpperCase();
  return out;
}
