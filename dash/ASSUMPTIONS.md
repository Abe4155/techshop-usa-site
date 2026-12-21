# Assumptions (TechShop Dash)

Every call I made without asking. Change any of them and tell me.

## Environment
- The keys named `ANTHROPIC_API_KEY`, `EBAY_APP_ID`, `EBAY_CERT_ID` exist in `itequipmentbuyer-site/.env.local` but are **empty**. So no live AI or eBay call was made. Real values go in `dash/.env.local` (gitignored).
- You denied ebay.com in the browser, so no live listings, photos or comps were pulled. Samples are synthetic.
- No sandbox keys exist. Sandbox run not done.

## Product
- Local server on Node 26 (`node:http`, `node:sqlite`, `sharp`). No framework, no new paid service.
- Storage: SQLite plus photo files in `dash/data/` behind the `LocalStore` interface. Real hosting is your call (see README).
- Roles: `staff` drops and edits, `owner` publishes. Users made with `npm run user`; a one-time password is printed.
- Publish is **off** (`PUBLISH_MODE=off`). `fake` and `sandbox` exist. `production` also needs `ALLOW_REAL_PUBLISH=yes` and a user token, and I never enabled it.
- Conditions limited to New, Open box, Used, For parts or not working. No Refurbished.
- Fees: 13.6% plus $0.40 per order (Cell Phones, no Store). Other categories are unconfirmed; profit is an estimate.
- Price suggestion: about 97% of the median of **active** listings, ending .99, with accessory, parts and lot listings removed. Labelled "active listings". No sold data.
- Defaults: fixed price, qty 1, 14 day returns, USPS Ground Advantage with "ground only" for lithium items. `Days_14` is being deprecated in some categories on eBay (risk).
- No watermark. eBay bans watermarks, added text and borders. Masking is pixelation only.
- Identifier photos are kept out of the public photo set. Unmasked originals stay in the private log only.
- AI: `claude-haiku-5-5` chosen from the docs on price. Not measured on real photos. Cap $5 enforced in code.
- Photo hosting for a real publish needs the Media API. Written but unverified.
- Trading API is announced to end 2027-06-30. The GraphQL `createListing` path is written but unverified, and I could not confirm those listings stay editable in Seller Hub.
- Shop page uses the Browse API with client credentials. Whether production Browse needs extra approval is unconfirmed.
