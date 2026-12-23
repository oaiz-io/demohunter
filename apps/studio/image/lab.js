// The picture workshop of `studio image`: runs inside a private headless
// Chromium page (canvas, WebGPU), driven by runner.ts. Coordinates are pixels
// of the source picture, from its top left.
import { fillHole, widest } from "./fill.js";

const canvas = (w, h) => new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
const pen = (c) => c.getContext("2d", { willReadFrequently: true });
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export async function load(url, maxEdge = 0) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not read ${url}.`);
  const bitmap = await createImageBitmap(await response.blob(), { imageOrientation: "from-image" }).catch(() => {
    throw new Error("This file is not a picture Chromium can read (use JPEG, PNG, WebP, AVIF, GIF or SVG with a size).");
  });
  const k = maxEdge ? Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height)) : 1;
  const c = canvas(bitmap.width * k, bitmap.height * k);
  const g = pen(c);
  g.imageSmoothingQuality = "high";
  g.drawImage(bitmap, 0, 0, c.width, c.height);
  return c;
}

/** Send a finished picture back to runner.ts. */
export async function send(name, c, type, quality) {
  const blob = await c.convertToBlob({ type, quality });
  const response = await fetch(`/output/${name}`, { method: "POST", body: blob });
  if (!response.ok) throw new Error(`Could not store ${name}.`);
}

/* ---------- colour ---------- */
const linear = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
/** sRGB bytes → OKLab ×100, so distances read like percentages. */
function oklab(r, g, b) {
  const R = linear[r], G = linear[g], B = linear[b];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
    100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
    100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s),
  ];
}
const hex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const parseHex = (value) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(value);
  if (!m) throw new Error(`Not a #rrggbb colour: ${value}`);
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
};

/** The main colours, most used first (k-means in OKLab, seeded by spread). */
export function palette(c, count = 8) {
  const s = canvas(96, Math.max(8, (96 * c.height) / c.width));
  const g = pen(s);
  g.drawImage(c, 0, 0, s.width, s.height);
  const { data } = g.getImageData(0, 0, s.width, s.height);
  const points = [];
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3] > 128) points.push({ rgb: [data[i], data[i + 1], data[i + 2]], lab: oklab(data[i], data[i + 1], data[i + 2]) });
  if (!points.length) return [];
  const gap = (a, b) => (a[0] - b[0]) ** 2 + 2 * (a[1] - b[1]) ** 2 + 2 * (a[2] - b[2]) ** 2;
  const centres = [points[points.length >> 1].lab];
  while (centres.length < count) {
    let far = points[0], best = -1;
    for (const p of points) {
      const d = Math.min(...centres.map((q) => gap(p.lab, q)));
      if (d > best) { best = d; far = p; }
    }
    if (best < 4) break;
    centres.push(far.lab);
  }
  let groups = [];
  for (let round = 0; round < 8; round++) {
    groups = centres.map(() => ({ n: 0, lab: [0, 0, 0], rgb: [0, 0, 0] }));
    for (const p of points) {
      let k = 0, best = Infinity;
      centres.forEach((q, i) => { const d = gap(p.lab, q); if (d < best) { best = d; k = i; } });
      const t = groups[k];
      t.n++;
      for (let i = 0; i < 3; i++) { t.lab[i] += p.lab[i]; t.rgb[i] += p.rgb[i]; }
    }
    groups.forEach((t, i) => { if (t.n) centres[i] = t.lab.map((v) => v / t.n); });
  }
  return groups
    .filter((t) => t.n)
    .sort((a, b) => b.n - a.n)
    .map((t) => ({ hex: hex(t.rgb.map((v) => v / t.n)), share: Math.round((100 * t.n) / points.length) }));
}

/* ---------- looking ---------- */
/** A crop with a coordinate grid in source pixels, so positions can be read. */
export function view(c, box, { size = 1400, grid = true, marks = [] } = {}) {
  const b = box ?? { x: 0, y: 0, width: c.width, height: c.height };
  const k = Math.min(4, size / Math.max(b.width, b.height));
  const out = canvas(b.width * k, b.height * k), g = pen(out);
  g.fillStyle = "#808080";
  g.fillRect(0, 0, out.width, out.height);
  g.imageSmoothingQuality = "high";
  g.drawImage(c, b.x, b.y, b.width, b.height, 0, 0, out.width, out.height);
  if (grid) {
    const raw = Math.max(b.width, b.height) / 12;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = Math.max(1, [1, 2, 5, 10].map((v) => v * power).find((v) => v >= raw));
    g.font = "600 13px ui-monospace, Menlo, monospace";
    g.textBaseline = "top";
    const label = (text, x, y) => {
      g.fillStyle = "rgba(0,0,0,.72)";
      g.fillRect(x, y, g.measureText(text).width + 6, 17);
      g.fillStyle = "#fff";
      g.fillText(text, x + 3, y + 2);
    };
    const line = (x0, y0, x1, y1) => {
      for (const [style, offset] of [["rgba(0,0,0,.35)", 0.5], ["rgba(255,255,255,.55)", 1.5]]) {
        g.strokeStyle = style;
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(x0 + offset, y0 + offset);
        g.lineTo(x1 + offset, y1 + offset);
        g.stroke();
      }
    };
    for (let x = Math.ceil(b.x / step) * step; x <= b.x + b.width; x += step) line((x - b.x) * k, 0, (x - b.x) * k, out.height);
    for (let y = Math.ceil(b.y / step) * step; y <= b.y + b.height; y += step) line(0, (y - b.y) * k, out.width, (y - b.y) * k);
    for (let x = Math.ceil(b.x / step) * step; x <= b.x + b.width; x += step) label(String(x), (x - b.x) * k + 3, 3);
    for (let y = Math.ceil(b.y / step) * step; y <= b.y + b.height; y += step) label(String(y), 3, (y - b.y) * k + 3);
  }
  for (const m of marks) {
    const x = (m.x - b.x) * k, y = (m.y - b.y) * k;
    g.strokeStyle = m.colour ?? "#ff2bd6";
    g.lineWidth = 3;
    if (m.width) g.strokeRect(x, y, m.width * k, m.height * k);
    else {
      g.beginPath();
      g.arc(x, y, 8, 0, 7);
      g.stroke();
    }
    if (m.label) {
      g.font = "600 14px ui-monospace, Menlo, monospace";
      g.fillStyle = "#ff2bd6";
      g.fillRect(x, y - 18, g.measureText(m.label).width + 8, 18);
      g.fillStyle = "#fff";
      g.fillText(m.label, x + 4, y - 16);
    }
  }
  return out;
}

