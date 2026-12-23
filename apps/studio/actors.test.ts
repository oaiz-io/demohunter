import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { addActor, addStandIn, readActor, turnModel } from "./actor/actor.js";
import { bakeActor } from "./actor/bake.js";
import { parseFaces } from "./actor/faces.js";
import { boundsOf, readGlb, skeletonOf, worlds, writeGlb } from "./actor/glb.js";
import { motionsIn } from "./actor/import.js";
import { parsePath, parsePhrases, type BodyMotion } from "./actor/motion.js";
import { BODY, mapBones } from "./actor/skeleton.js";
import { standIn } from "./actor/stand-in.js";
import { exportReplay } from "./export.js";
import { createFilm } from "./film.js";
import { download, labUnsupported } from "./lab.js";
import { openReplayRenderer } from "./render.js";
import { mouthOfSound, tidySound } from "./sound/made.js";

/** Actors, their motions, the mouth of a line, and the finish. No lab tool is needed here. */
setDefaultTimeout(60_000);
let root: string, dir: string;
const ffmpeg = (args: string[], input?: Buffer) => {
  const r = spawnSync(process.env.FFMPEG_PATH || "ffmpeg", ["-v", "error", ...args], { input, maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(String(r.stderr));
  return r.stdout;
};
const pixels = (bytes: Buffer) => ffmpeg(["-i", "pipe:0", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], bytes);
const W = 400, H = 300;
/** Middle, top and size of what is not the ground colour. */
const figure = (px: Buffer, ground = [255, 255, 255]) => {
  let n = 0, x0 = 0, top = H, low = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    if (ground.every((v, k) => Math.abs(px[i + k]! - v) < 40)) continue;
    n++; x0 += x; top = Math.min(top, y); low = Math.max(low, y);
  }
  return { n, x: x0 / n, top, low };
};
/** A made-up body motion: both arms go from the T-pose down, and the body goes `far` metres along z. */
const motionOf = (frames: number, far = 0): BodyMotion => {
  const joints = BODY.filter((j) => !/Shoulder/.test(j));
  return {
    format: "demohunter.body-motion", version: 1, fps: 30, frames, joints, hips: 0.95,
    root: Array.from({ length: frames }, (_, f) => [0, 0.95, (far * f) / (frames - 1)]),
    rotations: Array.from({ length: frames }, (_, f) => joints.flatMap((j) => {
      const a = (/(Arm|ForeArm|Hand)$/.test(j) ? (j.startsWith("Left") ? -1 : 1) * 75 * (f / (frames - 1)) : 0) * (Math.PI / 360);
      return [0, 0, Math.sin(a), Math.cos(a)];
    })),
    contacts: Array.from({ length: frames }, () => [0, 0, 0, 0]),
  };
};
const scene = async (name: string, body: string, durationMs = 1000) => {
  await writeFile(path.join(dir, `scenes/${name}.html`), `<!doctype html><html><head><meta name="demohunter:duration" content="${durationMs}"></head><body style="margin:0;background:#fff"><script type="module">
import { createStage } from "./kit/stage.js"; import { createSet } from "./kit/actor.js";
${body}
</script></body></html>`);
  const edits = JSON.parse(await readFile(path.join(dir, "edits.json"), "utf8"));
  edits.clips = [{ id: name, kind: "scene", src: `scenes/${name}.html`, durationMs, title: name }];
  await writeFile(path.join(dir, "edits.json"), JSON.stringify(edits));
};
const shots = async (...times: number[]) => {
  const renderer = await openReplayRenderer(dir), out: Buffer[] = [];
  try {
    for (const t of times) out.push(pixels(await renderer.frame(t)));
    expect(renderer.problems).toEqual([]);
  } finally {
    await renderer.close();
  }
  return out;
};

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "dh-actors-"));
  dir = path.join(root, "film");
  await createFilm(dir, { title: "Actors", size: `${W}x${H}` });
  await addStandIn(dir, "sam", { height: 1.8 });
  await mkdir(path.join(dir, "scenes/actors/motions"), { recursive: true });
  await writeFile(path.join(dir, "scenes/actors/motions/down.json"), JSON.stringify(motionOf(31)));
  await writeFile(path.join(dir, "scenes/actors/motions/slide.json"), JSON.stringify(motionOf(31, 2)));
});
afterAll(() => rm(root, { recursive: true, force: true }));

