// Usage: node scripts/user.mjs add <name> <staff|owner>   -> prints a generated password ONCE
//        node scripts/user.mjs list
import crypto from 'node:crypto';
import { loadConfig } from '../lib/config.js';
import { LocalStore } from '../lib/store/index.js';
import { hashPassword } from '../lib/auth.js';
const [cmd, name, role] = process.argv.slice(2);
const store = new LocalStore(loadConfig().dataDir);
if (cmd === 'add' && name && ['staff', 'owner'].includes(role)) {
  const pw = crypto.randomBytes(9).toString('base64url');
  store.createUser({ name, role, pass: hashPassword(pw) });
  console.log(`created ${role} "${name}". Password (shown once): ${pw}`);
} else if (cmd === 'list') console.log(store.listUsers());
else console.log('usage: user.mjs add <name> <staff|owner> | list');
