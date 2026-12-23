// DemoHunter scene kit — MIT. Copied into a project as scenes/kit/actor.js.
//
// Characters that turn, walk and act. An actor is a 3D model with a skeleton
// (`studio actor <dir> make …`, or your own .glb); a motion is a file that any
// human actor can play (`studio motion <dir> …`). Drawn with three.js; every
// frame is a pure function of time.
//
//   import { createStage } from "./kit/stage.js";
//   import { createSet } from "./kit/actor.js";
//   const stage = createStage({ background: "#efe6cf" });
//   // The actor stands in the picture: its feet at 960,940; one metre is 380 px.
//   const set = createSet({ stage, ground: [960, 940], metre: 380 });
//   const hero = await set.actor("actors/hero.glb", { look: "soft" });
//   await hero.act([{ motion: "walk-in" }, { motion: "wave", at: 3800 }]);
//   stage.live(set, { depth: 0 });
//   stage.play((ms) => { hero.lookAt = [0, 1.6, 4]; });
//
// Without a stage, createSet({ background }) is a 3D set of its own:
// set.play((ms) => { set.camera.x = ms / 1000; }).
//
// Units and places
// - Metres. x to the right, y up, z toward the viewer; the floor is y = 0.
//   An actor that faces the viewer has facing 0; 90 faces the right side.
// - Before every frame all fields go back to the values they had when play()
//   was called: set only what differs from rest.
import * as THREE from "./three.js";
import { expectPicture, hold, onSeek, pictureBegins } from "./motion.js";

expectPicture();

export { THREE };
const RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const UP = V(0, 1, 0);
const yaw = (degrees) => Q().setFromAxisAngle(UP, degrees * RAD);
/** Degrees that a turn faces, seen from above. */
const headingOf = (q) => { const f = V(0, 0, 1).applyQuaternion(q); return Math.atan2(f.x, f.z) / RAD; };
const finite = (list, what) => {
  if (!Array.isArray(list) || list.length !== 3 || !list.every(Number.isFinite)) throw new Error(`${what} is [x, y, z] in metres.`);
  return V(...list);
};
function options(given, allowed, what) {
  for (const key of Object.keys(given))
    if (!(key in allowed)) throw new Error(`Unknown ${what} option "${key}". Use: ${Object.keys(allowed).join(", ")}.`);
  return { ...allowed, ...given };
}
const copy = (v) => (Array.isArray(v) ? [...v] : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v);

/* ----- the body that motions speak of ----- */
// joint: [parent, direction of its bone in a T-pose that faces +z]
const BODY = {
  Hips: [null], Spine1: ["Hips"], Spine2: ["Spine1"], Chest: ["Spine2"], Neck1: ["Chest"], Neck2: ["Neck1"], Head: ["Neck2"],
  LeftShoulder: ["Chest"], LeftArm: ["LeftShoulder", [1, 0, 0]], LeftForeArm: ["LeftArm", [1, 0, 0]], LeftHand: ["LeftForeArm"],
  RightShoulder: ["Chest"], RightArm: ["RightShoulder", [-1, 0, 0]], RightForeArm: ["RightArm", [-1, 0, 0]], RightHand: ["RightForeArm"],
  LeftLeg: ["Hips", [0, -1, 0]], LeftShin: ["LeftLeg", [0, -1, 0]], LeftFoot: ["LeftShin"], LeftToeBase: ["LeftFoot"],
  RightLeg: ["Hips", [0, -1, 0]], RightShin: ["RightLeg", [0, -1, 0]], RightFoot: ["RightShin"], RightToeBase: ["RightFoot"],
};
const NEXT = { LeftArm: "LeftForeArm", LeftForeArm: "LeftHand", RightArm: "RightForeArm", RightForeArm: "RightHand", LeftLeg: "LeftShin", LeftShin: "LeftFoot", RightLeg: "RightShin", RightShin: "RightFoot" };
const NAMES = Object.keys(BODY);
const LIMBS = { LeftHand: ["LeftArm", "LeftForeArm", "LeftHand"], RightHand: ["RightArm", "RightForeArm", "RightHand"], LeftFoot: ["LeftLeg", "LeftShin", "LeftFoot"], RightFoot: ["RightLeg", "RightShin", "RightFoot"] };

/* ----- motions ----- */
const motions = new Map();
/** A motion file: "wave" is actors/motions/wave.json; or give a path. */
export function loadMotion(name) {
  const url = /[/.]/.test(name) ? name : `actors/motions/${name}.json`;
  if (!motions.has(url))
    motions.set(url, fetch(url).then(async (response) => {
      if (!response.ok) throw new Error(`No motion at ${url} (${response.status}). Make one with: studio motion <dir> ${name} --text "…"`);
      const m = await response.json();
      if (m.format !== "demohunter.body-motion") throw new Error(`${url} is not a DemoHunter motion.`);
      const at = NAMES.map((n) => m.joints.indexOf(n)), n = m.frames;
      const turns = new Float32Array(n * NAMES.length * 4);
      for (let f = 0; f < n; f++)
        NAMES.forEach((_, j) => { for (let k = 0; k < 4; k++) turns[(f * NAMES.length + j) * 4 + k] = at[j] < 0 ? (k === 3 ? 1 : 0) : m.rotations[f][at[j] * 4 + k]; });
      return { name, url, fps: m.fps, frames: n, ms: ((n - 1) * 1000) / m.fps, hips: m.hips, root: m.root, turns, contacts: m.contacts, mean: null, phrases: m.phrases };
    }));
  return motions.get(url);
}
/** World turns of all joints and the hips' place in a motion, `ms` after its start. */
function sample(motion, ms, out) {
  const f = clamp((ms / 1000) * motion.fps, 0, motion.frames - 1), a = Math.min(motion.frames - 2, Math.floor(f)), t = motion.frames < 2 ? 0 : f - a, b = motion.frames < 2 ? a : a + 1, J = NAMES.length;
  out.turns ??= NAMES.map(Q);
  out.root ??= V();
  const one = Math.max(0, a);
  for (let j = 0; j < J; j++) THREE.Quaternion.slerpFlat(FLAT, 0, motion.turns, (one * J + j) * 4, motion.turns, (b * J + j) * 4, t), out.turns[j].fromArray(FLAT);
  const p = motion.root[one], q = motion.root[b];
  out.root.set(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t);
  return out;
}
const FLAT = [0, 0, 0, 1];
const PARENT = NAMES.map((n) => (BODY[n][0] ? NAMES.indexOf(BODY[n][0]) : -1));
/** Bigger or smaller acting: every joint further from (or nearer to) its middle in this motion. */
function amplify(motion, turns, energy) {
  if (Math.abs(energy - 1) < 1e-3) return;
  motion.mean ??= (() => {
    const mean = NAMES.map(() => new THREE.Vector4()), s = {};
    let first = null;
    for (let f = 0; f < motion.frames; f += Math.max(1, Math.floor(motion.frames / 90))) {
      sample(motion, (f * 1000) / motion.fps, s);
      s.turns.forEach((q, j) => {
        if (PARENT[j] < 0) return;
        const l = s.turns[PARENT[j]].clone().invert().multiply(q);
        first ??= [];
        first[j] ??= l.clone();
        const sign = l.dot(first[j]) < 0 ? -1 : 1;
        mean[j].add(new THREE.Vector4(l.x * sign, l.y * sign, l.z * sign, l.w * sign));
      });
    }
    return mean.map((m) => { m.normalize(); return Q().set(m.x, m.y, m.z, m.w || 1).normalize(); });
  })();
  const local = turns.map((q, j) => (PARENT[j] < 0 ? q.clone() : turns[PARENT[j]].clone().invert().multiply(q)));
  turns.forEach((q, j) => {
    if (PARENT[j] < 0) return;
    const middle = motion.mean[j], d = middle.clone().invert().multiply(local[j]);
    if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
    const angle = 2 * Math.acos(clamp(d.w, -1, 1)), s = Math.sqrt(1 - d.w * d.w);
    if (s > 1e-5) d.setFromAxisAngle(V(d.x / s, d.y / s, d.z / s), clamp(angle * energy, -2.6, 2.6));
    q.copy(turns[PARENT[j]]).multiply(middle).multiply(d);
  });
}

