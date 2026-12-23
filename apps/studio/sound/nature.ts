/**
 * Sounds of the world: wind, rain, sea, thunder, fire, paper, clockwork, bells,
 * things that hit, scrape and creak, and an animal's roar.
 * Synthesised (no samples, no licence questions), any length, and driven by a
 * `force` curve, so a bed can follow what the picture does.
 */
import {
  Biquad,
  OnePole,
  Rng,
  Svf,
  TAU,
  dbToGain,
  filterStereo,
  measureLoudness,
  mixInto,
  panGains,
  reverb,
  scale,
  stereo,
  streamSeed,
  truePeakDb,
  type PcmAudio,
  type SpaceParams,
  type Stereo,
} from "./dsp.js";

export const NATURE_KINDS = ["wind", "gust", "rain", "thunder", "sea", "crash", "fire", "paper", "clock", "ratchet", "bell", "clang", "knock", "thump", "skid", "creak", "roar"] as const;
export type NatureKind = (typeof NATURE_KINDS)[number];

interface Spec {
  /** A bed fills its length; an event has a hit point. */
  bed: boolean;
  seconds: number;
  lufs: number;
  peakDb: number;
  wet: number;
  tail: number;
  /** Hit point in seconds, for an event of `s` seconds. */
  hit: (s: number) => number;
  about: string;
}

export const NATURE_SPECS: Record<NatureKind, Spec> = {
  wind: { bed: true, seconds: 12, lufs: -26, peakDb: -10, wet: 0.15, tail: 0, hit: () => 0, about: "moving air; force = how strong" },
  rain: { bed: true, seconds: 12, lufs: -27, peakDb: -10, wet: 0.08, tail: 0, hit: () => 0, about: "steady rain with single drops" },
  sea: { bed: true, seconds: 14, lufs: -25, peakDb: -9, wet: 0.12, tail: 0, hit: () => 0, about: "slow swells" },
  fire: { bed: true, seconds: 10, lufs: -28, peakDb: -10, wet: 0.06, tail: 0, hit: () => 0, about: "low burn with crackle" },
  clock: { bed: true, seconds: 8, lufs: -30, peakDb: -12, wet: 0.14, tail: 0.3, hit: () => 0.02, about: "tick-tock; --rate ticks a minute (120)" },
  ratchet: { bed: true, seconds: 1.6, lufs: -25, peakDb: -10, wet: 0.12, tail: 0.3, hit: () => 0.02, about: "winding or a gear train; --rate clicks a minute (900, slow 200, fast 2500); force = speed" },
  gust: { bed: false, seconds: 2.6, lufs: -20, peakDb: -7, wet: 0.15, tail: 0.4, hit: (s) => s * 0.4, about: "one hit of wind; hit = its top; a --force curve is its whole shape" },
  thunder: { bed: false, seconds: 7, lufs: -17, peakDb: -4, wet: 0.35, tail: 1.2, hit: () => 0.03, about: "crack and roll; force 1 near, 0.2 far" },
  crash: { bed: false, seconds: 5, lufs: -18, peakDb: -5, wet: 0.14, tail: 0.6, hit: (s) => s * 0.26, about: "a wave breaks; hit = the break" },
  paper: { bed: false, seconds: 0.9, lufs: -25, peakDb: -9, wet: 0.08, tail: 0.15, hit: (s) => s * 0.3, about: "a sheet moves or a page turns" },
  bell: { bed: false, seconds: 6, lufs: -21, peakDb: -8, wet: 0.3, tail: 1, hit: () => 0.01, about: "bronze bell; --pitch Hz (220)" },
  clang: { bed: false, seconds: 1.8, lufs: -21, peakDb: -7, wet: 0.16, tail: 0.3, hit: () => 0.002, about: "light metal is hit: a crown, a cup, a blade; --pitch Hz (880)" },
  knock: { bed: false, seconds: 0.35, lufs: -21, peakDb: -6, wet: 0.1, tail: 0.15, hit: () => 0.002, about: "wood, a hoof, a step, a latch; --pitch Hz (110, latch 400)" },
  thump: { bed: false, seconds: 0.9, lufs: -19, peakDb: -5, wet: 0.1, tail: 0.2, hit: () => 0.004, about: "something heavy lands; --pitch Hz (48)" },
  skid: { bed: false, seconds: 0.8, lufs: -23, peakDb: -8, wet: 0.1, tail: 0.2, hit: () => 0.03, about: "a brake, a slide, a scrape; --pitch Hz of the squeal (1250)" },
  creak: { bed: false, seconds: 0.45, lufs: -27, peakDb: -10, wet: 0.12, tail: 0.15, hit: () => 0.05, about: "a joint, a door, a rope; --pitch creaks a second (34)" },
  roar: { bed: false, seconds: 1.9, lufs: -18, peakDb: -4, wet: 0.2, tail: 0.5, hit: () => 0.07, about: "a large animal; force = how wide the mouth is open; --pitch Hz (110)" },
};

