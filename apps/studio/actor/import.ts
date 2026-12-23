import { numbers, point, skeletonOf, worlds, type Glb, type GltfNode, type Mat } from "./glb.js";
import { mapBones, BODY } from "./skeleton.js";
import type { BodyMotion } from "./motion.js";

type Quat = [number, number, number, number];
type V3 = [number, number, number];
const FPS = 30;
export const turnOf = (m: Mat): Quat => {
  const s = [0, 4, 8].map((c) => Math.hypot(m[c]!, m[c + 1]!, m[c + 2]!) || 1), r = (row: number, col: number) => m[col * 4 + row]! / s[col]!;
  const t = r(0, 0) + r(1, 1) + r(2, 2);
  let q: Quat;
  if (t > 0) { const k = Math.sqrt(t + 1) * 2; q = [(r(2, 1) - r(1, 2)) / k, (r(0, 2) - r(2, 0)) / k, (r(1, 0) - r(0, 1)) / k, k / 4]; }
  else if (r(0, 0) > r(1, 1) && r(0, 0) > r(2, 2)) { const k = Math.sqrt(1 + r(0, 0) - r(1, 1) - r(2, 2)) * 2; q = [k / 4, (r(0, 1) + r(1, 0)) / k, (r(0, 2) + r(2, 0)) / k, (r(2, 1) - r(1, 2)) / k]; }
  else if (r(1, 1) > r(2, 2)) { const k = Math.sqrt(1 + r(1, 1) - r(0, 0) - r(2, 2)) * 2; q = [(r(0, 1) + r(1, 0)) / k, k / 4, (r(1, 2) + r(2, 1)) / k, (r(0, 2) - r(2, 0)) / k]; }
  else { const k = Math.sqrt(1 + r(2, 2) - r(0, 0) - r(1, 1)) * 2; q = [(r(0, 2) + r(2, 0)) / k, (r(1, 2) + r(2, 1)) / k, k / 4, (r(1, 0) - r(0, 1)) / k]; }
  const n = Math.hypot(...q);
  return q.map((v) => v / n) as Quat;
};
export const times = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const undo = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
/** The shortest turn from one direction to another. */
export function between(a: V3, b: V3): Quat {
  const unit = (v: V3) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n) as V3; }, [p, q] = [unit(a), unit(b)], d = p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  if (d < -0.99999) return Math.abs(p[0]) < 0.9 ? [0, p[2], -p[1], 0].map((v, _, all) => v / Math.hypot(...all)) as Quat : [p[1], -p[0], 0, 0].map((v, _, all) => v / Math.hypot(...all)) as Quat;
  const r: Quat = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0], 1 + d], n = Math.hypot(...r);
  return r.map((v) => v / n) as Quat;
}
/** The limb bones and where they point in a T-pose that faces +z. */
export const T_POSE: Record<string, [next: string, direction: V3]> = Object.fromEntries((["Left", "Right"] as const).flatMap((s) => {
  const out: V3 = [s === "Left" ? 1 : -1, 0, 0], down: V3 = [0, -1, 0];
  return [[`${s}Arm`, [`${s}ForeArm`, out]], [`${s}ForeArm`, [`${s}Hand`, out]], [`${s}Leg`, [`${s}Shin`, down]], [`${s}Shin`, [`${s}Foot`, down]]];
}));

