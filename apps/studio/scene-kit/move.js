// DemoHunter scene kit — MIT. Copied into a project as scenes/kit/move.js.
//
// Motion as pure functions of time. Everything here takes the scene's local
// time in ms and returns a value, so any frame can be drawn first, twice or
// alone and is always the same.
//
//   track(keys)              keyed value: numbers, arrays or #rrggbb colours
//   springs(keys, options)   the same keys followed by a spring (overshoot)
//   lag(fn, ms)              the same motion later: follow-through, overlap
//   path(points)             a smooth line: .at(0..1), .angle(0..1), .length
//   wave(ms, period, phase)  -1..1, for breathing and idling
//   noise(x, y, seed)        smooth random -1..1; drift(ms, …) is noise in time
//   twos(ms, fps)            stepped time, the hand-made look
//   between(ms, a, b, ease)  0..1 progress of a window
//   mix(a, b, t)             numbers, arrays or colours
//   E                        easing functions by role

/** Easing by role. Each maps 0..1 to about 0..1. */
export const E = {
  linear: (t) => t,
  /** Arrive: fast, then a long settle. */
  out: (t) => 1 - (1 - t) ** 4,
  /** Arrive softly (cameras that stop). */
  soft: (t) => 1 - (1 - t) ** 2.4,
  /** Leave: slow start, fast end. */
  in: (t) => t ** 3.2,
  /** Move from rest to rest. */
  inOut: (t) => (t < 0.5 ? 8 * t ** 4 : 1 - 8 * (1 - t) ** 4),
  /** Gentle rest to rest: long camera moves. */
  sine: (t) => 0.5 - Math.cos(Math.PI * t) / 2,
  /** Pull back first, then go (anticipation built in). */
  anticipate: (t) => t * t * (2.7 * t - 1.7),
  /** Go past the target by about 8%, then settle. */
  over: (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2,
  /** Heavy landing: accelerates into the stop. */
  drop: (t) => (t < 0.72 ? (t / 0.72) ** 2 : 1 - 0.06 * Math.sin(((t - 0.72) / 0.28) * Math.PI)),
  hold: (t) => (t < 1 ? 0 : 1),
};

const clamp01 = (t) => Math.min(1, Math.max(0, t));
const channel = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
/** Blend two numbers, two same-length arrays or two #rrggbb colours. */
export function mix(a, b, t) {
  if (typeof a === "number") return a + (b - a) * t;
  if (Array.isArray(a)) return a.map((v, i) => mix(v, b[i], t));
  return `#${[0, 1, 2].map((i) => Math.round(Math.min(255, Math.max(0, mix(channel(a, i), channel(b, i), t)))).toString(16).padStart(2, "0")).join("")}`;
}

/** Progress of the window from a to b (ms), eased. */
export function between(ms, a, b, ease = E.sine) {
  return ease(clamp01((ms - a) / Math.max(1e-6, b - a)));
}

const easeOf = (ease) => {
  const fn = typeof ease === "function" ? ease : E[ease ?? "inOut"];
  if (!fn) throw new Error(`Unknown ease "${ease}". Use ${Object.keys(E).join(", ")} or a function.`);
  return fn;
};
const checked = (keys) => {
  if (!keys?.length) throw new Error("A track needs at least one key: [ms, value, ease?].");
  keys.forEach((k, i) => {
    if (!Number.isFinite(k[0]) || (i && k[0] < keys[i - 1][0]))
      throw new Error(`Track keys must have rising times in ms (key ${i}).`);
  });
  return keys;
};

/**
 * Keyed motion: track([[0, 10], [800, 40, "out"], [2000, 40], [2600, 0, "in"]]).
 * A key's ease is how the value arrives at that key. Before the first key and
 * after the last, the value holds. "flow" passes through a key without
 * stopping (a smooth curve through the neighbours).
 */
export function track(keys) {
  checked(keys);
  const eases = keys.map((k) => (k[2] === "flow" ? "flow" : easeOf(k[2])));
  const slope = (i) => {
    const p = keys[Math.max(0, i - 1)], n = keys[Math.min(keys.length - 1, i + 1)];
    const stops = i === 0 || i === keys.length - 1 || (eases[i] !== "flow" && eases[i + 1] !== "flow");
    const dt = n[0] - p[0];
    return (a, b) => (stops || !dt ? 0 : (b - a) / dt);
  };
  const curve = (i, t) => {
    const k0 = keys[i - 1], k1 = keys[i], dt = k1[0] - k0[0];
    const h = (a, b, m0, m1) => {
      const t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * m0 * dt + (3 * t2 - 2 * t3) * b + (t3 - t2) * m1 * dt;
    };
    const s0 = slope(i - 1), s1 = slope(i);
    const before = keys[Math.max(0, i - 2)][1], after = keys[Math.min(keys.length - 1, i + 1)][1];
    const one = (a, b, p, n) => h(a, b, s0(p, b), s1(a, n));
    return Array.isArray(k0[1]) ? k0[1].map((v, j) => one(v, k1[1][j], before[j], after[j])) : one(k0[1], k1[1], before, after);
  };
  // A copy: the scene may add to what it gets.
  const own = (v) => (Array.isArray(v) ? [...v] : v);
  return (ms) => {
    if (ms <= keys[0][0]) return own(keys[0][1]);
    let i = 1;
    while (i < keys.length && ms >= keys[i][0]) i++;
    if (i === keys.length) return own(keys.at(-1)[1]);
    const t = (ms - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0] || 1);
    if (eases[i] === "flow" || (i > 0 && eases[i - 1] === "flow" && i < keys.length && keys[i][2] === undefined)) return curve(i, t);
    return mix(keys[i - 1][1], keys[i][1], eases[i](t));
  };
}