export type ForceKey = readonly [seconds: number, value: number];

export interface NatureOptions {
  seconds?: number;
  seed?: number;
  /** 0–1 over time, or one value. Drives level and brightness together. */
  force?: number | readonly ForceKey[];
  /** Ticks per minute (clock, ratchet). */
  rate?: number;
  /** Pitch in Hz (see each kind). */
  pitch?: number;
  space: SpaceParams;
  sampleRate?: number;
}

const PITCH: Partial<Record<NatureKind, number>> = { clang: 880, knock: 110, thump: 48, skid: 1250, creak: 34, roar: 110 };

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

function forceAt(force: NatureOptions["force"], fallback: number): (t: number) => number {
  if (force === undefined) return () => fallback;
  if (typeof force === "number") return () => force;
  const keys = [...force].sort((a, b) => a[0] - b[0]);
  return (t) => {
    if (t <= keys[0]![0]) return keys[0]![1];
    for (let i = 1; i < keys.length; i++) {
      const a = keys[i - 1]!, b = keys[i]!;
      if (t <= b[0]) return a[1] + (b[1] - a[1]) * smooth((t - a[0]) / Math.max(1e-6, b[0] - a[0]));
    }
    return keys.at(-1)![1];
  };
}

/** Slow seeded curve, 0–1, with about `hz` changes per second. */
function wander(r: Rng, seconds: number, hz: number): (t: number) => number {
  const values = Array.from({ length: Math.ceil(seconds * hz) + 3 }, () => r.float());
  return (t) => {
    const x = Math.max(0, t * hz), i = Math.min(values.length - 2, Math.floor(x));
    return values[i]! + (values[i + 1]! - values[i]!) * smooth(x - i);
  };
}

const white = (r: Rng) => r.float() * 2 - 1;

interface Voice {
  out: Stereo;
  sr: number;
  r: Rng;
  seconds: number;
  force: (t: number) => number;
  /** The caller drew a force curve. */
  drawn: boolean;
  rate: number;
  pitch: number;
}

function air({ out, sr, r, seconds, force }: Voice, shape: (t: number) => number = () => 1, leaves = 0): void {
  const n = Math.round(seconds * sr);
  for (let ch = 0; ch < 2; ch++) {
    // Three bands that wander on their own; a thin one whistles in strong wind.
    const bands = [
      { f: new Svf(sr), lo: 90, hi: 320, q: 0.8, g: 1.5, w: wander(r, seconds, 0.7) },
      { f: new Svf(sr), lo: 240, hi: 1000, q: 1.7, g: 0.8, w: wander(r, seconds, 1.1) },
      { f: new Svf(sr), lo: 620, hi: 1500, q: 9, g: 0.1, w: wander(r, seconds, 0.9) },
      { f: new Svf(sr), lo: 2600, hi: 5200, q: 0.7, g: leaves, w: wander(r, seconds, 6) },
    ];
    const gusts = wander(r, seconds, 0.45), flutter = wander(r, seconds, 5);
    const soft = new OnePole(sr, 2200);
    let level = 0, gains = [0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      if (i % 32 === 0) {
        const f = force(t) * shape(t);
        const body = f * (0.55 + 0.45 * gusts(t));
        level = Math.pow(body, 1.35) * (0.86 + 0.14 * flutter(t));
        gains = bands.map((b, k) => {
          const w = b.w(t);
          b.f.set(b.lo * Math.pow(b.hi / b.lo, 0.25 * w + 0.75 * body), b.q);
          return k === 2 ? b.g * Math.pow(body, 2) * w : k === 3 ? b.g * w * w : b.g;
        });
      }
      const x = soft.process(white(r)) * 1.6;
      let y = 0;
      for (let k = 0; k < bands.length; k++) if (bands[k]!.g) y += bands[k]!.f.bandpass(x) * gains[k]!;
      out[ch]![i]! += y * level;
    }
  }
}