/** One part at its place on plain magenta, to see its edge. */
export function alone(part, x, y, width, height) {
  const out = canvas(width, height), g = pen(out);
  g.fillStyle = "#ff00c8";
  g.fillRect(0, 0, width, height);
  g.drawImage(part, x, y);
  return out;
}

/* ---------- masks ---------- */
/** Mean over a (2r+1)² window, in O(1) per pixel. */
function boxMean(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let sum = 0;
    const row = y * w;
    for (let x = 0; x <= Math.min(r, w - 1); x++) sum += src[row + x];
    for (let x = 0; x < w; x++) {
      const a = Math.max(0, x - r), b = Math.min(w - 1, x + r);
      tmp[row + x] = sum / (b - a + 1);
      if (x + r + 1 < w) sum += src[row + x + r + 1];
      if (x - r >= 0) sum -= src[row + x - r];
    }
  }
  const sums = new Float32Array(w);
  for (let y = 0; y <= Math.min(r, h - 1); y++) for (let x = 0; x < w; x++) sums[x] += tmp[y * w + x];
  for (let y = 0; y < h; y++) {
    const a = Math.max(0, y - r), b = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) out[y * w + x] = sums[x] / (b - a + 1);
    if (y + r + 1 < h) for (let x = 0; x < w; x++) sums[x] += tmp[(y + r + 1) * w + x];
    if (y - r >= 0) for (let x = 0; x < w; x++) sums[x] -= tmp[(y - r) * w + x];
  }
  return out;
}

/** Colour guided filter (He et al.): the soft mask takes the picture's edges. */
function guided(data, mask, w, h, r, eps) {
  const n = w * h, I = [0, 1, 2].map((c) => {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = data[i * 4 + c] / 255;
    return a;
  });
  const times = (a, b) => {
    const o = new Float32Array(n);
    for (let i = 0; i < n; i++) o[i] = a[i] * b[i];
    return o;
  };
  const m = I.map((a) => boxMean(a, w, h, r)), p = boxMean(mask, w, h, r);
  const ip = I.map((a) => boxMean(times(a, mask), w, h, r));
  const pairs = [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]];
  const v = pairs.map(([a, b]) => boxMean(times(I[a], I[b]), w, h, r));
  const A = [0, 1, 2].map(() => new Float32Array(n)), B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [a, b, c, d, e, f] = pairs.map(([s, t], k) => v[k][i] - m[s][i] * m[t][i] + (s === t ? eps : 0));
    const x = ip[0][i] - m[0][i] * p[i], y = ip[1][i] - m[1][i] * p[i], z = ip[2][i] - m[2][i] * p[i];
    const c0 = d * f - e * e, c1 = c * e - b * f, c2 = b * e - c * d;
    const det = a * c0 + b * c1 + c * c2 || 1e-12;
    const a0 = (c0 * x + c1 * y + c2 * z) / det;
    const a1 = (c1 * x + (a * f - c * c) * y + (b * c - a * e) * z) / det;
    const a2 = (c2 * x + (b * c - a * e) * y + (a * d - b * b) * z) / det;
    A[0][i] = a0; A[1][i] = a1; A[2][i] = a2;
    B[i] = p[i] - a0 * m[0][i] - a1 * m[1][i] - a2 * m[2][i];
  }
  const mA = A.map((a) => boxMean(a, w, h, r)), mB = boxMean(B, w, h, r);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = clamp(mA[0][i] * I[0][i] + mA[1][i] * I[1][i] + mA[2][i] * I[2][i] + mB[i], 0, 1);
  return out;
}

/** Drop islands and close pinholes smaller than `least` pixels. */
function tidy(mask, w, h, least) {
  const seen = new Uint8Array(w * h);
  let islands = 0, edge = false;
  const flood = (start, inside) => {
    const cells = [start];
    seen[start] = 1;
    edge = false;
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k], x = i % w;
      if (x === 0 || x === w - 1 || i < w || i >= w * (h - 1)) edge = true;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < w * h && !seen[j] && mask[j] > 0.5 === inside) {
          seen[j] = 1;
          cells.push(j);
        }
    }
    return cells;
  };
  for (let i = 0; i < w * h; i++) {
    if (seen[i]) continue;
    const inside = mask[i] > 0.5;
    const cells = flood(i, inside);
    // A small clear area at the border is outside the part, not a hole in it.
    if (cells.length < least) { if (inside || !edge) for (const j of cells) mask[j] = inside ? 0 : 1; }
    else if (inside) islands++;
  }
  return islands;
}

