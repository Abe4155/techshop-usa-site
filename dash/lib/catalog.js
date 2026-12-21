// Device catalog: type, category, required item specifics. Category ids are the well-known eBay US leaf
// categories (see ASSUMPTIONS.md); when Taxonomy API keys are present the dash re-checks them live.
export const CATEGORIES = {
  phone: { id: '9355', name: 'Cell Phones & Smartphones', required: ['Brand', 'Model', 'Storage Capacity', 'Color', 'Network', 'Operating System'] },
  watch: { id: '178893', name: 'Smart Watches', required: ['Brand', 'Model', 'Case Size', 'Color', 'Operating System'] },
  tablet: { id: '171485', name: 'iPads, Tablets & eReaders', required: ['Brand', 'Model', 'Storage Capacity', 'Color', 'Connectivity'] },
  laptop: { id: '111422', name: 'Apple Laptops', required: ['Brand', 'Model', 'Processor', 'Screen Size', 'Storage Capacity', 'RAM Size'] },
  laptop_other: { id: '177', name: 'PC Laptops & Netbooks', required: ['Brand', 'Model', 'Processor', 'Screen Size', 'Storage Capacity', 'RAM Size'] },
  board: { id: '43304', name: 'Cell Phone & Smartphone Parts', required: ['Brand', 'Model', 'Type', 'Compatible Model'] },
  other: { id: '9355', name: 'Cell Phones & Smartphones', required: ['Brand', 'Model'] },
};

const IPHONE = /\b(?:iphone\s*)?(1[0-9]|[5-9]|xs|xr|x|se)(?:\s*(pro\s*max|pro|plus|max|mini|e))?\b/i;

