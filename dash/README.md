# TechShop Dash

Drop photos plus a note, get a ready-to-review eBay listing. Public shop page at `/shop`.

```
npm install
npm run user -- name role        # staff or owner; prints a one-time password
npm start                        # http://localhost:3000 (see lib/config.js)
npm test                         # unit tests
npm run fixtures && npm run e2e  # 18 fake devices through the real HTTP API
npm run browser                  # headless Chrome, phone and desktop
```

Keys live in `dash/.env.local` (gitignored), names only: `ANTHROPIC_API_KEY`, `EBAY_APP_ID`, `EBAY_CERT_ID`, `EBAY_DEV_ID`, `PUBLISH_MODE`.
Without an Anthropic key the dash uses a local note parser plus macOS OCR and flags every card "AI vision not connected".

## Hosting (your call)
This needs a persistent server. Vercel static hosting cannot run it. Proposal: Postgres (Supabase) plus object storage behind `LocalStore`.

## Later ideas
Sold/ended sync, relisting, wholesale and other channels.
