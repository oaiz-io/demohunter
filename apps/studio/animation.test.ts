import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createFilm } from "./film.js";
// @ts-expect-error The kit is plain JavaScript: films copy it.
import { E, between, chain, drift, flap, lag, mix, path as line, pins, springs, swell, track, twos } from "./scene-kit/move.js";
import { compareMotion, describeMotion, energies, findJumps, objectJumps, summarize, type MotionFile } from "./measure.js";
import { shutterTimes, videoFilter } from "./export.js";
import { lostConnection } from "./render.js";
import { errorOf, findBlender, settingsScript } from "./shot.js";
import { SPACES } from "./sound/dsp.js";
import { fitTempo } from "./sound/score.js";
import { NATURE_KINDS, NATURE_SPECS, parseForce, renderNature } from "./sound/nature.js";

test("track: holds outside its keys, eases into a key, blends arrays and colours", () => {
  const f = track([[100, 10], [200, 20, "in"], [300, 20], [400, 0, "linear"]]);
  expect(f(0)).toBe(10);
  expect(f(150)).toBeLessThan(15); // "in" arrives late
  expect(f(200)).toBe(20);
  expect(f(250)).toBe(20);
  expect(f(350)).toBeCloseTo(10);
  expect(f(999)).toBe(0);
  expect(track([[0, [0, 10]], [10, [10, 0], "linear"]])(5)).toEqual([5, 5]);
  expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
  expect(() => track([[10, 0], [5, 1]])).toThrow("rising");
});

test("motion functions depend on the time only", () => {
  const spring = springs([[0, 0], [500, 1]], { settle: 600, bounce: 0.4 });
  const forwards = [400, 600, 800, 1500].map(spring);
  const backwards = [1500, 800, 600, 400].map(spring).reverse();
  expect(backwards).toEqual(forwards);
  expect(spring(500)).toBe(0);
  expect(Math.max(...Array.from({ length: 100 }, (_, i) => spring(500 + i * 10)))).toBeGreaterThan(1.05); // it overshoots
  expect(spring(6000)).toBeCloseTo(1, 3);
  expect(lag(spring, 100)(700)).toBe(spring(600));
  expect(drift(1234, 900, 7)).toBe(drift(1234, 900, 7));
  expect(twos(130, 10)).toBe(100);
  expect(between(50, 100, 200)).toBe(0);
  for (const [name, ease] of Object.entries(E as Record<string, (t: number) => number>)) if (name !== "hold") {
    expect(ease(0)).toBeCloseTo(0, 5);
    expect(ease(1)).toBeCloseTo(1, 5);
  }
});

test("path: even speed along a curve", () => {
  const p = line([[0, 0], [100, 0], [100, 100]]);
  expect(p.at(0)).toEqual([0, 0]);
  expect(p.at(1)[1]).toBeCloseTo(100);
  const step = (t: number) => Math.hypot(p.at(t + 0.02)[0]! - p.at(t)[0]!, p.at(t + 0.02)[1]! - p.at(t)[1]!);
  expect(step(0.2)).toBeCloseTo(step(0.7), 0);
  expect(Math.abs(p.angle(0.02))).toBeLessThan(15);
});

test("deformers: nothing moves at rest, bends turn around the joint, far points stay", () => {
  const move = (fn: (p: { x: number; y: number; z: number }, ms: number) => void, x: number, y: number, ms = 0) => {
    const p = { x, y, z: 0 };
    fn(p, ms);
    return [p.x, p.y];
  };
  const arm = chain([[0, 0], [100, 0], [200, 0]], { reach: 40 });
  expect(move(arm, 150, 5)).toEqual([150, 5]);
  arm.bend([90, 0]);
  const tip = move(arm, 200, 0);
  expect(tip[0]).toBeCloseTo(0, 3);
  expect(tip[1]).toBeCloseTo(200, 3);
  expect(move(arm, 150, 400)).toEqual([150, 400]);
  // Behind the root nothing moves, also without `reach`.
  const whole = chain([[0, 0], [100, 0], [200, 0]]).bend([60, 30]);
  expect(move(whole, -60, 20)).toEqual([-60, 20]);
  const pose = pins([[0, 0], [100, 0], [100, 100]]);
  expect(move(pose, 40, 40).map(Math.round)).toEqual([40, 40]);
  pose.move(2, 30, 0);
  expect(move(pose, 100, 100)[0]).toBeCloseTo(130, 1);
  expect(move(pose, 0, 0)[0]).toBeCloseTo(0, 1);
  // A wobble can be switched off by a function of time.
  const off = (ms: number) => (ms < 100 ? 20 : 0);
  expect(move(flap({ from: [0, 0], to: [100, 0], amount: off }), 90, 0, 200)).toEqual([90, 0]);
  expect(move(swell({ height: off }), 90, 10, 200)).toEqual([90, 10]);
});

