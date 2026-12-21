// Successor to the Trading API: the GraphQL Listing API createListing with options.operationMode = VALIDATE.
// eBay announced the Trading API goes away by 2027-06-30 (developer newsletter Q4 2026). This builds the payload
// from the same listing object. UNVERIFIED against a live account (field names are from eBay's docs summary).
import crypto from 'node:crypto';
import { conditionId } from '../conditions.js';

export function buildCreateListingInput(L, { validate = true } = {}) {
  return {
    idempotencyKey: crypto.createHash('sha256').update(L.sku + L.title + L.price).digest('hex').slice(0, 32),
    marketplace: 'EBAY_US', sku: L.sku,
    options: { operationMode: validate ? 'VALIDATE' : 'PUBLISH' },
    product: {
      title: L.title, description: L.descriptionHtml, categories: { primaryCategoryId: L.categoryId }, imageUrls: L.pictureUrls,
      itemCondition: { conditionId: String(conditionId(L.condition)), conditionDescription: L.conditionDescription },
      aspects: Object.entries(L.specifics).map(([name, value]) => ({ name, values: [value] })),
    },
    listingTerms: { format: 'FIXED_PRICE', price: { value: L.price.toFixed(2), currency: 'USD' }, quantity: 1, bestOfferEnabled: !!L.bestOffer, handlingDays: L.handlingDays },
  };
}