/** Fill what a mask encloses, also where its line has gaps up to 2r px. */
function solid(mask, w, h, r) {
  const wall = grow(mask, w, h, r), out = new Uint8Array(w * h), cells = [];
  const visit = (i) => { if (!out[i] && wall[i] < 0.5) { out[i] = 1; cells.push(i); } };
  for (let x = 0; x < w; x++) { visit(x); visit((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
  for (let k = 0; k < cells.length; k++) {
    const i = cells[k], x = i % w;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < w * (h - 1)) visit(i + w);
  }
  // The wall was r thicker outside: take that off again.
  const inside = grow(Float32Array.from(out, (v) => 1 - v), w, h, -r);
  return mask.map((v, i) => Math.max(v, inside[i]));
}

function outline(points, w, h, box, k) {
  const c = canvas(w, h), g = pen(c);
  for (const polygon of points) {
    g.beginPath();
    polygon.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"]((x - box.x) * k, (y - box.y) * k));
    g.closePath();
    g.fill();
  }
  const { data } = g.getImageData(0, 0, w, h);
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = data[i * 4 + 3] / 255;
  return out;
}

/** Grow (r > 0) or shrink (r < 0) a soft mask by about r pixels. */
function grow(mask, w, h, r) {
  if (!r) return mask;
  const blurred = boxMean(boxMean(mask, w, h, Math.ceil(Math.abs(r))), w, h, Math.ceil(Math.abs(r)));
  const out = new Float32Array(w * h);
  const at = r > 0 ? 0.06 : 0.94;
  for (let i = 0; i < w * h; i++) out[i] = clamp((blurred[i] - at) / 0.08 + 0.5, 0, 1);
  if (r > 0) for (let i = 0; i < w * h; i++) out[i] = Math.max(out[i], mask[i]);
  else for (let i = 0; i < w * h; i++) out[i] = Math.min(out[i], mask[i]);
  return out;
}

/* ---------- models ---------- */
let ort;
async function runtime() {
  if (ort) return ort;
  ort = await import("/model/ort.webgpu.min.mjs");
  ort.env.wasm.wasmPaths = "/model/";
  ort.env.logLevel = "error";
  ort.env.wasm.numThreads = Math.max(1, Math.min(8, (navigator.hardwareConcurrency ?? 4) - 2));
  return ort;
}
const sessions = new Map();
async function session(file, external) {
  if (sessions.has(file)) return sessions.get(file);
  const o = await runtime();
  const gpu = await navigator.gpu?.requestAdapter().catch(() => null);
  const options = external ? { externalData: [{ path: external, data: `/model/${external}` }] } : {};
  const open = (providers) => o.InferenceSession.create(`/model/${file}`, { ...options, executionProviders: providers, logSeverityLevel: 3 });
  const s = await (gpu ? open(["webgpu"]).catch(() => open(["wasm"])) : open(["wasm"]));
  sessions.set(file, s);
  return s;
}
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
function tensorOf(c, box, w, h, normal = true) {
  const s = canvas(w, h), g = pen(s);
  g.imageSmoothingQuality = "high";
  g.drawImage(c, box.x, box.y, box.width, box.height, 0, 0, w, h);
  const { data } = g.getImageData(0, 0, w, h);
  const out = new Float32Array(3 * w * h);
  for (let i = 0; i < w * h; i++)
    for (let k = 0; k < 3; k++) out[k * w * h + i] = normal ? (data[i * 4 + k] / 255 - MEAN[k]) / STD[k] : data[i * 4 + k] / 255;
  return new ort.Tensor("float32", out, [1, 3, h, w]);
}

/** Bilinear sample of a small map onto w×h. */
function enlarge(src, sw, sh, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = clamp(((y + 0.5) * sh) / h - 0.5, 0, sh - 1), y0 = v | 0, y1 = Math.min(sh - 1, y0 + 1), fy = v - y0;
    for (let x = 0; x < w; x++) {
      const u = clamp(((x + 0.5) * sw) / w - 0.5, 0, sw - 1), x0 = u | 0, x1 = Math.min(sw - 1, x0 + 1), fx = u - x0;
      out[y * w + x] =
        (src[y0 * sw + x0] * (1 - fx) + src[y0 * sw + x1] * fx) * (1 - fy) + (src[y1 * sw + x0] * (1 - fx) + src[y1 * sw + x1] * fx) * fy;
    }
  }
  return out;
}

/** SAM 2.1 on a crop. Box corners and points are source pixels. */
async function segment(c, crop, box, points, avoid, level) {
  await runtime();
  const encoder = await session("sam-encoder.onnx", "vision_encoder_fp16.onnx_data");
  const decoder = await session("sam-decoder.onnx", "prompt_encoder_mask_decoder.onnx_data");
  const seen = await encoder.run({ pixel_values: tensorOf(c, crop, 1024, 1024) });
  const at = ([x, y]) => [((x - crop.x) / crop.width) * 1024, ((y - crop.y) / crop.height) * 1024];
  const prompts = [], labels = [];
  if (box) {
    prompts.push(at([box.x, box.y]), at([box.x + box.width, box.y + box.height]));
    labels.push(2n, 3n);
  }
  for (const p of points) { prompts.push(at(p)); labels.push(1n); }
  for (const p of avoid) { prompts.push(at(p)); labels.push(0n); }
  const result = await decoder.run({
    input_points: new ort.Tensor("float32", Float32Array.from(prompts.flat()), [1, 1, prompts.length, 2]),
    input_labels: new ort.Tensor("int64", BigInt64Array.from(labels), [1, 1, labels.length]),
    input_boxes: new ort.Tensor("float32", new Float32Array(0), [1, 0, 4]),
    ...Object.fromEntries(encoder.outputNames.map((name) => [name, seen[name]])),
  });
  const scores = [...result.iou_scores.data].map(Number);
  const [, , count, mh, mw] = result.pred_masks.dims;
  const all = Float32Array.from(result.pred_masks.data);
  const area = (k) => { let n = 0; for (let i = 0; i < mw * mh; i++) if (all[k * mw * mh + i] > 0) n++; return n; };
  // SAM proposes nested masks: small part, larger part, whole.
  const order = scores.map((_, k) => k).slice(0, count).sort((a, b) => area(a) - area(b));
  // On a plain ground SAM can prefer the ground: a mask that runs along the
  // sides of the box is what stands behind the thing, not the thing.
  const behind = (k) => {
    if (!box || points.length) return 0;
    const [x0, y0, x1, y1] = [...at([box.x, box.y]), ...at([box.x + box.width, box.y + box.height])].map((v) => (v * mw) / 1024);
    let on = 0;
    for (let i = 0; i < 64; i++) {
      const t = (i + 0.5) / 64;
      for (const [x, y] of [[x0 + (x1 - x0) * t, y0 + 1], [x0 + (x1 - x0) * t, y1 - 1], [x0 + 1, y0 + (y1 - y0) * t], [x1 - 1, y0 + (y1 - y0) * t]])
        if (all[(k * mh + clamp(Math.round(y), 0, mh - 1)) * mw + clamp(Math.round(x), 0, mw - 1)] > 0) on++;
    }
    return on / 256;
  };
  const fit = scores.map((v, k) => v - Math.max(0, behind(k) - 0.35));
  const pick = level === "small" ? order[0] : level === "large" ? order.at(-1) : fit.indexOf(Math.max(...fit));
  const logits = all.slice(pick * mw * mh, (pick + 1) * mw * mh);
  // Every choice is the ground: then the thing is what is left of the box.
  const turned = order.every((k) => behind(k) > 0.6);
  if (turned) for (let i = 0; i < logits.length; i++) logits[i] = -logits[i];
  return {
    logits, mw, mh, ...(turned && { turned }),
    confidence: Math.round(scores[pick] * 100) / 100,
    choices: order.map((k) => ({ share: Math.round((1000 * area(k)) / (mw * mh)) / 10, confidence: Math.round(scores[k] * 100) / 100 })),
  };
}

/* ---------- cut ---------- */
/**
 * Cut one part out. Selection: SAM from boxes/points, or outlines, or both
 * (an outline limits the model); then colour or brightness limits; then
 * `add` / `erase` outlines as corrections. Returns the part, trimmed.
 */
export async function cut(c, o) {
  const region = bounds(o, c);
  // Work at up to 2048 px, then bring the mask to full size.
  const k = Math.min(1, 2048 / Math.max(region.width, region.height));
  const w = Math.max(1, Math.round(region.width * k)), h = Math.max(1, Math.round(region.height * k));
  const work = canvas(w, h), g = pen(work);
  g.imageSmoothingQuality = "high";
  g.drawImage(c, region.x, region.y, region.width, region.height, 0, 0, w, h);
  const { data } = g.getImageData(0, 0, w, h);
  let mask = new Float32Array(w * h);
  const notes = {};
  const polygon = o.polygons?.length ? outline(o.polygons, w, h, region, k) : undefined;
  if (o.model) {
    const jobs = o.boxes?.length ? o.boxes : [undefined];
    notes.choices = [];
    notes.confidence = 1;
    for (const box of jobs) {
      const inside = ([x, y]) => !box || (x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height);
      const crop = box ? expand(box, c, 0.12) : region;
      const s = await segment(c, crop, box, (o.points ?? []).filter(inside), (o.avoid ?? []).filter(inside), o.level);
      notes.confidence = Math.min(notes.confidence, s.confidence);
      notes.choices.push(s.choices);
      if (s.turned) notes.turned = true;
      const cw = Math.max(1, Math.round(crop.width * k)), ch = Math.max(1, Math.round(crop.height * k));
      const soft = enlarge(s.logits, s.mw, s.mh, cw, ch);
      const ox = Math.round((crop.x - region.x) * k), oy = Math.round((crop.y - region.y) * k);
      for (let y = 0; y < ch; y++)
        for (let x = 0; x < cw; x++) {
          const tx = x + ox, ty = y + oy;
          if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
          if (box) {
            // The part ends where the box ends, with a little room.
            const px = region.x + tx / k, py = region.y + ty / k, mx = box.width * 0.04 + 2, my = box.height * 0.04 + 2;
            if (px < box.x - mx || py < box.y - my || px > box.x + box.width + mx || py > box.y + box.height + my) continue;
          }
          const v = 1 / (1 + Math.exp(-soft[y * cw + x]));
          if (v > mask[ty * w + tx]) mask[ty * w + tx] = v;
        }
    }
    const cell = Math.max(2, Math.round((Math.max(...jobs.map((b) => (b ? Math.max(b.width, b.height) : Math.max(region.width, region.height)))) * k * 1.24) / 256));
    for (let i = 0; i < w * h; i++) mask[i] = clamp((mask[i] - 0.5) * 3 + 0.5, 0, 1);
    if (o.edge !== "smooth") {
      mask = guided(data, mask, w, h, cell * 2, 1e-4);
      for (let i = 0; i < w * h; i++) { const t = clamp((mask[i] - 0.3) / 0.4, 0, 1); mask[i] = t * t * (3 - 2 * t); }
    }
    if (polygon) for (let i = 0; i < w * h; i++) mask[i] = Math.min(mask[i], polygon[i]);
  } else if (polygon) mask = polygon;
  else if (o.boxes?.length) mask = outline(o.boxes.map((b) => [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]]), w, h, region, k);
  else if (selects(o) || !o.add?.length) mask.fill(1);
  if (o.colours?.length || o.dark !== undefined || o.light !== undefined) {
    const wanted = (o.colours ?? []).map((v) => oklab(...parseHex(v)));
    const tolerance = o.tolerance ?? 12;
    for (let i = 0; i < w * h; i++) {
      if (!mask[i]) continue;
      const lab = oklab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
      let keep = 1;
      if (wanted.length) {
        const d = Math.min(...wanted.map((q) => Math.hypot((lab[0] - q[0]) * 0.7, lab[1] - q[1], lab[2] - q[2])));
        keep = clamp((tolerance - d) / (tolerance * 0.35) + 0.5, 0, 1);
      }
      if (o.dark !== undefined) keep = Math.min(keep, clamp((o.dark - lab[0]) / 8 + 0.5, 0, 1));
      if (o.light !== undefined) keep = Math.min(keep, clamp((lab[0] - o.light) / 8 + 0.5, 0, 1));
      mask[i] *= keep;
    }
  }
  if (o.drop?.length) {
    // The ground that shows through holes, chosen by its colour.
    const ground = o.drop.map((v) => oklab(...parseHex(v))), tolerance = o.tolerance ?? 12;
    for (let i = 0; i < w * h; i++) {
      if (!mask[i]) continue;
      const lab = oklab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
      const d = Math.min(...ground.map((q) => Math.hypot((lab[0] - q[0]) * 0.7, lab[1] - q[1], lab[2] - q[2])));
      mask[i] *= 1 - clamp((tolerance - d) / (tolerance * 0.35) + 0.5, 0, 1);
    }
  }
  if (o.near !== undefined || o.far !== undefined) {
    // By the depth map (0 far … 100 near), its edge snapped to the picture's.
    const map = canvas(w, h), mg = pen(map);
    mg.imageSmoothingQuality = "high";
    mg.drawImage(o.depth, region.x * (o.depth.width / c.width), region.y * (o.depth.height / c.height), region.width * (o.depth.width / c.width), region.height * (o.depth.height / c.height), 0, 0, w, h);
    const m = mg.getImageData(0, 0, w, h).data;
    let keep = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const v = (m[i * 4] / 255) * 100;
      keep[i] = Math.min(o.near === undefined ? 1 : clamp((v - o.near) / 3 + 0.5, 0, 1), o.far === undefined ? 1 : clamp((o.far - v) / 3 + 0.5, 0, 1));
    }
    if (o.edge !== "smooth") {
      keep = guided(data, keep, w, h, Math.max(4, Math.round(Math.max(w, h) / 160)), 1e-4);
      for (let i = 0; i < w * h; i++) { const t = clamp((keep[i] - 0.3) / 0.4, 0, 1); keep[i] = t * t * (3 - 2 * t); }
    }
    for (let i = 0; i < w * h; i++) mask[i] *= keep[i];
  }
  const add = o.add?.length ? outline(o.add, w, h, region, k) : undefined;
  const erase = o.erase?.length ? outline(o.erase, w, h, region, k) : undefined;
  for (let i = 0; i < w * h; i++) {
    if (add) mask[i] = Math.max(mask[i], add[i]);
    if (erase) mask[i] = Math.min(mask[i], 1 - erase[i]);
  }
  if (o.solid) mask = solid(mask, w, h, Math.max(2, Math.round(Math.min(w, h) * 0.03)));
  let filled = 0;
  for (let i = 0; i < w * h; i++) if (mask[i] > 0.5) filled++;
  if (!filled) throw new Error("Nothing was selected. Look at the picture with `studio image … view` and give other points, a box or an outline.");
  notes.pieces = tidy(mask, w, h, o.specks ? 2 : Math.max(12, filled * 0.002));
  mask = grow(mask, w, h, (o.grow ?? 0) * k);
  if (o.feather) mask = boxMean(boxMean(mask, w, h, Math.max(1, Math.round((o.feather * k) / 2))), w, h, Math.max(1, Math.round((o.feather * k) / 2)));

  // Trim, then build the part at full size.
  let x0 = w, y0 = h, x1 = 0, y1 = 0, area = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const m = mask[y * w + x];
      if (m > 0.02) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      area += m;
    }
  const left = clamp(Math.floor(region.x + x0 / k) - 2, 0, c.width), top = clamp(Math.floor(region.y + y0 / k) - 2, 0, c.height);
  const right = clamp(Math.ceil(region.x + (x1 + 1) / k) + 2, 0, c.width), bottom = clamp(Math.ceil(region.y + (y1 + 1) / k) + 2, 0, c.height);
  const pw = right - left, ph = bottom - top;
  const small = canvas(w, h), sg = pen(small), sd = sg.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { sd.data[i * 4] = sd.data[i * 4 + 1] = sd.data[i * 4 + 2] = 255; sd.data[i * 4 + 3] = Math.round(mask[i] * 255); }
  sg.putImageData(sd, 0, 0);
  const alpha = canvas(pw, ph), ag = pen(alpha);
  ag.imageSmoothingQuality = "high";
  ag.drawImage(small, (left - region.x) * k, (top - region.y) * k, pw * k, ph * k, 0, 0, pw, ph);
  const part = canvas(pw, ph), pg = pen(part);
  pg.drawImage(c, left, top, pw, ph, 0, 0, pw, ph);
  const pd = pg.getImageData(0, 0, pw, ph), ad = ag.getImageData(0, 0, pw, ph);
  for (let i = 0; i < pw * ph; i++) pd.data[i * 4 + 3] = Math.min(pd.data[i * 4 + 3], ad.data[i * 4 + 3]);
  if (o.edge !== "keep") cleanEdge(pd.data, pw, ph);
  pg.putImageData(pd, 0, 0);
  const touches = [left <= 2 && "left", top <= 2 && "top", right >= c.width - 2 && "right", bottom >= c.height - 2 && "bottom"].filter(Boolean);
  return {
    part, x: left, y: top, width: pw, height: ph, notes,
    share: Math.round((1000 * area) / (k * k) / (c.width * c.height)) / 10,
    touches,
  };
}

