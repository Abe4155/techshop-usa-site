// IMEI / serial helpers. Never invents values: everything here validates or extracts.

export function luhnValid(digits) {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0, dbl = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d; dbl = !dbl;
  }
  return sum % 10 === 0;
}

/** Normalise a candidate string: drop spaces, dashes, slashes. */
export function normalizeDigits(s) { return String(s || '').replace(/[\s\-./]/g, ''); }

/** Validate an IMEI: 15 digits + Luhn. (14 digits = IMEI without check digit: not accepted.) */
export function validateImei(raw) {
  const v = normalizeDigits(raw);
  if (!/^\d{15}$/.test(v)) return { ok: false, value: v, reason: /^\d{14}$/.test(v) ? 'only 14 digits (check digit missing)' : 'IMEI must be exactly 15 digits' };
  if (!luhnValid(v)) return { ok: false, value: v, reason: 'check digit fails (a digit was misread or mistyped)' };
  return { ok: true, value: v };
}

/** MEID: 14 hex chars. Accepted as an identifier, no checksum enforced. */
export function validateMeid(raw) {
  const v = String(raw || '').replace(/[\s\-]/g, '').toUpperCase();
  return /^[0-9A-F]{14}$/.test(v) && /[A-F]/.test(v) ? { ok: true, value: v } : { ok: false, value: v };
}

/** Serial sanity: 8 to 14 alphanumerics, mixed or digits, not all the same char. Apple serials are 10-12. */
export function validateSerial(raw) {
  const v = String(raw || '').replace(/[\s\-]/g, '').toUpperCase();
  if (!/^[A-Z0-9]{8,14}$/.test(v)) return { ok: false, value: v, reason: 'serial must be 8 to 14 letters/digits' };
  if (/^(.)\1+$/.test(v)) return { ok: false, value: v, reason: 'serial looks like filler' };
  if (/^\d{15}$/.test(v)) return { ok: false, value: v, reason: 'that is an IMEI shape, not a serial' };
  return { ok: true, value: v };
}

/** Pull every IMEI-shaped candidate out of free text (note or OCR text). Returns valid and invalid ones. */
export function extractImeiCandidates(text) {
  const out = [];
  const seen = new Set();
  const re = /(?<![\d])(\d[\d \-]{13,20}\d)(?![\d])/g;
  for (const m of String(text || '').matchAll(re)) {
    const v = normalizeDigits(m[1]);
    if (v.length < 14 || v.length > 16 || seen.has(v)) continue;
    seen.add(v);
    out.push({ ...validateImei(v), raw: m[1] });
  }
  return out;
}

/** Mask all but the last 4 characters (for logs and public text). */
export function maskId(v) { const s = String(v || ''); return s.length <= 4 ? '****' : '*'.repeat(s.length - 4) + s.slice(-4); }
