import path from "node:path";
import { freshly, labRun } from "../lab.js";
import { ensureIgnoredFolder, ensureRealFolders } from "../storage.js";
import type { Lab } from "./runner.js";

/** New pictures from words and pictures (lab tool "draw"), and exact changes
 * of one place in a picture. The model redraws a whole crop; only the asked
 * place is kept, moved and coloured so that it fits on the original. */
type Say = (message: string) => void;
export const ROUND = 16;
/** Size for the model: about one megapixel at the same shape, in steps of 16. */
export function drawSize(width: number, height: number, pixels = 1024 * 1024): { width: number; height: number } {
  const k = Math.sqrt(pixels / (width * height)), step = (n: number) => Math.max(256, Math.min(2048, Math.round((n * k) / ROUND) * ROUND));
  return { width: step(width), height: step(height) };
}
export async function drawFolder(dir: string) {
  await ensureIgnoredFolder(dir, ".studio");
  return path.resolve(await ensureRealFolders(dir, ".studio/draw"));
}
export async function draw(request: { jobs: { prompt: string; seed: number; out: string }[]; images?: string[]; width: number; height: number; steps?: number }, say?: Say) {
  for (const { prompt } of request.jobs) if (!prompt.trim()) throw new Error("--words says what to draw.");
  await freshly(request.jobs.map((j) => j.out), (outs) => labRun("draw", { ...request, jobs: request.jobs.map((j, i) => ({ ...j, out: outs[i] })) }, say));
}
/** One look at some takes, with their seeds. */
export async function board(lab: Lab, takes: { name: string; file: string }[]): Promise<Buffer> {
  await lab.page.evaluate(async (all) => {
    const w = window as any;
    await w.lab.send("board", w.lab.board(await Promise.all(all.map(async (t) => ({ name: t.name, canvas: await w.lab.load(t.url, 900) })))), "image/jpeg", 0.88);
  }, takes.map((t) => ({ name: t.name, url: lab.input(t.file) })));
  return lab.output("board");
}

/**
 * Fit a redrawn crop back on the original: find how far the drawing slipped,
 * match its colours on the part that should not have changed, and keep only
 * the box (soft edge) or only what really changed.
 */
