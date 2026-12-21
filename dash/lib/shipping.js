// Package presets by device type, lithium battery handling, and selling defaults.
export const PACKAGES = {
  phone: { lengthIn: 8, widthIn: 5, depthIn: 3, weightOz: 16, label: 'Small box, 1 lb', est: 5.0 },
  watch: { lengthIn: 6, widthIn: 5, depthIn: 3, weightOz: 8, label: 'Small box, 8 oz', est: 4.5 },
  tablet: { lengthIn: 11, widthIn: 9, depthIn: 3, weightOz: 32, label: 'Medium box, 2 lb', est: 7.5 },
  laptop: { lengthIn: 17, widthIn: 12, depthIn: 4, weightOz: 80, label: 'Large box, 5 lb', est: 14.0 },
  board: { lengthIn: 8, widthIn: 6, depthIn: 2, weightOz: 8, label: 'Padded mailer, 8 oz', est: 4.5 },
  other: { lengthIn: 10, widthIn: 8, depthIn: 4, weightOz: 24, label: 'Medium box, 1.5 lb', est: 7.0 },
};
export const LITHIUM_TYPES = new Set(['phone', 'watch', 'laptop', 'tablet']); // boards ship without the battery

export function shippingFor(type, condition) {
  const pkg = PACKAGES[type] || PACKAGES.other;
  const lithium = LITHIUM_TYPES.has(type);
  return {
    package: pkg,
    lithium,
    service: 'USPS Ground Advantage',
    groundOnly: lithium, // no air-eligible expedited services for lithium battery items
    freeShipping: true,
    note: lithium ? 'Contains a lithium battery: ground service only, no air. Pack so it cannot short or be crushed.' : '',
  };
}

// Built-in defaults. Overwritten per field by what we learn from the live techshop-usa listings (read only).
export const BUILTIN_DEFAULTS = {
  format: 'FixedPriceItem', quantity: 1, listingDuration: 'GTC',
  returns: { accepted: true, days: 14, payer: 'Buyer' },
  bestOffer: false, handlingDays: 1, shippingService: 'USPS Ground Advantage',
  postalCode: null, // learn from live listings (itemLocation); owner must confirm
  country: 'US', currency: 'USD',
  learned: false, learnedFrom: null,
};
