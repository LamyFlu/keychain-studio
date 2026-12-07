// Preview images for the exported 3MF, laid out like Bambu Studio's own:
// plate_1.png (lit isometric view), plate_no_light_1.png (same, flat colours),
// plate_1_small.png (128 px), top_1.png (top view of the bed, 2 px/mm) and
// pick_1.png (top view with each object filled with its identify_id colour).
import {zlibSync} from './vendor/fflate.js';

const SIZE = 512;
const SS = 2; // supersampling for anti-aliased edges

// ---------- PNG ----------

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
export function encodePng(width, height, rgba) {
  const raw = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const header = new Uint8Array(13), view = new DataView(header.buffer);
  view.setUint32(0, width); view.setUint32(4, height);
  header[8] = 8; header[9] = 6; // 8-bit RGBA
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('IDAT', zlibSync(raw, {level: 6})), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) { out.set(p, offset); offset += p.length; }
  return out;
}

// ---------- rasteriser ----------

const rgb = hex => { const v = parseInt(hex.replace('#', '').slice(0, 6), 16); return [v >> 16 & 255, v >> 8 & 255, v & 255]; };

// Draw screen-space triangles {p:[[x,y,depth]x3], color:[r,g,b]} with a depth
// buffer; larger depth wins. Returns RGBA with a transparent background.
function raster(width, height, triangles) {
  const color = new Uint8Array(width * height * 4), depth = new Float32Array(width * height).fill(-Infinity);
  for (const {p: [a, b, c], color: [r, g, bl]} of triangles) {
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-9) continue;
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), maxX = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), maxY = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
        const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-7 || w1 < -1e-7 || w2 < -1e-7) continue;
        const z = w0 * a[2] + w1 * b[2] + w2 * c[2], i = y * width + x;
        if (z <= depth[i]) continue;
        depth[i] = z;
        color[i * 4] = r; color[i * 4 + 1] = g; color[i * 4 + 2] = bl; color[i * 4 + 3] = 255;
      }
    }
  }
  return color;
}

// Box filter with premultiplied alpha so edges blend into transparency.
function downsample(src, width, height, factor) {
  const w = width / factor, h = height / factor, out = new Uint8Array(w * h * 4), n = factor * factor;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let dy = 0; dy < factor; dy++) for (let dx = 0; dx < factor; dx++) {
      const i = ((y * factor + dy) * width + x * factor + dx) * 4, alpha = src[i + 3];
      r += src[i] * alpha; g += src[i + 1] * alpha; b += src[i + 2] * alpha; a += alpha;
    }
    const o = (y * w + x) * 4;
    if (a) { out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); out[o + 3] = Math.round(a / n); }
  }
  return out;
}

function* worldTriangles(parts, offset) {
  for (const [index, part] of parts.entries()) {
    const {vertProperties: v, triVerts: t, numProp: s} = part.m;
    const point = i => [v[i * s] + offset[0], v[i * s + 1] + offset[1], v[i * s + 2]];
    for (let j = 0; j < t.length; j += 3) yield {part, index, a: point(t[j]), b: point(t[j + 1]), c: point(t[j + 2])};
  }
}
const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const unit = p => { const l = Math.hypot(...p) || 1; return [p[0] / l, p[1] / l, p[2] / l]; };

// Isometric camera like Bambu's thumbnail: X runs to the lower right, Y to the
// upper right, looking down from 40 degrees.
function isometric(parts, colors, lit) {
  const e = 40 * Math.PI / 180, s = Math.SQRT1_2;
  const right = [s, s, 0], up = [-Math.sin(e) * s, Math.sin(e) * s, Math.cos(e)], toward = [Math.cos(e) * s, -Math.cos(e) * s, Math.sin(e)];
  const light = unit([toward[0] + 0.35 * up[0] - 0.25 * right[0], toward[1] + 0.35 * up[1] - 0.25 * right[1], toward[2] + 0.35 * up[2] - 0.25 * right[2]]);
  const faces = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const {part, index, a, b, c} of worldTriangles(parts, [0, 0])) {
    const normal = unit(cross(sub(b, a), sub(c, a)));
    if (dot(normal, toward) <= 0) continue;
    // Flush text is coplanar with the board top; a tiny bias lets later parts win.
    const p = [a, b, c].map(q => [dot(q, right), -dot(q, up), dot(q, toward) + index * 0.01]);
    for (const [x, y] of p) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const base = rgb(colors[part.color]);
    const shade = lit ? 0.42 + 0.58 * Math.max(0, dot(normal, light)) : 1;
    faces.push({p, color: base.map(ch => Math.min(255, Math.round(ch * shade)))});
  }
  const W = SIZE * SS, scale = Math.min(W * 0.8 / (maxX - minX || 1), W * 0.8 / (maxY - minY || 1));
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  for (const f of faces) f.p = f.p.map(([x, y, z]) => [W / 2 + (x - cx) * scale, W / 2 + (y - cy) * scale, z]);
  return downsample(raster(W, W, faces), W, W, SS);
}

// Top view of the whole bed at 2 px/mm (image row 0 is the back of the bed).
function topView(parts, colors, bed, offset, factor, flatColor, mirrorY = false) {
  const W = SIZE * factor, sx = W / bed[0], sy = W / bed[1], faces = [];
  for (const {part, index, a, b, c} of worldTriangles(parts, offset)) {
    if (cross(sub(b, a), sub(c, a))[2] <= 0) continue;
    const p = [a, b, c].map(q => [q[0] * sx, (bed[1] - (mirrorY ? 2 * offset[1] - q[1] : q[1])) * sy, q[2] + index * 0.01]);
    faces.push({p, color: flatColor || rgb(colors[part.color])});
  }
  const image = raster(W, W, faces);
  return factor > 1 ? downsample(image, W, W, factor) : image;
}

export const pickColor = id => [id & 255, id >> 8 & 255, id >> 16 & 255];

// parts: [{m: manifold mesh, color: index into colors}]; offset: item position on the bed.
// pickMirrorY: the printed part lies face down, so its footprint is mirrored
// in Y; the visible previews still show the front.
export function renderPreviews(parts, colors, {bed = [256, 256], offset = [128, 128], identifyId = 1, pickMirrorY = false} = {}) {
  const plate = isometric(parts, colors, true);
  const top = topView(parts, colors, bed, offset, SS);
  const pick = topView(parts, colors, bed, offset, 1, pickColor(identifyId), pickMirrorY);
  let area = 0;
  for (let i = 3; i < pick.length; i += 4) if (pick[i]) area++;
  return {
    plate: encodePng(SIZE, SIZE, plate),
    noLight: encodePng(SIZE, SIZE, isometric(parts, colors, false)),
    small: encodePng(128, 128, downsample(plate, SIZE, SIZE, 4)),
    top: encodePng(SIZE, SIZE, top),
    pick: encodePng(SIZE, SIZE, pick),
    area: area / ((SIZE / bed[0]) * (SIZE / bed[1])),
  };
}