/**
 * A spring that is pulled to each key's value at its time: exact at any ms,
 * and it keeps its speed when the target changes. Numbers or arrays.
 * settle: about how long (ms) it needs; bounce: 0 none … 0.6 lively.
 */
export function springs(keys, { settle = 700, bounce = 0.25 } = {}) {
  checked(keys);
  const zeta = Math.max(0.12, 1 - bounce);
  const w = 4.6 / (Math.min(1, zeta) * (settle / 1000));
  const step = (ms) => {
    const s = ms / 1000;
    if (s <= 0) return 0;
    if (zeta >= 0.999) return 1 - Math.exp(-w * s) * (1 + w * s);
    const d = w * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * w * s) * (Math.cos(d * s) + ((zeta * w) / d) * Math.sin(d * s));
  };
  const one = (pick) => (ms) => {
    let v = pick(keys[0][1]);
    for (let i = 1; i < keys.length && keys[i][0] <= ms; i++) v += (pick(keys[i][1]) - pick(keys[i - 1][1])) * step(ms - keys[i][0]);
    return v;
  };
  if (!Array.isArray(keys[0][1])) return one((v) => v);
  const all = keys[0][1].map((_, j) => one((v) => v[j]));
  return (ms) => all.map((f) => f(ms));
}

/** The same motion, later: ears after the head, a scarf after the body. */
export const lag = (fn, ms) => (time) => fn(time - ms);

/** Speed of a motion per second (numbers): for squash, tilt and blur. */
export const speed = (fn, ms, step = 8) => ((fn(ms + step) - fn(ms - step)) * 1000) / (2 * step);

/** -1..1 with the given period in ms. */
export const wave = (ms, period, phase = 0) => Math.sin((ms / period + phase) * Math.PI * 2);

const hash = (x, y, seed) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2147483647 ^ 0x5bd1e995);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 2147483648 - 1;
};
/** Smooth random -1..1 over a plane (use one axis for time). */
export function noise(x, y = 0, seed = 1) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = mix(hash(x0, y0, seed), hash(x0 + 1, y0, seed), u);
  const b = mix(hash(x0, y0 + 1, seed), hash(x0 + 1, y0 + 1, seed), u);
  return mix(a, b, v);
}
/** Slow wandering -1..1: hand-held cameras, floating things, wind gusts. */
export const drift = (ms, period = 2000, seed = 1) =>
  noise(ms / period, 0, seed) * 0.7 + noise((ms / period) * 2.3, 9, seed) * 0.3;

