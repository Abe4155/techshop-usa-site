// Photo analysis and cleanup. Originals are never modified; cleaned copies are new files.
import sharp from 'sharp';

export const EBAY_PHOTO = { longEdge: 1600, minLongEdge: 500, maxCount: 24, quality: 85 };
export const THRESH = { blurMin: 40, darkMax: 55, brightMax: 235 };

/** Blur score = variance of a Laplacian on a 512px greyscale copy. Low = blurry. */
export async function analyzeQuality(buf) {
  const base = sharp(buf, { failOn: 'none' }).rotate();
  const meta = await sharp(buf, { failOn: 'none' }).rotate().metadata();
  const { data, info } = await base.clone().resize(512, 512, { fit: 'inside' }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  // Laplacian variance per tile (4x4); a photo is sharp if its sharpest tiles are sharp. A flat device back with
  // one crisp edge is still sharp. A blurred photo has no crisp tile anywhere.
  const T = 4, tw = Math.floor(w / T), th = Math.floor(h / T);
  const vars = [];
  for (let ty = 0; ty < T; ty++) for (let tx = 0; tx < T; tx++) {
    let sum = 0, sumSq = 0, n = 0;
    for (let y = Math.max(1, ty * th); y < Math.min(h - 1, (ty + 1) * th); y++) for (let x = Math.max(1, tx * tw); x < Math.min(w - 1, (tx + 1) * tw); x++) {
      const i = y * w + x;
      const lap = 4 * data[i] - data[i - 1] - data[i + 1] - data[i - w] - data[i + w];
      sum += lap; sumSq += lap * lap; n++;
    }
    vars.push(n ? sumSq / n - (sum / n) ** 2 : 0);
  }
  vars.sort((a, b) => a - b);
  const variance = vars[Math.floor(vars.length * 0.85)];
  let bright = 0;
  for (let i = 0; i < data.length; i++) bright += data[i];
  const brightness = bright / data.length;
  const longEdge = Math.max(meta.width || 0, meta.height || 0);
  return {
    width: meta.width, height: meta.height, longEdge,
    blur: Math.round(variance * 10) / 10, brightness: Math.round(brightness),
    blurry: variance < THRESH.blurMin, dark: brightness < THRESH.darkMax, overexposed: brightness > THRESH.brightMax,
    small: longEdge < EBAY_PHOTO.minLongEdge,
  };
}

export async function hasMetadata(buf) {
  const m = await sharp(buf).metadata();
  return { exif: !!m.exif, icc: false, xmp: !!m.xmp, iptc: !!m.iptc };
}

/** Pixelate normalised boxes ({x,y,w,h} in 0..1 of the oriented image). Solid pixelation: no text or marks added. */
async function maskBoxes(imgBuf, boxes) {
  if (!boxes?.length) return imgBuf;
  const { width: W, height: H } = await sharp(imgBuf).metadata();
  const overlays = [];
  for (const b of boxes) {
    const padX = b.w * 0.12, padY = b.h * 0.35;
    const left = Math.max(0, Math.round((b.x - padX) * W)), top = Math.max(0, Math.round((b.y - padY) * H));
    const width = Math.min(W - left, Math.max(8, Math.round((b.w + 2 * padX) * W)));
    const height = Math.min(H - top, Math.max(8, Math.round((b.h + 2 * padY) * H)));
    if (width < 2 || height < 2) continue;
    // two separate stages: sharp merges chained resizes into one
    const tiny = await sharp(imgBuf).extract({ left, top, width, height }).resize(Math.max(2, Math.round(width / 28)), Math.max(2, Math.round(height / 14)), { kernel: 'cubic', fit: 'fill' }).png().toBuffer();
    const region = await sharp(tiny).resize(width, height, { kernel: 'nearest', fit: 'fill' }).modulate({ brightness: 0.55 }).png().toBuffer();
    overlays.push({ input: region, left, top });
  }
  return overlays.length ? sharp(imgBuf).composite(overlays).toBuffer() : imgBuf;
}

/**
 * Clean one photo for eBay.
 * @param {Buffer} buf original
 * @param {{masks?:Array, tiltDegrees?:number, quality?:object}} opts boxes are normalised to the ORIENTED image
 * @returns {{buf:Buffer,width:number,height:number,steps:string[]}}
 */
export async function cleanPhoto(buf, { masks = [], tiltDegrees = 0, quality } = {}) {
  const steps = [];
  let img = sharp(buf, { failOn: 'none' }).rotate(); // apply EXIF orientation
  steps.push('orient');
  if (Math.abs(tiltDegrees) >= 1 && Math.abs(tiltDegrees) <= 12) {
    // straighten, but keep boxes valid by masking BEFORE rotating arbitrary angles
    steps.push(`straighten ${tiltDegrees}deg`);
  }
  let oriented = await img.toBuffer();
  oriented = await maskBoxes(oriented, masks); // masks first, while box coordinates are exact
  if (masks.length) steps.push(`mask ${masks.length}`);
  let pipe = sharp(oriented);
  if (Math.abs(tiltDegrees) >= 1 && Math.abs(tiltDegrees) <= 12) pipe = pipe.rotate(-tiltDegrees, { background: '#ffffff' });
  // trim flat borders only when they are real (threshold keeps device edges)
  try {
    const t = await pipe.clone().trim({ threshold: 12 }).toBuffer({ resolveWithObject: true });
    const m = await sharp(oriented).metadata();
    const lost = 1 - (t.info.width * t.info.height) / (m.width * m.height);
    if (lost > 0.04 && lost < 0.5 && t.info.width > 400) { pipe = sharp(t.data); steps.push('crop'); }
  } catch { /* nothing to trim */ }
  const q = quality || (await analyzeQuality(await pipe.clone().toBuffer()));
  if (q.dark || q.overexposed) { pipe = pipe.normalise({ lower: 2, upper: 98 }); steps.push('brightness'); }
  else { pipe = pipe.linear(1.0, 0); }
  const out = await pipe.resize(EBAY_PHOTO.longEdge, EBAY_PHOTO.longEdge, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: EBAY_PHOTO.quality, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  steps.push('resize', 'strip-metadata');
  return { buf: out.data, width: out.info.width, height: out.info.height, steps };
}

const ROLE_RANK = { front_on: 0, front: 1, screen_on: 1, back: 2, side: 3, defect: 4, accessories: 5, box: 6, other: 7, identifier: 9 };

/** Order photos: best main first. `items` have {name, role, quality, inFrame}. Returns names in order + main. */
export function orderPhotos(items) {
  const score = (p) => {
    let s = (ROLE_RANK[p.role] ?? 7) * 10;
    if (p.quality?.blurry) s += 60;
    if (p.quality?.dark) s += 40;
    if (p.inFrame === false) s += 100;
    s -= Math.min(10, (p.quality?.blur || 0) / 50); // sharper wins ties
    return s;
  };
  const sorted = [...items].sort((a, b) => score(a) - score(b));
  return { order: sorted.map((p) => p.name), main: sorted[0]?.name || null };
}

export function photoFlags(name, q, v = {}) {
  const flags = [];
  if (q?.blurry) flags.push({ photo: name, kind: 'blurry', msg: 'Photo is blurry. Retake it.' });
  if (q?.dark) flags.push({ photo: name, kind: 'dark', msg: 'Photo is too dark.' });
  if (q?.overexposed) flags.push({ photo: name, kind: 'bright', msg: 'Photo is overexposed.' });
  if (q?.small) flags.push({ photo: name, kind: 'small', msg: 'Photo is smaller than 500 px on the long side. eBay needs at least 500 px.' });
  if (v.inFrame === false) flags.push({ photo: name, kind: 'not-in-frame', msg: 'Device is not (fully) in frame in this photo.' });
  return flags;
}