const box = (x: number, y: number) => ({ x, y, left: x - 10, right: x + 10, top: y - 10, bottom: y + 10, rotation: 0, scale: 1, opacity: 1 });
test("measure: says where a thing goes, when it is fastest and when it rests", () => {
  const times = Array.from({ length: 41 }, (_, i) => i * 50);
  const seen = times.map((t) => box(100 + 400 * E.inOut!(Math.min(1, t / 1000)), 200));
  const m = describeMotion("ball", times, seen, { width: 1000, height: 1000 })!;
  expect(m).toMatchObject({ name: "ball", from: [100, 200], to: [500, 200], travelPx: 400, straight: 1 });
  expect(Math.abs(m.fastest.atMs - 500)).toBeLessThanOrEqual(50);
  expect(m.restsMs.at(-1)![1]).toBe(2000);
  expect(m.hardStop).toBeUndefined();
  const thrown = describeMotion("brick", times, times.map((t) => box(100 + Math.min(400, t), 0)), { width: 1000, height: 1000 })!;
  expect(thrown.hardStop).toBe(true);
  expect(describeMotion("ghost", times, times.map(() => undefined), { width: 10, height: 10 })).toBeUndefined();
});

test("measure: finds a jump, but not a cut; compares two versions", () => {
  const thumb = (v: number) => new Uint8Array(48 * 27).fill(v);
  const times = Array.from({ length: 20 }, (_, i) => i * 40);
  const energy = energies(times.map((_, i) => thumb(i < 10 ? 10 : 60)));
  expect(energy[10]).toBe(50);
  expect(findJumps(times, energy, [], 40).map((j) => j.atMs)).toEqual([400]);
  expect(findJumps(times, energy, [400], 40)).toEqual([]);
  const film = (shift: number, extra = false): MotionFile => ({
    format: "demohunter.motion", version: 1, everyMs: 40, size: { width: 100, height: 100 },
    samples: times.map((timeMs) => ({ timeMs, thumb: Buffer.from(thumb(10 + (timeMs > 400 ? shift : 0))).toString("base64"), objects: [{ name: "a", clip: "c", visible: true, ...box(timeMs + shift, 5) }, ...(extra ? [{ name: "b", clip: "c", visible: true, ...box(1, 1) }] : [])] as any })),
  });
  const change = compareMotion(film(0), film(30, true));
  expect(change.pictureChangedMs).toEqual([[440, 760]]);
  expect(change.movedMost[0]).toMatchObject({ name: "a", px: 30 });
  expect(change.added).toEqual(["b"]);
  expect(summarize(film(0), []).objects.map((o) => o.name)).toEqual(["a"]);
});

test("measure: a part that slips in one frame is named, steps on twos and hard starts are not", () => {
  const times = Array.from({ length: 24 }, (_, i) => i * 40);
  const pose = (x: number, rotation = 0) => ({ ...box(x, 100), rotation });
  const slip = objectJumps(times, times.map((_, i) => pose(i * 3 + (i > 11 ? 200 : 0), i > 11 ? 372 : 358)), 1920);
  expect(slip).toEqual([{ atMs: 480, px: 203, degrees: 14 }]);
  expect(objectJumps(times, times.map((_, i) => pose((i >> 1) * 60)), 1920)).toEqual([]);
  expect(objectJumps(times, times.map((_, i) => pose(Math.max(0, i - 10) * 80)), 1920)).toEqual([]);
  expect(objectJumps(times, times.map((_, i) => (i < 12 ? undefined : pose(500))), 1920)).toEqual([]);
});