test("a stand-in is a person that every motion fits, and a file goes through unchanged", () => {
  const glb = readGlb(standIn({ height: 1.8 })), bones = skeletonOf(glb), map = mapBones(bones);
  expect(map.kind).toBe("human");
  expect(map.turn).toBe(0);
  const { min, max } = boundsOf(glb);
  expect(max[1] - min[1]).toBeCloseTo(1.8, 1);
  const again = readGlb(writeGlb(glb));
  expect(again.json).toEqual(glb.json);
  expect(skeletonOf(again)).toEqual(bones);
  expect(() => readGlb(Buffer.from("not a model"), "x.glb")).toThrow();
});

test("a skeleton without known names is found by its shape, whichever way it faces", () => {
  for (const turn of [0, 90, 180]) {
    const glb = readGlb(standIn());
    if (turn) turnModel(glb, turn);
    const named = mapBones(skeletonOf(glb));
    const blind = skeletonOf(glb).map((b, i) => ({ ...b, name: `bone_${i}` }));
    const shape = mapBones(blind);
    expect(shape.kind).toBe("human");
    expect(shape.by).toBe("shape");
    expect((shape.turn - named.turn + 720) % 360).toBe(0);
    const where = (joints: Record<string, string>, all: { name: string; at: number[] }[], j: string) => all.find((b) => b.name === joints[j])!.at;
    for (const j of ["Hips", "LeftArm", "RightForeArm", "LeftLeg", "RightShin", "LeftFoot"]) expect(where(shape.joints, blind, j)).toEqual(where(named.joints, skeletonOf(glb), j));
  }
});

test("a motion that is baked into a model comes out as the same motion", async () => {
  const { file } = await bakeActor(dir, "sam", ["down", "slide"]);
  const glb = readGlb(await readFile(file)), [down, slide] = motionsIn(glb);
  expect([down!.name, slide!.name]).toEqual(["down", "slide"]);
  const wanted = motionOf(31), at = (m: BodyMotion, f: number, j: string) => m.rotations[f]!.slice(m.joints.indexOf(j) * 4, m.joints.indexOf(j) * 4 + 4);
  for (const f of [0, 15, 30]) for (const j of ["LeftArm", "RightForeArm", "Head", "LeftLeg"]) {
    const a = at(down!.motion, f, j), b = at(wanted, f, j);
    expect(Math.abs(a.reduce((n, v, k) => n + v * b[k]!, 0))).toBeGreaterThan(0.999);
  }
  const m = slide!.motion;
  expect((m.root.at(-1)![2]! - m.root[0]![2]!) / m.hips).toBeCloseTo(2 / 0.95, 1);
  expect(worlds(glb.json).world.length).toBe(glb.json.nodes!.length);
});

test("an actor stands on the floor, plays a motion, and looks and turns when asked", async () => {
  await scene("act", `
const set = createSet({ background: "#ffffff" });
const hero = await set.actor("actors/sam.glb");
const { ms } = await hero.act([{ motion: "slide", facing: 90 }]);
if (Math.abs(ms - 1000) > 1) throw new Error("length " + ms);
Object.assign(set.floor, { shadow: 0 });
set.play((ms) => { hero.x = -1; if (ms > 1200) hero.visible = false; });`, 2000);
  const [a, b, gone, back] = await shots(20, 980, 1500, 20);
  const first = figure(a!), last = figure(b!);
  expect(first.n).toBeGreaterThan(1500);
  // It faces the right side and goes 2 m that way; its feet stay on one line.
  expect(last.x - first.x).toBeGreaterThan(60);
  expect(Math.abs(last.low - first.low)).toBeLessThan(8);
  expect(figure(gone!).n).toBe(0);
  expect(Buffer.compare(a!, back!)).toBe(0);
});