function rain(v: Voice): void {
  const { out, sr, r, seconds, force } = v;
  const n = Math.round(seconds * sr);
  for (let ch = 0; ch < 2; ch++) {
    const hiss = new Svf(sr), body = new Svf(sr), swell = wander(r, seconds, 0.8);
    hiss.set(3600, 0.6);
    body.set(700, 0.6);
    for (let i = 0; i < n; i++) {
      const t = i / sr, f = force(t), x = white(r);
      out[ch]![i]! += (hiss.bandpass(x) * 0.2 + body.bandpass(x) * 0.12) * f * (0.8 + 0.2 * swell(t));
    }
  }
  // Single drops: near ones are few and round, far ones many and thin.
  const drops = Math.round(seconds * 170);
  for (let k = 0; k < drops; k++) {
    const t0 = r.float() * seconds;
    if (r.float() > force(t0)) continue;
    const near = r.chance(0.06);
    const hz = near ? r.range(700, 1700) : r.range(1800, 5200);
    const decay = near ? 0.012 : r.range(0.0015, 0.004);
    const g = (near ? 0.16 : 0.07) * Math.pow(r.float(), 2);
    const [gl, gr] = panGains(r.range(-0.9, 0.9));
    const s = Math.round(t0 * sr), e = Math.min(n, s + Math.round(decay * 7 * sr));
    for (let i = s; i < e; i++) {
      const t = (i - s) / sr;
      const y = Math.sin(TAU * hz * (1 + (near ? 9 * t : 0)) * t) * Math.exp(-t / decay) * Math.min(1, t / 0.0006) * g;
      out[0][i]! += y * gl;
      out[1][i]! += y * gr;
    }
  }
}

function sea(v: Voice): void {
  const { out, sr, r, seconds, force } = v;
  const n = Math.round(seconds * sr);
  // Swells overlap, each with its own place, length and brightness.
  const swells: { at: number; up: number; down: number; g: number; pan: number }[] = [];
  for (let t = -4; t < seconds + 2; t += r.range(3.2, 5.2)) swells.push({ at: t + 2, up: r.range(1.6, 2.6), down: r.range(2.6, 4.4), g: r.range(0.55, 1), pan: r.range(-0.5, 0.5) });
  for (let ch = 0; ch < 2; ch++) {
    const deep = new Svf(sr), wash = new Svf(sr), foam = new Svf(sr);
    let roar = 0, hiss = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      if (i % 32 === 0) {
        let rise = 0, fall = 0;
        for (const s of swells) {
          const d = t - s.at, side = 1 + (ch ? s.pan : -s.pan) * 0.6;
          if (d < 0 && d > -s.up) rise += Math.pow(1 + d / s.up, 2.2) * s.g * side;
          else if (d >= 0 && d < s.down) {
            rise += Math.pow(1 - d / s.down, 2.4) * s.g * side;
            fall += Math.pow(1 - d / s.down, 1.4) * Math.min(1, d / 0.35) * s.g * side;
          }
        }
        const f = force(t);
        roar = (0.22 + rise * 0.8) * f;
        hiss = fall * f * f;
        deep.set(120 + 120 * rise, 0.6);
        wash.set(350 + 900 * rise * f, 0.55);
        foam.set(3000 + 1500 * fall, 0.6);
      }
      const x = white(r);
      out[ch]![i]! += deep.bandpass(x) * roar * 1.1 + wash.bandpass(x) * roar * 0.5 + foam.bandpass(x) * hiss * 0.24;
    }
  }
}

