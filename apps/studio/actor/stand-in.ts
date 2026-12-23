import { addNumbers, writeGlb, type Glb } from "./glb.js";

/** A plain figure with a full skeleton, made from numbers: to block a scene
 * before its actor exists, and to try motions without the lab. */
export interface StandInOptions { height?: number; /** Body height in heads: 7.5 a grown person, 4 a cartoon. */ heads?: number; skin?: string; top?: string; bottom?: string }
type P = [number, number, number];
const hex = (value: string) => {
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`"${value}" is not a colour like #d9a066.`);
  // Material factors are linear light.
  return [1, 3, 5].map((i) => (parseInt(value.slice(i, i + 2), 16) / 255) ** 2.2);
};

export function standIn({ height = 1.75, heads = 7, skin = "#d8a884", top = "#4f7a8c", bottom = "#3c4357" }: StandInOptions = {}): Buffer {
  if (!(height > 0.05 && height < 100)) throw new Error("--height is in metres.");
  if (!(heads >= 2 && heads <= 9)) throw new Error("--heads is from 2 (a toy) to 9.");
  const head = height / heads, neck = height - head * 1.02, crotch = neck * 0.54, w = (0.115 * height * (0.75 + 0.25 * (7 / heads))), arm = neck * 0.2;
  const drop = 0.62, // arms hang down a little: skin at the shoulder bends less
    out = (d: number): P => [Math.cos(drop) * d, -Math.sin(drop) * d, 0];
  const at: Record<string, P> = {
    Hips: [0, crotch + w * 0.42, 0], Spine1: [0, crotch + (neck - crotch) * 0.32, 0], Spine2: [0, crotch + (neck - crotch) * 0.52, 0], Chest: [0, crotch + (neck - crotch) * 0.7, 0],
    Neck1: [0, neck - head * 0.02, 0], Head: [0, neck + head * 0.12, 0.01 * height],
  };
  const tips: Record<string, P> = { Head: [0, height, 0.01 * height] };
  const parent: Record<string, string | null> = { Hips: null, Spine1: "Hips", Spine2: "Spine1", Chest: "Spine2", Neck1: "Chest", Head: "Neck1" };
  for (const [side, s] of [["Left", 1], ["Right", -1]] as const) {
    const y = neck - head * 0.3, place = (d: number): P => { const [a, b] = out(d); return [s * (w * 1.05 + a), y + b, 0]; };
    at[`${side}Shoulder`] = [s * w * 0.25, y, 0]; at[`${side}Arm`] = [s * w * 1.05, y, 0]; at[`${side}ForeArm`] = place(arm); at[`${side}Hand`] = place(arm * 1.95); tips[`${side}Hand`] = place(arm * 2.5);
    at[`${side}Leg`] = [s * w * 0.55, crotch + w * 0.2, 0]; at[`${side}Shin`] = [s * w * 0.58, crotch * 0.53, 0.004 * height]; at[`${side}Foot`] = [s * w * 0.6, crotch * 0.09 + 0.008 * height, -0.006 * height];
    at[`${side}ToeBase`] = [s * w * 0.63, 0.014 * height, crotch * 0.15]; tips[`${side}ToeBase`] = [s * w * 0.64, 0.014 * height, crotch * 0.24];
    Object.assign(parent, { [`${side}Shoulder`]: "Chest", [`${side}Arm`]: `${side}Shoulder`, [`${side}ForeArm`]: `${side}Arm`, [`${side}Hand`]: `${side}ForeArm`, [`${side}Leg`]: "Hips", [`${side}Shin`]: `${side}Leg`, [`${side}Foot`]: `${side}Shin`, [`${side}ToeBase`]: `${side}Foot` });
  }
  const names = Object.keys(parent), id = (n: string) => names.indexOf(n);
  const parts: { color: number[]; pos: number[]; normal: number[]; joints: number[]; weights: number[]; index: number[] }[] = [];
  const paint = (color: string) => { let p = parts.find((q) => q.color.join() === hex(color).join()); if (!p) parts.push((p = { color: hex(color), pos: [], normal: [], joints: [], weights: [], index: [] })); return p; };
  /** A round shape from a to b; radii at both ends; `flat` squeezes it along z. */
  const blob = (color: string, a: P, b: P, ra: number, rb: number, bone: string, { before = null, after = null, flat = 1 }: { before?: string | null; after?: string | null; flat?: number } = {}) => {
    const p = paint(color), start = p.pos.length / 3, L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1e-6, d = b.map((v, i) => (v - a[i]!) / L) as P;
    const u0: P = Math.abs(d[2]) > 0.8 ? [1, 0, 0] : [0, 0, 1], k = u0[0] * d[0] + u0[1] * d[1] + u0[2] * d[2], u = u0.map((v, i) => v - k * d[i]!) as P, ul = Math.hypot(...u); u.forEach((_, i) => (u[i]! /= ul));
    const v: P = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]], rings = 18, round = 20;
    for (let i = 0; i <= rings; i++) {
      // A sphere cut in two, with a tube between the halves.
      const f = i / rings, cap = 0.3, end = f < cap ? 0 : f > 1 - cap ? 1 : (f - cap) / (1 - 2 * cap), polar = f < cap ? (f / cap - 1) * (Math.PI / 2) : f > 1 - cap ? ((f - 1 + cap) / cap) * (Math.PI / 2) : 0;
      const r = ra + (rb - ra) * end, along = end * L + Math.sin(polar) * r, wide = Math.cos(polar) * r, t = along / L;
      const wb = before ? Math.max(0, 0.5 - t * 2) : 0, wa = after ? Math.max(0, 0.5 - (1 - t) * 2) : 0;
      for (let j = 0; j < round; j++) {
        const q = (j / round) * Math.PI * 2, c = Math.cos(q), s = Math.sin(q);
        const squeeze = (x: P): P => [x[0], x[1], x[2] * flat];
        const n = [0, 1, 2].map((m) => (u[m]! * c + v[m]! * s) * Math.cos(polar) + d[m]! * Math.sin(polar)) as P;
        const off = squeeze([0, 1, 2].map((m) => (u[m]! * c + v[m]! * s) * wide) as P);
        p.pos.push(...[0, 1, 2].map((m) => a[m]! + d[m]! * along + off[m]!));
        const nn: P = [n[0], n[1], n[2] / flat], nl = Math.hypot(...nn);
        p.normal.push(...nn.map((x) => x / nl));
        const sum = Math.min(0.95, wa + wb), ka = wa + wb > 0 ? (wa * sum) / (wa + wb) : 0, kb = sum - ka;
        p.joints.push(id(bone), before ? id(before) : 0, after ? id(after) : 0, 0);
        p.weights.push(1 - sum, kb, ka, 0);
        if (i < rings) { const x = start + i * round + j, y = start + i * round + ((j + 1) % round); p.index.push(x, y, x + round, y, y + round, x + round); }
      }
    }
  };
  const A = (n: string) => at[n]!, mid = (a: P, b: P, t: number) => a.map((v, i) => v + (b[i]! - v) * t) as P;
  blob(bottom, mid(A("Hips"), [0, crotch, 0], 0.4), A("Spine1"), w * 0.92, w * 0.8, "Hips", { after: "Spine1", flat: 0.72 });
  blob(top, A("Spine1"), A("Spine2"), w * 0.86, w * 0.9, "Spine1", { before: "Hips", after: "Spine2", flat: 0.7 });
  blob(top, A("Spine2"), A("Chest"), w * 0.9, w * 1.02, "Spine2", { before: "Spine1", after: "Chest", flat: 0.7 });
  blob(top, A("Chest"), [0, neck - head * 0.34, 0], w * 1.02, w * 0.8, "Chest", { before: "Spine2", flat: 0.7 });
  blob(skin, [0, neck - head * 0.3, 0], A("Head"), head * 0.21, head * 0.2, "Neck1", { before: "Chest", after: "Head" });
  const middle: P = [0, neck + head * 0.55, 0.012 * height], r = head * 0.44;
  blob(skin, [0, middle[1] - head * 0.06, middle[2]], [0, middle[1] + head * 0.05, middle[2]], r * 0.88, r, "Head", { flat: 0.95 });
  blob(skin, [0, middle[1] - head * 0.06, middle[2] + r * 0.88], [0, middle[1] - head * 0.1, middle[2] + r * 1.02], head * 0.05, head * 0.065, "Head");
  for (const s of [1, -1]) blob("#16130f", [s * r * 0.38, middle[1] + head * 0.05, middle[2] + r * 0.86], [s * r * 0.38, middle[1] + head * 0.09, middle[2] + r * 0.85], head * 0.05, head * 0.05, "Head");
  for (const side of ["Left", "Right"]) {
    const q = (n: string) => A(`${side}${n}`), thick = w * 0.36;
    blob(top, q("Shoulder"), q("Arm"), w * 0.42, thick * 1.12, `${side}Shoulder`, { before: "Chest", after: `${side}Arm` });
    blob(top, q("Arm"), q("ForeArm"), thick * 1.1, thick * 0.86, `${side}Arm`, { before: `${side}Shoulder`, after: `${side}ForeArm` });
    blob(skin, q("ForeArm"), q("Hand"), thick * 0.8, thick * 0.58, `${side}ForeArm`, { before: `${side}Arm`, after: `${side}Hand` });
    blob(skin, q("Hand"), mid(q("Hand"), tips[`${side}Hand`]!, 0.6), thick * 0.6, thick * 0.56, `${side}Hand`, { before: `${side}ForeArm`, flat: 0.8 });
    blob(bottom, q("Leg"), q("Shin"), w * 0.52, w * 0.38, `${side}Leg`, { before: "Hips", after: `${side}Shin` });
    blob(bottom, q("Shin"), q("Foot"), w * 0.37, w * 0.25, `${side}Shin`, { before: `${side}Leg`, after: `${side}Foot` });
    const sole = 0.032 * height;
    blob("#241d1a", [q("Foot")[0], sole, q("Foot")[2] - 0.01 * height], [q("ToeBase")[0], sole * 0.95, q("ToeBase")[2]], sole, sole * 0.95, `${side}Foot`, { before: null, after: `${side}ToeBase` });
    blob("#241d1a", [q("ToeBase")[0], sole * 0.92, q("ToeBase")[2]], [tips[`${side}ToeBase`]![0], sole * 0.75, tips[`${side}ToeBase`]![2] - sole * 0.4], sole * 0.92, sole * 0.75, `${side}ToeBase`, { before: `${side}Foot` });
  }
  const glb: Glb = { json: { asset: { version: "2.0", generator: "DemoHunter Studio" }, scene: 0, scenes: [{ nodes: [0, names.length] }], nodes: names.map((name) => { const p = parent[name] ? A(parent[name]!) : [0, 0, 0]; const children = names.flatMap((c, i) => (parent[c] === name ? [i] : [])); return { name, translation: A(name).map((v, i) => v - p[i]!), ...(children.length ? { children } : {}) }; }) }, bin: Buffer.alloc(0) };
  const inverse = new Float32Array(names.flatMap((n) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -A(n)[0], -A(n)[1], -A(n)[2], 1]));
  glb.json.skins = [{ joints: names.map((_, i) => i), inverseBindMatrices: addNumbers(glb, inverse, "MAT4"), skeleton: 0 }];
  glb.json.materials = parts.map((p) => ({ pbrMetallicRoughness: { baseColorFactor: [...p.color, 1], metallicFactor: 0, roughnessFactor: 0.85 } }));
  glb.json.meshes = [{ name: "figure", primitives: parts.map((p, i) => {
    const axis = (k: number) => p.pos.filter((_, j) => j % 3 === k), range = (f: (a: number, b: number) => number, s: number) => [0, 1, 2].map((k) => Math.fround(axis(k).reduce(f, s)));
    return { attributes: { POSITION: addNumbers(glb, new Float32Array(p.pos), "VEC3", { min: range(Math.min, Infinity), max: range(Math.max, -Infinity) }), NORMAL: addNumbers(glb, new Float32Array(p.normal), "VEC3"), JOINTS_0: addNumbers(glb, new Uint16Array(p.joints), "VEC4"), WEIGHTS_0: addNumbers(glb, new Float32Array(p.weights), "VEC4") }, indices: addNumbers(glb, new Uint32Array(p.index), "SCALAR"), material: i };
  }) }];
  glb.json.nodes!.push({ name: "body", mesh: 0, skin: 0 });
  return writeGlb(glb);
}
