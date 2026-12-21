// Tracks AI spend in the store so the $5 build cap survives restarts.
export class Spend {
  constructor(store) { this.store = store; }
  get() { return this.store.getKV('spend_usd') || 0; }
  add(usd) { this.store.setKV('spend_usd', Math.round((this.get() + usd) * 1e6) / 1e6); }
}