/** Time in steps: 12 a second reads as drawn "on twos". A part that Studio
 * plays faster or slower keeps its 12 steps a second. */
export const twos = (ms, fps = 12) => {
  const clock = globalThis.demohunterScene?.clock;
  if (clock && ms === clock.made) return clock.step(fps);
  return (Math.floor((ms * fps) / 1000 + 1e-6) * 1000) / fps;
};

/** A smooth line through points [[x, y], …], sampled at even speed. */
export function path(points, { closed = false } = {}) {
  if (points.length < 2) throw new Error("A path needs at least 2 points.");
  const n = points.length, spans = closed ? n : n - 1;
  const p = (i) => (closed ? points[((i % n) + n) % n] : points[Math.min(n - 1, Math.max(0, i))]);
  const raw = (s) => {
    const i = Math.min(spans - 1, Math.floor(s)), t = s - i;
    const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    return b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3));
  };
  const steps = spans * 32, table = [0];
  let last = raw(0);
  for (let i = 1; i <= steps; i++) {
    const q = raw((i / steps) * spans);
    table.push(table[i - 1] + Math.hypot(...q.map((v, k) => v - last[k])));
    last = q;
  }
  const length = table[steps];
  const at = (t) => {
    const want = clamp01(t) * length;
    let lo = 0, hi = steps;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (table[mid] <= want) lo = mid;
      else hi = mid;
    }
    const part = table[hi] === table[lo] ? 0 : (want - table[lo]) / (table[hi] - table[lo]);
    return raw(((lo + part) / steps) * spans);
  };
  return {
    at,
    length,
    /** Direction of travel in degrees (0 = right, 90 = down). */
    angle(t) {
      const a = at(t - 0.004), b = at(t + 0.004);
      return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    },
  };
}

/* ---------- deformers for stage.js layers ----------
 * Each returns (p, ms) => void that moves a mesh point p {x, y, z} given in
 * the picture's own pixels. Set layer.deform to one, or to a list. */

/**
 * Puppet pins (moving least squares, rigid): put pins on joints and tips,
 * move some, leave others. The picture between them bends without shearing.
 *   const pose = pins([[x, y], …]);  layer.deform = pose;
 *   stage.play((ms) => pose.move(1, dx, dy));      // from its rest place
 */
export function pins(rest, { stiffness = 1.6 } = {}) {
  const now = rest.map((p) => [...p]);
  const fn = (p) => {
    let W = 0, px = 0, py = 0, qx = 0, qy = 0;
    const w = fn.w;
    for (let i = 0; i < rest.length; i++) {
      const dx = rest[i][0] - p.x, dy = rest[i][1] - p.y;
      w[i] = 1 / ((dx * dx + dy * dy) ** stiffness + 1e-4);
      W += w[i];
      px += w[i] * rest[i][0]; py += w[i] * rest[i][1];
      qx += w[i] * now[i][0]; qy += w[i] * now[i][1];
    }
    px /= W; py /= W; qx /= W; qy /= W;
    let c = 0, s = 0;
    for (let i = 0; i < rest.length; i++) {
      const ax = rest[i][0] - px, ay = rest[i][1] - py, bx = now[i][0] - qx, by = now[i][1] - qy;
      c += w[i] * (ax * bx + ay * by);
      s += w[i] * (ax * by - ay * bx);
    }
    const r = Math.hypot(c, s) || 1, vx = p.x - px, vy = p.y - py;
    p.x = qx + (vx * c - vy * s) / r;
    p.y = qy + (vx * s + vy * c) / r;
  };
  fn.w = new Float64Array(rest.length);
  fn.move = (i, dx, dy) => { now[i][0] = rest[i][0] + dx; now[i][1] = rest[i][1] + dy; return fn; };
  /** Every pin back to its place; the stage does this before each frame. */
  fn.reset = () => rest.forEach((p, i) => { now[i][0] = p[0]; now[i][1] = p[1]; });
  fn.set = (i, x, y) => { now[i][0] = x; now[i][1] = y; return fn; };
  return fn;
}

