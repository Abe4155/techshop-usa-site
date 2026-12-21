// Local vision fallback: Apple Vision OCR (macOS) + the note parser. No AI, no cost, no network.
// It can read printed IMEI/serial text and settings screens. It cannot judge what a device looks like,
// so every photo-derived appearance field stays empty and the card is flagged for review.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT } from '../config.js';
import { emptyExtraction } from './schema.js';
import { extractImeiCandidates } from '../imei.js';
import { detectModel } from '../catalog.js';

const run = promisify(execFile);
export const OCR_BIN = path.join(ROOT, 'bin', 'ocr');
export const ocrAvailable = () => process.platform === 'darwin' && fs.existsSync(OCR_BIN);

export async function ocr(buf) {
  const tmp = path.join(os.tmpdir(), `dash-ocr-${process.pid}-${Math.random().toString(36).slice(2)}.jpg`);
  fs.writeFileSync(tmp, buf);
  try { const { stdout } = await run(OCR_BIN, [tmp], { maxBuffer: 20e6, timeout: 60000 }); return JSON.parse(stdout || '[]'); }
  finally { fs.rmSync(tmp, { force: true }); }
}

const PII = [[/[\w.+-]+@[\w-]+\.[\w.-]+/, 'email'], [/\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/, 'phone'], [/\b(?:message|imessage|from|apple id|icloud|signed in)\b/i, 'account']];

export class LocalVision {
  constructor() { this.name = 'local-ocr'; }
  async extract({ photos }) {
    const out = emptyExtraction(); out.provider = this.name;
    for (let i = 0; i < photos.length; i++) {
      const lines = ocrAvailable() ? await ocr(photos[i].buf) : [];
      const text = lines.map((l) => l.text).join('\n');
      let role = 'other';
      lines.forEach((l, li) => {
        // IMEI/serial: take the number on the same line or the next line after a label
        const lbl = /imei|meid|serial|s\/n/i.test(l.text);
        const nearby = [l.text, lines[li + 1]?.text || ''].join(' ');
        for (const c of extractImeiCandidates(l.text)) out.identifiers.push({ kind: 'imei', value: c.value, photo: i, box: { x: l.x, y: l.y, w: l.w, h: l.h }, valid: c.ok });
        if (lbl && /serial|s\/n/i.test(l.text)) {
          const s = nearby.match(/(?:serial(?:\s*(?:number|no\.?))?|s\/n)\s*[:#]?\s*([A-Z0-9]{8,14})\b/i) || (lines[li + 1]?.text || '').match(/^\s*([A-Z0-9]{8,14})\s*$/);
          if (s) out.identifiers.push({ kind: 'serial', value: s[1].toUpperCase(), photo: i, box: { x: l.x, y: l.y, w: Math.max(l.w, lines[li + 1]?.w || 0), h: l.h * 2 } });
        }
        for (const [re, kind] of PII) if (re.test(l.text) && !/imei|serial/i.test(l.text)) out.personal_info.push({ photo: i, kind, box: { x: l.x, y: l.y, w: l.w, h: l.h } });
      });
      if (out.identifiers.some((x) => x.photo === i)) role = 'identifier';
      const m = detectModel(text.replace(/model\s*name/i, ''));
      if (m && /model\s*name|about/i.test(text)) { out.model = out.model || m.model; out.brand = out.brand || m.brand; out.device_type = out.device_type || m.type; }
      const cap = text.match(/capacity\s*[:\n ]*\s*(\d{2,4})\s*(GB|TB)/i); if (cap) out.storage = out.storage || `${cap[1]}${cap[2].toUpperCase()}`;
      const bh = text.match(/maximum\s*capacity\s*[:\n ]*\s*(\d{2,3})\s*%/i); if (bh) out.battery_health = Number(bh[1]);
      out.photos.push({ index: i, role, device_in_frame: null, tilt_degrees: 0 });
    }
    // de-duplicate identifiers (same value on several lines)
    const seen = new Set(); out.identifiers = out.identifiers.filter((x) => { const k = x.kind + x.value; if (seen.has(k)) return false; seen.add(k); return true; });
    return out;
  }
}
