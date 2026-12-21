import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalStore } from '../../lib/store/index.js';
export const tmpStore = () => new LocalStore(fs.mkdtempSync(path.join(os.tmpdir(), 'dash-test-')));
export const FIX = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'fixtures', 'out');
export const hasFixtures = () => fs.existsSync(path.join(FIX, 'iphone13', 'meta.json'));
export const readFix = (id, file) => fs.readFileSync(path.join(FIX, id, file));
export const meta = (id) => JSON.parse(fs.readFileSync(path.join(FIX, id, 'meta.json'), 'utf8'));
