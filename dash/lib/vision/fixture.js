// Test double standing in for the AI: returns what a careful model WOULD return for a generated test device,
// read from the sidecar `vision.json` written by scripts/make-fixtures.mjs. It proves the plumbing and the
// flag logic. It says nothing about real model accuracy (that needs a real key).
import { emptyExtraction } from './schema.js';
export class FixtureVision {
  constructor(lookup) { this.lookup = lookup; this.name = 'fixture'; }
  async extract({ note, photos }) {
    const v = this.lookup(photos, note);
    if (v === 'THROW') throw new Error('Anthropic 529: Overloaded (simulated)');
    return { ...emptyExtraction(), ...(v || {}), usage: { in: 0, out: 0, usd: 0 }, provider: this.name };
  }
}
