import { mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { freshly, labRun } from "../lab.js";
import { atomicWrite, ensureIgnoredFolder, ensureRealFolders, loadBundle } from "../storage.js";
import { NAME, checkName, lookMotions, readActor } from "./actor.js";
import { readGlb } from "./glb.js";
import { motionsIn } from "./import.js";

export interface MotionOptions {
  /** What the body does; phrases that follow each other are divided by ";". */
  text?: string;
  /** Seconds for each phrase: "3,2". */
  seconds?: string;
  /** Way over the floor: "0:0,0 2:0,1.5 4:1,2,90" = seconds:x,z[,facing]. */
  path?: string;
  takes?: number;
  seed?: number;
  /** Who plays it in the picture. */
  actor?: string;
  /** Keep this take of the last run. */
  choose?: number;
  /** Start (or end) in the pose of another motion: "walk@end", "sit@0". */
  start?: string;
  end?: string;
  /** Take the motions out of this file (.glb with animations). */
  from?: string;
  onProgress?: (message: string) => void;
}
export interface BodyMotion { format: "demohunter.body-motion"; version: 1; fps: number; frames: number; joints: string[]; hips: number; root: number[][]; rotations: number[][]; contacts: number[][]; phrases?: { text: string; seconds: number }[]; seed?: number; model?: string }

export function parsePhrases(text: string, seconds?: string): { text: string; seconds: number }[] {
  const words = text.split(";").map((t) => t.trim()).filter(Boolean);
  if (!words.length) throw new Error('--text says what the body does: "a person walks forward slowly; then stops and waves".');
  const times = (seconds ?? "").split(",").map((s) => s.trim()).filter(Boolean).map(Number);
  if (times.some((t) => !(t >= 0.5 && t <= 10))) throw new Error("--seconds: each phrase is 0.5 to 10 seconds.");
  if (times.length > 1 && times.length !== words.length) throw new Error(`--seconds has ${times.length} numbers for ${words.length} phrases.`);
  return words.map((t, i) => ({ text: /[.!?]$/.test(t) ? t : `${t}.`, seconds: times[i] ?? times[0] ?? 3 }));
}
export function parsePath(value: string): { at: number; x: number; z: number; facing?: number }[] {
  const points = value.trim().split(/\s+/).map((p) => {
    const m = /^([\d.]+):(-?[\d.]+),(-?[\d.]+)(?:,(-?[\d.]+))?$/.exec(p);
    if (!m) throw new Error(`"${p}" is not SECONDS:x,z or SECONDS:x,z,facing (metres and degrees).`);
    return { at: Number(m[1]), x: Number(m[2]), z: Number(m[3]), ...(m[4] === undefined ? {} : { facing: Number(m[4]) }) };
  });
  points.forEach((p, i) => { if (i && p.at <= points[i - 1]!.at) throw new Error("--path: the times must go up."); });
  return points;
}
const folderOf = (dir: string) => path.join(dir, "scenes/actors/motions");
/** `place` is where it stands on the floor; without it the motion decides. */
async function poseOf(dir: string, value: string, at: number, place: { x?: number; z?: number }) {
  const [name, when = "end"] = value.split("@"), file = path.join(folderOf(dir), `${checkName(name, "A motion")}.json`);
  const m = JSON.parse(await readFile(file, "utf8").catch(() => { throw new Error(`No motion "${name}" in scenes/actors/motions.`); })) as BodyMotion;
  const f = when === "end" ? m.frames - 1 : Math.round(Number(when) * m.fps);
  if (!(f >= 0 && f < m.frames)) throw new Error(`"${value}": give a time in seconds inside the motion, or "end".`);
  const q = m.rotations[f]!;
  return { at, ...place, pose: { joints: m.joints, rotations: m.joints.map((_, j) => q.slice(j * 4, j * 4 + 4)), root: m.root[f]! } };
}

/** Make a motion from words (or a file), and show it on an actor. */
export async function makeMotion(dir: string, name: string, options: MotionOptions = {}) {
  await loadBundle(dir);
  checkName(name, "A motion");
  await ensureIgnoredFolder(dir, ".studio");
  const takes = await ensureRealFolders(dir, `.studio/takes/${name}`), motions = await ensureRealFolders(dir, "scenes/actors/motions"), target = path.join(motions, `${name}.json`);
  const take = (n: number) => path.join(takes, `${n}.json`);
  if (options.choose !== undefined) {
    const text = await readFile(take(options.choose), "utf8").catch(() => { throw new Error(`No take ${options.choose} of "${name}".`); });
    await atomicWrite(target, text);
    return { motion: name, take: options.choose, src: `scenes/actors/motions/${name}.json` };
  }
  if (options.actor) await readActor(dir, options.actor);
  let made: string[];
  if (options.from) {
    const found = motionsIn(readGlb(await readFile(options.from), options.from));
    if (!found.length) throw new Error(`${options.from} has no animation of a human body.`);
    made = [];
    for (const [i, m] of found.entries()) {
      const as = found.length === 1 ? name : `${name}-${m.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || i + 1}`.slice(0, 60);
      if (!NAME.test(as)) throw new Error(`Bad motion name "${as}".`);
      await atomicWrite(path.join(motions, `${as}.json`), JSON.stringify(m.motion));
      made.push(as);
    }
    const strip = options.actor ? await lookMotions(dir, options.actor, Object.fromEntries(made.map((m) => [m, path.join(motions, `${m}.json`)])), name) : undefined;
    return { motions: made, folder: "scenes/actors/motions", ...strip };
  }
  if (!options.text) throw new Error('Say what the body does: --text "a person walks in, happy; stops and waves with the right hand" --seconds 3,2.5');
  const phrases = parsePhrases(options.text, options.seconds), count = options.takes ?? 3, total = phrases.reduce((n, p) => n + p.seconds, 0);
  if (!(Number.isInteger(count) && count >= 1 && count <= 8)) throw new Error("--takes is 1 to 8.");
  const way = options.path ? parsePath(options.path) : undefined;
  if (way && way.at(-1)!.at > total) throw new Error(`--path goes on after the motion ends (${total} s).`);
  const poses = [...(options.start ? [await poseOf(dir, options.start, 0, { x: way?.[0]!.x ?? 0, z: way?.[0]!.z ?? 0 })] : []), ...(options.end ? [await poseOf(dir, options.end, total, way ? { x: way.at(-1)!.x, z: way.at(-1)!.z } : {})] : [])];
  await rm(takes, { recursive: true, force: true });
  await mkdir(takes, { recursive: true });
  const seed = options.seed ?? 1, seeds = Array.from({ length: count }, (_, i) => seed + i), out = seeds.map((_, i) => take(i + 1));
  await freshly(out, (files) => labRun("motion", { phrases, seeds, out: files, path: way, poses }, options.onProgress));
  if (count === 1) await atomicWrite(target, await readFile(out[0]!, "utf8"));
  const strip = options.actor ? await lookMotions(dir, options.actor, Object.fromEntries(out.map((f, i) => [count === 1 ? name : `take-${i + 1}`, f])), name) : undefined;
  return { motion: name, phrases, seconds: total, seeds, ...(count === 1 ? { src: `scenes/actors/motions/${name}.json` } : { next: `Look at the takes, then keep one: studio motion <dir> ${name} --choose 1` }), ...strip };
}