test("export: a lost pipe is tried again, a mistake in the film is not", () => {
  for (const text of ["ENOBUFS: no buffer space available, write", "page.screenshot: Target page, context or browser has been closed", "page.evaluate: Target crashed"]) expect(lostConnection(new Error(text))).toBe(true);
  for (const text of ["The project changed before rendering.", "Encoder exited 1", "Export needs ffmpeg."]) expect(lostConnection(new Error(text))).toBe(false);
});

test("motion blur: the shutter opens inside its own shot", () => {
  expect(shutterTimes(500, { samples: 1, shutterMs: 20, cuts: [], durationMs: 1000 })).toEqual([500]);
  expect(shutterTimes(500, { samples: 4, shutterMs: 20, cuts: [], durationMs: 1000 })).toEqual([500, 505, 510, 515]);
  expect(Math.max(...shutterTimes(990, { samples: 4, shutterMs: 20, cuts: [1000], durationMs: 2000 }))).toBeLessThan(1000);
  expect(Math.max(...shutterTimes(990, { samples: 4, shutterMs: 40, cuts: [], durationMs: 1000 }))).toBeLessThanOrEqual(1000);
  expect(videoFilter(1, 24)).not.toContain("tmix");
  expect(videoFilter(8, 24)).toContain("tmix=frames=8");
  expect(videoFilter(1, 24)).toContain("colorspace=bt709");
});

test("shot: Blender settings, its errors, and where it is looked for", async () => {
  const script = settingsScript({ width: 640, height: 360, fps: 24, frames: 48, alpha: true, draft: false, output: "/tmp/a \"b\"/#####" });
  expect(script).toContain("s.frame_start, s.frame_end, s.frame_step = 1, 48, 1");
  expect(script).toContain('r.filepath = "/tmp/a \\"b\\"/#####"');
  expect(script).toContain("color_mode = 'RGBA'");
  expect(settingsScript({ width: 640, height: 360, fps: 24, frames: 48, alpha: false, draft: true, output: "x" })).toContain(", 640, 360, 50".slice(2));
  expect(errorOf("noise\nTraceback (most recent call last):\n  NameError: bpyy")).toBe("Traceback (most recent call last):\n  NameError: bpyy");
  await expect(findBlender({ BLENDER_PATH: "/no/such/blender" })).rejects.toThrow("BLENDER_PATH points to");
});

test("fitTempo: bars land near the named moments, inside the mood's range", () => {
  const fit = fitTempo({ hits: [5900, 13900, 23900], endingMs: 38500, mood: "bright" });
  expect(fit.bpm).toBeGreaterThan(116 * 0.9 - 0.2);
  expect(fit.bpm).toBeLessThan(124 * 1.1 + 0.2);
  expect(fit.landings.map((l) => Math.abs(l.offMs)).every((d) => d < 60)).toBe(true);
  for (const l of fit.landings) expect(l.barMs - l.hitMs).toBe(l.offMs);
  expect(() => fitTempo({ hits: [99000], endingMs: 38500 })).toThrow("inside the film");
  expect(() => fitTempo({ hits: [Number.NaN], endingMs: 38500 })).toThrow("inside the film");
});