/** Edge pixels carry the old background. Give every partly clear pixel the
 * colour of the nearest solid ones, so the part has no halo on a new ground. */
function cleanEdge(data, w, h) {
  const n = w * h, solid = new Uint8Array(n);
  for (let i = 0; i < n; i++) solid[i] = data[i * 4 + 3] >= 250 ? 1 : 0;
  let front = [];
  for (let round = 0; round < 14; round++) {
    front = [];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (solid[i]) continue;
        let r = 0, g = 0, b = 0, m = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const X = x + dx, Y = y + dy;
            if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
            const j = Y * w + X;
            if (solid[j] !== 1) continue;
            r += data[j * 4]; g += data[j * 4 + 1]; b += data[j * 4 + 2]; m++;
          }
        if (m) front.push([i, r / m, g / m, b / m]);
      }
    if (!front.length) break;
    for (const [i, r, g, b] of front) {
      data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b;
      solid[i] = 1;
    }
  }
}

function expand(box, c, by) {
  const mx = Math.max(16, box.width * by), my = Math.max(16, box.height * by);
  const x = Math.max(0, box.x - mx), y = Math.max(0, box.y - my);
  return { x, y, width: Math.min(c.width, box.x + box.width + mx) - x, height: Math.min(c.height, box.y + box.height + my) - y };
}
/** Whether colour, brightness or depth choose what belongs to the part. */
const selects = (o) => !!o.colours?.length || [o.dark, o.light, o.near, o.far].some((v) => v !== undefined);
function bounds(o, c) {
  const xs = [], ys = [];
  for (const b of o.boxes ?? []) {
    const e = o.model ? expand(b, c, 0.12) : b;
    xs.push(e.x, e.x + e.width); ys.push(e.y, e.y + e.height);
  }
  for (const p of [...(o.polygons ?? []), ...(o.add ?? [])]) for (const [x, y] of p) { xs.push(x); ys.push(y); }
  if (!xs.length || ((o.model || selects(o)) && !o.boxes?.length && !o.polygons?.length)) return { x: 0, y: 0, width: c.width, height: c.height };
  const x = clamp(Math.floor(Math.min(...xs)), 0, c.width - 1), y = clamp(Math.floor(Math.min(...ys)), 0, c.height - 1);
  return { x, y, width: clamp(Math.ceil(Math.max(...xs)), x + 1, c.width) - x, height: clamp(Math.ceil(Math.max(...ys)), y + 1, c.height) - y };
}