/** Detect device model from free text. Returns {brand, model, type, inferred:boolean} or null. */
export function detectModel(text) {
  const t = ` ${String(text || '')} `.replace(/\s+/g, ' ');
  let m;
  if ((m = t.match(/\bapple\s*watch\s*(ultra\s*\d?|series\s*(\d+)|s(\d+)|se(?:\s*\d)?)?/i)) || (m = t.match(/\b(ultra\s*\d?|series\s*\d+)\s*(?:apple\s*)?watch\b/i))) {
    const tag = (m[1] || '').replace(/^s(\d+)$/i, 'Series $1').replace(/^series\s*/i, 'Series ').replace(/\s+/g, ' ').trim();
    return { brand: 'Apple', model: `Apple Watch${tag ? ' ' + tag.replace(/\b\w/g, (c) => c.toUpperCase()) : ''}`, type: 'watch', inferred: false };
  }
  if ((m = t.match(/\bmac\s*book\s*(air|pro)?\b(?:[^.,;]{0,25}?\b(m[1-9]\d?(?:\s*(?:pro|max))?)\b)?/i))) {
    const kind = m[1] ? ` ${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()}` : '';
    const chip = m[2] ? ` ${m[2].toUpperCase()}` : '';
    const size = (t.match(/\b(1[1-6](?:\.\d)?)\s*(?:"|inch|in\b)/i) || [])[1];
    return { brand: 'Apple', model: `MacBook${kind}${chip}${size ? ' ' + size + '"' : ''}`.trim(), type: 'laptop', inferred: false };
  }
  if ((m = t.match(/\b(thinkpad|latitude|elitebook|probook|xps|inspiron|chromebook|surface laptop|zenbook|swift)\s*([a-z]?\d{2,4}[a-z]?)?\b/i))) {
    const brand = { thinkpad: 'Lenovo', latitude: 'Dell', xps: 'Dell', inspiron: 'Dell', elitebook: 'HP', probook: 'HP', chromebook: 'Google', 'surface laptop': 'Microsoft', zenbook: 'ASUS', swift: 'Acer' }[m[1].toLowerCase()] || '';
    return { brand, model: `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()}${m[2] ? ' ' + m[2].toUpperCase() : ''}`, type: 'laptop_other', inferred: false };
  }
  if ((m = t.match(/\bipad\s*(pro|air|mini)?\s*(\d{1,2}(?:th|st|nd|rd)?\s*gen(?:eration)?|\d{1,2}(?:\.\d)?\s*(?:"|inch|in\b))?/i))) {
    const kind = m[1] ? ` ${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()}` : '';
    const extra = m[2] ? ' ' + m[2].replace(/\s+/g, ' ').trim() : '';
    return { brand: 'Apple', model: `iPad${kind}${extra}`, type: 'tablet', inferred: false };
  }
  if ((m = t.match(/\b(?:samsung\s*)?galaxy\s*(tab\s*[a-z]?\d+[a-z+]*|s\d{1,2}(?:\s*(?:ultra|plus|\+|fe))?|z\s*(?:flip|fold)\s*\d?|note\s*\d+|a\d{2})\b/i))) {
    const model = 'Galaxy ' + m[1].replace(/\s+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).replace('+', ' Plus').replace(/\s+/g, ' ').trim();
    return { brand: 'Samsung', model, type: /tab/i.test(m[1]) ? 'tablet' : 'phone', inferred: false };
  }
  if ((m = t.match(/\bpixel\s*(\d{1,2})\s*(pro xl|pro fold|pro|xl|a)?\b/i))) {
    return { brand: 'Google', model: `Pixel ${m[1]}${m[2] ? ' ' + m[2].replace(/\b\w/g, (c) => c.toUpperCase()) : ''}`, type: 'phone', inferred: false };
  }
  if ((m = t.match(/\biphone\s*(1[0-9]|[5-9]|xs max|xs|xr|x|se)(?:\s*(pro\s*max|pro|plus|max|mini|e|air))?/i))) {
    const model = `iPhone ${m[1].toUpperCase() === m[1] || /^\d/.test(m[1]) ? m[1] : m[1]}${m[2] ? ' ' + m[2].replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\s+/g, ' ') : ''}`.replace('Xs', 'XS').replace('Xr', 'XR');
    return { brand: 'Apple', model: model.replace(/\bse\b/i, 'SE'), type: 'phone', inferred: false };
  }
  // bare "14 pro 256": the note never says iPhone. Guess Apple but mark inferred.
  if ((m = t.match(/(?:^|[\s,])(1[0-9])\s*(pro\s*max|pro|plus|mini)\b/i)) || (m = t.match(/(?:^|[\s,])(1[0-9])\s+(?=\d{2,3}\s*(?:gb|g)\b)/i))) {
    return { brand: 'Apple', model: `iPhone ${m[1]}${m[2] ? ' ' + m[2].replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\s+/g, ' ') : ''}`, type: 'phone', inferred: true };
  }
  return null;
}

export function categoryFor(type, brand) {
  if (type === 'laptop' && brand && brand !== 'Apple') return CATEGORIES.laptop_other;
  return CATEGORIES[type] || CATEGORIES.other;
}

export const COLORS = ['space black', 'space gray', 'space grey', 'midnight', 'starlight', 'sierra blue', 'alpine green', 'graphite', 'pacific blue', 'deep purple', 'natural titanium', 'blue titanium', 'white titanium', 'black titanium', 'desert titanium', 'rose gold', 'jet black', 'phantom black', 'phantom silver', 'black', 'white', 'silver', 'gray', 'grey', 'gold', 'blue', 'green', 'red', 'purple', 'pink', 'yellow', 'orange', 'titanium', 'cream', 'lavender', 'graphite'];

export const CARRIERS = { att: 'AT&T', 'at&t': 'AT&T', verizon: 'Verizon', tmobile: 'T-Mobile', 't-mobile': 'T-Mobile', sprint: 'Sprint', metro: 'Metro by T-Mobile', cricket: 'Cricket', boost: 'Boost Mobile', 'us cellular': 'US Cellular' };

export const KNOWN_STORAGE = [16, 32, 64, 128, 256, 512, 1024, 2048];