/**
 * A bending chain of joints: an arm, a neck, a tail, a wing, a branch.
 *   const arm = chain([[shoulder], [elbow], [hand]], { reach: 80 });
 *   arm.bend([12, -20]);   // degrees at each joint but the last; adds up
 * `reach` (px): points further from the chain than this follow less, so the
 * body the chain grows from stays still. Points before the root do not move.
 */
export function chain(joints, { reach = Infinity, soft = 0.35 } = {}) {
  const count = joints.length - 1;
  const lengths = joints.slice(1).map((j, i) => Math.hypot(j[0] - joints[i][0], j[1] - joints[i][1]));
  let angles = new Array(count).fill(0);
  let frames = [];
  const solve = () => {
    frames = [];
    let x = joints[0][0], y = joints[0][1], turn = 0;
    for (let i = 0; i < count; i++) {
      turn += (angles[i] * Math.PI) / 180;
      const c = Math.cos(turn), s = Math.sin(turn);
      frames.push({ x, y, c, s });
      const dx = joints[i + 1][0] - joints[i][0], dy = joints[i + 1][1] - joints[i][1];
      x += dx * c - dy * s;
      y += dx * s + dy * c;
    }
  };
  solve();
  const fn = (p) => {
    // Nearest place on the chain: segment and position along it.
    let best = Infinity, seg = 0, along = 0;
    for (let i = 0; i < count; i++) {
      const [ax, ay] = joints[i], [bx, by] = joints[i + 1];
      const raw = ((p.x - ax) * (bx - ax) + (p.y - ay) * (by - ay)) / (lengths[i] ** 2 || 1);
      const t = Math.min(1, Math.max(0, raw));
      const d = Math.hypot(p.x - ax - (bx - ax) * t, p.y - ay - (by - ay) * t);
      if (d < best - 1e-6) { best = d; seg = i; along = i === count - 1 || (i === 0 && raw < 0) ? raw : t; }
    }
    const place = (i) => {
      const f = frames[i], dx = p.x - joints[i][0], dy = p.y - joints[i][1];
      return [f.x + dx * f.c - dy * f.s, f.y + dx * f.s + dy * f.c];
    };
    // Blend near each joint so the skin bends instead of folding. Before the
    // root it blends into the still body.
    let q = place(seg);
    const ease = (t) => t * t * (3 - 2 * t);
    if (along < soft) {
      const k = ease(clamp01(0.5 + (along / soft) * 0.5));
      const before = seg ? place(seg - 1) : [p.x, p.y];
      q = [before[0] + (q[0] - before[0]) * k, before[1] + (q[1] - before[1]) * k];
    } else if (along > 1 - soft && seg < count - 1) {
      const k = ease(clamp01(((along - (1 - soft)) / soft) * 0.5));
      const after = place(seg + 1);
      q = [q[0] + (after[0] - q[0]) * k, q[1] + (after[1] - q[1]) * k];
    }
    const hold = reach === Infinity ? 1 : 1 - ease(clamp01((best - reach) / (reach * 0.8)));
    p.x += (q[0] - p.x) * hold;
    p.y += (q[1] - p.y) * hold;
  };
  fn.bend = (degrees) => {
    angles = joints.slice(1).map((_, i) => (Array.isArray(degrees) ? (degrees[i] ?? 0) : degrees / count));
    solve();
    return fn;
  };
  fn.reset = () => fn.bend(joints.map(() => 0));
  /** Where joint i is now, for something that hangs from it. */
  fn.joint = (i) => {
    if (i < count) return [frames[i].x, frames[i].y];
    const f = frames[count - 1], dx = joints[count][0] - joints[count - 1][0], dy = joints[count][1] - joints[count - 1][1];
    return [f.x + dx * f.c - dy * f.s, f.y + dx * f.s + dy * f.c];
  };
  return fn;
}

/* `amount` and `height` below may be numbers or (ms) => number, so a gust can
 * grow and die. `clock` is (ms) => ms: a slowed or stopped time for the wobble. */
const at = (v, ms) => (typeof v === "function" ? v(ms) : v);
const same = (ms) => ms;

/**
 * Wind in something rooted: grass, trees, hair, a hanging sign.
 * from: the root that stays still; to: the free tip. amount: px at the tip.
 */