function crash(v: Voice): void {
  const { out, sr, r, seconds, force } = v;
  const n = Math.round(seconds * sr), hit = seconds * 0.26;
  const f = force(hit);
  for (let ch = 0; ch < 2; ch++) {
    const low = new Svf(sr), mid = new Svf(sr), foam = new Svf(sr), lumps = wander(r, seconds, 13), slow = wander(r, seconds, 3);
    for (let i = 0; i < n; i++) {
      const t = i / sr, d = t - hit;
      const roar = d < 0 ? Math.pow(Math.max(0, 1 + d / hit), 2.6) * 0.7 : Math.exp(-d / (seconds * 0.16));
      const slam = d < 0 ? 0 : Math.min(1, d / 0.03) * Math.exp(-d / 0.5);
      const fizz = d < 0 ? 0 : Math.min(1, d / 0.25) * Math.exp(-d / (seconds * 0.26));
      if (i % 32 === 0) {
        low.set(d < 0 ? 70 + 130 * roar : 60 + 170 * roar, 0.7);
        mid.set(250 + (900 + 1300 * f) * (d < 0 ? roar : Math.max(roar, slam)), 0.6);
        foam.set(2600 + 2600 * fizz, 0.6);
      }
      const x = white(r), rough = 0.7 + 0.3 * lumps(t);
      out[ch]![i]! += low.bandpass(x) * (roar + slam) * 1.4 + mid.bandpass(x) * (roar * 0.5 + slam * 0.8) * rough + foam.bandpass(x) * fizz * 0.4 * (0.6 + 0.4 * slow(t));
    }
  }
  // Spray falls back as many small drops.
  for (let k = 0; k < 260; k++) {
    const t0 = hit + 0.25 + Math.pow(r.float(), 1.6) * (seconds - hit - 0.6);
    const hz = r.range(1500, 4800), g = 0.05 * r.float() * f, s = Math.round(t0 * sr);
    const [gl, gr] = panGains(r.range(-0.9, 0.9));
    for (let i = s; i < Math.min(n, s + 700); i++) {
      const t = (i - s) / sr, y = Math.sin(TAU * hz * t) * Math.exp(-t / 0.0025) * Math.min(1, t / 0.0005) * g;
      out[0][i]! += y * gl;
      out[1][i]! += y * gr;
    }
  }
}

function thunder(v: Voice): void {
  const { out, sr, r, seconds, force } = v;
  const n = Math.round(seconds * sr), near = force(0);
  // The bolt is long, so its sound arrives as many rumbles, not one.
  const rolls = Array.from({ length: 16 }, (_, i) => ({
    at: i === 0 ? 0.02 : 0.05 + Math.pow(r.float(), 1.5) * seconds * 0.62,
    g: i === 0 ? 1 : r.range(0.25, 0.85),
    len: r.range(0.35, 1.1),
    pan: r.range(-0.5, 0.5),
  }));
  for (let ch = 0; ch < 2; ch++) {
    const sub = new Svf(sr), low = new Svf(sr), rough = wander(r, seconds, 17);
    let e = 0, c = 0;
    const crack = new Svf(sr);
    crack.set(1700, 0.5);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      if (i % 16 === 0) {
        e = 0;
        for (const p of rolls) {
          const d = t - p.at;
          if (d > 0) e += p.g * (1 + (ch ? p.pan : -p.pan)) * Math.min(1, d / (0.01 + 0.09 * (1 - near))) * Math.exp(-d / p.len);
        }
        e *= Math.pow(1 - t / seconds, 0.8);
        const open = Math.exp(-t / 0.9) * near;
        sub.set(55 + 35 * e, 0.8);
        low.set(130 + 60 * e + 800 * open, 0.55);
        // The crack is a few hard tears close together.
        c = near * near * [0.02, 0.055, 0.075, 0.13, 0.2].reduce((sum, at, k) => (t > at ? sum + Math.exp(-(t - at) / 0.03) / (1 + k * 0.6) : sum), 0);
      }
      const x = white(r);
      out[ch]![i]! += sub.bandpass(x) * e * 2.1 + low.bandpass(x) * e * (0.55 + 0.45 * rough(t)) + crack.bandpass(x) * c * 0.9;
    }
  }
}

function fire(v: Voice): void {
  const { out, sr, r, seconds, force } = v;
  const n = Math.round(seconds * sr);
  for (let ch = 0; ch < 2; ch++) {
    const low = new Svf(sr), breath = wander(r, seconds, 4), hiss = new Svf(sr);
    low.set(180, 0.6);
    hiss.set(2400, 0.6);
    for (let i = 0; i < n; i++) {
      const t = i / sr, f = force(t), x = white(r);
      out[ch]![i]! += low.bandpass(x) * f * (0.4 + 0.6 * breath(t)) * 0.8 + hiss.bandpass(x) * f * 0.035;
    }
  }
  crackle(v, 13, 0.55);
}