/* ----- one actor ----- */
const LOOKS = {
  /** Lit like a real thing. */
  real: { flat: 0, levels: 0, contrast: 1 },
  /** Mostly the colours of the picture, with gentle light: stands well in a painting or a print. */
  soft: { flat: 0.55, levels: 0, contrast: 0.9 },
  /** Two or three clean tones. */
  toon: { flat: 0.12, levels: 3, contrast: 1 },
  /** Only the drawing's own colours. */
  flat: { flat: 1, levels: 0, contrast: 1 },
};
const ACTOR = {
  name: null,
  /** Height in metres; null keeps the model's own. */
  height: null,
  /** real, soft, toon, flat. */
  look: "soft",
  /** Ink around the figure: thickness in mm at the figure's size, and its colour. 0 is off. */
  outline: 0, outlineColor: "#1d1712",
  /** Colour of the shaded side. */
  shade: "#4a4256",
};
const FIELDS = {
  /** Shift of the whole performance in metres, and turn in degrees. */
  x: 0, y: 0, z: 0, facing: 0, scale: 1,
  /** 1 none; 0.9 squashed, 1.1 stretched. The volume stays. */
  squash: 1,
  visible: true,
  /** Bigger or smaller acting: 1 as made, 1.3 livelier, 0.7 calmer. */
  energy: 1,
  /** Poses per second: 12 is "on twos", 8 is stop motion. 0 is smooth. */
  poses: 0,
  /** Point [x, y, z] that the head looks at, and how much (0..1). */
  lookAt: null, lookAmount: 1,
  /** Hands that go to a point: [x, y, z]; and how much. */
  leftHand: null, rightHand: null, leftHandAmount: 1, rightHandAmount: 1,
  /** Fingers: 0 open … 1 fist. null leaves them as modelled. */
  leftFist: null, rightFist: null,
  /** Chest that breathes: 0 off, 1 calm, 2 after a run. Period in ms. */
  breath: 1, breathPeriod: 3800,
  /** Feet stay where they stand (removes sliding). */
  plant: true,
  /** A drawn face state ("smile"), or a mix: { blink: 1, open: 0.4 }. null is the face as modelled. */
  face: null,
};

