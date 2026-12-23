import { readFile } from "node:fs/promises";
import path from "node:path";
import { atomicWrite, ensureIgnoredFolder, ensureRealFolders } from "../storage.js";
import { readActor } from "./actor.js";
import { addNumbers, readGlb, skeletonOf, worlds, writeGlb } from "./glb.js";
import { T_POSE, between, times, turnOf, undo } from "./import.js";
import type { BodyMotion } from "./motion.js";

type Quat = [number, number, number, number];
/** An actor with motions as glTF animations, so Blender can light and render the same performance. */
export async function bakeActor(dir: string, name: string, motions: string[], output?: string) {
  if (!motions.length) throw new Error("--motions a,b says which motions go into the file.");
  const about = await readActor(dir, name), glb = readGlb(await readFile(path.join(dir, "scenes/actors", `${name}.glb`)), `${name}.glb`);
  if (about.kind !== "human") throw new Error(`${name} is not a human body, so it plays no motions.`);
  const { json } = glb, bones = skeletonOf(glb), { parent, world } = worlds(json), node = bones.map((b) => json.nodes!.findIndex((n) => n.name === b.name));
  const joint = new Map(Object.entries(about.joints).map(([j, b]) => [bones.findIndex((x) => x.name === b), j]));
  const where = (j: string) => bones.find((b) => b.name === about.joints[j])!.at;
  const rest = node.map((i) => turnOf(world[i]!)), above = node.map((i) => (parent[i]! < 0 ? ([0, 0, 0, 1] as Quat) : turnOf(world[parent[i]!]!)));
  const toT = (j: string): Quat => {
    const limb = /Hand$/.test(j) ? j.replace("Hand", "ForeArm") : j, t = T_POSE[limb];
    if (!t || !(t[0] in about.joints)) return [0, 0, 0, 1];
    const a = where(limb), b = where(t[0]);
    return between([b[0] - a[0], b[1] - a[1], b[2] - a[2]], t[1]);
  };
  const floor = Math.min(...["LeftToeBase", "RightToeBase", "LeftFoot", "RightFoot"].filter((j) => j in about.joints).map((j) => where(j)[1])), legs = where("Hips")[1] - floor;
  const order = bones.map((_, i) => i).sort((a, b) => depth(a) - depth(b));
  function depth(i: number): number { return bones[i]!.parent < 0 ? 0 : 1 + depth(bones[i]!.parent); }
  const hips = bones.findIndex((b) => b.name === about.joints.Hips), hang = node[hips]!, up = parent[hang]!;
  json.animations = [];
  for (const m of motions) {
    const motion = JSON.parse(await readFile(path.join(dir, "scenes/actors/motions", `${m}.json`), "utf8").catch(() => { throw new Error(`No motion "${m}" in scenes/actors/motions.`); })) as BodyMotion;
    const time = new Float32Array(motion.frames).map((_, f) => f / motion.fps), turns = bones.map(() => new Float32Array(motion.frames * 4)), place = new Float32Array(motion.frames * 3), k = legs / motion.hips;
    for (let f = 0; f < motion.frames; f++) {
      const now: Quat[] = [];
      for (const i of order) {
        const b = bones[i]!, j = joint.get(i), at = j ? motion.joints.indexOf(j) : -1;
        const over: Quat = b.parent < 0 ? above[i]! : now[b.parent]!, between0 = b.parent < 0 ? undo(above[i]!) : undo(rest[b.parent]!);
        now[i] = at >= 0 ? times(times(motion.rotations[f]!.slice(at * 4, at * 4 + 4) as Quat, toT(j!)), rest[i]!) : times(over, times(between0, rest[i]!));
        let q = times(undo(over), now[i]!);
        if (f && q.reduce((n, v, c) => n + v * turns[i]![(f - 1) * 4 + c]!, 0) < 0) q = q.map((v) => -v) as Quat;
        turns[i]!.set(q, f * 4);
      }
      // The hips' place, in the space of the node above them.
      const [x, y, z] = motion.root[f]!, goal = [x! * k, y! * k + floor, z! * k], m4 = up < 0 ? undefined : world[up]!;
      if (!m4) place.set(goal, f * 3);
      else {
        const d = [goal[0]! - m4[12]!, goal[1]! - m4[13]!, goal[2]! - m4[14]!], s = [0, 4, 8].map((c) => m4[c]! ** 2 + m4[c + 1]! ** 2 + m4[c + 2]! ** 2);
        place.set([0, 1, 2].map((c) => (d[0]! * m4[c * 4]! + d[1]! * m4[c * 4 + 1]! + d[2]! * m4[c * 4 + 2]!) / s[c]!), f * 3);
      }
    }
    const input = addNumbers(glb, time, "SCALAR", { min: [0], max: [time.at(-1)!] });
    json.animations.push({ name: m, samplers: [...turns.map((t) => ({ input, output: addNumbers(glb, t, "VEC4"), interpolation: "LINEAR" })), { input, output: addNumbers(glb, place, "VEC3"), interpolation: "LINEAR" }], channels: [...node.map((n, i) => ({ sampler: i, target: { node: n, path: "rotation" } })), { sampler: bones.length, target: { node: hang, path: "translation" } }] });
  }
  await ensureIgnoredFolder(dir, ".studio");
  const file = output ? path.resolve(output) : path.join(await ensureRealFolders(dir, "shots"), `${name}.glb`);
  await atomicWrite(file, writeGlb(glb));
  return { actor: name, file, motions, height: about.height, note: `The model is ${(where("Head")[1]).toFixed(2)} units high at the head; its floor is at y = 0 in glTF. In Blender: bpy.ops.import_scene.gltf(filepath=…).` };
}
