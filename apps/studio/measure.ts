import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { launchRenderBrowser, openReplayRenderer } from "./render.js";
import { ensureIgnoredFolder, ensureRealFolders, loadBundle } from "./storage.js";
import { childEnv } from "./shot.js";
import { clipStart, totalDuration } from "./model.js";
import type { SceneObject } from "./web/scenes.js";

/** Numbers about motion, for the person or agent that makes the film: what
 * moves, where, how fast, in which order, and where nothing moves. They
 * describe; they do not pass or fail a film. */
export interface Sample {
  timeMs: number;
  objects: SceneObject[];
  /** 48×27 grey picture, base64. */
  thumb: string;
}
export interface MotionFile {
  format: "demohunter.motion";
  version: 1;
  everyMs: number;
  size: { width: number; height: number };
  samples: Sample[];
}
const THUMB = { w: 48, h: 27 };
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

export interface ObjectMotion {
  name: string;
  clip?: string;
  seenMs: [number, number][];
  from: [number, number];
  to: [number, number];
  /** Length of the path, and how straight it is (1 = a straight line). */
  travelPx: number;
  straight: number;
  fastest: { pxPerS: number; atMs: number };
  /** Moves without a slow start or a slow stop. */
  hardStart?: true;
  hardStop?: true;
  /** Ranges of 0.4 s and more in which it does not move, turn or grow. */
  restsMs: [number, number][];
  rotation?: [number, number];
  scale?: [number, number];
  opacity?: [number, number];
  /** Share of its box outside the picture at most, when over 0.02. */
  offscreen?: number;
  /** Steps from one sample to the next that are much larger than the steps
   * before and after: how far it slipped and turned. */
  jumps?: { atMs: number; px: number; degrees: number }[];
}

/** One sample's step against the three on each side, so that drawings held for
 * two frames ("on twos") and sudden but lasting starts are no jumps. */
export function objectJumps(times: number[], seen: (Seen | undefined)[], width: number): { atMs: number; px: number; degrees: number }[] {
  const steps = seen.map((b, i) => {
    const a = seen[i - 1];
    if (!a || !b) return undefined;
    const turn = Math.abs(((((b.rotation - a.rotation) % 360) + 540) % 360) - 180);
    return { px: Math.hypot(b.x - a.x, b.y - a.y), degrees: turn };
  });
  return steps.flatMap((s, i) => {
    if (!s) return [];
    const around = [-3, -2, -1, 1, 2, 3].flatMap((d) => steps[i + d] ?? []);
    // Without a neighbour on both sides it only appears or leaves.
    if (!steps[i - 1] || !steps[i + 1]) return [];
    const usual = { px: Math.max(...around.map((x) => x.px)), degrees: Math.max(...around.map((x) => x.degrees)) };
    return (s.px > width * 0.01 && s.px > usual.px * 2.5) || (s.degrees > 4 && s.degrees > usual.degrees * 2.5)
      ? [{ atMs: Math.round(times[i]!), px: Math.round(s.px), degrees: round(s.degrees) }]
      : [];
  });
}

/** Ranges of samples for which `test` holds, at least `minMs` long. */
function ranges(times: number[], test: (i: number) => boolean, minMs: number): [number, number][] {
  const out: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= times.length; i++) {
    if (i < times.length && test(i)) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      const range: [number, number] = [Math.round(times[start]!), Math.round(times[i - 1]!)];
      if (range[1] - range[0] >= minMs) out.push(range);
      start = -1;
    }
  }
  return out;
}

type Seen = Required<Pick<SceneObject, "x" | "y" | "left" | "top" | "right" | "bottom" | "rotation" | "scale" | "opacity">>;

