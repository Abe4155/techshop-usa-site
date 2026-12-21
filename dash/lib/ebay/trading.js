// Trading API: VerifyAddFixedPriceItem / AddFixedPriceItem. Chosen over the Inventory API because listings
// made through the Inventory API cannot be edited in Seller Hub (eBay docs, Dec 2026).
// Auth: OAuth user token in X-EBAY-API-IAF-TOKEN (needs the seller's one-time consent). Never called with
// real tokens in this build: the fake layer (and sandbox when keys exist) are the only targets.
import { conditionId } from '../conditions.js';

export const SITE_ID = '0'; // US
export const COMPAT = '1451';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
// CDATA for description; split any "]]>" inside
const cdata = (s) => `<![CDATA[${String(s).replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;

/** @param {object} L listing payload built by lib/listing.js */
export function buildItemXml(L) {
  const spec = Object.entries(L.specifics).map(([k, v]) => `<NameValueList><Name>${esc(k)}</Name><Value>${esc(v)}</Value></NameValueList>`).join('');
  const pics = L.pictureUrls.map((u) => `<PictureURL>${esc(u)}</PictureURL>`).join('');
  const ship = L.shipping;
  return `<Item>
<Title>${esc(L.title)}</Title>
<Description>${cdata(L.descriptionHtml)}</Description>
<PrimaryCategory><CategoryID>${esc(L.categoryId)}</CategoryID></PrimaryCategory>
<StartPrice currencyID="USD">${L.price.toFixed(2)}</StartPrice>
<ConditionID>${conditionId(L.condition)}</ConditionID>
<ConditionDescription>${esc(L.conditionDescription || '')}</ConditionDescription>
<Country>US</Country><Currency>USD</Currency>
<DispatchTimeMax>${L.handlingDays}</DispatchTimeMax>
<ListingDuration>GTC</ListingDuration><ListingType>FixedPriceItem</ListingType>
<Quantity>1</Quantity>
${L.postalCode ? `<PostalCode>${esc(L.postalCode)}</PostalCode>` : ''}
<SKU>${esc(L.sku)}</SKU>
<PictureDetails>${pics}</PictureDetails>
<ItemSpecifics>${spec}</ItemSpecifics>
${L.bestOffer ? '<BestOfferDetails><BestOfferEnabled>true</BestOfferEnabled></BestOfferDetails>' : ''}
<ReturnPolicy><ReturnsAcceptedOption>ReturnsAccepted</ReturnsAcceptedOption><ReturnsWithinOption>Days_14</ReturnsWithinOption><ShippingCostPaidByOption>Buyer</ShippingCostPaidByOption></ReturnPolicy>
<ShippingDetails><ShippingType>Flat</ShippingType><ShippingServiceOptions><ShippingServicePriority>1</ShippingServicePriority><ShippingService>USPSGroundAdvantage</ShippingService><ShippingServiceCost currencyID="USD">0.00</ShippingServiceCost><FreeShipping>${ship.freeShipping}</FreeShipping></ShippingServiceOptions></ShippingDetails>
<ShipToLocations>US</ShipToLocations>
<ShippingPackageDetails><PackageDepth unit="inches">${ship.package.depthIn}</PackageDepth><PackageLength unit="inches">${ship.package.lengthIn}</PackageLength><PackageWidth unit="inches">${ship.package.widthIn}</PackageWidth><WeightMajor unit="lbs">${Math.floor(ship.package.weightOz / 16)}</WeightMajor><WeightMinor unit="oz">${ship.package.weightOz % 16}</WeightMinor></ShippingPackageDetails>
</Item>`;
}

export function buildRequest(call, L) {
  return `<?xml version="1.0" encoding="utf-8"?><${call}Request xmlns="urn:ebay:apis:eBLBaseComponents"><ErrorLanguage>en_US</ErrorLanguage><WarningLevel>High</WarningLevel>${buildItemXml(L)}</${call}Request>`;
}

/** Parse the bits we need from a Trading response (Ack, Errors, Fees, ItemID). Documented response shape. */
export function parseResponse(xml) {
  const ack = (xml.match(/<Ack>(\w+)<\/Ack>/) || [])[1] || 'Failure';
  const errors = [...xml.matchAll(/<Errors>([\s\S]*?)<\/Errors>/g)].map((m) => ({
    code: (m[1].match(/<ErrorCode>(\d+)<\/ErrorCode>/) || [])[1], severity: (m[1].match(/<SeverityCode>(\w+)<\/SeverityCode>/) || [])[1],
    short: (m[1].match(/<ShortMessage>([\s\S]*?)<\/ShortMessage>/) || [])[1], long: (m[1].match(/<LongMessage>([\s\S]*?)<\/LongMessage>/) || [])[1],
  }));
  const fees = [...xml.matchAll(/<Fee>\s*<Name>([^<]+)<\/Name>\s*<Fee currencyID="USD">([\d.]+)<\/Fee>/g)].map((m) => ({ name: m[1], amount: Number(m[2]) }));
  return { ack, errors, fees, itemId: (xml.match(/<ItemID>(\d+)<\/ItemID>/) || [])[1] || null };
}

/** Plain-words translation of the eBay errors we expect. */
export function explainError(e) {
  const known = {
    21916664: 'The category needs an item specific that is missing.', 21919303: 'A required item specific is missing.',
    21916587: 'The title is too long (80 characters max).', 21916635: 'The description has content eBay does not allow.',
    931: 'eBay says the connection token is not valid. Reconnect the eBay account.', 932: 'The eBay connection token expired. Reconnect the eBay account.',
    240: 'eBay rejected the listing content. See the details.', 87: 'The condition is not allowed in this category.',
  };
  return known[e.code] || e.long || e.short || 'eBay rejected the listing.';
}

export class TradingClient {
  /** @param {{endpoint:string, token:string, devId:string, appId:string, certId:string, fetchImpl?:Function}} o */
  constructor(o) { Object.assign(this, o); this.fetch = o.fetchImpl || fetch; }
  async call(name, L) {
    const r = await this.fetch(this.endpoint, { method: 'POST', headers: { 'content-type': 'text/xml', 'X-EBAY-API-COMPATIBILITY-LEVEL': COMPAT, 'X-EBAY-API-CALL-NAME': name, 'X-EBAY-API-SITEID': SITE_ID, 'X-EBAY-API-IAF-TOKEN': this.token, 'X-EBAY-API-DEV-NAME': this.devId, 'X-EBAY-API-APP-NAME': this.appId, 'X-EBAY-API-CERT-NAME': this.certId }, body: buildRequest(name.replace(/^/, ''), L) });
    return parseResponse(await r.text());
  }
  verify(L) { return this.call('VerifyAddFixedPriceItem', L); }
  add(L) { return this.call('AddFixedPriceItem', L); }
}
export const ENDPOINTS = { sandbox: 'https://api.sandbox.ebay.com/ws/api.dll', production: 'https://api.ebay.com/ws/api.dll' };

/** Fake Trading layer: validates like eBay would (title length, required specifics, condition) and returns documented Ack/Fees XML. */
export class FakeTrading {
  constructor({ requiredByCategory = {}, failNext = null } = {}) { this.required = requiredByCategory; this.failNext = failNext; this.items = new Map(); this.calls = []; }
  #validate(L) {
    const errs = [];
    if (this.failNext) { const f = this.failNext; this.failNext = null; errs.push(f); return errs; }
    if (L.title.length > 80) errs.push({ code: 21916587, short: 'Title too long', long: 'The title is too long.' });
    for (const k of this.required[L.categoryId] || []) if (!L.specifics[k]) errs.push({ code: 21919303, short: 'Missing item specific', long: `The item specific ${k} is missing.` });
    if (L.pictureUrls.length < 1) errs.push({ code: 240, short: 'Picture required', long: 'At least one picture is required.' });
    if (!(L.price > 0)) errs.push({ code: 240, short: 'Price', long: 'StartPrice must be greater than zero.' });
    return errs;
  }
  #xml(call, errs, extra = '') {
    const e = errs.map((x) => `<Errors><ShortMessage>${esc(x.short)}</ShortMessage><LongMessage>${esc(x.long)}</LongMessage><ErrorCode>${x.code}</ErrorCode><SeverityCode>Error</SeverityCode></Errors>`).join('');
    return `<?xml version="1.0" encoding="UTF-8"?><${call}Response xmlns="urn:ebay:apis:eBLBaseComponents"><Ack>${errs.length ? 'Failure' : 'Success'}</Ack>${e}${errs.length ? '' : extra}</${call}Response>`;
  }
  async verify(L) { this.calls.push('verify'); const errs = this.#validate(L); return parseResponse(this.#xml('VerifyAddFixedPriceItem', errs, '<Fees><Fee><Name>InsertionFee</Name><Fee currencyID="USD">0.00</Fee></Fee><Fee><Name>ListingFee</Name><Fee currencyID="USD">0.00</Fee></Fee></Fees>')); }
  async add(L) {
    this.calls.push('add'); const errs = this.#validate(L);
    const id = String(110000000000 + this.items.size + 1);
    if (!errs.length) this.items.set(id, L);
    return parseResponse(this.#xml('AddFixedPriceItem', errs, `<ItemID>${id}</ItemID><Fees><Fee><Name>InsertionFee</Name><Fee currencyID="USD">0.00</Fee></Fee></Fees>`));
  }
}

// NOTE (research, Dec 2026): UploadSiteHostedPictures was decommissioned (Trading release 1489). Pictures must be
// hosted via the Media API (createImageFromFile / createImageFromUrl) - see lib/ebay/pictures.js.
// NOTE: eBay says ALL Trading API calls are decommissioned by 2027-06-30. lib/ebay/listing-gql.js holds the successor payload.