/** The part twice: on magenta (holes, halos) and in place, rest dimmed. */
export function proof(c, r) {
  const around = expand(r, c, 0.25);
  const k = Math.min(2, 700 / Math.max(around.width, around.height));
  const w = Math.round(around.width * k), h = Math.round(around.height * k);
  const out = canvas(w * 2 + 12, h), g = pen(out);
  g.imageSmoothingQuality = "high";
  g.fillStyle = "#ff00c8";
  g.fillRect(0, 0, w, h);
  const at = [(r.x - around.x) * k, (r.y - around.y) * k, r.width * k, r.height * k];
  g.drawImage(r.part, ...at);
  g.save();
  g.translate(w + 12, 0);
  g.drawImage(c, around.x, around.y, around.width, around.height, 0, 0, w, h);
  g.fillStyle = "rgba(0,0,0,.72)";
  g.fillRect(0, 0, w, h);
  g.drawImage(r.part, ...at);
  g.restore();
  return out;
}

/** All cut parts beside each other on magenta, with their names. */
export function board(parts) {
  const columns = Math.min(4, Math.ceil(Math.sqrt(parts.length * 1.3))), cw = Math.floor(1600 / columns), ch = Math.floor(cw * 0.75);
  const out = canvas(columns * cw, Math.ceil(parts.length / columns) * ch), g = pen(out);
  g.imageSmoothingQuality = "high";
  g.fillStyle = "#ff00c8";
  g.fillRect(0, 0, out.width, out.height);
  parts.forEach(({ name, canvas: c }, i) => {
    const x = (i % columns) * cw, y = Math.floor(i / columns) * ch, k = Math.min((cw - 16) / c.width, (ch - 40) / c.height, 2);
    g.drawImage(c, x + (cw - c.width * k) / 2, y + 28 + (ch - 36 - c.height * k) / 2, c.width * k, c.height * k);
    g.fillStyle = "#111";
    g.fillRect(x, y, cw, 24);
    g.strokeStyle = "#111";
    g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
    g.fillStyle = "#fff";
    g.font = "bold 15px monospace";
    g.fillText(name, x + 8, y + 17);
  });
  return out;
}