export async function fitChange(lab: Lab, original: string, drawn: string, keep: { x: number; y: number; width: number; height: number }, options: { onlyChanged?: boolean; feather?: number } = {}): Promise<{ png: Buffer; slipped: [number, number]; changed: number }> {
  const note = await lab.page.evaluate(async ([a, b, keep, o]) => {
    const w = window as any, A = await w.lab.load(a), B0 = await w.lab.load(b), W = A.width, H = A.height;
    const scaled = (c: any, sw: number, sh: number, dx = 0, dy = 0) => { const q = new OffscreenCanvas(sw, sh), g = q.getContext("2d", { willReadFrequently: true })!; g.imageSmoothingQuality = "high"; g.drawImage(c, dx, dy, sw, sh); return g.getImageData(0, 0, sw, sh).data; };
    const inBox = (x: number, y: number, m = 0) => x >= keep.x - m && y >= keep.y - m && x < keep.x + keep.width + m && y < keep.y + keep.height + m;
    /* how far it slipped: compare outside the box, coarse and then fine */
    let best = [0, 0], shift = [0, 0];
    for (const [size, reach] of [[192, 6], [576, 4]] as const) {
      const k = size / Math.max(W, H), sw = Math.round(W * k), sh = Math.round(H * k), p = scaled(A, sw, sh), q = scaled(B0, sw, sh), centre = shift.map((s) => Math.round(s * k));
      let least = Infinity;
      for (let dy = centre[1]! - reach; dy <= centre[1]! + reach; dy++) for (let dx = centre[0]! - reach; dx <= centre[0]! + reach; dx++) {
        let sum = 0, n = 0;
        for (let y = 8; y < sh - 8; y += 2) for (let x = 8; x < sw - 8; x += 2) {
          if (inBox(x / k, y / k, 4 / k)) continue;
          const u = x - dx, v = y - dy;
          if (u < 0 || v < 0 || u >= sw || v >= sh) continue;
          const i = (y * sw + x) * 4, j = (v * sw + u) * 4;
          sum += Math.min(80, Math.abs(p[i]! - q[j]!) + Math.abs(p[i + 1]! - q[j + 1]!) + Math.abs(p[i + 2]! - q[j + 2]!)); n++;
        }
        const s = sum / Math.max(1, n) + 0.02 * Math.hypot(dx - centre[0]!, dy - centre[1]!);
        if (s < least) { least = s; best = [dx, dy]; }
      }
      shift = best.map((s) => s / k);
    }
    const p = scaled(A, W, H), q = scaled(B0, W, H, shift[0], shift[1]);
    /* colours: a gain and an offset for each channel, from what is the same in both */
    const fit = [0, 1, 2].map((c) => {
      let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (let y = 4; y < H - 4; y += 3) for (let x = 4; x < W - 4; x += 3) {
        const i = (y * W + x) * 4;
        if (inBox(x, y) || p[i + 3]! < 250 || Math.abs(p[i + c]! - q[i + c]!) > 60) continue;
        const X = q[i + c]!, Y = p[i + c]!; n++; sx += X; sy += Y; sxx += X * X; sxy += X * Y;
      }
      const spread = n * sxx - sx * sx, gain = n > 50 && spread > n * n * 20 ? Math.min(1.25, Math.max(0.8, (n * sxy - sx * sy) / spread)) : 1;
      return [gain, n ? (sy - gain * sx) / n : 0];
    });
    const [kw, kh] = [Math.round(keep.width), Math.round(keep.height)], [kx, ky] = [Math.round(keep.x), Math.round(keep.y)], out = new OffscreenCanvas(kw, kh), g = out.getContext("2d")!, d = g.createImageData(kw, kh);
    const soft = o.feather ?? Math.max(4, Math.min(kw, kh) * 0.09);
    const change = new Float32Array(kw * kh);
    for (let y = 0; y < kh; y++) for (let x = 0; x < kw; x++) {
      const i = ((y + ky) * W + x + kx) * 4, j = (y * kw + x) * 4;
      let diff = 0;
      for (let c = 0; c < 3; c++) { const v = q[i + c]! * fit[c]![0]! + fit[c]![1]!; d.data[j + c] = v; diff += Math.abs(v - p[i + c]!); }
      change[y * kw + x] = diff;
      const edge = Math.min(x, y, kw - 1 - x, kh - 1 - y) / soft, e = Math.min(1, Math.max(0, edge));
      // An oval in the corners: no square edge to see.
      d.data[j + 3] = 255 * e * e * (3 - 2 * e) * (p[i + 3]! / 255);
    }
    let changed = 0;
    for (const v of change) if (v > 60) changed++;
    if (o.onlyChanged) {
      /* spread the changed places a little and soften them */
      const r = Math.max(2, Math.round(Math.max(kw, kh) * 0.012)), mask = new OffscreenCanvas(kw, kh), m = mask.getContext("2d", { willReadFrequently: true })!, raw = m.createImageData(kw, kh);
      for (let i = 0; i < change.length; i++) { raw.data[i * 4 + 3] = change[i]! > 46 ? 255 : 0; }
      m.putImageData(raw, 0, 0);
      const wide = new OffscreenCanvas(kw, kh), n = wide.getContext("2d", { willReadFrequently: true })!;
      n.filter = `blur(${r * 1.4}px)`; n.drawImage(mask, 0, 0);
      const a = n.getImageData(0, 0, kw, kh).data;
      for (let i = 0; i < change.length; i++) { const v = Math.min(1, Math.max(0, (a[i * 4 + 3]! / 255 - 0.12) / 0.33)); d.data[i * 4 + 3] = d.data[i * 4 + 3]! * v * v * (3 - 2 * v); }
    }
    g.putImageData(d, 0, 0);
    await w.lab.send("fit", out, "image/png");
    return { slipped: shift.map((s) => Math.round(s * 10) / 10) as [number, number], changed: Math.round((1000 * changed) / change.length) / 10 };
  }, [lab.input(original), lab.input(drawn), keep, options] as const);
  return { png: lab.output("fit"), ...note };
}
