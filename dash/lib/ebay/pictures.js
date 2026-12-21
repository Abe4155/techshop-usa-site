// Picture hosting. Real hosting = eBay Media API createImageFromFile (needs the seller's user token).
// Not callable in this build: only the fake host runs. The interface is what the publisher needs.
export class FakePictureHost {
  constructor() { this.uploaded = new Map(); }
  async upload(cardId, name, buf) { const url = `https://i.ebayimg.com/images/g/fake-${cardId}/${name}`; this.uploaded.set(url, buf.length); return url; }
}
export class MediaApiPictureHost {
  constructor({ token, fetchImpl }) { this.token = token; this.fetch = fetchImpl || fetch; }
  async upload(cardId, name, buf) {
    // POST https://apim.ebay.com/commerce/media/v1_beta/image/create_image_from_file (multipart). Response: Location header -> image resource with imageUrl.
    // Unverified against a live account. First real use is the owner's trial.
    const fd = new FormData(); fd.append('image', new Blob([buf], { type: 'image/jpeg' }), name);
    const r = await this.fetch('https://apim.ebay.com/commerce/media/v1_beta/image/create_image_from_file', { method: 'POST', headers: { authorization: `Bearer ${this.token}` }, body: fd });
    if (!r.ok) throw new Error(`Picture upload failed (${r.status})`);
    const loc = r.headers.get('location');
    const j = await (await this.fetch(loc, { headers: { authorization: `Bearer ${this.token}` } })).json();
    if (!j.imageUrl) throw new Error('Picture upload returned no URL');
    return j.imageUrl;
  }
}