/* ---------- plate ---------- */
/**
 * The picture without some parts: `parts` are {canvas, x, y, name}. `like` boxes
 * say what a hole is made of: the fill then copies only from inside them. A box
 * with a `part` is for the hole of that part, a box without one for the others.
 */
export async function plate(c, parts, { grow: margin, model, like = [], seed = 1 }) {
  const out = canvas(c.width, c.height), og = pen(out);
  og.drawImage(c, 0, 0);
  const holeOf = (some) => {
    const g = pen(canvas(c.width, c.height));
    for (const p of some) g.drawImage(p.canvas, p.x, p.y);
    const { data } = g.getImageData(0, 0, c.width, c.height);
    const mask = new Float32Array(c.width * c.height);
    for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] > 12 ? 1 : 0;
    return grow(mask, c.width, c.height, margin);
  };
  const hole = holeOf(parts);
  let share = 0;
  for (let i = 0; i < hole.length; i++) if (hole[i] > 0.02) share++;
  // Parts with their own `like` are filled apart, and last: they stand in front.
  const own = parts.filter((p) => like.some((b) => b.part === p.name));
  const rest = parts.filter((p) => !own.includes(p));
  const jobs = [];
  const plan = (some, boxes) => {
    const mask = some.length === parts.length ? hole : holeOf(some);
    for (const r of clusters(mask, c.width, c.height)) jobs.push({ r, mask, like: boxes });
  };
  if (rest.length) plan(rest, like.filter((b) => !b.part));
  for (const p of own) plan([p], like.filter((b) => b.part === p.name));
  for (const { r, mask, like } of jobs) {
    // The surroundings to copy from: about the size of the hole on each side.
    const pad = clamp(Math.max(r.width, r.height) * 0.6, 96, 900);
    const area = { x: Math.max(0, Math.floor(r.x - pad)), y: Math.max(0, Math.floor(r.y - pad)) };
    area.width = Math.min(c.width, Math.ceil(r.x + r.width + pad)) - area.x;
    area.height = Math.min(c.height, Math.ceil(r.y + r.height + pad)) - area.y;
    for (const b of like) {
      const right = Math.max(area.x + area.width, Math.min(c.width, b.x + b.width)), bottom = Math.max(area.y + area.height, Math.min(c.height, b.y + b.height));
      area.x = Math.max(0, Math.min(area.x, b.x));
      area.y = Math.max(0, Math.min(area.y, b.y));
      area.width = right - area.x;
      area.height = bottom - area.y;
    }
    // Large holes are rebuilt at up to 1400 px and then scaled up.
    const k = Math.min(1, 1400 / Math.max(area.width, area.height));
    const w = Math.round(area.width * k), h = Math.round(area.height * k);
    const work = canvas(w, h), g = pen(work);
    g.imageSmoothingQuality = "high";
    g.drawImage(c, area.x, area.y, area.width, area.height, 0, 0, w, h);
    const { data } = g.getImageData(0, 0, w, h);
    const rgb = new Float32Array(w * h * 3), gap = new Uint8Array(w * h);
    const allowed = like.length ? new Uint8Array(w * h) : undefined;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        for (let j = 0; j < 3; j++) rgb[i * 3 + j] = data[i * 4 + j];
        if (allowed && like.some((b) => x / k + area.x >= b.x && x / k + area.x < b.x + b.width && y / k + area.y >= b.y && y / k + area.y < b.y + b.height)) allowed[i] = 1;
        // A working pixel is missing if any source pixel under it is.
        const X0 = area.x + Math.floor(x / k), Y0 = area.y + Math.floor(y / k), step = Math.max(1, Math.ceil(1 / k));
        search: for (let Y = Y0; Y < Math.min(c.height, Y0 + step); Y++)
          for (let X = X0; X < Math.min(c.width, X0 + step); X++) if (hole[Y * c.width + X] > 0.02) { gap[i] = 1; break search; }
      }
    // The model does not know about `like`, so its colours could be wrong there.
    const { guess, fine } = model && !like.length ? await lama(rgb, gap, w, h) : {};
    if (guess && fine) rgb.set(guess);
    else fillHole({ rgb, hole: gap, w, h, guess, like: allowed, seed });
    const patch = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      for (let j = 0; j < 3; j++) patch.data[i * 4 + j] = rgb[i * 3 + j];
      patch.data[i * 4 + 3] = gap[i] ? 255 : 0;
    }
    // Soft seam: the fill fades over a few pixels into the picture.
    const filled = canvas(w, h);
    for (let i = 0; i < w * h; i++) patch.data[i * 4 + 3] = 255;
    pen(filled).putImageData(patch, 0, 0);
    const big = canvas(area.width, area.height), bg = pen(big);
    bg.imageSmoothingQuality = "high";
    bg.drawImage(filled, 0, 0, area.width, area.height);
    const bd = bg.getImageData(0, 0, area.width, area.height);
    for (let y = 0; y < area.height; y++)
      for (let x = 0; x < area.width; x++)
        bd.data[(y * area.width + x) * 4 + 3] = Math.round(255 * mask[(y + area.y) * c.width + x + area.x]);
    bg.putImageData(bd, 0, 0);
    og.drawImage(big, area.x, area.y);
  }
  return { plate: out, regions: jobs.length, share: Math.round((1000 * share) / hole.length) / 10 };
}