/** Short dry snaps in loose groups. */
function crackle({ out, sr, r, seconds, force }: Voice, perSecond: number, gain: number): void {
  const n = Math.round(seconds * sr);
  for (let t0 = 0; t0 < seconds; t0 += (-Math.log(1 - r.float() * 0.999) / perSecond) * (r.chance(0.3) ? 0.15 : 1.2)) {
    if (r.float() > force(t0) + 0.1) continue;
    const g = gain * Math.pow(r.float(), 3) + 0.02, hz = r.range(900, 4200), q = new Svf(sr), decay = r.range(0.002, 0.012);
    q.set(hz, 1.6);
    const [gl, gr] = panGains(r.range(-0.7, 0.7));
    const s = Math.round(t0 * sr);
    for (let i = s; i < Math.min(n, s + Math.round(decay * 7 * sr)); i++) {
      const t = (i - s) / sr, y = q.bandpass(white(r)) * Math.exp(-t / decay) * Math.min(1, t / 0.0004) * g * 2;
      out[0][i]! += y * gl;
      out[1][i]! += y * gr;
    }
  }
}

function paper(v: Voice): void {
  const { out, sr, r, seconds, force } = v;
  const n = Math.round(seconds * sr);
  const shape = (t: number) => Math.sin(Math.PI * Math.pow(Math.min(1, t / seconds), 0.58)) ** 1.6;
  const texture = wander(r, seconds, 60), folds = wander(r, seconds, 14);
  for (let ch = 0; ch < 2; ch++) {
    const a = new Svf(sr), b = new Svf(sr);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      if (i % 32 === 0) {
        a.set(1300 + 2600 * folds(t) + ch * 90, 0.9);
        b.set(420 + 300 * folds(t), 0.8);
      }
      const x = white(r);
      out[ch]![i]! += (a.bandpass(x) * 0.7 + b.bandpass(x) * 0.35) * shape(t) * force(t) * (0.25 + 0.75 * Math.pow(texture(t), 2));
    }
  }
  crackle({ ...v, force: (t) => shape(t) * force(t) }, 38, 0.35);
}

/** One small mechanical strike: a hard click that rings in its case. */
function strike({ out, sr, r }: Voice, t0: number, hz: number, g: number, pan: number): void {
  const s = Math.round(t0 * sr), bp = new Svf(sr);
  bp.set(hz * 2.1, 2);
  const [gl, gr] = panGains(pan);
  const modes = [
    { hz, d: 0.02, g: 0.5 },
    { hz: hz * 2.76, d: 0.011, g: 0.3 },
    { hz: hz * 0.41, d: 0.03, g: 0.35 },
  ];
  for (let i = s; i < Math.min(out[0].length, s + Math.round(0.2 * sr)); i++) {
    const t = (i - s) / sr;
    let y = bp.bandpass(white(r)) * Math.exp(-t / 0.003) * 1.1;
    for (const m of modes) y += Math.sin(TAU * m.hz * t) * Math.exp(-t / m.d) * m.g;
    y *= Math.min(1, t / 0.0005) * g;
    out[0][i]! += y * gl;
    out[1][i]! += y * gr;
  }
}

function clock(v: Voice): void {
  const step = 60 / v.rate;
  for (let k = 0; k * step < v.seconds - 0.05; k++) {
    const t = k * step + 0.02, tock = k % 2;
    strike(v, t, tock ? 1180 : 1560, 0.5 * v.force(t), tock ? 0.12 : -0.12);
    strike(v, t + 0.028, tock ? 2300 : 2700, 0.14 * v.force(t), 0);
  }
}

function ratchet(v: Voice): void {
  let t = 0.02;
  while (t < v.seconds - 0.02) {
    const speed = Math.max(0.06, v.force(t));
    strike(v, t, v.r.range(1500, 1750), 0.45 * (0.7 + 0.3 * v.r.float()), v.r.range(-0.15, 0.15));
    t += 60 / v.rate / speed;
  }
}

function bell(v: Voice): void {
  const { out, sr, r, seconds, pitch, force } = v;
  const n = Math.round(seconds * sr), g0 = force(0);
  // Partials of a cast bell: hum, prime, tierce, quint, nominal and above.
  const partials: [ratio: number, gain: number, life: number][] = [
    [0.5, 0.5, 1], [1, 0.6, 0.72], [1.19, 0.5, 0.55], [1.5, 0.22, 0.4], [2, 0.6, 0.42], [2.51, 0.22, 0.25], [2.66, 0.18, 0.22], [3.01, 0.2, 0.18], [4.17, 0.14, 0.1], [5.43, 0.08, 0.06],
  ];
  for (const [ratio, gain, life] of partials) {
    const hz = pitch * ratio;
    if (hz > 9000) continue;
    // Each partial is a close pair, so the tone beats slowly.
    const beat = r.range(0.25, 0.8), phase = r.float() * TAU, decay = (seconds / 3.4) * life, pan = r.range(-0.35, 0.35);
    const [gl, gr] = panGains(pan);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const y = (Math.sin(TAU * hz * t) + 0.7 * Math.sin(TAU * (hz + beat) * t + phase)) * Math.exp(-t / decay) * Math.min(1, t / 0.002) * gain * (ratio > 2 ? g0 : 1) * 0.3;
      out[0][i]! += y * gl;
      out[1][i]! += y * gr;
    }
  }
}

