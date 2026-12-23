// Texture fill: rebuild a hole in a picture from patches of the picture itself
// (coarse to fine PatchMatch with voting, after Wexler et al. 2007 and Barnes
// et al. 2009). No model, no network, same result every time. It keeps paper
// grain, brush strokes and print texture, which a neural fill blurs.

/** Seeded random (mulberry32). */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Half-size image and mask (a pixel is hole if any of its four is). */
function half(level) {
  const { rgb, hole, like, w, h } = level;
  const W = Math.max(1, w >> 1),
    H = Math.max(1, h >> 1);
  const out = new Float32Array(W * H * 3),
    mask = new Uint8Array(W * H),
    small = like && new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0, n = 0, holes = 0, liked = 0;
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const i = Math.min(h - 1, y * 2 + dy) * w + Math.min(w - 1, x * 2 + dx);
          if (like?.[i]) liked++;
          if (hole[i]) holes++;
          else {
            r += rgb[i * 3]; g += rgb[i * 3 + 1]; b += rgb[i * 3 + 2]; n++;
          }
        }
      const o = y * W + x;
      mask[o] = holes ? 1 : 0;
      if (small && liked === 4) small[o] = 1;
      if (n) {
        out[o * 3] = r / n; out[o * 3 + 1] = g / n; out[o * 3 + 2] = b / n;
      }
    }
  return { rgb: out, hole: mask, like: small, w: W, h: H };
}

/** Smooth first guess: colour spreads inward from the edge of the hole. */
export function spread({ rgb, hole, w, h }) {
  let front = [];
  const known = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) known[i] = hole[i] ? 0 : 1;
  const near = (i) => {
    const x = i % w, out = [];
    if (x > 0) out.push(i - 1);
    if (x < w - 1) out.push(i + 1);
    if (i >= w) out.push(i - w);
    if (i < w * (h - 1)) out.push(i + w);
    return out;
  };
  for (let i = 0; i < w * h; i++)
    if (!known[i] && near(i).some((j) => known[j])) front.push(i);
  const queued = new Uint8Array(w * h);
  for (const i of front) queued[i] = 1;
  while (front.length) {
    const next = [];
    const colours = front.map((i) => {
      let r = 0, g = 0, b = 0, n = 0;
      for (const j of near(i))
        if (known[j]) {
          r += rgb[j * 3]; g += rgb[j * 3 + 1]; b += rgb[j * 3 + 2]; n++;
        }
      return [r / n, g / n, b / n];
    });
    front.forEach((i, k) => {
      rgb.set(colours[k], i * 3);
      known[i] = 1;
    });
    for (const i of front)
      for (const j of near(i))
        if (!known[j] && !queued[j]) {
          queued[j] = 1;
          next.push(j);
        }
    front = next;
  }
}

const R = 3; // 7×7 patches

/** Half the width of the widest place of the hole, in pixels. */
export function widest(hole, w, h) {
  const depth = new Int32Array(w * h);
  let wide = 1;
  for (let i = 0; i < w * h; i++) if (hole[i]) depth[i] = 1 + Math.min(i % w ? depth[i - 1] : 0, i >= w ? depth[i - w] : 0);
  for (let i = w * h - 1; i >= 0; i--)
    if (hole[i]) wide = Math.max(wide, (depth[i] = Math.min(depth[i], 1 + Math.min(i % w < w - 1 ? depth[i + 1] : 0, i < w * (h - 1) ? depth[i + w] : 0))));
  return wide;
}

/**
 * Fill `hole` (1 = missing) in `rgb` (Float32 0–255, interleaved), in place.
 * `guess`: an optional same-size picture whose hole content (from a model) is
 * the starting structure; the patches then give it the picture's own texture.
 * `like` (1 = allowed): copy only from there, not from the whole picture.
 */