/** The name that a bone of the file has after loading. */
const plain = (s) => THREE.PropertyBinding.sanitizeNodeName(s);
async function makeActor(set, url, given) {
  const config = options(given, { ...ACTOR, ...FIELDS }, "actor");
  if (!LOOKS[config.look]) throw new Error(`Unknown look "${config.look}". Use ${Object.keys(LOOKS).join(", ")}.`);
  const [gltf, about] = await Promise.all([
    new THREE.GLTFLoader().loadAsync(url).catch((e) => { throw new Error(`Could not load ${url}: ${e?.message ?? e}`); }),
    fetch(url.replace(/\.glb$/i, ".json")).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  ]);
  const model = gltf.scene, holder = new THREE.Group(), name = config.name ?? url.split("/").at(-1).replace(/\.\w+$/, "");
  holder.add(model);
  set.scene.add(holder);
  model.updateMatrixWorld(true);
  const meshes = [];
  model.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const skinned = meshes.filter((m) => m.isSkinnedMesh);
  if (!skinned.length) throw new Error(`${url} has no skeleton. Use set.model() for a thing that does not bend, or "studio actor <dir> rig".`);

  /* rest pose: every bone's place and turn in the model's world */
  const bones = [], seen = new Map();
  const addBone = (b) => {
    if (seen.has(b)) return;
    let p = b.parent;
    while (p && p !== model && !skinned.some((m) => m.skeleton.bones.includes(p))) p = p.parent;
    if (p && p !== model) addBone(p);
    const m = { node: b, name: b.name, parent: seen.get(p) ?? -1, turn: Q(), at: V(), size: V(), children: [] };
    b.matrixWorld.decompose(m.at, m.turn, m.size);
    seen.set(b, bones.length);
    if (m.parent >= 0) bones[m.parent].children.push(bones.length);
    bones.push(m);
  };
  for (const m of skinned) m.skeleton.bones.forEach(addBone);
  const box = new THREE.Box3();
  for (const m of meshes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)); }
  const tall = Math.max(1e-6, box.max.y - box.min.y), unit = (config.height ?? about.height ?? tall) / tall;
  // The model can hang under turned or scaled nodes: bones are set in the world.
  const outside = bones.map((b) => { const p = Q(), v = V(), s = V(); b.node.parent.matrixWorld.decompose(v, p, s); return { turn: p, at: v, size: s, free: b.parent < 0 || bones[b.parent].node !== b.node.parent }; });
  for (const b of bones) {
    const p = b.parent < 0 ? null : bones[b.parent];
    b.offset = p ? b.at.clone().sub(p.at).applyQuaternion(p.turn.clone().invert()) : b.at.clone();
    b.rest = p ? p.turn.clone().invert().multiply(b.turn) : b.turn.clone();
  }
  const find = (n) => bones.findIndex((b) => b.name === n || b.name === plain(n));
  const map = {}; // body joint → bone
  for (const [joint, bone] of Object.entries(about.joints ?? {})) {
    const i = find(bone);
    if (!(joint in BODY)) throw new Error(`${name}: unknown body joint "${joint}". Joints: ${NAMES.join(", ")}.`);
    if (i < 0) throw new Error(`${name}: no bone "${bone}" for ${joint}. Bones: ${bones.map((b) => b.name).join(", ")}.`);
    map[joint] = i;
  }
  const human = ["Hips", "LeftLeg", "RightLeg", "Head"].every((j) => j in map);
  const bodyOf = new Map(Object.entries(map).map(([j, i]) => [i, NAMES.indexOf(j)]));
  // From the model's own rest pose to the T-pose that motions start from.
  const toT = bones.map(Q);
  for (const [joint, next] of Object.entries(NEXT)) {
    if (!(joint in map) || !(next in map)) continue;
    toT[map[joint]].setFromUnitVectors(bones[map[next]].at.clone().sub(bones[map[joint]].at).normalize(), V(...BODY[joint][1]));
  }
  for (const side of ["Left", "Right"]) {
    if (`${side}Hand` in map && `${side}ForeArm` in map) toT[map[`${side}Hand`]].copy(toT[map[`${side}ForeArm`]]);
    // Shoes keep the angle that they have on the floor.
  }
  const floor = Math.min(...["LeftToeBase", "RightToeBase", "LeftFoot", "RightFoot"].filter((j) => j in map).map((j) => bones[map[j]].at.y), box.min.y + tall * 0.12);
  const ground = box.min.y;
  const legs = human ? bones[map.Hips].at.y - floor : 1;

  /* joints that the scene can turn by hand */
  const joints = {};
  const aliases = new Map(Object.entries(map).map(([j, i]) => [i, j]));
  bones.forEach((b, i) => {
    const turn = Object.seal({ pitch: 0, yaw: 0, roll: 0 });
    for (const key of [aliases.get(i), b.name]) if (key && !(key in joints)) joints[key] = turn;
    b.by = turn;
  });

  /* ----- materials ----- */
  const look = LOOKS[config.look], uniforms = { uFlat: { value: look.flat }, uLevels: { value: look.levels }, uContrast: { value: look.contrast }, uShade: { value: new THREE.Color(config.shade) } };
  const face = about.faces?.length ? await drawnFace(url, about, uniforms) : null;
  for (const m of meshes) {
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    const list = (Array.isArray(m.material) ? m.material : [m.material]).map((own) => {
      const mat = own.clone();
      if (mat.map) { mat.map.anisotropy = 8; mat.map.colorSpace = THREE.SRGBColorSpace; }
      if (mat.isMeshStandardMaterial) { mat.roughness = Math.max(0.55, mat.roughness ?? 1); mat.envMapIntensity = 0.7; }
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        face?.patch(shader);
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform float uFlat, uLevels, uContrast; uniform vec3 uShade;")
          .replace("#include <opaque_fragment>", `{
  // How much light reaches this place, apart from the colour itself.
  vec3 own=diffuseColor.rgb; float light=dot(outgoingLight,vec3(.3,.59,.11))/max(.02,dot(own,vec3(.3,.59,.11)));
  if(uLevels>.5){ float s=clamp(light*.72,0.,1.)*uLevels, w=max(fwidth(s)*1.2,.03), k=floor(s)+smoothstep(.5-w,.5+w,fract(s)); light=mix(.42,1.06,clamp(k/uLevels,0.,1.)); outgoingLight=own*mix(mix(uShade*1.5,vec3(1.),smoothstep(.42,.95,light)),vec3(1.),.35)*mix(light,1.,.25); }
  else outgoingLight=mix(own*.5,outgoingLight,uContrast);
  outgoingLight=mix(outgoingLight,own,uFlat);
}
#include <opaque_fragment>`);
      };
      mat.customProgramCacheKey = () => `actor-${face ? name : ""}`;
      return mat;
    });
    m.material = Array.isArray(m.material) ? list : list[0];
  }
  const ink = { uWidth: { value: 0 } };
  if (config.outline > 0)
    for (const m of skinned) {
      const g = m.geometry, p = g.attributes.position, n = g.attributes.normal, sum = new Map(), key = (i) => `${p.getX(i).toFixed(5)},${p.getY(i).toFixed(5)},${p.getZ(i).toFixed(5)}`;
      // One direction for points that share a place, or the line opens at seams.
      for (let i = 0; i < p.count; i++) { const k = key(i), v = sum.get(k) ?? V(); v.x += n.getX(i); v.y += n.getY(i); v.z += n.getZ(i); sum.set(k, v); }
      const out = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) sum.get(key(i)).clone().normalize().toArray(out, i * 3);
      g.setAttribute("aOut", new THREE.BufferAttribute(out, 3));
      const mat = new THREE.MeshBasicMaterial({ color: config.outlineColor, side: THREE.BackSide });
      mat.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, ink);
        shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aOut; uniform float uWidth;").replace("#include <begin_vertex>", "vec3 transformed=position+aOut*uWidth;");
      };
      const line = new THREE.SkinnedMesh(g, mat);
      line.bind(m.skeleton, m.bindMatrix);
      line.frustumCulled = false;
      m.parent.add(line);
    }
  ink.uWidth.value = config.outline / 1000 / unit;

  /* ----- the performance ----- */
  let parts = [], length = 0, plan = null;
  const work = [{}, {}];
  /** Body turns and hips of the performance at ms, before the scene's own changes. */
  const perform = (ms, energy, out) => {
    let done = false;
    const stage = out ?? {};
    stage.turns ??= NAMES.map(Q); stage.root ??= V(); stage.contact = [0, 0, 0, 0];
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (ms < p.at && i) break;
      const s = sample(p.motion, p.from + clamp(ms - p.at, 0, p.length) * p.speed, work[0]);
      amplify(p.motion, s.turns, energy);
      s.root.multiplyScalar(legs / p.motion.hips);
      s.root.applyQuaternion(p.turn).add(p.shift);
      for (const q of s.turns) q.premultiply(p.turn);
      const w = !done || p.cut ? 1 : smooth((ms - p.at) / p.blend);
      if (w >= 1) { s.turns.forEach((q, j) => stage.turns[j].copy(q)); stage.root.copy(s.root); }
      else if (w > 0) { s.turns.forEach((q, j) => stage.turns[j].slerp(q, w)); stage.root.lerp(s.root, w); }
      const row = p.motion.contacts[Math.round(clamp(((p.from + clamp(ms - p.at, 0, p.length) * p.speed) / 1000) * p.motion.fps, 0, p.motion.frames - 1))];
      row.forEach((c, k) => { stage.contact[k] += ((done ? 0 : 0) + c - stage.contact[k]) * (w > 0.5 ? 1 : 0); });
      done = true;
    }
    if (!done) { stage.turns.forEach((q) => q.identity()); stage.root.set(0, human ? legs : 0, 0); stage.contact = [1, 1, 1, 1]; }
    return stage;
  };

  /** Pieces of the performance between cuts: feet and cloth do not reach over a cut. */
  const pieceOf = (ms) => parts.reduce((n, p) => n + (p.cut && ms >= p.at ? 1 : 0), 0);

  /* ----- skeleton arithmetic, in the model's world (its own units) ----- */
  const pose = { turn: bones.map(Q), at: bones.map(() => V()) };
  const follow = (from = 0) => {
    for (let i = from; i < bones.length; i++) {
      const b = bones[i];
      if (b.parent >= 0) pose.at[i].copy(b.offset).applyQuaternion(pose.turn[b.parent]).add(pose.at[b.parent]);
    }
  };
  const under = bones.map((_, i) => { const all = []; const go = (k) => { for (const c of bones[k].children) { all.push(c); go(c); } }; go(i); return all; });
  /** Turn bone i, with everything that hangs on it, by a world turn. */
  const twist = (i, d) => {
    const c = pose.at[i];
    pose.turn[i].premultiply(d);
    for (const k of under[i]) { pose.turn[k].premultiply(d); pose.at[k].sub(c).applyQuaternion(d).add(c); }
  };
  const between = (a, b) => Q().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
  /** Two-bone reach: the end of a limb goes to `to`; its own turn stays. */
  const reach = (limb, to, amount, bend) => {
    const [a, b, c] = LIMBS[limb].map((j) => map[j]);
    if (a === undefined || b === undefined || c === undefined || amount <= 0) return;
    const A = pose.at[a], B = pose.at[b], C = pose.at[c], keep = pose.turn[c].clone();
    const goal = C.clone().lerp(to, clamp(amount, 0, 1)), l1 = A.distanceTo(B), l2 = B.distanceTo(C);
    const line = goal.clone().sub(A), d = clamp(line.length(), Math.abs(l1 - l2) + 1e-5, (l1 + l2) * 0.9995);
    line.normalize();
    // The elbow or knee stays on the side where it already points.
    let side = B.clone().sub(A);
    side.addScaledVector(line, -side.dot(line));
    if (side.length() < l1 * 0.02) side = bend.clone().addScaledVector(line, -bend.dot(line));
    side.normalize();
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const knee = A.clone().addScaledVector(line, x).addScaledVector(side, h);
    twist(a, between(B.clone().sub(A), knee.clone().sub(A)));
    twist(b, between(pose.at[c].clone().sub(pose.at[b]), A.clone().addScaledVector(line, d).sub(pose.at[b])));
    twist(c, keep.multiply(pose.turn[c].clone().invert()));
  };
  /** Body turns → bones. */
  const dress = (body) => {
    bones.forEach((b, i) => {
      const j = bodyOf.get(i);
      if (j !== undefined) pose.turn[i].copy(body.turns[j]).multiply(toT[i]).multiply(b.turn);
      else if (b.parent >= 0) pose.turn[i].copy(pose.turn[b.parent]).multiply(b.rest);
      else pose.turn[i].copy(b.turn);
      if (b.parent < 0) pose.at[i].copy(b.at);
    });
    if (human) {
      follow();
      // The hips can hang below a root bone: shift the whole figure.
      const by = body.root.clone(); by.y += floor; by.sub(pose.at[map.Hips]);
      for (const p of pose.at) p.add(by);
    } else follow();
  };

  /* Feet that stand do not slide: how far each foot must be moved, for every 1/30 s of the performance. */
  const FEET = ["Left", "Right"].filter((s) => `${s}Foot` in map && `${s}Shin` in map);
  const makePlan = (energy) => {
    const step = 1000 / 30, n = Math.ceil(length / step) + 2, piece = Array.from({ length: n }, (_, f) => pieceOf(f * step)), body = {}, fixes = FEET.map(() => new Float32Array(n * 3)), drop = new Float32Array(n);
    const before = FEET.map(() => null), carry = FEET.map(() => V());
    for (let f = 0; f < n; f++) {
      dress(perform(f * step, energy, body));
      if (f && piece[f] !== piece[f - 1]) FEET.forEach((_, k) => { before[k] = null; carry[k].set(0, 0, 0); });
      FEET.forEach((side, k) => {
        const foot = map[`${side}Foot`], toe = map[`${side}ToeBase`] ?? foot, o = side === "Left" ? 0 : 2, heelDown = body.contact[o], toeDown = body.contact[o + 1];
        const now = { foot: pose.at[foot].clone(), toe: pose.at[toe].clone() }, c = carry[k];
        if ((heelDown || toeDown) && before[k]) {
          const part = toeDown ? "toe" : "foot";
          c.x -= now[part].x - before[k][part].x; c.z -= now[part].z - before[k][part].z;
          c.x *= 0.998; c.z *= 0.998;
        } else c.multiplyScalar(0.8);
        // On the floor when it stands; never below it.
        const low = Math.min(now.toe.y - bones[toe].at.y, now.foot.y - bones[foot].at.y);
        c.y = heelDown || toeDown ? -low : Math.max(0, -low);
        c.toArray(fixes[k], f * 3);
        before[k] = now;
        const hip = pose.at[map[`${side}Leg`]], leg = bones[map[`${side}Leg`]].at.distanceTo(bones[map[`${side}Shin`]].at) + bones[map[`${side}Shin`]].at.distanceTo(bones[foot].at);
        if (heelDown || toeDown) drop[f] = Math.max(drop[f], hip.distanceTo(now.foot.add(c)) - leg * 0.998);
      });
    }
    const soften = (a, width, r) => {
      const out = new Float32Array(a.length), count = a.length / width;
      for (let f = 0; f < count; f++) for (let q = 0; q < width; q++) { let s = 0, w = 0; for (let d = -r; d <= r; d++) { const g = f + d; if (g < 0 || g >= count || piece[g] !== piece[f]) continue; const u = Math.exp(-(d * d) / (r * r * 0.5)); s += a[g * width + q] * u; w += u; } out[f * width + q] = s / w; }
      return out;
    };
    return { step, n, energy, piece, feet: fixes.map((a) => soften(a, 3, 3)), drop: soften(drop, 1, 5) };
  };
  const fix = (a, ms, width, out) => {
    const f = clamp(ms / plan.step, 0, plan.n - 1.001), i = Math.floor(f), t = plan.piece[i] === plan.piece[i + 1] ? f - i : pieceOf(ms) === plan.piece[i] ? 0 : 1;
    for (let q = 0; q < width; q++) out[q] = a[i * width + q] * (1 - t) + a[(i + 1) * width + q] * t;
    return out;
  };

  /* Hair, tails and cloth: bones that follow late. */
  const loose = [];
  const swing = (ms) => {
    for (const l of loose) {
      const step = 1000 / 60, last = Math.max(0, Math.floor(ms / step));
      while (l.done.length <= last + 1) {
        const f = l.done.length, body = perform(f * step, rest[0]?.energy ?? api.energy, l.body);
        dress(body);
        const now = l.bones.map((i) => pose.at[i].clone()), end = pose.at[l.bones.at(-1)].clone().add(l.tip.clone().applyQuaternion(pose.turn[l.bones.at(-1)]));
        const want = [...now, end], prev = l.done[f - 1], old = l.done[f - 2] ?? prev;
        if (!prev || pieceOf(f * step) !== pieceOf((f - 1) * step)) { l.done.push(want); continue; }
        const next = want.map((w, k) => {
          if (!k) return w.clone();
          const p = prev[k].clone(), v = p.clone().sub(old[k]).multiplyScalar(1 - l.drag);
          p.add(v); p.y -= (l.gravity * 9.8) / 3600 / unit;
          p.x += (l.wind[0] * (1 + 0.5 * Math.sin(f * 0.11 + k)) ) / 3600 / unit; p.z += (l.wind[1] * (1 + 0.5 * Math.sin(f * 0.13 + k * 2))) / 3600 / unit;
          return p.lerp(w, l.stiff);
        });
        for (let pass = 0; pass < 3; pass++)
          for (let k = 1; k < next.length; k++) { const d = next[k].clone().sub(next[k - 1]), len = want[k].distanceTo(want[k - 1]); next[k].copy(next[k - 1]).addScaledVector(d, len / Math.max(1e-6, d.length())); }
        l.done.push(next);
      }
    }
  };
  const settle = (ms) => {
    for (const l of loose) {
      const step = 1000 / 60, f = Math.max(0, ms / step), i = Math.min(l.done.length - 1, Math.floor(f)), chain = l.done[i], then = l.done[i + 1] ?? chain, t = f - Math.floor(f);
      // The swing was worked out for the performance alone: use its angles.
      l.bones.forEach((b, k) => {
        const from = (k + 1 < l.bones.length ? pose.at[l.bones[k + 1]] : pose.at[b].clone().add(l.tip.clone().applyQuaternion(pose.turn[b]))).clone().sub(pose.at[b]);
        const to = chain[k + 1].clone().lerp(then[k + 1], t).sub(chain[k].clone().lerp(then[k], t));
        if (from.length() > 1e-6 && to.length() > 1e-6) twist(b, between(from, to));
      });
    }
  };

  /* Animals: four feet that step along a way over the floor. */
  let trip = null;
  const GAITS = {
    // Part of a step that a foot stands, its place in the round, and body lift.
    walk: { stand: 0.64, at: { HindLeft: 0, FrontLeft: 0.25, HindRight: 0.5, FrontRight: 0.75 }, stride: 0.95, lift: 0.1, bob: 0.008, nod: 5 },
    trot: { stand: 0.46, at: { HindLeft: 0, FrontRight: 0, HindRight: 0.5, FrontLeft: 0.5 }, stride: 1.35, lift: 0.17, bob: 0.028, nod: 2 },
    gallop: { stand: 0.3, at: { HindLeft: 0, HindRight: 0.1, FrontLeft: 0.5, FrontRight: 0.62 }, stride: 2.3, lift: 0.24, bob: 0.05, nod: 9 },
  };
  const LEGS = Object.entries(about.legs ?? {}).map(([leg, chain]) => { const ids = chain.map(find); return { leg, ids, front: leg.startsWith("Front"), rest: bones[ids.at(-1)].at.clone(), length: ids.slice(1).reduce((n, k, i) => n + bones[k].at.distanceTo(bones[ids[i]].at), 0) }; });
  /** A leg of any number of bones to a point: it folds as the animal's leg folds, then closes in on the point. */
  const step = (leg, goal, lift, side) => {
    const { ids } = leg, end = ids.at(-1);
    if (lift > 0.001) {
      const top = bones[ids[0]].at.y - ground, inner = ids.slice(1, -1).map((k) => ({ k, at: (bones[k].at.y - ground) / top }));
      // Front: the knee folds the hoof back. Hind: the stifle folds back, the hock forward.
      const knee = inner.reduce((a, b) => (Math.abs(b.at - 0.43) < Math.abs(a.at - 0.43) ? b : a), inner[0]);
      if (knee) twist(knee.k, Q().setFromAxisAngle(side, (leg.front ? 62 : -38) * lift * RAD));
      const upper = inner.filter((j) => j.at > (knee?.at ?? 1) + 0.12).at(-1);
      if (upper) twist(upper.k, Q().setFromAxisAngle(side, (leg.front ? -22 : 34) * lift * RAD));
      const fetlock = inner.find((j) => j.at < (knee?.at ?? 0) - 0.15);
      if (fetlock) twist(fetlock.k, Q().setFromAxisAngle(side, 35 * lift * RAD));
    }
    for (let pass = 0; pass < 10; pass++)
      for (let i = ids.length - 2; i >= 0; i--) {
        const k = ids[i], d = between(pose.at[end].clone().sub(pose.at[k]), goal.clone().sub(pose.at[k]));
        // The thigh and the upper arm do most of the way; the shoulder blade only follows.
        twist(k, Q().slerp(d, i < ids.length - 4 ? 0.08 : i === Math.max(0, ids.length - 4) ? 0.8 : i < ids.length - 2 ? 0.45 : 0.15));
      }
  };
  const place3 = (ms) => {
    const { points, length: far } = trip, last = points.at(-1);
    let i = 0;
    while (i < points.length - 2 && ms >= points[i + 1].at) i++;
    const a = points[i], b = points[i + 1] ?? last;
    if (ms <= points[0].at) return 0;
    if (ms >= last.at) return far;
    // Even speed between inner points, a soft start and a soft stop.
    const t = (ms - a.at) / (b.at - a.at), v0 = a.speed, v1 = b.speed, d = b.s - a.s, T = b.at - a.at, t2 = t * t, t3 = t2 * t;
    return a.s + d * (3 * t2 - 2 * t3) + T * (v0 * (t3 - 2 * t2 + t) + v1 * (t3 - t2));
  };
  /** Place and heading on the way, `s` metres (in model units) from its start; before and after it goes straight on. */
  const onWay = (s) => {
    const { curve, length: far } = trip, u = clamp(s / Math.max(1e-6, far), 0, 1), p = curve.getPointAt(u), d = curve.getTangentAt(u);
    const over = s - clamp(s, 0, far);
    return { p: p.addScaledVector(d, over), turn: Q().setFromUnitVectors(V(0, 0, 1), d.setY(0).normalize()) };
  };
  const roam = (ms) => {
    const g = trip.gait, s = place3(ms), speed = Math.abs(place3(ms + 20) - place3(ms - 20)) / 0.04, going = smooth(speed / (trip.top * 0.35)), L = trip.stride, phase = s / L, here = onWay(s), side = V(1, 0, 0).applyQuaternion(here.turn);
    const wave = (n, off = 0) => Math.sin((phase * n + off) * Math.PI * 2);
    for (let i = 0; i < bones.length; i++) { pose.at[i].applyQuaternion(here.turn).add(here.p); pose.turn[i].premultiply(here.turn); }
    const lift = tall * g.bob * going * (wave(2, 0.1) - 0.4), away = side.clone().multiplyScalar(tall * 0.008 * going * wave(1, 0.2));
    for (const p of pose.at) { p.y += lift; p.add(away); }
    const at = (axis, degrees) => Q().setFromAxisAngle(axis, degrees * RAD);
    if (map.Hips !== undefined) twist(map.Hips, at(side, (g === GAITS.gallop ? 6 : 0.8) * going * wave(1)));
    if (map.Hips !== undefined) twist(map.Hips, at(UP, 1.6 * going * wave(1, 0.1)));
    if (map.Neck1 !== undefined) twist(map.Neck1, at(side, g.nod * going * wave(g === GAITS.walk ? 2 : 1, 0.3)));
    if (map.Head !== undefined) twist(map.Head, at(side, -g.nod * 0.7 * going * wave(g === GAITS.walk ? 2 : 1, 0.24)));
    for (const leg of LEGS) {
      const own = phase - g.at[leg.leg], n = Math.floor(own), u = own - n;
      // Where this foot stands in round k: under its place in the middle of that stand.
      const stands = (k) => { const w = onWay(clamp((k + g.at[leg.leg] + g.stand / 2) * L, 0, trip.length)); return leg.rest.clone().applyQuaternion(w.turn).add(w.p); };
      const swing = clamp((u - g.stand) / (1 - g.stand), 0, 1), e = swing * swing * (3 - 2 * swing), up = Math.sin(Math.PI * Math.min(1, swing * 1.06)) * going;
      const goal = stands(n).lerp(stands(n + 1), e);
      goal.y = leg.rest.y + Math.max(0, up) * g.lift * leg.length;
      step(leg, goal, Math.max(0, up), side);
    }
  };

  const fingers = {};
  for (const side of ["Left", "Right"]) {
    const hand = map[`${side}Hand`];
    if (hand === undefined) continue;
    // In a T-pose the palms look down: fingers bend that way.
    const down = V(0, -1, 0).applyQuaternion(toT[hand].clone().invert());
    fingers[side] = under[hand].map((i) => {
      const tip = bones[i].children[0], dir = (tip === undefined ? bones[i].at.clone().sub(bones[bones[i].parent].at) : bones[tip].at.clone().sub(bones[i].at)).normalize(), axis = dir.clone().cross(down);
      return axis.length() < 0.2 ? null : { bone: i, axis: axis.normalize().applyQuaternion(bones[i].turn.clone().invert()), thumb: bones[i].name.toLowerCase().includes("thumb") };
    }).filter(Boolean);
  }

  const lines = [], jaw = bones.findIndex((b) => /jaw/i.test(b.name) && !/end|upper/i.test(b.name));
  const apply = (ms) => {
    holder.visible = api.visible;
    if (!api.visible) return;
    if (api.poses > 0) ms = (Math.floor((ms * api.poses) / 1000 + 1e-6) * 1000) / api.poses;
    if (loose.length) swing(ms);
    if (human && api.plant && parts.length && plan?.energy !== api.energy) plan = makePlan(api.energy);
    const body = perform(ms, api.energy, work[1]);
    dress(body);
    if (trip) roam(ms);
    const face0 = human ? yaw(headingOf(body.turns[0])) : trip ? onWay(place3(ms)).turn : Q(), back = face0.clone().invert();
    const own = (turn) => face0.clone().multiply(Q().setFromEuler(new THREE.Euler(turn.pitch * RAD, turn.yaw * RAD, turn.roll * RAD, "YXZ"))).multiply(back);
    if (human && api.plant && parts.length) {
      const d = fix(plan.drop, ms, 1, [0])[0];
      if (d > 0) for (const p of pose.at) p.y -= d;
      FEET.forEach((side, k) => { const c = fix(plan.feet[k], ms, 3, [0, 0, 0]); reach(`${side}Foot`, pose.at[map[`${side}Foot`]].clone().add(V(c[0], c[1] , c[2])), 1, V(0, 0, 1).applyQuaternion(face0)); });
    }
    if (api.breath && map.Head !== undefined) {
      const s = Math.sin((ms / api.breathPeriod) * Math.PI * 2), chest = map.Chest ?? map.Spine2 ?? map.Spine1;
      if (chest !== undefined) twist(chest, own({ pitch: -1.1 * s * api.breath, yaw: 0, roll: 0 }));
      if (map.Head !== undefined) twist(map.Head, own({ pitch: 0.8 * s * api.breath, yaw: 0, roll: 0 }));
    }
    for (const l of lines) {
      if (ms < l.at || ms > l.at + l.mouth.durationMs) continue;
      // Loud words push the head a little; the average of 0.3 s keeps it calm.
      let loud = 0;
      for (let k = -4; k <= 4; k++) loud += spoken(ms + k * 34, "loud") / 9;
      const ease = clamp(Math.min(ms - l.at, l.at + l.mouth.durationMs - ms) / 250, 0, 1);
      if (map.Head !== undefined) twist(map.Head, own({ pitch: (loud - 0.35) * 9 * l.nod * ease, yaw: Math.sin(ms / 830 + l.at) * 2.2 * l.nod * ease, roll: Math.sin(ms / 1270 + l.at) * 1.6 * l.nod * ease }));
      if (jaw >= 0) twist(jaw, own({ pitch: spoken(ms, "open") * 16, yaw: 0, roll: 0 }));
    }
    bones.forEach((b, i) => { const t = b.by; if (t.pitch || t.yaw || t.roll) twist(i, own(t)); });
    if (api.lookAt && map.Head !== undefined) {
      const goal = inside(finite(api.lookAt, "lookAt")), steps = [["Chest", 0.12], ["Neck1", 0.35], ["Head", 1]];
      for (const [joint, share] of steps) {
        const i = map[joint];
        if (i === undefined) continue;
        const head = pose.at[map.Head], ahead = V(0, 0, 1).applyQuaternion(pose.turn[map.Head].clone().multiply(bones[map.Head].turn.clone().invert())), want = goal.clone().sub(head).normalize();
        // Turn and tilt apart, each inside what a neck can do: no broken necks.
        const local = (v) => { const p = v.clone().applyQuaternion(back); return [Math.atan2(p.x, p.z) / RAD, Math.asin(clamp(p.y, -1, 1)) / RAD]; };
        const [y0, p0] = local(ahead), [y1, p1] = local(want), k = share * clamp(api.lookAmount, 0, 1);
        const dy = clamp(y1, -75, 75) - y0, dp = clamp(p1, -45, 45) - p0;
        twist(i, own({ pitch: 0, yaw: dy * k, roll: 0 }));
        const side = V(1, 0, 0).applyQuaternion(face0).applyQuaternion(Q().setFromAxisAngle(UP, (y0 + dy * k) * RAD));
        twist(i, Q().setFromAxisAngle(side, -dp * k * RAD));
      }
    }
    for (const side of ["Left", "Right"]) {
      const to = api[`${side.toLowerCase()}Hand`];
      if (to) reach(`${side}Hand`, inside(finite(to, `${side.toLowerCase()}Hand`)), api[`${side.toLowerCase()}HandAmount`], V(side === "Left" ? 0.4 : -0.4, -0.5, -1).applyQuaternion(face0));
      const fist = api[`${side.toLowerCase()}Fist`];
      if (fist != null) for (const f of fingers[side] ?? []) twist(f.bone, Q().setFromAxisAngle(f.axis.clone().applyQuaternion(pose.turn[f.bone]), (f.thumb ? 28 : 72) * fist * RAD));
    }
    if (loose.length) settle(ms);
    // Bones stand in the model's world; write what each node needs under its parent.
    bones.forEach((b, i) => {
      const o = outside[i];
      const pt = o.free ? o.turn : pose.turn[b.parent], pa = o.free ? o.at : pose.at[b.parent], ps = o.size;
      b.node.quaternion.copy(pt).invert().multiply(pose.turn[i]);
      b.node.position.copy(pose.at[i]).sub(pa).applyQuaternion(pt.clone().invert()).divide(ps);
    });
    const wide = 1 / Math.sqrt(Math.max(0.05, api.squash)), k = unit * api.scale;
    holder.position.set(api.x, api.y, api.z);
    holder.rotation.set(0, api.facing * RAD, 0);
    holder.scale.set(k * wide, k * api.squash, k * wide);
    model.position.y = -ground;
    holder.updateMatrixWorld(true);
    face?.show(speaking(ms));
  };
  /** The face now: the expression, and on top of it the mouth of the line. */
  const mouths = ["open", "wide", "round"].filter((m) => face?.names.includes(m));
  const spoken = (ms, key) => {
    for (const l of lines) {
      const t = ((ms - l.at) / 1000) * l.mouth.fps, i = Math.floor(t), v = l.mouth[key];
      if (t >= 0 && t < v.length - 1) return v[i] + (v[i + 1] - v[i]) * (t - i);
    }
    return 0;
  };
  const speaking = (ms) => {
    if (!mouths.length || !lines.some((l) => ms >= l.at && ms < l.at + l.mouth.durationMs)) return api.face;
    const open = spoken(ms, "open"), own = api.face == null ? {} : typeof api.face === "string" ? { [api.face]: 1 } : api.face, mix = {};
    for (const [n, v] of Object.entries(own)) if (!mouths.includes(n)) mix[n] = v;
    // The two strongest shapes; with an expression only one, so that eyes can blink too.
    const shapes = mouths.map((m) => [m, m === "open" ? open : spoken(ms, m) * Math.min(1, 0.35 + open * 1.6)]).filter(([, v]) => v > 0.02).sort((a, b) => b[1] - a[1]).slice(0, Math.max(1, 3 - Object.keys(mix).length));
    return { ...mix, ...Object.fromEntries(shapes) };
  };
  /** A point of the set → the model's own world. */
  const inside = (p) => {
    const k = unit * api.scale, wide = 1 / Math.sqrt(Math.max(0.05, api.squash));
    p.sub(V(api.x, api.y, api.z)).applyQuaternion(yaw(-api.facing));
    p.set(p.x / (k * wide), p.y / (k * api.squash) + ground, p.z / (k * wide));
    return p;
  };

  const boneOf = (n) => { const i = map[n] ?? find(n); if (i === undefined || i < 0) throw new Error(`${name} has no joint "${n}". Joints: ${Object.keys(map).join(", ") || "none named"}. Bones: ${bones.map((b) => b.name).join(", ")}.`); return i; };
  const api = {};
  for (const key of Object.keys(FIELDS)) api[key] = copy(config[key]);
  const fixed = {
    name, human, model, holder, bones: bones.map((b) => b.name), faces: face?.names ?? [],
    /** For Studio: where the head is as modelled and now, and metres per unit. */
    headPlace: () => { const i = map.Head; return i === undefined ? null : { rest: bones[i].at.toArray(), now: pose.at[i].toArray(), unit, ground, top: box.max.y }; },
    /** Turn any joint on top of the motion, in degrees: joints.Head.yaw = 20.
     * pitch + nods forward, yaw + turns to the actor's left, roll + leans to its right. */
    joints,
    /**
     * The performance: [{ motion, at, from, to, speed, blend, x, z, facing }].
     * Each part goes on where the one before it left the actor, unless it has
     * its own x, z or facing. `at` defaults to the end of the part before.
     * cut: true starts it at once and in another place: for a cut between shots.
     */
    async act(list) {
      if (!human) throw new Error(`${name} is not a human body, so it cannot play a motion. Move its joints instead.`);
      const made = [];
      for (const given of list) {
        const p = options(given, { motion: null, at: null, from: 0, to: null, speed: 1, blend: 350, cut: false, x: null, z: null, facing: null }, "act");
        if (!p.motion) throw new Error("act() needs a motion name in each part.");
        const motion = await loadMotion(p.motion), last = made.at(-1), to = Math.min(p.to ?? motion.ms, motion.ms);
        if (!(to > p.from)) throw new Error(`act(): "${p.motion}" is ${Math.round(motion.ms)} ms long; from ${p.from} to ${to} is empty.`);
        const part = { motion, from: p.from, speed: p.speed, length: (to - p.from) / p.speed, blend: p.cut ? 1 : Math.max(1, p.blend), cut: p.cut };
        part.at = p.at ?? (last ? last.at + last.length - part.blend : 0);
        if (last && part.at < last.at) throw new Error("act(): parts must be in the order of their times.");
        const start = sample(motion, p.from, {}), end = last ? perform(part.at, 1, {}) : null, k = legs / motion.hips;
        part.turn = yaw((p.facing ?? (end ? headingOf(end.turns[0]) : headingOf(start.turns[0]))) - headingOf(start.turns[0]));
        const from = start.root.clone().multiplyScalar(k).applyQuaternion(part.turn);
        const place = V(p.x !== null ? p.x / unit : end ? end.root.x : p.z !== null ? 0 : from.x, 0, p.z !== null ? p.z / unit : end ? end.root.z : p.x !== null ? 0 : from.z);
        part.shift = V(place.x - from.x, 0, place.z - from.z);
        made.push(part);
        parts = made; // the next part asks where this one ends
        length = part.at + part.length;
      }
      parts = made; plan = null;
      for (const l of loose) l.done.length = 0;
      return { ms: length, parts: parts.map((p) => ({ motion: p.motion.name, at: Math.round(p.at), until: Math.round(p.at + p.length) })) };
    },
    /**
     * An animal walks: points [{ at, x, z }] in ms and metres, through which
     * it goes in a smooth line. gait: "walk", "trot" or "gallop"; stride in
     * metres (default from its legs) sets how often it steps.
     */
    go(points, { gait = "walk", stride = null } = {}) {
      if (LEGS.length !== 4) throw new Error(`${name} has no four legs that Studio knows. Humans play motions: act().`);
      if (!GAITS[gait]) throw new Error(`Unknown gait "${gait}". Use ${Object.keys(GAITS).join(", ")}.`);
      if (!Array.isArray(points) || points.length < 2) throw new Error("go() needs at least two points: [{ at, x, z }].");
      const way = points.map((p) => V((p.x ?? 0) / unit, 0, (p.z ?? 0) / unit)), curve = new THREE.CatmullRomCurve3(way, false, "centripetal");
      curve.arcLengthDivisions = 400;
      const lengths = curve.getLengths(400), far = lengths.at(-1), marks = points.map((p, i) => ({ at: p.at, s: lengths[Math.round((i / (points.length - 1)) * 400)], speed: 0 }));
      marks.forEach((m, i) => { if (i && m.at <= marks[i - 1].at) throw new Error("go(): the times must go up."); });
      for (let i = 1; i < marks.length - 1; i++) { const a = (marks[i].s - marks[i - 1].s) / (marks[i].at - marks[i - 1].at), b = (marks[i + 1].s - marks[i].s) / (marks[i + 1].at - marks[i].at); marks[i].speed = a > 0 && b > 0 ? (2 * a * b) / (a + b) : 0; }
      const g = GAITS[gait], legs = LEGS.reduce((n, l) => n + l.length, 0) / 4;
      trip = { curve, points: marks, length: far, gait: g, stride: stride ? stride / unit : legs * g.stride, top: Math.max(...marks.slice(1).map((m, i) => ((m.s - marks[i].s) * 1000) / (m.at - marks[i].at))) };
      return { metres: far * unit, steps: (far / trip.stride) * 4, metresPerSecond: trip.top * unit };
    },
    /**
     * Speak a line: its mouth (faces open, wide, round), a jaw bone when there
     * is one, and small nods on loud words. The sound itself is an <audio> or
     * a sound on the timeline at the same time. Make it with "studio sound".
     */
    async say(line, { at = 0, nod = 1 } = {}) {
      const file = /\.json$/.test(line) ? line : new URL(`../actors/mouths/${line}.json`, import.meta.url).href;
      const mouth = await fetch(file).then((r) => { if (!r.ok) throw new Error(`No mouth for "${line}": make it with "studio sound <dir> mouth ${line} --from <audio>".`); return r.json(); });
      if (mouth.format !== "demohunter.mouth" || mouth.version !== 1) throw new Error(`${file} is not a mouth file.`);
      lines.push({ mouth, at, nod });
      return { ms: mouth.durationMs };
    },
    /** Let chains of bones follow late (hair, tail, coat): their first bone, or a list. */
    swing(first, { stiff = 0.12, drag = 0.08, gravity = 0.4, wind = [0, 0] } = {}) {
      for (const n of [first].flat()) {
        const chain = [boneOf(n)];
        while (bones[chain.at(-1)].children.length) chain.push(bones[chain.at(-1)].children[0]);
        const end = bones[chain.at(-1)], tip = (chain.length > 1 ? end.at.clone().sub(bones[chain.at(-2)].at) : end.at.clone().sub(bones[Math.max(0, end.parent)].at)).applyQuaternion(end.turn.clone().invert());
        loose.push({ bones: chain, tip, stiff, drag, gravity, wind, done: [], body: {} });
      }
      return api;
    },
    /** Where a joint is now, in metres: [x, y, z]. */
    where: (joint) => { set.check(); const p = pose.at[boneOf(joint)].clone(); p.y -= ground; return p.applyMatrix4(holder.matrixWorld).toArray(); },
    /** Where a joint is on the page now: [x, y] in px. */
    page: (joint) => set.project(fixed.where(joint)),
  };
  for (const [key, value] of Object.entries(fixed)) Object.defineProperty(api, key, { value, enumerable: false });
  Object.seal(api);
  // `where` asks the holder's matrix, whose model is moved down by `ground`.
  const rest = [];
  return {
    api, apply, boneName: (n) => bones[boneOf(n)].name,
    remember() { rest.length = 0; rest.push(Object.fromEntries(Object.keys(FIELDS).map((k) => [k, copy(api[k])])), bones.map((b) => ({ ...b.by }))); },
    restore() { for (const [k, v] of Object.entries(rest[0] ?? {})) api[k] = copy(v); bones.forEach((b, i) => Object.assign(b.by, rest[1]?.[i])); },
    /** In a frame that did not draw the set, nobody has a place. */
    away: () => [{ name, visible: false }],
    probe() {
      if (!api.visible) return { name, visible: false };
      const at = human ? "Hips" : bones[0].name, [x, y] = fixed.page(at), pts = bones.map((b) => set.project(fixed.where(b.name)));
      return { name, visible: true, x, y, left: Math.min(...pts.map((p) => p[0])), right: Math.max(...pts.map((p) => p[0])), top: Math.min(...pts.map((p) => p[1])), bottom: Math.max(...pts.map((p) => p[1])), rotation: 0, scale: 1, opacity: 1 };
    },
    points: () => (human ? ["Head", "LeftHand", "RightHand", "LeftFoot", "RightFoot"].filter((j) => j in map) : []).map((j) => { const [x, y] = fixed.page(j); return { name: `${name}/${j}`, visible: api.visible, x, y, left: x, right: x, top: y, bottom: y, rotation: 0, scale: 1, opacity: 1 }; }),
  };
}