/** Partials of a thin metal ring, each a close pair, so that it shimmers. */
function clang({ out, sr, r, seconds, pitch, force }: Voice): void {
  const n = Math.round(seconds * sr), hard = 0.6 + 0.6 * force(0);
  const partials = [[1, 1], [2.32, 0.8], [2.76, 0.55], [4.25, 0.6], [5.4, 0.35], [6.63, 0.4], [8.93, 0.22]] as const;
  partials.forEach(([ratio, gain], k) => {
    const hz = pitch * ratio;
    if (hz > 11000) return;
    const decay = (seconds / 4.2) / (1 + 0.55 * k), g = gain * Math.pow(hard, k) * 0.2;
    for (const side of [-1, 1]) {
      const phase = r.float() * TAU, [gl, gr] = panGains(side * 0.25), w = TAU * hz * (1 + side * 0.0011);
      for (let i = 0; i < n; i++) {
        const t = i / sr, y = Math.sin(w * t + phase) * Math.exp(-t / decay) * Math.min(1, t / 0.0006) * g;
        out[0][i]! += y * gl;
        out[1][i]! += y * gr;
      }
    }
  });
  burst(out, sr, r, 5200, 0.7, 0.005, 0.9 * hard);
}
/** The first contact: a few milliseconds of filtered noise. */
function burst(out: Stereo, sr: number, r: Rng, hz: number, q: number, decay: number, gain: number): void {
  for (const ch of out) {
    const f = new Svf(sr);
    f.set(Math.min(hz, sr * 0.4), q);
    for (let i = 0; i < Math.min(ch.length, Math.round(decay * 8 * sr)); i++) {
      const t = i / sr;
      ch[i]! += f.bandpass(white(r)) * Math.exp(-t / decay) * Math.min(1, t / 0.0004) * gain;
    }
  }
}
/** A body that is hit: its tone starts high and falls to rest. */
function body(v: Voice, fall: number, fallS: number, decay: number, gain: number): void {
  const { out, sr, pitch } = v;
  for (let i = 0; i < Math.min(out[0].length, Math.round(decay * 9 * sr)); i++) {
    const t = i / sr;
    const y = Math.sin(TAU * pitch * (t + fall * fallS * (1 - Math.exp(-t / fallS)))) * Math.exp(-t / decay) * Math.min(1, t / 0.0015) * gain;
    out[0][i]! += y;
    out[1][i]! += y;
  }
}
function knock(v: Voice): void {
  body(v, 0.9, 0.012, 0.045, 0.6);
  body({ ...v, pitch: v.pitch * 3.1 }, 0.2, 0.01, 0.016, 0.3);
  burst(v.out, v.sr, v.r, 1600, 0.6, 0.007, 0.8 * v.force(0));
}
function thump(v: Voice): void {
  body(v, 1.3, 0.03, 0.17, 0.9);
  body({ ...v, pitch: v.pitch * 2.2 }, 0.8, 0.015, 0.05, 0.4);
  burst(v.out, v.sr, v.r, 420, 0.6, 0.03, 0.8 * v.force(0));
}
function skid({ out, sr, r, seconds, pitch, force }: Voice): void {
  const n = Math.round(seconds * sr), grain = wander(r, seconds, 34), slow = wander(r, seconds, 5);
  for (let ch = 0; ch < 2; ch++) {
    const f = new Svf(sr), low = new Svf(sr);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, u = t / seconds, level = Math.min(1, t / 0.03) * Math.pow(1 - u, 1.3) * force(t);
      if (i % 32 === 0) { f.set(1500 - 800 * u, 0.7); low.set(420 - 160 * u, 0.8); }
      const x = white(r), rough = 0.35 + 0.65 * grain(t);
      // The squeal sinks while the thing gets slower, and is never quite steady.
      phase += (TAU * pitch * (1 - 0.28 * u + 0.05 * (slow(t) - 0.5))) / sr;
      out[ch]![i]! += ((f.bandpass(x) * 0.7 + low.bandpass(x) * 0.5) * rough + Math.sin(phase) * 0.07 * rough) * level;
    }
  }
}
function creak({ out, sr, r, seconds, pitch, force }: Voice): void {
  const n = Math.round(seconds * sr), hz = wander(r, seconds, 9);
  const a = new Svf(sr), b = new Svf(sr);
  let phase = 1, hit = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, u = t / seconds;
    phase += (pitch * (1 + 1.2 * u) * (0.75 + 0.5 * hz(t))) / sr;
    if (phase >= 1) { phase -= 1; hit = 0.6 + 0.4 * r.float(); }
    hit *= Math.exp(-1 / (0.0022 * sr));
    if (i % 32 === 0) { a.set(900 + 500 * u + 300 * hz(t), 5); b.set(2300 + 500 * u, 3); }
    const x = white(r) * hit, y = (a.bandpass(x) + b.bandpass(x) * 0.6) * Math.min(1, t / 0.04) * smooth((1 - u) * 5) * force(t);
    out[0][i]! += y;
    out[1][i]! += y * 0.9;
  }
}
/** Rough voice pulses through a throat that opens and closes with the force. */
function roar({ out, sr, r, seconds, pitch, force }: Voice): void {
  const n = Math.round(seconds * sr), shake = wander(r, seconds, 26), breath = wander(r, seconds, 45);
  const throat = [new Svf(sr), new Svf(sr), new Svf(sr), new Svf(sr)], chest = new OnePole(sr, 5200);
  let phase = 0, half = 0, mouth = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, u = t / seconds;
    if (i % 32 === 0) {
      mouth = Math.min(1, t / 0.07) * (u < 0.5 ? 1 - 0.1 * u : 0.95 * smooth((1 - u) * 2)) * Math.min(1, force(t) * 1.4);
      throat[0]!.set(230 + 330 * mouth, 2.4);
      throat[1]!.set(620 + 580 * mouth, 3);
      throat[2]!.set(1900 + 350 * mouth, 4);
      throat[3]!.set(3000, 4);
    }
    // The pitch rises into the roar and sinks out of it.
    const hz = pitch * (0.55 + 0.5 * Math.exp(-(((u - 0.18) / 0.38) ** 2))) * (1 + 0.12 * (shake(t) - 0.5));
    phase = (phase + hz / sr) % 1;
    half = (half + hz / 2 / sr) % 1;
    const pulse = (phase * 2 - 1) + 0.6 * (half * 2 - 1), rasp = white(r) * (phase < 0.5 ? 1.1 : 0.25) * (0.4 + breath(t));
    const x = chest.process(pulse * (0.45 + 0.75 * shake(t)) + rasp * 0.8);
    const y = throat[0]!.bandpass(x) + throat[1]!.bandpass(x) * 0.8 + throat[2]!.bandpass(x) * 0.3 + throat[3]!.bandpass(x) * 0.14 + Math.sin(TAU * half) * 0.22;
    const loud = Math.tanh(1.9 * y) * Math.pow(mouth, 0.8) * 0.5;
    out[0][i]! += loud;
    out[1][i]! += loud;
  }
}