test("sounds of the world: same input, same sound; clean ends; the force shapes them", () => {
  const base = { space: SPACES.plate, sampleRate: 24000 };
  for (const kind of NATURE_KINDS) {
    const seconds = Math.min(2, NATURE_SPECS[kind].seconds);
    const a = renderNature(kind, { ...base, seconds, seed: 3 }), b = renderNature(kind, { ...base, seconds, seed: 3 });
    const [l, r] = a.pcm as [Float32Array, Float32Array];
    expect(l).toEqual(b.pcm[0]!);
    const peak = l.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak).toBeGreaterThan(0.001);
    expect(peak).toBeLessThan(1);
    expect([...l, ...r].every(Number.isFinite)).toBe(true);
    expect(Math.abs(l.at(-1)!)).toBeLessThan(0.001);
    expect(a.anchorMs).toBeLessThan(seconds * 1000);
  }
  const wind = renderNature("wind", { ...base, seconds: 4, force: [[0, 0.9], [1.8, 0.9], [2.2, 0.05], [4, 0.05]] }).pcm[0]!;
  const rms = (from: number, to: number) => Math.sqrt(wind.slice(from * 24000, to * 24000).reduce((s, v) => s + v * v, 0) / ((to - from) * 24000));
  expect(rms(0.7, 1.7)).toBeGreaterThan(rms(2.6, 3.6) * 5);
  // The hit of a drawn gust is the top of the curve.
  expect(renderNature("gust", { ...base, seconds: 3, force: [[0, 0], [0.06, 1], [1, 0.5]] }).anchorMs).toBe(60);
  expect(parseForce("0.4")).toBe(0.4);
  expect(parseForce("0:0.2 3.5:1")).toEqual([[0, 0.2], [3.5, 1]]);
  for (const bad of ["", "2", "0:3", "a:1", "0:1:2"]) expect(() => parseForce(bad)).toThrow();
  expect(() => renderNature("wind", { ...base, seconds: 0 })).toThrow("seconds");
}, 30000);

test("cli: `sound` writes a sound, `kit --hits` a score whose cues are film times", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "dh-sound-"));
  const dir = path.join(root, "film");
  const run = (...args: string[]) => {
    const r = Bun.spawnSync([process.execPath, path.join(import.meta.dir, "cli.ts"), ...args]);
    return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
  };
  try {
    await createFilm(dir, { title: "Sound", size: "400x300" });
    const edits = JSON.parse(await readFile(path.join(dir, "edits.json"), "utf8"));
    edits.clips[0].durationMs = 20000;
    await writeFile(path.join(dir, "edits.json"), JSON.stringify(edits));
    const made = run("sound", dir, "gust", "--name", "first-gust", "--seconds", "1", "--force", "0:0.2 0.4:1 1:0");
    expect(made.code).toBe(0);
    expect(JSON.parse(made.out)).toMatchObject({ src: "audio/world/first-gust.wav", anchorMs: 400 });
    expect((await readFile(path.join(dir, "audio/world/first-gust.wav"))).subarray(0, 4).toString()).toBe("RIFF");
    expect(run("sound", dir, "gust", "--name", "../out").err).toContain("--name uses");
    expect(run("sound", dir, "trumpet").err).toContain("wind");

    // --list compares the moods and writes nothing.
    const list = JSON.parse(run("kit", dir, "--hits", "7300", "--list").out);
    expect(list.fits.map((f: any) => f.mood).sort()).toEqual(["bright", "calm", "cinematic"]);
    expect(existsSync(path.join(dir, "audio/score-calm.wav"))).toBe(false);
    const kit = JSON.parse(run("kit", dir, "--mood", "bright", "--hits", "7300,12100").out);
    // A kit that finished scenes were made with stays as it is.
    expect(kit.kitNote).toBeUndefined();
    const stage = path.join(dir, "scenes/kit/stage.js"), other = `${await readFile(stage, "utf8")}// mine\n`;
    await writeFile(stage, other);
    expect(JSON.parse(run("kit", dir).out).kitNote).toContain("--refresh-kit");
    expect(await readFile(stage, "utf8")).toBe(other);
    run("kit", dir, "--refresh-kit");
    expect(await readFile(stage, "utf8")).not.toBe(other);
    const cues = JSON.parse(await readFile(path.join(dir, "audio/score-bright.cues.json"), "utf8"));
    expect(cues.startMs).toBe(kit.startMs);
    expect(cues.bars[0]).toBeCloseTo(kit.startMs, 0);
    for (const l of kit.landings) expect(Math.min(...cues.bars.map((b: number) => Math.abs(b - l.barMs)))).toBeLessThan(40);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