/* ----- drawn faces ----- */
/** States of the face drawn on the model from its front: about.faces, about.faceView. */
async function drawnFace(url, about, uniforms) {
  const folder = url.replace(/[^/]*$/, ""), view = about.faceView, names = about.faces.map((f) => f.name);
  const loader = new THREE.TextureLoader();
  const atlas = await Promise.all(about.faces.map((f) => loader.loadAsync(`${folder}${f.src}`)));
  for (const t of atlas) { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; }
  // Two states at a time are enough: the one that leaves and the one that comes, or eyes and mouth.
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); blank.needsUpdate = true;
  Object.assign(uniforms, { uFaceA: { value: blank }, uFaceB: { value: blank }, uFaceC: { value: blank }, uFaceMix: { value: V(0, 0, 0) }, uFaceBox: { value: new THREE.Vector4(view.x, view.y, view.width, view.height) }, uFaceNear: { value: view.near }, uFaceTurn: { value: (about.turned ?? 0) * RAD } });
  return {
    names,
    patch(shader) {
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vRest; varying vec3 vRestNormal; uniform float uFaceTurn;").replace("#include <begin_vertex>", "#include <begin_vertex>\n{ float c=cos(uFaceTurn),s=sin(uFaceTurn); mat3 t=mat3(c,0.,-s,0.,1.,0.,s,0.,c); vRest=t*position; vRestNormal=t*normal; }");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vRest; varying vec3 vRestNormal; uniform sampler2D uFaceA,uFaceB,uFaceC; uniform vec3 uFaceMix; uniform vec4 uFaceBox; uniform float uFaceNear;")
        .replace("#include <map_fragment>", `#include <map_fragment>
{ vec2 f=vec2((vRest.x-uFaceBox.x)/uFaceBox.z,(uFaceBox.y-vRest.y)/uFaceBox.w);
  float on=smoothstep(.08,.35,normalize(vRestNormal).z)*step(uFaceNear,vRest.z)*step(0.,f.x)*step(f.x,1.)*step(0.,f.y)*step(f.y,1.);
  vec4 a=texture2D(uFaceA,f), b=texture2D(uFaceB,f), c=texture2D(uFaceC,f);
  diffuseColor.rgb=mix(diffuseColor.rgb,a.rgb,a.a*uFaceMix.x*on); diffuseColor.rgb=mix(diffuseColor.rgb,b.rgb,b.a*uFaceMix.y*on); diffuseColor.rgb=mix(diffuseColor.rgb,c.rgb,c.a*uFaceMix.z*on); }`);
    },
    show(state) {
      const list = state == null ? [] : typeof state === "string" ? [[state, 1]] : Object.entries(state).filter(([, v]) => v > 0.001);
      for (const [n] of list) if (!names.includes(n)) throw new Error(`No drawn face "${n}". Faces: ${names.join(", ")}.`);
      if (list.length > 3) throw new Error("At most three face states at the same time.");
      ["uFaceA", "uFaceB", "uFaceC"].forEach((u, i) => { uniforms[u].value = list[i] ? atlas[names.indexOf(list[i][0])] : blank; uniforms.uFaceMix.value.setComponent(i, list[i] ? clamp(list[i][1], 0, 1) : 0); });
    },
  };
}

