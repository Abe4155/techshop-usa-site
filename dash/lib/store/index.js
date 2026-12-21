// Storage interface + local implementation (SQLite file + files on disk).
// Swap this module for Postgres + object storage in production (see CHECKOUT/REPORT proposal).
//
// Interface (all sync here, callers should treat as async-capable):
//   users:    createUser, getUserByName, listUsers
//   sessions: createSession, getSession, deleteSession
//   cards:    createCard, getCard, saveCard, listCards, findByIdentifier
//   photos:   putPhoto(cardId, kind, name, buf), getPhoto(cardId, kind, name), deletePhoto
//   log:      appendLog(entry), listLog, getLogForCard   (append-only, private)
//   kv:       getKV, setKV
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export class LocalStore {
  constructor(dataDir) {
    this.dir = dataDir;
    fs.mkdirSync(path.join(dataDir, 'photos'), { recursive: true });
    this.db = new DatabaseSync(path.join(dataDir, 'dash.sqlite'));
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT UNIQUE, role TEXT, pass TEXT, created_at TEXT);
      CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT, expires_at INTEGER);
      CREATE TABLE IF NOT EXISTS cards(id TEXT PRIMARY KEY, status TEXT, created_by TEXT, created_at TEXT, updated_at TEXT, ident TEXT, data TEXT);
      CREATE INDEX IF NOT EXISTS cards_ident ON cards(ident);
      CREATE TABLE IF NOT EXISTS log(seq INTEGER PRIMARY KEY AUTOINCREMENT, card_id TEXT, ident TEXT, at TEXT, kind TEXT, data TEXT);
      CREATE INDEX IF NOT EXISTS log_ident ON log(ident);
      CREATE INDEX IF NOT EXISTS log_card ON log(card_id);
      CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);
    `);
  }
  close() { this.db.close(); }
  id(prefix = '') { return prefix + crypto.randomBytes(8).toString('hex'); }

  // users
  createUser({ name, role, pass }) {
    const id = this.id('u_');
    this.db.prepare('INSERT INTO users VALUES (?,?,?,?,?)').run(id, name, role, pass, new Date().toISOString());
    return { id, name, role };
  }
  getUserByName(name) { return this.db.prepare('SELECT * FROM users WHERE name=?').get(name) || null; }
  getUser(id) { return this.db.prepare('SELECT id,name,role FROM users WHERE id=?').get(id) || null; }
  listUsers() { return this.db.prepare('SELECT id,name,role FROM users').all(); }

  // sessions (token stored hashed)
  createSession(userId, ttlMs = 1000 * 60 * 60 * 24 * 14) {
    const token = crypto.randomBytes(32).toString('hex');
    this.db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(this.#h(token), userId, Date.now() + ttlMs);
    return token;
  }
  getSession(token) {
    if (!token) return null;
    const row = this.db.prepare('SELECT * FROM sessions WHERE token=?').get(this.#h(token));
    if (!row || row.expires_at < Date.now()) return null;
    return this.getUser(row.user_id);
  }
  deleteSession(token) { this.db.prepare('DELETE FROM sessions WHERE token=?').run(this.#h(token)); }
  #h(t) { return crypto.createHash('sha256').update(t).digest('hex'); }

  // cards
  createCard(card) {
    const now = new Date().toISOString();
    const id = card.id || this.id('c_');
    const full = { ...card, id, created_at: now, updated_at: now };
    this.db.prepare('INSERT INTO cards VALUES (?,?,?,?,?,?,?)').run(id, full.status, full.created_by, now, now, null, JSON.stringify(full));
    return full;
  }
  getCard(id) { const r = this.db.prepare('SELECT data FROM cards WHERE id=?').get(id); return r ? JSON.parse(r.data) : null; }
  saveCard(card) {
    card.updated_at = new Date().toISOString();
    const ident = (card.fields?.imei?.value || card.fields?.serial?.value || '') || null;
    this.db.prepare('UPDATE cards SET status=?, updated_at=?, ident=?, data=? WHERE id=?').run(card.status, card.updated_at, ident, JSON.stringify(card), card.id);
    return card;
  }
  listCards({ status } = {}) {
    const rows = status ? this.db.prepare('SELECT data FROM cards WHERE status=? ORDER BY created_at DESC').all(status) : this.db.prepare('SELECT data FROM cards ORDER BY created_at DESC').all();
    return rows.map((r) => JSON.parse(r.data));
  }
  /** Cards (other than excludeId) holding this IMEI/serial, plus log entries for it. */
  findByIdentifier(ident, excludeId) {
    if (!ident) return { cards: [], log: [] };
    const cards = this.db.prepare('SELECT data FROM cards WHERE ident=? AND id<>?').all(ident, excludeId || '').map((r) => JSON.parse(r.data));
    const log = this.db.prepare("SELECT * FROM log WHERE ident=? AND card_id<>?").all(ident, excludeId || '');
    return { cards, log };
  }

  // photos on disk
  #pp(cardId, kind, name) {
    if (!/^[\w-]+$/.test(cardId) || !['orig', 'clean'].includes(kind) || !/^[\w.-]+$/.test(name)) throw new Error('bad photo path');
    return path.join(this.dir, 'photos', cardId, kind, name);
  }
  putPhoto(cardId, kind, name, buf) { const p = this.#pp(cardId, kind, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, buf); }
  getPhoto(cardId, kind, name) { const p = this.#pp(cardId, kind, name); try { return fs.readFileSync(p); } catch { return null; } }
  deletePhoto(cardId, kind, name) { try { fs.unlinkSync(this.#pp(cardId, kind, name)); } catch { /* gone */ } }

  // private log: append only, no update or delete API on purpose
  appendLog({ card_id, ident = null, kind, data }) {
    this.db.prepare('INSERT INTO log(card_id,ident,at,kind,data) VALUES (?,?,?,?,?)').run(card_id, ident, new Date().toISOString(), kind, JSON.stringify(data ?? {}));
  }
  getLogForCard(cardId) { return this.db.prepare('SELECT * FROM log WHERE card_id=? ORDER BY seq').all(cardId).map((r) => ({ ...r, data: JSON.parse(r.data) })); }
  listLog({ kind } = {}) { const rows = kind ? this.db.prepare('SELECT * FROM log WHERE kind=? ORDER BY seq DESC').all(kind) : this.db.prepare('SELECT * FROM log ORDER BY seq DESC').all(); return rows.map((r) => ({ ...r, data: JSON.parse(r.data) })); }

  getKV(k) { const r = this.db.prepare('SELECT v FROM kv WHERE k=?').get(k); return r ? JSON.parse(r.v) : null; }
  setKV(k, v) { this.db.prepare('INSERT INTO kv VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v)); }
}