export function fillHole({ rgb, hole, w, h, guess, like, seed = 1 }) {
  const levels = [{ rgb, hole, like, w, h }];
  while (Math.min(levels.at(-1).w, levels.at(-1).h) > 48 && levels.length < 8)
    levels.push(half(levels.at(-1)));
  // With a guess, start where its structure is already right.
  const start = guess ? Math.min(levels.length - 1, 3) : levels.length - 1;
  const guesses = [];
  if (guess) {
    guesses.push({ rgb: guess, hole: new Uint8Array(w * h), w, h });
    for (let i = 1; i <= start; i++) guesses.push(half(guesses.at(-1)));
  }
  const rand = random(seed);
  let coarse;
  for (let l = start; l >= 0; l--) {
    const level = levels[l];
    if (l === start && guess) {
      const g = guesses[l].rgb;
      for (let i = 0; i < level.w * level.h; i++)
        if (level.hole[i])
          for (let c = 0; c < 3; c++) level.rgb[i * 3 + c] = g[i * 3 + c];
    } else if (l === start) spread(level);
    else {
      // Bring the coarser result up.
      const from = levels[l + 1];
      for (let y = 0; y < level.h; y++)
        for (let x = 0; x < level.w; x++) {
          const i = y * level.w + x;
          if (!level.hole[i]) continue;
          const j = Math.min(from.h - 1, y >> 1) * from.w + Math.min(from.w - 1, x >> 1);
          for (let c = 0; c < 3; c++) level.rgb[i * 3 + c] = from.rgb[j * 3 + c];
        }
    }
    coarse = refine(level, coarse, rand, l === 0 ? 2 : l < 3 ? 3 : 6, l === 0);
  }
}