/* ----- the set ----- */
export function createSet(given = {}) {
  pictureBegins();
  const config = options(given, {
    /** A stage: the set takes its camera, so actors stand in its pictures. */
    stage: null,
    /** With a stage: page point of the floor's middle, px per metre there, and that place's depth. */
    ground: null, metre: 300, depth: 0,
    /** With a stage: true keeps the set's own camera (a whole 3D set), and the stage gives the finish: bloom, grain, colours. */
    ownCamera: false,
    /** Where this page starts in the performance, in ms: several shots (pages) of one performance share its act() times. */
    start: 0,
    /** With a stage: how far the camera looks down on the floor, in degrees. */
    tilt: 8,
    width: innerWidth, height: innerHeight, scale: 1,
    /** Without a stage. #rrggbb or "transparent". */
    background: "transparent", fov: 28, parent: document.body, id: "set",
  }, "set");
  const { stage } = config, W = stage?.width ?? config.width, H = stage?.height ?? config.height;
  const canvas = document.createElement("canvas");
  canvas.id = config.id;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: true });
  renderer.setPixelRatio(1);
  renderer.setSize(Math.round(W * config.scale), Math.round(H * config.scale), false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  if (config.background === "transparent") renderer.setClearColor(0, 0); else renderer.setClearColor(config.background, 1);
  if (!stage) { Object.assign(canvas.style, { position: "absolute", left: "0", top: "0", width: `${W}px`, height: `${H}px`, display: "block" }); config.parent.prepend(canvas); }
  const scene = new THREE.Scene(), eye = new THREE.PerspectiveCamera(config.fov, W / H, 0.05, 400);
  const camera = Object.seal({ x: 0, y: 1.3, z: 5.2, toX: 0, toY: 0.95, toZ: 0, fov: config.fov, roll: 0 });
  /** Main light: where it comes from, its colour and strength; soft fill; light from behind. */
  const light = Object.seal({ x: -2.4, y: 4.2, z: 3.4, color: "#fff4e2", strength: 2.6, sky: "#dfe8f5", bounce: "#b9a68c", fill: 1.5, rim: 1.2, rimColor: "#ffffff", rimX: 2.2, rimY: 3, rimZ: -3.2 });
  const floor = Object.seal({ shadow: 0.38, soft: 5, color: "#1c1512", y: 0 });
  const key = new THREE.DirectionalLight(), rim = new THREE.DirectionalLight(), sky = new THREE.HemisphereLight();
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { near: 0.1, far: 30, left: -3, right: 3, top: 3, bottom: -3 });
  scene.add(key, key.target, rim, rim.target, sky);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ opacity: 0.35 }));
  plane.rotation.x = -Math.PI / 2;
  plane.receiveShadow = true;
  scene.add(plane);
  const actors = [], models = [], waiting = [];
  const view = new THREE.Matrix4(), seen = new THREE.Matrix4();

  /** The stage's camera, for metres: the floor's middle stands at `ground`. */
  const fromStage = () => {
    const [gx, gy] = config.ground ?? [W / 2, H * 0.86], D = stage.distance, k = (D - config.depth) / D, s = config.metre * k;
    const m = new THREE.Matrix4().makeTranslation(W / 2 + (gx - W / 2) * k, H / 2 + (gy - H / 2) * k, config.depth);
    m.multiply(new THREE.Matrix4().makeScale(s, -s, s)).multiply(new THREE.Matrix4().makeRotationX(config.tilt * RAD));
    view.fromArray(stage.view()).multiply(m); // metres → clip
    // The eye is the point that projects to nothing: solve it from the matrix.
    const e = view.elements, a = new THREE.Matrix3().set(e[0], e[4], e[8], e[1], e[5], e[9], e[3], e[7], e[11]), at = V(-e[12], -e[13], -e[15]).applyMatrix3(a.invert());
    eye.position.copy(at);
    eye.up.copy(UP);
    eye.lookAt(at.clone().add(V(e[3], e[7], e[11])));
    eye.updateMatrixWorld(true);
    eye.projectionMatrix.copy(view).multiply(eye.matrixWorld);
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
  };
  const place = () => {
    if (stage && !config.ownCamera) fromStage();
    else {
      eye.fov = camera.fov; eye.position.set(camera.x, camera.y, camera.z);
      eye.up.set(Math.sin(camera.roll * RAD), Math.cos(camera.roll * RAD), 0);
      eye.lookAt(camera.toX, camera.toY, camera.toZ);
      eye.updateProjectionMatrix(); eye.updateMatrixWorld(true);
    }
    seen.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse.copy(eye.matrixWorld).invert());
  };
  // True between a frame's start and its picture: joints still stand where the picture before left them.
  let stale = false;
  const draw = (pageMs) => {
    const ms = pageMs + config.start;
    place();
    for (const a of actors) a.apply(ms);
    stale = false;
    for (const m of models) { const o = m.api; m.holder.visible = o.visible && (m.follow?.[0].visible ?? true); m.holder.position.set(o.x, o.y, o.z); m.holder.rotation.set(o.pitch * RAD, o.yaw * RAD, o.roll * RAD, "YXZ"); m.holder.scale.setScalar(o.scale * m.unit); if (m.follow) m.attach(); }
    // Shadows and lights go with the actors.
    const middle = V(), shown = actors.filter((a) => a.api.visible);
    for (const a of shown) middle.add(V(...a.api.where(a.api.human ? "Hips" : a.api.bones[0])).setY(0));
    if (shown.length) middle.divideScalar(shown.length);
    let wide = 2.2;
    for (const a of shown) wide = Math.max(wide, V(...a.api.where(a.api.human ? "Hips" : a.api.bones[0])).setY(0).distanceTo(middle) + 2.2);
    for (const [l, x, y, z, c, s] of [[key, light.x, light.y, light.z, light.color, light.strength], [rim, light.rimX, light.rimY, light.rimZ, light.rimColor, light.rim]]) {
      l.position.set(middle.x + x, y, middle.z + z); l.target.position.set(middle.x, 0.8, middle.z); l.color.set(c); l.intensity = s; l.target.updateMatrixWorld();
    }
    key.shadow.radius = floor.soft;
    if (key.shadow.camera.right !== wide) { Object.assign(key.shadow.camera, { left: -wide, right: wide, top: wide, bottom: -wide }); key.shadow.camera.updateProjectionMatrix(); }
    sky.color.set(light.sky); sky.groundColor.set(light.bounce); sky.intensity = light.fill;
    plane.position.y = floor.y; plane.visible = floor.shadow > 0; plane.material.opacity = floor.shadow; plane.material.color.set(floor.color);
    if (api.update) { api.update(ms); place(); }
    renderer.render(scene, eye);
  };
  /** Page px of a point in metres. */
  const project = (p) => { const v = new THREE.Vector4(...p, 1).applyMatrix4(seen); return [((v.x / v.w + 1) * W) / 2, ((1 - v.y / v.w) * H) / 2]; };

  const rest = [];
  const remember = () => { rest.length = 0; for (const o of [camera, light, floor, ...models.map((m) => m.api)]) rest.push([o, { ...o }]); for (const a of actors) a.remember(); };
  // `again`: the same frame once more, after it was drawn; the poses are still its own.
  const restore = (again = false) => { if (!again) stale = true; for (const [o, v] of rest) Object.assign(o, v); for (const a of actors) a.restore(); };
  let playing = false, started, failed;
  // The first frame waits for play(), as with a stage.
  if (!stage) {
    hold(new Promise((resolve, reject) => { started = resolve; failed = reject; }));
    setTimeout(() => { if (!playing) failed(new Error("set.play() was not called. Call it once, last, with the function that sets each frame.")); }, 30000);
    addEventListener("error", (event) => failed(event.error ?? new Error(event.message)));
    addEventListener("unhandledrejection", (event) => failed(event.reason));
  }
  const api = {
    THREE, scene, renderer, canvas, eye, width: W, height: H, camera, light, floor, project,
    check: () => { if (stale) throw new Error("Actors have no pose yet in this frame: use where() and page() in set.update."); },
    /**
     * Called with the performance's ms before each picture, when the actors stand in
     * their poses: for a camera or light that follows hero.where("Head"), and for your
     * own three.js changes. Only from ms, never from the frame before.
     */
    update: null,
    /** An actor: a .glb with a skeleton. */
    actor: (url, o = {}) => { const p = makeActor(api, url, o).then((a) => { actors.push(a); return a.api; }); waiting.push(p); return p; },
    /**
     * A thing: a .glb without a skeleton. `hold: [actor, "RightHand"]` puts it in a hand;
     * then x, y, z, pitch, yaw and roll are its place there.
     */
    model: async (url, o = {}) => {
      const { hold: held, height = null, ...own } = options(o, { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, scale: 1, visible: true, height: null, hold: null }, "model");
      const g = await new THREE.GLTFLoader().loadAsync(url), holder = new THREE.Group(), box = new THREE.Box3().setFromObject(g.scene), size = box.getSize(V()), middle = box.getCenter(V());
      g.scene.position.set(-middle.x, held ? -middle.y : -box.min.y, -middle.z);
      g.scene.traverse((n) => { if (n.isMesh) n.castShadow = n.receiveShadow = true; });
      holder.add(g.scene); scene.add(holder);
      const m = { holder, unit: height ? height / size.y : 1, api: Object.seal(own), follow: held };
      m.attach = () => {
        const [who, joint] = held, a = actors.find((q) => q.api === who);
        if (!a) throw new Error("hold needs an actor of this set.");
        const node = who.model.getObjectByName(who.bones.find((b) => b === joint) ?? a.boneName(joint));
        node.updateWorldMatrix(true, false);
        const t = V(), q = Q(), s = V();
        node.matrixWorld.decompose(t, q, s);
        holder.position.applyQuaternion(q).add(t); holder.quaternion.premultiply(q);
      };
      models.push(m);
      return m.api;
    },
    /** For stage.live(): the stage calls these. */
    source: { canvas, draw, remember, restore, ready: () => Promise.all(waiting) },
    /** Without a stage: register the frame function and start. Once, last. */
    play(fn) {
      if (stage) throw new Error("This set belongs to a stage: use stage.live(set) and stage.play().");
      if (playing) throw new Error("set.play() was called twice.");
      playing = true;
      let ready = false, ms = 0;
      const show = (time) => { ms = time; if (!ready) return; restore(); fn(time); draw(time); };
      onSeek(show);
      Promise.all(waiting).then(() => { remember(); ready = true; show(ms); }).then(started, failed);
    },
  };
  canvas.addEventListener("webglcontextlost", () => {
    if (!window.demohunterScene.parked) reportError(new Error("The browser dropped this page's WebGL context, so its actors are missing."));
  });
  // Studio counts the open 3D canvases, also those that are not on the page.
  (window.demohunterScene.canvases ??= []).push(canvas);
  const before = window.demohunterScene.objects;
  window.demohunterScene.objects = () => [...(before?.() ?? []), ...actors.flatMap((a) => (stale ? a.away() : [a.probe(), ...a.points()]))];
  return api;
}
