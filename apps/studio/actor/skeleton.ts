import type { Bone } from "./glb.js";

/** The body that motions speak of. Same names as in scene-kit/actor.js. */
export const BODY = [
  "Hips", "Spine1", "Spine2", "Chest", "Neck1", "Neck2", "Head",
  ...["Left", "Right"].flatMap((s) => [`${s}Shoulder`, `${s}Arm`, `${s}ForeArm`, `${s}Hand`]),
  ...["Left", "Right"].flatMap((s) => [`${s}Leg`, `${s}Shin`, `${s}Foot`, `${s}ToeBase`]),
];
export interface BoneMap {
  /** Body joint → bone name. */
  joints: Record<string, string>;
  /** Degrees that the model must turn so that it faces the viewer (+z). */
  turn: number;
  /** human: every motion works. Else its bones are moved by hand. */
  kind: "human" | "four-legged" | "other";
  /** How the bones were found. */
  by: "names" | "shape";
  /** Four-legged: each leg's bones from the body to the hoof, and the tail. */
  legs?: Record<"FrontLeft" | "FrontRight" | "HindLeft" | "HindRight", string[]>;
  tail?: string[];
}

/** Names of common skeletons (Mixamo, VRM, Unreal, Blender, Quaternius, SMPL …). */
function byName(bones: Bone[]): Record<string, string> {
  const out: Record<string, string> = {}, spine: string[] = [], neck: string[] = [];
  for (const { name } of bones) {
    const n = name.replace(/^.*[:|]/, "").replace(/^(mixamorig\d*|j_bip_[clr]|def|org|bip0*1?|cc_base)[_\- .]?/i, ""), low = n.toLowerCase();
    if (/thumb|index|middle|ring|pinky|little|finger|twist|roll|eye|jaw|tongue|_end$|ik|pole|breast/.test(low)) continue;
    const side = /^(left|l[_\-. ])|(left|[_\-. ]l)$|[_\-. ]l[_\-. ]|^j_bip_l/i.test(n) || /^j_bip_l_/i.test(name) ? "Left" : /^(right|r[_\-. ])|(right|[_\-. ]r)$|[_\-. ]r[_\-. ]/i.test(n) || /^j_bip_r_/i.test(name) ? "Right" : "";
    const p = low.replace(/left|right|^[lr][_\-. ]|[_\-. ][lr]$|[_\-. ][lr](?=[_\-. ])|[_\-. \d]/g, "");
    const set = (key: string) => { out[key] ??= name; };
    if (!side) {
      if (/^(hips?|pelvis)$/.test(p)) set("Hips");
      else if (/^(spine|chest|upperchest|torso|abdomen|waist|ribcage)$/.test(p)) spine.push(name);
      else if (/^neck$/.test(p)) neck.push(name);
      else if (/^head$/.test(p)) set("Head");
      continue;
    }
    if (/^(shoulder|clavicle|collar|collarbone)$/.test(p)) set(`${side}Shoulder`);
    else if (/^(arm|upperarm|uparm)$/.test(p)) set(`${side}Arm`);
    else if (/^(forearm|lowerarm|elbow)$/.test(p)) set(`${side}ForeArm`);
    else if (/^(hand|wrist)$/.test(p)) set(`${side}Hand`);
    else if (/^(upleg|upperleg|thigh)$/.test(p)) set(`${side}Leg`);
    else if (/^(shin|lowerleg|calf|knee)$/.test(p)) set(`${side}Shin`);
    else if (/^(foot|ankle)$/.test(p)) set(`${side}Foot`);
    else if (/^(toe|toes|toebase|ball)$/.test(p)) set(`${side}ToeBase`);
    else if (p === "leg") out[`${side}leg?`] ??= name;
  }
  // "Leg" is the shin when there is an "UpLeg", else the thigh.
  for (const side of ["Left", "Right"]) {
    const leg = out[`${side}leg?`];
    delete out[`${side}leg?`];
    if (leg) out[`${side}Leg`] ? (out[`${side}Shin`] ??= leg) : (out[`${side}Leg`] = leg);
  }
  const names = [["Chest"], ["Spine1", "Chest"], ["Spine1", "Spine2", "Chest"]][Math.min(3, spine.length) - 1] ?? [];
  names.forEach((key, i) => (out[key] = i === names.length - 1 ? spine.at(-1)! : spine[i]!));
  neck.slice(0, 2).forEach((name, i) => (out[`Neck${i + 1}`] = name));
  return out;
}