/** One object's samples (undefined while it is not visible) in words of motion. */
export function describeMotion(
  name: string,
  times: number[],
  seen: (Seen | undefined)[],
  size: { width: number; height: number },
): ObjectMotion | undefined {
  const at = seen.flatMap((s, i) => (s ? [i] : []));
  if (!at.length) return;
  const first = seen[at[0]!]!, last = seen[at.at(-1)!]!;
  // Speed between neighbours, in px/s of the centre; and any change at all.
  const speed = times.map((t, i) => {
    const a = seen[i - 1], b = seen[i];
    return a && b ? (Math.hypot(b.x - a.x, b.y - a.y) * 1000) / (t - times[i - 1]!) : 0;
  });
  const changing = times.map((t, i) => {
    const a = seen[i - 1], b = seen[i];
    if (!a || !b) return false;
    const s = 1000 / (t - times[i - 1]!);
    const radius = Math.hypot(b.right - b.left, b.bottom - b.top) / 2;
    return (
      speed[i]! > 3 ||
      Math.abs(b.rotation - a.rotation) * s * (Math.PI / 180) * radius > 3 ||
      Math.abs(b.scale - a.scale) * s * radius > 3 ||
      Math.abs(b.opacity - a.opacity) * s > 0.02
    );
  });
  let travel = 0, top = 0;
  for (let i = 1; i < seen.length; i++) {
    const a = seen[i - 1], b = seen[i];
    if (a && b) travel += Math.hypot(b.x - a.x, b.y - a.y);
    if (speed[i]! > speed[top]!) top = i;
  }
  const extent = (key: "rotation" | "scale" | "opacity", least: number, digits: number): [number, number] | undefined => {
    const all = at.map((i) => seen[i]![key]);
    const low = Math.min(...all), high = Math.max(...all);
    return high - low > least ? [round(low, digits), round(high, digits)] : undefined;
  };
  const moving = at.filter((i) => speed[i]! > 3);
  const peak = speed[top]!;
  // Hard: it is at 60% of its top speed within one sample of rest.
  const hard = (i: number, side: -1 | 1) =>
    peak > 60 && speed[i]! > peak * 0.6 && seen[i + side] !== undefined && speed[i + side]! < 3 && i + side >= 0;
  const straight = Math.hypot(last.x - first.x, last.y - first.y);
  const outside = Math.max(
    ...at.map((i) => {
      const o = seen[i]!, w = o.right - o.left, h = o.bottom - o.top;
      const inside = Math.max(0, Math.min(size.width, o.right) - Math.max(0, o.left)) * Math.max(0, Math.min(size.height, o.bottom) - Math.max(0, o.top));
      return w * h > 0 ? 1 - inside / (w * h) : 0;
    }),
  );
  return {
    name,
    seenMs: ranges(times, (i) => seen[i] !== undefined, 0),
    from: [Math.round(first.x), Math.round(first.y)],
    to: [Math.round(last.x), Math.round(last.y)],
    travelPx: Math.round(travel),
    straight: travel > 1 ? round(straight / travel, 2) : 1,
    fastest: { pxPerS: Math.round(peak), atMs: Math.round(times[top]!) },
    ...(moving.length && hard(moving[0]!, -1) ? { hardStart: true as const } : {}),
    ...(moving.length && hard(moving.at(-1)!, 1) ? { hardStop: true as const } : {}),
    restsMs: ranges(times, (i) => seen[i] !== undefined && !changing[i], 400),
    ...((r) => (r ? { rotation: r } : {}))(extent("rotation", 0.2, 1)),
    ...((r) => (r ? { scale: r } : {}))(extent("scale", 0.01, 3)),
    ...((r) => (r ? { opacity: r } : {}))(extent("opacity", 0.02, 2)),
    ...(outside > 0.02 ? { offscreen: round(outside, 2) } : {}),
    ...((j) => (j.length ? { jumps: j.slice(0, 20) } : {}))(objectJumps(times, seen, size.width)),
  };
}

/** Mean change of brightness (0–255) from the sample before. */
export function energies(thumbs: Uint8Array[]): number[] {
  return thumbs.map((b, i) => {
    const a = thumbs[i - 1];
    if (!a) return 0;
    let sum = 0;
    for (let k = 0; k < b.length; k++) sum += Math.abs(b[k]! - a[k]!);
    return sum / b.length;
  });
}

/** Sudden changes that no cut explains: a pop, a slip, a flash. */
export function findJumps(times: number[], energy: number[], cuts: number[], everyMs: number): { atMs: number; times: number }[] {
  return times.flatMap((t, i) => {
    if (i === 0 || cuts.some((c) => c > times[i - 1]! - 1 && c <= t + 1)) return [];
    const near = [];
    for (let k = i - 5; k <= i + 5; k++) if (k !== i && k > 0 && k < energy.length) near.push(energy[k]!);
    if (near.length < 4) return [];
    near.sort((a, b) => a - b);
    const usual = Math.max(0.12, near[near.length >> 1]!);
    return energy[i]! > 2.2 && energy[i]! > usual * 5 ? [{ atMs: Math.round(t), times: Math.round(energy[i]! / usual) }] : [];
  });
}