test("an actor on a stage follows the camera, and a line moves its head", async () => {
  const mouth = { format: "demohunter.mouth", version: 1, fps: 30, durationMs: 1000, open: Array(30).fill(0.5), wide: Array(30).fill(0), round: Array(30).fill(0), loud: Array(30).fill(1) };
  await mkdir(path.join(dir, "scenes/actors/mouths"), { recursive: true });
  await writeFile(path.join(dir, "scenes/actors/mouths/hello.json"), JSON.stringify(mouth));
  await scene("talk", `
const stage = createStage({ background: "#ffffff" });
const set = createSet({ stage, ground: [200, 270], metre: 120 });
const hero = await set.actor("actors/sam.glb");
await hero.say("hello", { at: 0, nod: 3 });
set.floor.shadow = 0;
stage.live(set, { depth: 0 });
stage.play((ms) => { stage.camera.x = ms > 1000 ? 80 : 0; hero.breath = 0; });`, 2000);
  const [quiet, speaking, moved] = await shots(990, 500, 1500);
  expect(Buffer.compare(quiet!, speaking!)).not.toBe(0);
  expect(figure(quiet!).low).toBeGreaterThan(262);
  expect(figure(quiet!).low).toBeLessThan(282);
  expect(figure(quiet!).x - figure(moved!).x).toBeGreaterThan(60);
});

/** A square of one metre with a red picture inside the file, as a model maker writes it. */
const redSquare = () => {
  const png = ffmpeg(["-f", "lavfi", "-i", "color=0xe01010:s=16x16", "-frames:v", "1", "-f", "image2pipe", "-c:v", "png", "pipe:1"]);
  const f = (...v: number[]) => Buffer.from(new Float32Array(v).buffer), at = f(-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0), n = f(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1), uv = f(0, 1, 1, 1, 1, 0, 0, 0), ix = Buffer.from(new Uint16Array([0, 1, 2, 0, 2, 3]).buffer);
  const pad = (b: Buffer, by = 0) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, by)]), parts = [at, n, uv, ix, png].map((b) => pad(b));
  let offset = 0;
  const bufferViews = parts.map((b) => { const v = { buffer: 0, byteOffset: offset, byteLength: b.length }; offset += b.length; return v; });
  const json = pad(Buffer.from(JSON.stringify({
    asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0 } }], textures: [{ source: 0 }], images: [{ bufferView: 4, mimeType: "image/png" }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: "VEC3", min: [-0.5, 0, 0], max: [0.5, 1, 0] }, { bufferView: 1, componentType: 5126, count: 4, type: "VEC3" }, { bufferView: 2, componentType: 5126, count: 4, type: "VEC2" }, { bufferView: 3, componentType: 5123, count: 6, type: "SCALAR" }],
    bufferViews, buffers: [{ byteLength: offset }],
  })), 32), bin = Buffer.concat(parts), chunk = (type: string, b: Buffer) => { const h = Buffer.alloc(8); h.writeUInt32LE(b.length, 0); h.write(type, 4, "latin1"); return Buffer.concat([h, b]); };
  const body = Buffer.concat([chunk("JSON", json), chunk("BIN\0", bin)]), head = Buffer.alloc(12);
  head.write("glTF", 0, "latin1"); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([head, body]);
};

