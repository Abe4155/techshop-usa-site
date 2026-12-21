// Central config. Secrets are read by NAME from process.env, or (dev only) from
// dash/.env.local. Values are never logged or returned by any API.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadDotenv(file) {
  const out = {};
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m || line.trim().startsWith('#')) continue;
      out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch { /* no file */ }
  return out;
}

export function loadConfig(overrides = {}) {
  const dot = loadDotenv(path.join(ROOT, '.env.local'));
  const env = { ...dot, ...process.env, ...overrides };
  const dataDir = env.DASH_DATA_DIR || path.join(ROOT, 'data');
  return {
    env,
    dataDir,
    port: Number(env.PORT || 4177),
    // off = verify on the fake layer only, Publish refused. fake = full flow on fake layer.
    // sandbox = eBay sandbox. production = real (needs ALLOW_REAL_PUBLISH=yes AND a user token).
    publishMode: env.PUBLISH_MODE || 'off',
    allowRealPublish: env.ALLOW_REAL_PUBLISH === 'yes',
    // vision provider: auto | anthropic | local | fixture
    visionProvider: env.VISION_PROVIDER || 'auto',
    anthropicModel: env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
    // fake eBay layer for comps/taxonomy/shop when no keys: auto | fake | live
    ebayData: env.EBAY_DATA || 'auto',
    sellerName: env.EBAY_SELLER || 'techshop-usa',
    spendCapUsd: Number(env.SPEND_CAP_USD || 5),
    has: {
      anthropic: !!(env.ANTHROPIC_API_KEY || '').trim(),
      ebayApp: !!((env.EBAY_APP_ID || '').trim() && (env.EBAY_CERT_ID || '').trim()),
      ebayUserToken: !!(env.EBAY_USER_TOKEN || '').trim(),
      ebayDev: !!(env.EBAY_DEV_ID || '').trim(),
      sandbox: !!((env.EBAY_SANDBOX_APP_ID || '').trim() && (env.EBAY_SANDBOX_CERT_ID || '').trim()),
    },
    secret: (name) => (env[name] || '').trim(), // only for in-process use
  };
}