export function sway({ from, to, amount = 20, period = 2400, lean = 0, detail = 0.35, seed = 1, clock = same }) {
  const ax = to[0] - from[0], ay = to[1] - from[1], L = Math.hypot(ax, ay) || 1;
  const nx = ax / L, ny = ay / L;
  return (p, ms) => {
    const t = ((p.x - from[0]) * nx + (p.y - from[1]) * ny) / L;
    if (t <= 0) return;
    const now = clock(ms), k = t ** 1.7;
    const side = (p.x - from[0]) * -ny + (p.y - from[1]) * nx;
    const gust = Math.sin((now / period) * 6.2832 - t * 1.4 + seed) * 0.65 + drift(now - t * 260, period * 1.7, seed) * 0.5;
    const shiver = noise(now / (period * 0.16) - t * 2, side / (L * 0.22), seed + 5) * detail;
    const d = (at(lean, ms) + gust + shiver) * at(amount, ms) * k;
    p.x += -ny * d - nx * (d * d) / (2 * L);
    p.y += nx * d - ny * (d * d) / (2 * L);
  };
}

/**
 * Wind over a field: patches of grass or reeds lean as the gust passes.
 * area: [top, bottom] y in px, soft edges; direction: 1 right, -1 left.
 */
export function field({ area, amount = 14, length = 420, speed = 700, direction = 1, seed = 1, clock = same }) {
  const soft = (area[1] - area[0]) * 0.12;
  return (p, ms) => {
    const k = clamp01((p.y - area[0]) / soft) * clamp01((area[1] - p.y) / soft);
    if (!k) return;
    const t = clock(ms) / 1000, x = (p.x - direction * speed * t) / length;
    const gust = noise(x, p.y / (length * 0.8), seed) * 0.8 + noise(x * 3.1, p.y / (length * 0.3), seed + 3) * 0.35 + 0.25;
    const d = gust * at(amount, ms) * k;
    p.x += d * direction;
    p.y += Math.abs(d) * 0.22;
  };
}

/** Cloth seen from the side: a wave that runs along it and grows to the tip. */
export function flap({ from, to, amount = 18, length = 160, period = 420, seed = 0, clock = same }) {
  const ax = to[0] - from[0], ay = to[1] - from[1], L = Math.hypot(ax, ay) || 1, nx = ax / L, ny = ay / L;
  return (p, ms) => {
    const t = ((p.x - from[0]) * nx + (p.y - from[1]) * ny) / L;
    if (t <= 0) return;
    const a = ((t * L) / length - clock(ms) / period) * 6.2832 + seed;
    const d = (Math.sin(a) + 0.35 * Math.sin(a * 1.9 + 1)) * at(amount, ms) * Math.min(1.4, t) ** 1.3;
    p.x += -ny * d;
    p.y += nx * d;
  };
}

/**
 * Water: points move in circles that travel. direction in degrees (0 = right),
 * length and height in px. floor (y): stillness below, so a body keeps its base.
 */
export function swell({ height = 14, length = 700, period = 3600, direction = 0, floor, top, seed = 0, clock = same }) {
  const c = Math.cos((direction * Math.PI) / 180), s = Math.sin((direction * Math.PI) / 180);
  return (p, ms) => {
    const k = (floor === undefined || top === undefined ? 1 : clamp01((floor - p.y) / (floor - top))) * at(height, ms);
    const a = ((p.x * c + p.y * s) / length - clock(ms) / period) * Math.PI * 2 + seed;
    p.x += Math.cos(a) * k * c;
    p.y += Math.sin(a) * k;
  };
}

/** A fold that travels along a flat thing toward the viewer: paper, a banner. */
export function flutter({ from, to, height = 30, length = 240, period = 900, grow = 1, seed = 0, clock = same }) {
  const ax = to[0] - from[0], ay = to[1] - from[1], L = Math.hypot(ax, ay) || 1;
  return (p, ms) => {
    const t = ((p.x - from[0]) * ax + (p.y - from[1]) * ay) / (L * L);
    p.z += Math.sin(((t * L) / length - clock(ms) / period) * Math.PI * 2 + seed) * at(height, ms) * clamp01(t) ** grow;
  };
}