test("many shots play one performance, each with a stage and a 3D set, and a model keeps its picture", async () => {
  await writeFile(path.join(dir, "scenes/actors/square.glb"), redSquare());
  const n = 10, edits = JSON.parse(await readFile(path.join(dir, "edits.json"), "utf8"));
  edits.clips = [];
  for (let i = 0; i < n; i++) {
    // The square goes to the right with the time of the performance.
    await scene(`shot${i}`, `const stage = createStage({ background: "#ffffff" });
const set = createSet({ stage, ownCamera: true, start: ${i * 200}, fov: 30 });
const thing = await set.model("./actors/square.glb", { y: 0.5 });
Object.assign(set.light, { strength: 0, rim: 0, fill: 3, sky: "#ffffff", bounce: "#ffffff" }); set.floor.shadow = 0;
set.camera.toY = 1; set.camera.y = 1;
set.update = (t) => { set.scene.children.at(-1).position.x = -1 + t / 1000; };
stage.live(set); stage.play(() => {});`, 200);
    edits.clips.push({ id: `shot${i}`, kind: "scene", src: `scenes/shot${i}.html`, durationMs: 200, title: `shot${i}` });
  }
  await writeFile(path.join(dir, "edits.json"), JSON.stringify(edits));
  const px = await shots(...Array.from({ length: n }, (_, i) => i * 200 + 100), 100), x = px.map((p) => figure(p).x);
  for (let i = 1; i < n; i++) expect(x[i]! - x[i - 1]!).toBeGreaterThan(8);
  expect(Math.abs(x[n]! - x[0]!)).toBeLessThan(1);
  const i = (150 * W + Math.round(x[5]!)) * 3, [r, g] = [px[5]![i]!, px[5]![i + 1]!];
  expect(r).toBeGreaterThan(g + 80);
}, 120_000);

test("a cut in a performance: the actor stands in the other place at once, on its feet", async () => {
  await mkdir(path.join(dir, "scenes/actors/motions"), { recursive: true });
  const still = motionOf(31);
  still.contacts = still.contacts.map(() => [1, 1, 1, 1]);
  await writeFile(path.join(dir, "scenes/actors/motions/still.json"), JSON.stringify(still));
  await scene("cut", `const set = createSet({ background: "#ffffff" });
const a = await set.actor("./actors/sam.glb");
await a.act([{ motion: "still", x: -0.8, z: 0 }, { motion: "still", at: 1000, cut: true, x: 0.8, z: 0.4 }]);
set.floor.shadow = 0; a.breath = 0;
set.play(() => {});`, 2000);
  const [before, after, later] = (await shots(960, 1000, 1500)).map((p) => figure(p)) as [ReturnType<typeof figure>, ReturnType<typeof figure>, ReturnType<typeof figure>];
  expect(after.x - before.x).toBeGreaterThan(60);
  expect(Math.abs(later.x - after.x)).toBeLessThan(6);
  // Nearer to the camera, so a little lower and taller; not into the floor.
  expect(after.low - after.top).toBeGreaterThan((before.low - before.top) * 0.95);
});

test("a frame does not depend on the frames before it: loose bones, energy, a held thing, a new page", async () => {
  await writeFile(path.join(dir, "scenes/actors/thing.glb"), standIn({ height: 0.5 }));
  await scene("order", `
const set = createSet({ background: "#ffffff" }), hero = await set.actor("actors/sam.glb");
await hero.act([{ motion: "slide" }]);
hero.swing(["LeftForeArm", "RightForeArm"]);
await set.model("actors/thing.glb", { hold: [hero, "RightHand"] });
Object.assign(set.floor, { shadow: 0 });
set.play((ms) => { hero.energy = ms > 600 ? 2 : 0.3; hero.visible = ms < 1500; });`, 2000);
  const [direct] = await shots(410), [, , later] = await shots(100, 900, 410), [, hidden] = await shots(100, 1700);
  expect(Buffer.compare(direct!, later!)).toBe(0);
  expect(figure(hidden!).n).toBe(0);
});

test("bones with spaces in their names, as other programs write them, are found in a scene", async () => {
  const glb = readGlb(standIn(), "biped"), names: Record<string, string> = { Hips: "Bip01 Pelvis", Spine1: "Bip01 Spine", Spine2: "Bip01 Spine1", Chest: "Bip01 Spine2", Neck1: "Bip01 Neck", Head: "Bip01 Head" };
  for (const side of ["Left", "Right"]) for (const [ours, theirs] of [["Shoulder", "Clavicle"], ["Arm", "UpperArm"], ["ForeArm", "Forearm"], ["Hand", "Hand"], ["Leg", "Thigh"], ["Shin", "Calf"], ["Foot", "Foot"], ["ToeBase", "Toe0"]]) names[side + ours] = `Bip01 ${side[0]} ${theirs}`;
  for (const node of glb.json.nodes!) if (node.name && names[node.name]) node.name = names[node.name];
  await addActor(dir, "biped", writeGlb(glb));
  expect((await readActor(dir, "biped")).joints.LeftArm).toBe("Bip01 L UpperArm");
  await scene("biped", `
const set = createSet({ background: "#ffffff" }), hero = await set.actor("actors/biped.glb");
await hero.act([{ motion: "slide" }]);
set.play(() => {});`);
  expect(figure((await shots(500))[0]!).n).toBeGreaterThan(1000);
});