/** Bounding boxes of separate holes; boxes that nearly touch are joined. */
function clusters(hole, w, h) {
  const step = Math.max(1, Math.round(Math.max(w, h) / 500)), gw = Math.ceil(w / step), gh = Math.ceil(h / step);
  const cell = new Uint8Array(gw * gh);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (hole[y * w + x] > 0.02) cell[((y / step) | 0) * gw + ((x / step) | 0)] = 1;
  const boxes = [];
  const seen = new Uint8Array(gw * gh);
  for (let s = 0; s < gw * gh; s++) {
    if (!cell[s] || seen[s]) continue;
    const queue = [s];
    seen[s] = 1;
    let x0 = gw, y0 = gh, x1 = 0, y1 = 0;
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q], x = i % gw, y = (i / gw) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const X = x + dx, Y = y + dy, j = Y * gw + X;
          if (X >= 0 && Y >= 0 && X < gw && Y < gh && cell[j] && !seen[j]) { seen[j] = 1; queue.push(j); }
        }
    }
    boxes.push({ x: x0 * step, y: y0 * step, width: Math.min(w, (x1 + 1) * step) - x0 * step, height: Math.min(h, (y1 + 1) * step) - y0 * step });
  }
  // Overlapping boxes would fill the same pixels twice: join them.
  for (let changed = true; changed; ) {
    changed = false;
    for (let a = 0; a < boxes.length && !changed; a++)
      for (let b = a + 1; b < boxes.length && !changed; b++) {
        const p = boxes[a], q = boxes[b];
        if (p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height) {
          const x = Math.min(p.x, q.x), y = Math.min(p.y, q.y);
          boxes[a] = { x, y, width: Math.max(p.x + p.width, q.x + q.width) - x, height: Math.max(p.y + p.height, q.y + q.height) - y };
          boxes.splice(b, 1);
          changed = true;
        }
      }
  }
  return boxes;
}

