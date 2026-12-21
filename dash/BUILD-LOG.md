# Build log (branch `ebay-dash`)

- e2750af core logic, vision layer, eBay layer, pipeline, server, unit tests
- 435dc09 UI, shop page, 18 fixture devices, e2e flow tests
- 67ae49a adapter tests, no-AI local e2e, headless browser tests (phone and desktop)
- docs commit: ASSUMPTIONS, BUILD-LOG, CHECKOUT-PLAN, README, critic pass

## Bugs found by tests and fixed
Bare storage number lost when battery given; "won't turn on" not for-parts; path check swallowed by try/catch; sharp merged chained resizes so masking did nothing; sharp ignored withExif orientation; blur metric flagged flat backs; photo counter double counted; model casing (iPhone xr, XS MAX); test process hang; preview thumbnails blocked by sandbox (now CSS only); favicon 404.

## Not done
Real publish, sandbox, live eBay comps and shop feed, real AI accuracy and cost, Media API pictures, GraphQL path, Part 3 checkout, any deploy.