const PLAY: Record<NatureKind, (v: Voice) => void> = {
  clang,
  knock,
  thump,
  skid,
  creak,
  roar,
  wind: (v) => air(v),
  gust: (v) => {
    if (v.drawn) return air(v, undefined, 0.35);
    const top = v.seconds * 0.4;
    air(v, (t) => (t < top ? Math.pow(smooth(t / top), 1.5) : Math.pow(1 - smooth((t - top) / (v.seconds - top)), 1.2)), 0.35);
  },
  rain,
  sea,
  crash,
  thunder,
  fire,
  paper,
  clock,
  ratchet,
  bell,
};

export interface NatureSound extends PcmAudio {
  /** Offset of the hit point from the start of the sound. */
  anchorMs: number;
}

export function renderNature(kind: NatureKind, o: NatureOptions): NatureSound {
  const spec = NATURE_SPECS[kind];
  if (!spec) throw new Error(`Unknown sound "${kind}". Sounds: ${NATURE_KINDS.join(", ")}.`);
  const sr = o.sampleRate ?? 48000;
  const seconds = o.seconds ?? spec.seconds;
  if (!(seconds >= 0.1 && seconds <= 180)) throw new Error("A sound is 0.1 to 180 seconds long.");
  const rate = o.rate ?? (kind === "ratchet" ? 900 : 120);
  if (!(rate >= 6 && rate <= 6000)) throw new Error("The rate is 6 to 6000 per minute.");
  const pitch = o.pitch ?? PITCH[kind] ?? 220;
  if (!(pitch >= 10 && pitch <= 4000)) throw new Error("The pitch is 10 to 4000 Hz.");
  const keys = typeof o.force === "object" ? o.force.map((k) => k[1]) : [o.force ?? 0.7];
  if (!keys.length || keys.some((x) => !(x >= 0 && x <= 1))) throw new Error("Force is 0 to 1.");
  const r = new Rng(streamSeed((o.seed ?? 1) >>> 0, `nature:${kind}`));
  const total = Math.round((seconds + spec.tail) * sr);
  const dry = stereo(total);
  PLAY[kind]({ out: dry, sr, r, seconds, force: forceAt(o.force, 0.7), drawn: typeof o.force === "object", rate, pitch });
  const out = stereo(total);
  mixInto(out, dry, 0, 1);
  mixInto(out, reverb(dry, sr, o.space), 0, spec.wet * 2);
  filterStereo(out, () => Biquad.make("highpass", sr, 32, Math.SQRT1_2));
  filterStereo(out, () => Biquad.make("lowpass", sr, 9000, Math.SQRT1_2));
  // Soft ends, so a bed can start and stop anywhere without a click.
  const fadeIn = Math.round((spec.bed && kind !== "clock" && kind !== "ratchet" ? Math.min(0.5, seconds / 6) : 0.001) * sr);
  const fadeOut = Math.round(Math.min(0.8, seconds / 5) * sr);
  for (const ch of out) {
    for (let i = 0; i < fadeIn; i++) ch[i]! *= smooth(i / fadeIn);
    for (let i = 0; i < fadeOut; i++) ch[total - 1 - i]! *= smooth(i / fadeOut);
  }
  const loud = measureLoudness(out[0].length < 0.4 * sr ? pad(out, Math.round(0.4 * sr)) : out, sr).maxMomentary;
  // A weak force must stay weak: the level target belongs to full force.
  const force = Math.max(...keys);
  if (Number.isFinite(loud) && loud > -70) scale(out, dbToGain(spec.lufs + 12 * (force - 0.7) - loud));
  const peak = truePeakDb(out);
  if (peak > spec.peakDb) scale(out, dbToGain(spec.peakDb - peak));
  // A drawn gust is at its top where the curve is.
  const top = kind === "gust" && typeof o.force === "object" ? Math.min(seconds, o.force.reduce((a, b) => (b[1] > a[1] ? b : a))[0]) : spec.hit(seconds);
  return { pcm: out, sampleRate: sr, anchorMs: Math.round(top * 1000) };
}