/** LaMa's idea of what is behind the hole, at 512 px. */
async function lamaWhole(rgb, gap, w, h) {
  await runtime();
  const model = await session("lama.onnx");
  const S = 512, image = new Float32Array(3 * S * S), mask = new Float32Array(S * S);
  const src = canvas(w, h), g = pen(src), d = g.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { for (let j = 0; j < 3; j++) d.data[i * 4 + j] = rgb[i * 3 + j]; d.data[i * 4 + 3] = 255; }
  g.putImageData(d, 0, 0);
  const small = canvas(S, S), sg = pen(small);
  sg.imageSmoothingQuality = "high";
  sg.drawImage(src, 0, 0, S, S);
  const sd = sg.getImageData(0, 0, S, S).data;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const X0 = Math.floor((x * w) / S), X1 = Math.min(w - 1, Math.floor(((x + 1) * w) / S)), Y0 = Math.floor((y * h) / S), Y1 = Math.min(h - 1, Math.floor(((y + 1) * h) / S));
      if (gap[Y0 * w + X0] || gap[Y1 * w + X1] || gap[Y0 * w + X1] || gap[Y1 * w + X0]) mask[i] = 1;
      for (let j = 0; j < 3; j++) image[j * S * S + i] = sd[i * 4 + j] / 255;
    }
  const { output } = await model.run({ image: new ort.Tensor("float32", image, [1, 3, S, S]), mask: new ort.Tensor("float32", mask, [1, 1, S, S]) });
  const o = output.data;
  let top = 0;
  for (let i = 0; i < o.length; i += 97) top = Math.max(top, o[i]);
  const scale = top > 2 ? 1 : 255;
  const guess = new Float32Array(w * h * 3);
  for (let j = 0; j < 3; j++) {
    const plane = enlarge(Float32Array.from(o.subarray(j * S * S, (j + 1) * S * S)), S, S, w, h);
    for (let i = 0; i < w * h; i++) guess[i * 3 + j] = gap[i] ? clamp(plane[i] * scale, 0, 255) : rgb[i * 3 + j];
  }
  return guess;
}
/**
 * The model sees 512 px. A large hole needs the whole surroundings; a narrow
 * one is filled piece by piece at close to full size, where the result is
 * good enough to use as it is (`fine`); else it guides the texture fill.
 */
async function lama(rgb, gap, w, h) {
  const size = Math.round(clamp(widest(gap, w, h) * 2 * 5, 448, 1400));
  if (size >= Math.max(w, h) * 0.85) return { guess: await lamaWhole(rgb, gap, w, h), fine: false };
  const starts = (length) => {
    const T = Math.min(size, length), n = Math.max(1, Math.ceil((length - T) / (T * 0.5)) + 1);
    return Array.from({ length: n }, (_, i) => (n === 1 ? 0 : Math.round(((length - T) * i) / (n - 1))));
  };
  const sum = new Float32Array(w * h * 3), weight = new Float32Array(w * h);
  const tw = Math.min(size, w), th = Math.min(size, h);
  for (const y0 of starts(h))
    for (const x0 of starts(w)) {
      const part = new Float32Array(tw * th * 3), hole = new Uint8Array(tw * th);
      let middle = false;
      for (let y = 0; y < th; y++)
        for (let x = 0; x < tw; x++) {
          const i = (y + y0) * w + x + x0, o = y * tw + x;
          for (let j = 0; j < 3; j++) part[o * 3 + j] = rgb[i * 3 + j];
          if ((hole[o] = gap[i]) && x > tw * 0.12 && x < tw * 0.88 && y > th * 0.12 && y < th * 0.88) middle = true;
        }
      const edge = [x0 === 0, y0 === 0, x0 + tw >= w, y0 + th >= h];
      if (!middle && !(edge.some(Boolean) && hole.some(Boolean))) continue;
      const guess = await lamaWhole(part, hole, tw, th);
      for (let y = 0; y < th; y++)
        for (let x = 0; x < tw; x++) {
          const o = y * tw + x;
          if (!hole[o]) continue;
          // Trust the middle of a piece, not its border.
          const near = Math.min(edge[0] ? 1 : (x + 1) / tw, edge[1] ? 1 : (y + 1) / th, edge[2] ? 1 : (tw - x) / tw, edge[3] ? 1 : (th - y) / th);
          const k = Math.min(1, near * 2) ** 3 + 1e-4, i = (y + y0) * w + x + x0;
          for (let j = 0; j < 3; j++) sum[i * 3 + j] += guess[o * 3 + j] * k;
          weight[i] += k;
        }
    }
  const out = Float32Array.from(rgb);
  let missed = false;
  for (let i = 0; i < w * h; i++) if (gap[i]) { if (weight[i]) for (let j = 0; j < 3; j++) out[i * 3 + j] = sum[i * 3 + j] / weight[i]; else missed = true; }
  if (!missed) return { guess: out, fine: true };
  const whole = await lamaWhole(rgb, gap, w, h);
  for (let i = 0; i < w * h; i++) if (gap[i] && !weight[i]) for (let j = 0; j < 3; j++) out[i * 3 + j] = whole[i * 3 + j];
  return { guess: out, fine: true };
}

/* ---------- depth ---------- */
/** White is near, black is far; edges follow the picture. */
export async function depth(c) {
  await runtime();
  const model = await session("depth.onnx");
  const k = 770 / Math.max(c.width, c.height);
  const w = Math.max(14, Math.round((c.width * k) / 14) * 14), h = Math.max(14, Math.round((c.height * k) / 14) * 14);
  const { predicted_depth } = await model.run({ pixel_values: tensorOf(c, { x: 0, y: 0, width: c.width, height: c.height }, w, h) });
  const values = Float32Array.from(predicted_depth.data), [, dh, dw] = predicted_depth.dims;
  const sorted = Float32Array.from(values).sort();
  const lo = sorted[(sorted.length * 0.005) | 0], hi = sorted[(sorted.length * 0.995) | 0];
  for (let i = 0; i < values.length; i++) values[i] = clamp((values[i] - lo) / (hi - lo || 1), 0, 1);
  const s = Math.min(1, 1280 / Math.max(c.width, c.height)), W = Math.round(c.width * s), H = Math.round(c.height * s);
  const work = canvas(W, H), g = pen(work);
  g.drawImage(c, 0, 0, W, H);
  const image = g.getImageData(0, 0, W, H);
  const map = guided(image.data, enlarge(values, dw, dh, W, H), W, H, 6, 1e-3);
  for (let i = 0; i < W * H; i++) { image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = Math.round(map[i] * 255); image.data[i * 4 + 3] = 255; }
  g.putImageData(image, 0, 0);
  return work;
}