test("a colour table and a lens change the finish of a stage", async () => {
  // Swaps red and blue.
  await writeFile(path.join(dir, "scenes/swap.cube"), ["TITLE \"swap\"", "LUT_3D_SIZE 2", ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `${i >> 2} ${(i >> 1) & 1} ${i & 1}`)].join("\n"));
  await scene("grade", `
const stage = createStage({ background: "#c02020", lut: "swap.cube" });
stage.sprite("square", { x: 30, y: 30, width: 40, tint: "#000000", tintAmount: 1 });
stage.play((ms) => { stage.look.lut = ms > 500 ? 1 : 0; stage.look.lens = ms > 1000 ? 0.4 : 0; });`, 1500);
  const [plain, swapped, bent] = await shots(100, 700, 1300);
  const at = (px: Buffer, x: number, y: number) => [...px.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)];
  expect(at(plain!, 50, 150)[0]!).toBeGreaterThan(180);
  expect(at(swapped!, 50, 150)[2]!).toBeGreaterThan(180);
  expect(at(swapped!, 50, 150)[0]!).toBeLessThan(45);
  expect(Buffer.compare(swapped!, bent!)).not.toBe(0);
});

test("a master is ten-bit ProRes beside the usual video", async () => {
  await scene("short", `const stage = createStage({ background: "#204080" }); stage.play(() => {});`, 400);
  const out = path.join(root, "master"), made = await exportReplay(dir, out, { fps: 24, master: true });
  expect(made.files.map((f) => f.path)).toContain("master.mov");
  const probe = spawnSync(process.env.FFPROBE_PATH || "ffprobe", ["-v", "error", "-select_streams", "v", "-count_frames", "-show_entries", "stream=codec_name,pix_fmt,color_space,nb_read_frames", "-of", "csv=p=0", path.join(out, "master.mov")]).stdout.toString().trim();
  expect(probe).toBe("prores,yuv422p10le,bt709,10");
  const [r, g, b] = ffmpeg(["-i", path.join(out, "master.mov"), "-frames:v", "1", "-vf", "scale=1:1,format=rgb24", "-f", "rawvideo", "pipe:1"]);
  for (const [v, w] of [[r, 0x20], [g, 0x40], [b, 0x80]]) expect(Math.abs(v! - w!)).toBeLessThan(5);
});

test("words for motions, ways and faces are checked before anything starts", async () => {
  expect(parsePhrases("a person walks; then sits down", "3,2")).toEqual([{ text: "a person walks.", seconds: 3 }, { text: "then sits down.", seconds: 2 }]);
  expect(() => parsePhrases(" ; ")).toThrow();
  expect(() => parsePhrases("a; b", "1,2,3")).toThrow("3 numbers for 2 phrases");
  expect(parsePath("0:0,0 2:0,1.5,90")).toEqual([{ at: 0, x: 0, z: 0 }, { at: 2, x: 0, z: 1.5, facing: 90 }]);
  expect(() => parsePath("2:0,0 1:0,0")).toThrow("must go up");
  expect(parseFaces("blink=both eyes closed; happy")).toEqual([{ name: "blink", words: "both eyes closed" }, { name: "happy", words: "happy" }]);
  expect(() => parseFaces("a=x; a=y")).toThrow("same name");
  await expect(addActor(dir, "../out", standIn())).rejects.toThrow();
  await expect(readActor(dir, "nobody")).rejects.toThrow();
});