function pad(buf: Stereo, length: number): Stereo {
  const out = stereo(length);
  mixInto(out, buf, 0, 1);
  return out;
}

/** "0.4", or "0:0.2 3.5:1 6:0" (seconds:value). */
export function parseForce(text: string): number | ForceKey[] {
  if (!text.includes(":")) {
    const value = Number(text);
    if (!text.trim() || !(value >= 0 && value <= 1)) throw new Error('--force is 0 to 1, or a curve such as "0:0.2 3.5:1 6:0" (seconds:force).');
    return value;
  }
  return text.trim().split(/[\s,]+/).map((pair) => {
    const [t, value, more] = pair.split(":").map(Number);
    if (more !== undefined || !Number.isFinite(t) || !(value! >= 0 && value! <= 1)) throw new Error(`Bad force key "${pair}": use seconds:force, force 0 to 1.`);
    return [t!, value!] as const;
  });
}

export const natureHelp = `bun run studio sound <project-dir> <kind> [--name <name>] [--seconds N] [--force F]
    [--rate N] [--pitch Hz] [--seed N] [--mood calm|bright|cinematic]
    A sound of the world, synthesised and licence-free: audio/world/<name>.wav.
${NATURE_KINDS.map((k) => `    ${k.padEnd(8)} ${NATURE_SPECS[k].bed ? "bed  " : "event"} ${NATURE_SPECS[k].about}`).join("\n")}
    --force: 0 to 1, or a curve over seconds that follows the picture, such as
    "0:0.2 3.5:1 6:0". Prints the hit point of an event as anchorMs. Most sounds
    ring out a little after --seconds: durationMs is the whole length.`;