/** Animations of a human skeleton in a .glb (Mixamo, Quaternius, Rokoko …) → motions that any actor can play. */
export function motionsIn(glb: Glb): { name: string; motion: BodyMotion }[] {
  const { json } = glb, bones = skeletonOf(glb), map = mapBones(bones);
  if (map.kind !== "human") throw new Error(`The file's skeleton is not a human body that Studio knows (${bones.length} bones: ${bones.slice(0, 12).map((b) => b.name).join(", ")} …).`);
  const node = (joint: string) => json.nodes!.findIndex((n) => n.name === map.joints[joint]), have = BODY.filter((j) => j in map.joints), at = Object.fromEntries(have.map((j) => [j, node(j)]));
  const a = (map.turn * Math.PI) / 360, face: Quat = [0, Math.sin(a), 0, Math.cos(a)], rest = worlds(json).world;
  const where = (w: Mat[], j: string) => point(w[at[j]!]!, 0, 0, 0), spin = (v: V3): V3 => { const c = Math.cos(2 * a), s = Math.sin(2 * a); return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c]; };
  const from = Object.fromEntries(have.map((j) => {
    const t = T_POSE[j] ?? (/Hand$/.test(j) ? T_POSE[j.replace("Hand", "ForeArm")] : undefined), start = /Hand$/.test(j) ? j.replace("Hand", "ForeArm") : j;
    const q: Quat = t && t[0] in at ? between(spin(where(rest, t[0]).map((v, k) => v - where(rest, start)[k]!) as V3), t[1]) : [0, 0, 0, 1];
    // rest turn, seen facing +z, then to the T-pose
    return [j, undo(times(q, times(face, turnOf(rest[at[j]!]!))))];
  }));
  const feet = ["LeftFoot", "LeftToeBase", "RightFoot", "RightToeBase"].map((j) => (j in at ? j : j.replace("ToeBase", "Foot")));
  const low = Math.min(...feet.map((j) => where(rest, j)[1])), hips = where(rest, "Hips")[1] - low, unit = 0.95 / hips;
  return (json.animations ?? []).flatMap((anim, index) => {
    const tracks = anim.channels.flatMap((c) => { const s = anim.samplers[c.sampler]!; return c.target.node === undefined || !["translation", "rotation", "scale"].includes(c.target.path) ? [] : [{ node: c.target.node, path: c.target.path as "rotation", kind: s.interpolation ?? "LINEAR", t: numbers(glb, s.input), v: numbers(glb, s.output) }]; });
    const end = Math.max(0, ...tracks.map((t) => t.t.at(-1) ?? 0)), frames = Math.max(2, Math.round(end * FPS) + 1);
    if (!tracks.some((t) => t.path === "rotation") || end > 120) return [];
    const root: number[][] = [], rotations: number[][] = [], places: V3[][] = [];
    let last: number[] = [];
    for (let f = 0; f < frames; f++) {
      const time = f / FPS, nodes: GltfNode[] = json.nodes!.map((n) => ({ ...n }));
      for (const t of tracks) {
        const w = t.path === "rotation" ? 4 : 3, cubic = t.kind === "CUBICSPLINE", stride = cubic ? w * 3 : w, value = (k: number) => Array.from(t.v.slice(k * stride + (cubic ? w : 0), k * stride + (cubic ? 2 * w : w)));
        let i = 0;
        while (i < t.t.length - 1 && t.t[i + 1]! <= time) i++;
        const j = Math.min(t.t.length - 1, i + 1), u = j === i || t.kind === "STEP" ? 0 : Math.max(0, Math.min(1, (time - t.t[i]!) / (t.t[j]! - t.t[i]!))), p = value(i), q = value(j), s = w === 4 && p.reduce((n, x, k) => n + x * q[k]!, 0) < 0 ? -1 : 1;
        const mixed = p.map((x, k) => x + (q[k]! * s - x) * u), n = w === 4 ? Math.hypot(...mixed) : 1;
        nodes[t.node]![t.path] = mixed.map((x) => x / n);
        delete nodes[t.node]!.matrix;
      }
      const { world } = worlds({ ...json, nodes });
      const row = have.flatMap((j, k) => { const q = times(times(face, turnOf(world[at[j]!]!)), from[j]!), before = last.slice(k * 4, k * 4 + 4); return before.length && before.reduce((n, x, m) => n + x * q[m]!, 0) < 0 ? q.map((x) => -x) : q; });
      last = row;
      const h = spin(where(world, "Hips"));
      root.push([h[0] * unit, (h[1] - low) * unit, h[2] * unit]);
      rotations.push(row.map((v) => Math.round(v * 1e4) / 1e4));
      places.push(feet.map((j) => spin(where(world, j)).map((v) => v * unit) as V3));
    }
    const [x0, , z0] = root[0]! as V3, own = feet.map((j) => (where(rest, j)[1] - low) * unit);
    const contacts = places.map((p, f) => p.map((v, k) => { const w = places[Math.min(frames - 1, f + 1)]![k]!; return v[1] - own[k]! < 0.045 && Math.hypot(w[0] - v[0], w[2] - v[2]) * FPS < 0.35 ? 1 : 0; }));
    return [{ name: anim.name ?? `motion-${index + 1}`, motion: { format: "demohunter.body-motion" as const, version: 1 as const, fps: FPS, frames, joints: have, hips: 0.95, root: root.map(([x, y, z]) => [x! - x0, y!, z! - z0].map((v) => Math.round(v * 1e4) / 1e4)), rotations, contacts, model: "imported" } }];
  });
}