test("the mouth follows the sound: closed in silence, open, wide and round for the vowels", () => {
  const sampleRate = 24000, x = new Float32Array(sampleRate * 2);
  const voice = (t: number, tops: number[]) => { let s = 0; for (let h = 1; h < 40; h++) for (const c of tops) s += Math.exp(-(((h * 120 - c) / 110) ** 2)) * Math.sin(2 * Math.PI * h * 120 * t); return s * 0.15; };
  for (let i = 0; i < x.length; i++) { const t = i / sampleRate; x[i] = t > 0.2 && t < 0.7 ? voice(t, [750, 1200]) : t > 0.8 && t < 1.3 ? voice(t, [300, 2400]) : t > 1.4 && t < 1.9 ? voice(t, [320, 750]) : 0; }
  const m = mouthOfSound({ pcm: [x], sampleRate }), at = (t: number) => { const i = Math.round(t * 30); return [m.open[i]!, m.wide[i]!, m.round[i]!]; };
  expect(at(0.08)).toEqual([0, 0, 0]);
  expect(at(0.45)[0]!).toBeGreaterThan(0.8);
  expect(at(1.05)[1]!).toBeGreaterThan(0.8);
  expect(at(1.65)[2]!).toBeGreaterThan(0.6);
  // With the written sounds: "m" keeps the lips closed.
  const said = mouthOfSound({ pcm: [x], sampleRate }, [[0.2, 0.7, "mɑ"]]);
  expect(said.open[7]!).toBeLessThan(0.1);
  expect(said.open[17]!).toBeGreaterThan(0.8);
  const { audio, hitMs } = tidySound({ pcm: [x], sampleRate });
  expect(audio.pcm.length).toBe(2);
  expect(audio.pcm[0]!.length / sampleRate).toBeLessThan(1.8);
  expect(hitMs).toBeGreaterThan(0);
});

test("a big download comes in pieces, goes on after a stop, and refuses a wrong file", async () => {
  const data = Buffer.alloc(40 * 1024 * 1024, 7);
  for (let i = 0; i < data.length; i += 4096) data.writeUInt32LE(i, i);
  let asked = 0, broken = true;
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(request) {
    const [a, b] = /bytes=(\d+)-(\d+)/.exec(request.headers.get("range")!)!.slice(1).map(Number) as [number, number];
    asked++;
    if (broken && a > 0) return new Response("no", { status: 404 });
    return new Response(data.subarray(a, b + 1), { status: 206 });
  } });
  const file = { to: "w", url: `http://127.0.0.1:${server.port}/w`, bytes: data.length, sha256: createHash("sha256").update(data).digest("hex"), path: path.join(root, "weights/w") };
  try {
    broken = false;
    await download([{ ...file, path: path.join(root, "weights/all") }]);
    expect((await stat(path.join(root, "weights/all"))).size).toBe(data.length);
    expect(asked).toBe(3);
    // One piece is there already from a run that stopped.
    await writeFile(`${file.path}.part`, data.subarray(0, 16 * 1024 * 1024));
    await writeFile(`${file.path}.part.done`, "0");
    asked = 0;
    await download([file]);
    expect(asked).toBe(2);
    expect(Buffer.compare(await readFile(file.path), data)).toBe(0);
    await expect(download([{ ...file, sha256: "0".repeat(64), path: path.join(root, "weights/bad") }])).rejects.toThrow("not the file that Studio knows");
    expect(await stat(path.join(root, "weights/bad")).catch(() => undefined)).toBeUndefined();
    // A file of the same size with other contents is not the right one.
    await writeFile(file.path, Buffer.alloc(data.length, 1));
    await download([file]);
    expect(Buffer.compare(await readFile(file.path), data)).toBe(0);
  } finally {
    server.stop(true);
  }
});

test("lab tools say where they run", () => {
  expect(labUnsupported("model", "darwin", "arm64")).toBeUndefined();
  expect(labUnsupported("motion", "linux", "x64")).toBeUndefined();
  expect(labUnsupported("model", "linux", "x64")).toContain("Apple silicon");
  expect(labUnsupported("rig", "win32", "x64")).toContain("bring your own");
});
