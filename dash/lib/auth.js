import crypto from 'node:crypto';

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 32);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [alg, saltHex, keyHex] = String(stored || '').split('$');
  if (alg !== 'scrypt') return false;
  const key = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 32);
  const want = Buffer.from(keyHex, 'hex');
  return key.length === want.length && crypto.timingSafeEqual(key, want);
}

export const ROLES = ['staff', 'owner'];
export function can(user, action) {
  if (!user) return false;
  const owner = user.role === 'owner';
  switch (action) {
    case 'drop': case 'edit': case 'view': case 'confirm': return true; // staff and owner
    case 'publish': case 'users': case 'delete': return owner;
    default: return false;
  }
}

/** Simple in-memory login throttle: 8 failures per 10 minutes per key. */
export class Throttle {
  constructor(max = 8, windowMs = 600000) { this.max = max; this.windowMs = windowMs; this.m = new Map(); }
  #prune(k) { const now = Date.now(); const a = (this.m.get(k) || []).filter((t) => now - t < this.windowMs); this.m.set(k, a); return a; }
  blocked(k) { return this.#prune(k).length >= this.max; }
  fail(k) { this.#prune(k).push(Date.now()); }
  reset(k) { this.m.delete(k); }
}