function refine(level, coarse, rand, rounds, last) {
  const { rgb, hole, like, w, h } = level;
  // Targets: every patch centre whose window touches the hole.
  // Sources: every patch centre whose window is whole.
  const holes = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++)
    for (let x = 0, row = 0; x < w; x++) {
      row += hole[y * w + x];
      holes[(y + 1) * (w + 1) + x + 1] = holes[y * (w + 1) + x + 1] + row;
    }
  const count = (x, y) => {
    const x0 = Math.max(0, x - R), y0 = Math.max(0, y - R),
      x1 = Math.min(w, x + R + 1), y1 = Math.min(h, y + R + 1);
    return holes[y1 * (w + 1) + x1] - holes[y0 * (w + 1) + x1] - holes[y1 * (w + 1) + x0] + holes[y0 * (w + 1) + x0];
  };
  const source = new Uint8Array(w * h);
  const targets = [], pool = [], others = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (count(x, y)) targets.push(i);
      else if (x >= R && y >= R && x < w - R && y < h - R) {
        if (like && !like[i]) others.push(i);
        else {
          source[i] = 1;
          pool.push(i);
        }
      }
    }
  // A small `like` area can vanish at a coarse size: use the whole picture there.
  if (pool.length < 40)
    for (const i of others) {
      source[i] = 1;
      pool.push(i);
    }
  if (!pool.length || !targets.length) return undefined;
  // A narrow hole is made of what lies next to it; a wide one may need
  // texture from further away. So a far source pays, by the hole's width.
  const wide = widest(hole, w, h);
  const reach = 8 * wide + 3 * R;
  const far = (a, b) => {
    const d = Math.hypot((a % w) - (b % w), ((a / w) | 0) - ((b / w) | 0));
    return like ? 0 : 140 * Math.min(1, Math.max(0, d / reach - 0.6));
  };
  const nn = new Int32Array(w * h).fill(-1),
    cost = new Float32Array(w * h);
  const distance = (a, b, limit) => {
    const ax = a % w, ay = (a / w) | 0, bx = b % w, by = (b / w) | 0;
    const away = far(a, b);
    if (away > limit) return Infinity;
    let sum = 0, n = 0;
    for (let dy = -R; dy <= R; dy++) {
      const y = ay + dy;
      if (y < 0 || y >= h) continue;
      for (let dx = -R; dx <= R; dx++) {
        const x = ax + dx;
        if (x < 0 || x >= w) continue;
        const i = (y * w + x) * 3, j = ((by + dy) * w + bx + dx) * 3;
        const r = rgb[i] - rgb[j], g = rgb[i + 1] - rgb[j + 1], b2 = rgb[i + 2] - rgb[j + 2];
        // Known pixels weigh more than guessed ones.
        const k = hole[y * w + x] ? 1 : 3;
        sum += (r * r + g * g + b2 * b2) * k;
        n += k;
      }
      if (sum > limit * 147) return Infinity;
    }
    return sum / n + away;
  };
  for (const i of targets) {
    let guess = -1;
    if (coarse) {
      const x = i % w, y = (i / w) | 0;
      const c = coarse.nn[Math.min(coarse.h - 1, y >> 1) * coarse.w + Math.min(coarse.w - 1, x >> 1)];
      if (c >= 0) {
        const j = Math.min(h - 1, ((c / coarse.w) | 0) * 2 + (y & 1)) * w + Math.min(w - 1, (c % coarse.w) * 2 + (x & 1));
        if (source[j]) guess = j;
      }
    }
    nn[i] = guess >= 0 ? guess : pool[(rand() * pool.length) | 0];
  }
  const sigma = 2 * 12 * 12;
  const sums = new Float32Array(w * h * 3), weights = new Float32Array(w * h);
  for (let round = 0; round < rounds; round++) {
    for (const i of targets) cost[i] = distance(i, nn[i], Infinity);
    for (let pass = 0; pass < (last ? 2 : 3); pass++) {
      const back = pass % 2 === 1;
      for (let k = 0; k < targets.length; k++) {
        const i = targets[back ? targets.length - 1 - k : k];
        const x = i % w, y = (i / w) | 0;
        let best = nn[i], c = cost[i];
        const attempt = (j) => {
          if (j < 0 || j >= w * h || j === best || !source[j]) return;
          const d = distance(i, j, c);
          if (d < c) { c = d; best = j; }
        };
        const step = back ? 1 : -1;
        if (x + step >= 0 && x + step < w && nn[i + step] >= 0) attempt(nn[i + step] - step);
        if (y + step >= 0 && y + step < h && nn[i + step * w] >= 0) attempt(nn[i + step * w] - step * w);
        for (let radius = Math.max(w, h); radius >= 1; radius /= 2.5) {
          const bx = best % w, by = (best / w) | 0;
          const nx = Math.round(bx + (rand() * 2 - 1) * radius), ny = Math.round(by + (rand() * 2 - 1) * radius);
          if (nx >= 0 && ny >= 0 && nx < w && ny < h) attempt(ny * w + nx);
        }
        // And once near its own place.
        if (!like) attempt(Math.min(h - 1, Math.max(0, y + Math.round((rand() * 2 - 1) * reach * 0.6))) * w + Math.min(w - 1, Math.max(0, x + Math.round((rand() * 2 - 1) * reach * 0.6))));
        nn[i] = best;
        cost[i] = c;
      }
    }
    // Vote: every patch that covers a missing pixel proposes a colour.
    sums.fill(0);
    weights.fill(0);
    const crisp = last && round === rounds - 1;
    for (const i of targets) {
      const x = i % w, y = (i / w) | 0, j = nn[i], jx = j % w, jy = (j / w) | 0;
      const vote = Math.exp(-cost[i] / sigma) + 1e-6;
      const reach = crisp ? 1 : R;
      for (let dy = -reach; dy <= reach; dy++) {
        const ty = y + dy;
        if (ty < 0 || ty >= h) continue;
        for (let dx = -reach; dx <= reach; dx++) {
          const tx = x + dx;
          if (tx < 0 || tx >= w) continue;
          const t = ty * w + tx;
          if (!hole[t]) continue;
          const s = ((jy + dy) * w + jx + dx) * 3;
          const v = crisp && !dx && !dy ? vote * 6 : vote;
          sums[t * 3] += rgb[s] * v; sums[t * 3 + 1] += rgb[s + 1] * v; sums[t * 3 + 2] += rgb[s + 2] * v;
          weights[t] += v;
        }
      }
    }
    for (let i = 0; i < w * h; i++)
      if (hole[i] && weights[i])
        for (let c = 0; c < 3; c++) rgb[i * 3 + c] = sums[i * 3 + c] / weights[i];
  }
  return { nn, w, h };
}