export function mapBones(bones: Bone[]): BoneMap {
  const kids = bones.map(() => [] as number[]);
  bones.forEach((b, i) => b.parent >= 0 && kids[b.parent]!.push(i));
  const all = (i: number): number[] => [i, ...kids[i]!.flatMap(all)];
  const find = (name: string | undefined) => bones.findIndex((b) => b.name === name);
  const far = (a: number, b: number) => Math.hypot(...[0, 1, 2].map((k) => bones[a]!.at[k]! - bones[b]!.at[k]!));
  const heights = bones.map((b) => b.at[1]), low = Math.min(...heights), tall = Math.max(1e-6, Math.max(...heights) - low);

  /** The way the toes point, else the left arm's side. */
  const turnOf = (joints: Record<string, string>) => {
    let x = 0, z = 0;
    for (const side of ["Left", "Right"]) {
      const foot = find(joints[`${side}Foot`]), toe = find(joints[`${side}ToeBase`]);
      if (foot >= 0 && toe >= 0) { x += bones[toe]!.at[0] - bones[foot]!.at[0]; z += bones[toe]!.at[2] - bones[foot]!.at[2]; }
    }
    if (Math.hypot(x, z) < tall * 0.02) {
      const l = find(joints.LeftArm ?? joints.LeftLeg), r = find(joints.RightArm ?? joints.RightLeg);
      if (l < 0 || r < 0) return 0;
      // Left is the viewer's right when it faces the viewer.
      x = -(bones[l]!.at[2] - bones[r]!.at[2]); z = bones[l]!.at[0] - bones[r]!.at[0];
    }
    const degrees = (-Math.atan2(x, z) * 180) / Math.PI;
    return Math.round(degrees / 90) * 90 || 0;
  };
  const human = (j: Record<string, string>) => ["Hips", "Head", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm", "LeftLeg", "LeftShin", "LeftFoot", "RightLeg", "RightShin", "RightFoot"].every((k) => k in j);

  const named = byName(bones);
  if (human(named)) return { joints: named, turn: turnOf(named), kind: "human", by: "names" };

  /* By shape: where the skeleton branches, and which branches reach the floor. */
  const reaches = (i: number) => Math.min(...all(i).map((k) => bones[k]!.at[1])) < low + tall * 0.16;
  const legsOf = (i: number) => kids[i]!.filter(reaches);
  /** The longest way out from a bone. */
  const chain = (i: number): number[] => {
    const best = kids[i]!.map(chain).sort((a, b) => length([i, ...b]) - length([i, ...a]))[0];
    return best ? [i, ...best] : [i];
  };
  const length = (c: number[]) => c.slice(1).reduce((n, k, i) => n + far(k, c[i]!), 0);
  /** Both ends of a four-legged body: bones with a leg on the left and one on the right, each of them ending in one foot. */
  const pairs = bones.flatMap((_, i) => {
    const own = kids[i]!.filter((k) => reaches(k) && !bones.some((_, h) => all(k).includes(h) && legsOf(h).length >= 2 && far(legsOf(h)[0]!, legsOf(h)[1]!) > tall * 0.04));
    return own.length >= 2 && bones[i]!.at[1] > low + tall * 0.25 ? [{ hub: i, legs: own.sort((a, b) => length(chain(b)) - length(chain(a))).slice(0, 2) }] : [];
  });
  if (pairs.length === 2) {
    const top = (i: number, not: number[]) => Math.max(...kids[i]!.filter((k) => !not.includes(k)).flatMap(all).map((k) => bones[k]!.at[1]), bones[i]!.at[1]);
    const between = (a: number, b: number) => kids[a]!.filter((k) => all(k).includes(b));
    const [p, q] = pairs as [(typeof pairs)[0], (typeof pairs)[0]];
    const front = top(p.hub, [...p.legs, ...between(p.hub, q.hub)]) > top(q.hub, [...q.legs, ...between(q.hub, p.hub)]) ? p : q, hind = front === p ? q : p;
    const middleOf = (l: number[]) => [0, 2].map((k) => (bones[l[0]!]!.at[k]! + bones[l[1]!]!.at[k]!) / 2), f = middleOf(front.legs), h = middleOf(hind.legs), dx = f[0]! - h[0]!, dz = f[1]! - h[1]!;
    if (Math.hypot(dx, dz) > tall * 0.1) {
      const turn = Math.round((-Math.atan2(dx, dz) * 180) / Math.PI), n = Math.hypot(dx, dz), left = (i: number) => (bones[i]!.at[0] * dz - bones[i]!.at[2] * dx) / n;
      const legs = {} as NonNullable<BoneMap["legs"]>;
      for (const [name, pair] of [["Front", front], ["Hind", hind]] as const) {
        const [a, b] = pair.legs.sort((x, y) => left(chain(y).at(-1)!) - left(chain(x).at(-1)!)) as [number, number];
        /** Down to where it branches into toes, or to its end. */
        const down = (i: number) => { const c = chain(i), toes = c.findIndex((k, n) => n > 1 && kids[k]!.length > 1); return c.slice(0, toes < 0 ? undefined : toes + 1).map((k) => bones[k]!.name); };
        legs[`${name}Left`] = down(a); legs[`${name}Right`] = down(b);
      }
      const joints: Record<string, string> = { Hips: bones[hind.hub]!.name, Chest: bones[front.hub]!.name };
      const reachUp = (i: number) => Math.max(...all(i).map((k) => bones[k]!.at[1]));
      let at = kids[front.hub]!.filter((k) => !front.legs.includes(k) && !all(k).includes(hind.hub)).sort((a, b) => reachUp(b) - reachUp(a))[0];
      const neck: number[] = [];
      // The neck ends where the head begins to branch: ears, jaw, eyes.
      while (at !== undefined) { neck.push(at); const next: number[] = kids[at]!; if (next.length !== 1) break; at = next[0]; }
      if (neck.length) { joints.Head = bones[neck.at(-1)!]!.name; if (neck.length > 1) joints.Neck1 = bones[neck[0]!]!.name; if (neck.length > 2) joints.Neck2 = bones[neck[Math.floor((neck.length - 1) / 2)]!]!.name; }
      const tail = kids[hind.hub]!.filter((k) => !hind.legs.includes(k) && !all(k).includes(front.hub)).sort((a, b) => length(chain(b)) - length(chain(a)))[0];
      return { joints, turn, kind: "four-legged", by: "shape", legs, ...(tail === undefined ? {} : { tail: chain(tail).map((k) => bones[k]!.name) }) };
    }
  }

  let hips = -1;
  bones.forEach((_, i) => {
    const legs = legsOf(i);
    if (legs.length >= 2 && kids[i]!.length > legs.length && hips < 0) hips = i;
  });
  if (hips < 0) return { joints: {}, turn: 0, kind: "other", by: "shape" };
  const above = kids[hips]!.filter((k) => !reaches(k));
  const joints: Record<string, string> = { Hips: bones[hips]!.name };
  /** In a limb, the two long bones that follow each other: arm and forearm, or thigh and shin. */
  const limb = (c: number[], keys: [string, string, string, string]) => {
    if (c.length < 3) return;
    let at = 0;
    const sum = (i: number) => far(c[i]!, c[i + 1]!) + far(c[i + 1]!, c[i + 2]!);
    for (let i = 1; i + 2 < c.length; i++) if (sum(i) > sum(at) * 1.02) at = i;
    if (at) joints[keys[0]] = bones[c[at - 1]!]!.name;
    [1, 2, 3].forEach((k) => (joints[keys[k]!] = bones[c[at + k - 1]!]!.name));
    return c[at + 3];
  };
  // Spine: from the hips to where two branches leave to the sides, then the neck.
  const middle = (i: number) => Math.hypot(bones[i]!.at[0] - bones[hips]!.at[0], (bones[i]!.at[2] - bones[hips]!.at[2]) * 0.5);
  const trunk: number[] = [];
  let arms: number[] = [], at = above.sort((a, b) => Math.max(...all(b).map((k) => bones[k]!.at[1])) - Math.max(...all(a).map((k) => bones[k]!.at[1])))[0] ?? -1;
  let chest = -1;
  while (at >= 0) {
    trunk.push(at);
    const next = kids[at]!;
    if (!next.length) break;
    const reach = (i: number) => Math.max(...all(i).map(middle));
    const up = [...next].sort((a, b) => Math.max(...all(b).map((k) => bones[k]!.at[1])) - reach(b) - (Math.max(...all(a).map((k) => bones[k]!.at[1])) - reach(a)))[0]!;
    const sides = next.filter((k) => k !== up && reach(k) > tall * 0.1);
    if (chest < 0 && sides.length >= 2) { arms = sides.sort((a, b) => length(chain(b)) - length(chain(a))).slice(0, 2); chest = trunk.length - 1; }
    at = up;
  }
  if (chest >= 0) {
    const s = trunk.slice(0, chest + 1), n = trunk.slice(chest + 1);
    joints.Chest = bones[s.at(-1)!]!.name;
    if (s.length > 1) joints.Spine1 = bones[s[0]!]!.name;
    if (s.length > 2) joints.Spine2 = bones[s[s.length - 2]!]!.name;
    if (n.length === 1) joints.Head = bones[n[0]!]!.name;
    if (n.length >= 2) { joints.Neck1 = bones[n[0]!]!.name; joints.Head = bones[n[Math.min(n.length - 1, n.length > 3 ? 2 : 1)]!]!.name; }
    if (n.length > 3) joints.Neck2 = bones[n[1]!]!.name;
  }
  const legs = legsOf(hips).sort((a, b) => length(chain(b)) - length(chain(a))).slice(0, 2);
  // Which way it faces must be known before left and right are.
  const probe: Record<string, string> = {};
  legs.forEach((l, i) => {
    const c = chain(l), toe = limb(c, ["-", "Leg", "Shin", "Foot"].map((k) => `${i ? "Right" : "Left"}${k}`) as never);
    if (toe !== undefined) joints[`${i ? "Right" : "Left"}ToeBase`] = bones[toe]!.name;
    delete joints[`${i ? "Right" : "Left"}-`];
  });
  for (const [k, v] of Object.entries(joints)) if (/Foot|ToeBase/.test(k)) probe[k] = v;
  let turn = turnOf(probe);
  // Without toes: the wide side of the body is left–right; which of the two ways is a guess that the look sheet shows.
  if (!("LeftToeBase" in probe)) turn = legs.length === 2 && Math.abs(bones[legs[0]!]!.at[2] - bones[legs[1]!]!.at[2]) > Math.abs(bones[legs[0]!]!.at[0] - bones[legs[1]!]!.at[0]) ? 90 : 0;
  const a = (turn * Math.PI) / 180, side = (i: number) => bones[i]!.at[0] * Math.cos(a) + bones[i]!.at[2] * Math.sin(a);
  if (legs.length === 2 && side(legs[0]!) < side(legs[1]!))
    for (const k of ["Leg", "Shin", "Foot", "ToeBase"]) { const l = joints[`Left${k}`]!, r = joints[`Right${k}`]!; delete joints[`Left${k}`]; delete joints[`Right${k}`]; if (r) joints[`Left${k}`] = r; if (l) joints[`Right${k}`] = l; }
  arms.sort((x, y) => side(chain(y).at(-1)!) - side(chain(x).at(-1)!)).forEach((k, i) => limb(chain(k), ["Shoulder", "Arm", "ForeArm", "Hand"].map((p) => `${i ? "Right" : "Left"}${p}`) as never));
  return { joints, turn, kind: human(joints) ? "human" : "other", by: "shape" };
}