const grey = async (jpegs: Buffer[]): Promise<Uint8Array[]> => {
  const { w, h } = THUMB;
  const child = spawn(
    process.env.FFMPEG_PATH || "ffmpeg",
    ["-v", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-i", "pipe:0", "-vf", `scale=${w}:${h}:flags=area,format=gray`, "-f", "rawvideo", "pipe:1"],
    { stdio: ["pipe", "pipe", "pipe"], env: childEnv() },
  );
  const out: Buffer[] = [];
  let text = "";
  child.stdout.on("data", (d: Buffer) => out.push(d));
  child.stderr.on("data", (d) => (text = (text + d).slice(-2000)));
  const done = new Promise<void>((resolve, reject) => {
    child.once("error", (e: NodeJS.ErrnoException) => reject(e.code === "ENOENT" ? new Error("Measure needs ffmpeg (macOS: `brew install ffmpeg`) or FFMPEG_PATH.") : e));
    child.once("close", (code) => (code === 0 ? resolve() : reject(new Error(text || "ffmpeg failed"))));
  });
  child.stdin.on("error", () => {});
  for (const jpeg of jpegs) if (!child.stdin.write(jpeg)) await Promise.race([new Promise((r) => child.stdin.once("drain", r)), done]);
  child.stdin.end();
  await done;
  const all = Buffer.concat(out);
  return jpegs.map((_, i) => new Uint8Array(all.subarray(i * w * h, (i + 1) * w * h)));
};

export interface MeasureOptions {
  from?: number;
  to?: number;
  every?: number;
  /** Only objects whose name contains one of these. */
  track?: string[];
  /** An earlier motion.json: what changed since. */
  against?: string;
}

/** Everything a measurement says, from its samples alone. */
export function summarize(motion: MotionFile, cuts: number[]) {
  const times = motion.samples.map((s) => s.timeMs);
  const thumbs = motion.samples.map((s) => new Uint8Array(Buffer.from(s.thumb, "base64")));
  const energy = energies(thumbs);
  const keys = new Map<string, { name: string; clip?: string }>();
  for (const s of motion.samples) for (const o of s.objects) if (!o.camera) keys.set(`${o.clip}\n${o.name}`, { name: o.name, clip: o.clip });
  const objects = [...keys].flatMap(([key, { name, clip }]) => {
    const seen = motion.samples.map((s) => {
      const o = s.objects.find((x) => !x.camera && `${x.clip}\n${x.name}` === key);
      return o?.visible && o.x !== undefined ? (o as Seen) : undefined;
    });
    const m = describeMotion(name, times, seen, motion.size);
    return m ? [{ ...m, ...(clip ? { clip } : {}) }] : [];
  });
  const clips = [...new Set(motion.samples.flatMap((s) => s.objects.filter((o) => o.camera).map((o) => o.clip!)))];
  const cameras = clips.map((clip) => {
    const shots = motion.samples.flatMap((s) => s.objects.filter((o) => o.camera && o.clip === clip).map((o) => o.camera!));
    const moves: Record<string, [number, number]> = {};
    for (const key of Object.keys(shots[0] ?? {})) {
      const all = shots.map((c) => c[key]!);
      if (Math.max(...all) - Math.min(...all) > 0.01) moves[key] = [round(all[0]!, 2), round(all.at(-1)!, 2)];
    }
    return { clip, moves };
  });
  return {
    picture: {
      /** 0 a still picture; 1–3 calm motion; above 6 violent. */
      meanChange: round(energy.slice(1).reduce((a, b) => a + b, 0) / Math.max(1, energy.length - 1), 2),
      stillMs: ranges(times, (i) => i > 0 && energy[i]! < 0.06, 600),
      jumps: findJumps(times, energy, cuts, motion.everyMs),
    },
    cameras,
    objects,
  };
}

/** What differs between two measurements of the same film. */
export function compareMotion(before: MotionFile, after: MotionFile) {
  const nearest = (t: number) => before.samples.reduce((a, b) => (Math.abs(b.timeMs - t) < Math.abs(a.timeMs - t) ? b : a), before.samples[0]!);
  const times = after.samples.map((s) => s.timeMs);
  const changed = after.samples.map((s) => {
    const old = nearest(s.timeMs);
    if (Math.abs(old.timeMs - s.timeMs) > Math.max(before.everyMs, after.everyMs)) return Infinity;
    const a = Buffer.from(old.thumb, "base64"), b = Buffer.from(s.thumb, "base64");
    let sum = 0;
    for (let i = 0; i < b.length; i++) sum += Math.abs(a[i]! - b[i]!);
    return sum / b.length;
  });
  const moved = new Map<string, { px: number; atMs: number }>();
  for (const s of after.samples) {
    const old = nearest(s.timeMs);
    for (const o of s.objects) {
      const was = old.objects.find((x) => x.name === o.name && x.clip === o.clip);
      if (o.x === undefined || was?.x === undefined) continue;
      const px = Math.hypot(o.x - was.x, o.y! - was.y!);
      if (px > (moved.get(o.name)?.px ?? 1)) moved.set(o.name, { px: Math.round(px), atMs: Math.round(s.timeMs) });
    }
  }
  const names = (m: MotionFile) => new Set(m.samples.flatMap((s) => s.objects.map((o) => o.name)));
  const a = names(before), b = names(after);
  return {
    pictureChangedMs: ranges(times, (i) => changed[i]! > 0.35, 0),
    movedMost: [...moved].map(([name, m]) => ({ name, ...m })).sort((x, y) => y.px - x.px),
    added: [...b].filter((n) => !a.has(n)),
    removed: [...a].filter((n) => !b.has(n)),
  };
}

const COLOURS = ["#ff5a4f", "#35c4ff", "#ffd23f", "#6be675", "#ff8df2", "#ff9d3c", "#9d8cff", "#4ff0d0"];

/** `studio measure`: sample the edited film and write motion.json and paths.jpg. */
export async function measureFilm(dir: string, options: MeasureOptions = {}) {
  const project = path.resolve(dir);
  const bundle = await loadBundle(project);
  const total = totalDuration(bundle.edits), { width, height } = bundle.project.viewport;
  const from = Math.max(0, options.from ?? 0), to = Math.min(total, options.to ?? total), every = options.every ?? 1000 / 24;
  for (const [name, value] of Object.entries({ from, to, every })) if (!Number.isFinite(value)) throw new Error(`--${name} is not a number of milliseconds.`);
  if (to <= from) throw new Error(`Nothing to measure: the film is ${total} ms long.`);
  if (every < 4) throw new Error("--every must be 4 ms or more.");
  const count = Math.floor((to - from) / every) + 1;
  if (count > 6000) throw new Error(`${count} samples are too many. Use --from, --to or a larger --every.`);
  let before: MotionFile | undefined;
  if (options.against) {
    before = JSON.parse(await readFile(path.resolve(options.against), "utf8")) as MotionFile;
    if (before.format !== "demohunter.motion" || before.version !== 1) throw new Error("--against needs the motion.json of an earlier `studio measure`.");
  }
  const browser = await launchRenderBrowser();
  try {
    const renderer = await openReplayRenderer(project, bundle.revision, { browser, deviceScaleFactor: Math.min(1, 384 / width) });
    const samples: Sample[] = [], jpegs: Buffer[] = [];
    let base: Buffer, problems: string[];
    try {
      for (let i = 0; i < count; i++) {
        const timeMs = Math.min(total - 0.01, from + i * every);
        jpegs.push(await renderer.frame(timeMs, { format: "jpeg", quality: 80 }));
        let objects = await renderer.page.evaluate(() => (window as any).__replayLab.sceneObjects() as SceneObject[]);
        if (options.track) objects = objects.filter((o) => o.camera || options.track!.some((t) => o.name.includes(t)));
        samples.push({ timeMs: round(timeMs, 2), objects, thumb: "" });
      }
      base = await renderer.frame(Math.min(total - 0.01, (from + to) / 2), { format: "jpeg", quality: 85 });
      await renderer.checkRevision();
      problems = renderer.problems;
    } finally {
      await renderer.close();
    }
    (await grey(jpegs)).forEach((thumb, i) => (samples[i]!.thumb = Buffer.from(thumb).toString("base64")));
    const motion: MotionFile = { format: "demohunter.motion", version: 1, everyMs: every, size: { width, height }, samples };
    const cuts = bundle.edits.clips.map((c) => clipStart(bundle.edits, c.id)!);
    const summary = summarize(motion, cuts);
    const energy = energies(samples.map((s) => new Uint8Array(Buffer.from(s.thumb, "base64"))));

    // Paths on the middle frame, dots at equal times: far apart = fast.
    const lines = summary.objects
      .filter((o) => o.travelPx > 6)
      .sort((a, b) => b.travelPx - a.travelPx)
      .slice(0, COLOURS.length)
      .map((o, i) => ({
        name: o.name,
        colour: COLOURS[i]!,
        points: samples.map((s) => {
          const q = s.objects.find((x) => x.name === o.name && x.clip === o.clip);
          return q?.visible && q.x !== undefined ? [q.x, q.y!] : null;
        }),
      }));
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
    let picture: Buffer;
    try {
      const page = await context.newPage();
      const W = 1280, H = Math.round((height * W) / width);
      await page.setContent(`<body style="margin:0;background:#1b1b1b"><canvas width="${W}" height="${H + 120}"></canvas></body>`);
      await page.evaluate(
        async ({ src, lines, W, H, k, energy, dots, cuts, from, to }) => {
          const g = document.querySelector("canvas")!.getContext("2d")!;
          const img = new Image();
          img.src = src;
          await img.decode();
          g.globalAlpha = 0.45;
          g.drawImage(img, 0, 0, W, H);
          g.globalAlpha = 1;
          g.font = "13px ui-monospace, Menlo, monospace";
          g.lineWidth = 2;
          lines.forEach((l, n) => {
            g.strokeStyle = g.fillStyle = l.colour;
            g.beginPath();
            let on = false;
            for (const p of l.points) {
              if (p) on ? g.lineTo(p[0]! * k, p[1]! * k) : g.moveTo(p[0]! * k, p[1]! * k);
              on = !!p;
            }
            g.stroke();
            l.points.forEach((p, i) => {
              if (!p || i % dots) return;
              g.beginPath();
              g.arc(p[0]! * k, p[1]! * k, 3.5, 0, 7);
              g.fill();
            });
            const first = l.points.find(Boolean);
            if (first) g.fillRect(first[0]! * k - 6, first[1]! * k - 6, 12, 12);
            g.fillRect(10, 12 + n * 18, 10, 10);
            g.fillText(l.name, 26, 21 + n * 18);
          });
          // Below: how much the picture changes over time; cuts dashed.
          const most = Math.max(1, ...energy);
          g.fillStyle = "#8a8a8a";
          g.fillText(`change per frame, ${Math.round(from)}–${Math.round(to)} ms`, 10, H + 16);
          energy.forEach((e, i) => g.fillRect((i / energy.length) * W, H + 114 - Math.sqrt(e / most) * 90, Math.max(1, W / energy.length - 0.5), Math.sqrt(e / most) * 90));
          g.fillStyle = "#ffd23f";
          for (const c of cuts) if (c > from && c < to) g.fillRect(((c - from) / (to - from)) * W, H + 22, 1, 92);
        },
        { src: `data:image/jpeg;base64,${base.toString("base64")}`, lines, W, H, k: W / width, energy, dots: Math.max(1, Math.round(250 / every)), cuts, from, to },
      );
      picture = await page.locator("canvas").screenshot({ type: "jpeg", quality: 90 });
    } finally {
      await context.close();
    }
    await ensureIgnoredFolder(project, ".studio");
    const folder = await ensureRealFolders(project, `.studio/measure/${new Date().toISOString().replace(/[:.]/g, "-")}`);
    await writeFile(path.join(folder, "motion.json"), JSON.stringify(motion), { flag: "wx" });
    await writeFile(path.join(folder, "paths.jpg"), picture, { flag: "wx" });
    return {
      ...(problems.length ? { problems } : {}),
      projectDir: project,
      revision: bundle.revision,
      fromMs: Math.round(from),
      toMs: Math.round(to),
      everyMs: round(every, 2),
      motion: path.join(folder, "motion.json"),
      paths: path.join(folder, "paths.jpg"),
      ...summary,
      ...(before ? { sinceEarlier: compareMotion(before, motion) } : {}),
    };
  } finally {
    await browser.close();
  }
}
