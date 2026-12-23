import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createFilm } from "./film.js";
import { exportReplay } from "./export.js";
import { imageCommand } from "./image/picture.js";
import { openReplayRenderer } from "./render.js";
import { renderShot } from "./shot.js";

/** Films with several stage pages, layers that depend on each other, shots, and pictures that are not simple. */
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
let root: string;
const ffmpeg = (args: string[], input?: Buffer) => {
  const r = spawnSync(FFMPEG, ["-v", "error", ...args], { input, maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(String(r.stderr));
  return r.stdout;
};
const pixels = (bytes: Buffer, w = 400, h = 300) => ffmpeg(["-i", "pipe:0", "-vf", `scale=${w}:${h}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"], bytes);
const at = (px: Buffer, x: number, y: number, w = 400) => [...px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
const near = (a: number[], b: number[], d = 14) => b.forEach((v, i) => expect(Math.abs(a[i]! - v)).toBeLessThanOrEqual(d));
const film = async (name: string, scenes: string[] = [], durationMs = 1000) => {
  const dir = path.join(root, name);
  await createFilm(dir, { title: name, size: "400x300" });
  if (!scenes.length) return dir;
  const edits = JSON.parse(await readFile(path.join(dir, "edits.json"), "utf8"));
  edits.clips = [];
  for (const [i, body] of scenes.entries()) {
    await writeFile(
      path.join(dir, `scenes/s${i}.html`),
      `<!doctype html><html><head><meta name="demohunter:duration" content="${durationMs}"></head><body style="margin:0;background:#000"><script type="module">
import { createStage, flow } from "./kit/stage.js"; import { onSeek } from "./kit/motion.js";
${body}
</script></body></html>`,
    );
    edits.clips.push({ id: `s${i}`, kind: "scene", src: `scenes/s${i}.html`, durationMs, title: `s${i}` });
  }
  await writeFile(path.join(dir, "edits.json"), JSON.stringify(edits));
  return dir;
};
const picture = (file: string, size: string, box: string, ground = "0x3060a0") =>
  ffmpeg(["-f", "lavfi", "-i", `color=${ground}:s=${size},format=${ground.includes("@") ? "rgba" : "rgb24"}`, "-vf", `drawbox=${box}:color=0xd03020:t=fill:replace=1`, "-frames:v", "1", file]);

beforeAll(async () => { root = await mkdtemp(path.join(tmpdir(), "dh-stage-")); });
afterAll(() => rm(root, { recursive: true, force: true }));

test("a film can have more stage pages than the browser has WebGL contexts", async () => {
  const n = 18;
  const dir = await film("many", Array.from({ length: n }, (_, i) => `const stage = createStage({ background: "#20${(40 + i * 8).toString(16)}40" }); stage.play(() => {});`), 500);
  const renderer = await openReplayRenderer(dir);
  try {
    // Forward, and back to a page that was closed meanwhile.
    for (const i of [...Array(n).keys(), 0, 9]) near(at(pixels(await renderer.frame(i * 500 + 200)), 200, 150), [0x20, 40 + i * 8, 0x40], 3);
    // The picture goes to the edge: no round corners, no page behind them.
    const edge = pixels(await renderer.frame(200));
    for (const [x, y] of [[0, 0], [399, 0], [0, 299], [399, 299]]) near(at(edge, x!, y!), [0x20, 40, 0x40], 3);
    expect(renderer.problems).toEqual([]);
  } finally {
    await renderer.close();
  }
}, 90000);

test("layers: a child follows its parent, a shadow has the painted shape, toStage follows the picture", async () => {
  const dir = await film("layers", [
    `const stage = createStage({ background: "#000000" });
const a = stage.sprite("square", { width: 40, x: 60, y: 60, tint: "#ff0000", tintAmount: 1 });
const b = stage.sprite("square", { width: 40, x: 0, y: 70, tint: "#00ff00", tintAmount: 1, parent: a });
stage.play((ms) => { a.x = 60 + ms / 5; });`,
    // The upper half of the layer is painted away: it must not throw a shadow.
    `const stage = createStage({ background: "#ffffff" });
stage.sprite("square", { width: 100, x: 100, y: 100, shadow: { x: 150, y: 0, blur: 0, opacity: 1, color: "#0000ff" }, glsl: "vec4 paint(vec4 c, vec2 uv, vec2 px, float ms){ return uv.y < .5 ? vec4(c.rgb, 0.) : c; }" });
stage.play(() => {});`,
    `const stage = createStage({ background: "#000000" });
const p = await stage.picture("images/ground", { x: 40, scale: 0.5 });
p.whole({ bleed: 0 });
const [x, y] = p.toStage([140, 120]), back = p.fromStage([x, y]);
if (Math.hypot(back[0] - 140, back[1] - 120) > 1e-6) throw new Error("fromStage is not the way back");
stage.sprite("square", { width: 6, x, y, tint: "#00ff00", tintAmount: 1 });
stage.play(() => {});`,
    // Nothing on a clear stage: a grade must not draw a veil.
    `const stage = createStage({ background: "transparent" }); stage.look.contrast = 0.5; stage.look.shadows = "#ff0000"; stage.look.grain = 1; stage.play(() => {});`,
    // Past the border: the ground's colour, not a mirrored second square.
    `const stage = createStage({ background: "#000000" });
const p = await stage.picture("images/side", { fit: 1, x: 100 });
p.whole({ beyond: "ground", bleed: 0.3 });
stage.play(() => {});`,
  ]);
  picture(path.join(root, "side.png"), "400x300", "x=40:y=100:w=40:h=40");
  await imageCommand([dir, "add", path.join(root, "side.png")]);
  picture(path.join(root, "ground.png"), "400x300", "x=120:y=100:w=40:h=40");
  await imageCommand([dir, "add", path.join(root, "ground.png")]);
  const renderer = await openReplayRenderer(dir);
  try {
    const follow = pixels(await renderer.frame(500));
    near(at(follow, 160, 60), [255, 0, 0]);
    near(at(follow, 160, 130), [0, 255, 0]);
    near(at(follow, 60, 130), [0, 0, 0]);
    const shadow = pixels(await renderer.frame(1500));
    near(at(shadow, 250, 125), [0, 0, 255]);
    near(at(shadow, 250, 75), [255, 255, 255]);
    // The green mark stands in the middle of the red square of the moved picture.
    const marked = pixels(await renderer.frame(2500));
    near(at(marked, 210, 135), [0, 255, 0], 40);
    near(at(marked, 203, 135), [0xd0, 0x30, 0x20], 30);
    near(at(pixels(await renderer.frame(3500)), 200, 150), [0, 0, 0], 2);
    const side = pixels(await renderer.frame(4500));
    near(at(side, 160, 120), [0xd0, 0x30, 0x20]);
    near(at(side, 40, 120), [0x30, 0x60, 0xa0], 24);
    near(at(side, 40, 250), [0x30, 0x60, 0xa0], 6);
    expect(renderer.problems).toEqual([]);
  } finally {
    await renderer.close();
  }
}, 60000);

test("export reports an error that happens late, in a part that another browser drew", async () => {
  const dir = await film("late", [`onSeek((ms) => { if (ms >= 34000 && ms < 35000) throw new Error("broken at 34 s"); });`], 40000);
  const made = (await exportReplay(dir, path.join(root, "late-out"), { fps: 5, workers: 3 } as any)) as any;
  expect(made.problems.join("\n")).toContain("broken at 34 s");
}, 90000);

test("image: exact shapes without the model, crops of large pictures, clear pictures, files outside", async () => {
  const dir = await film("shapes");
  const add = async (name: string, ...args: Parameters<typeof picture> extends [string, ...infer R] ? R : never) => {
    picture(path.join(root, `${name}.png`), ...args);
    return path.join(root, `${name}.png`);
  };
  await imageCommand([dir, "add", await add("plain", "400x300", "x=180:y=100:w=20:h=20")]);
  const part = async (name: string) => {
    const info = JSON.parse(await readFile(path.join(dir, "scenes/images/plain/picture.json"), "utf8"));
    const p = info.parts.find((q: any) => q.name === name);
    const px = pixels(await readFile(path.join(dir, "scenes/images/plain", p.src)), p.width, p.height);
    return (x: number, y: number) => (x < p.x || y < p.y || x >= p.x + p.width || y >= p.y + p.height ? 0 : at(px, x - p.x, y - p.y, p.width)[3]!);
  };
  // Two boxes: what lies between them is not in the part.
  await imageCommand([dir, "cut", "plain", "two", "--box", "10,10,60,60", "--box", "300,200,60,60", "--no-model"]);
  const two = await part("two");
  expect([two(40, 40), two(190, 110), two(330, 230)]).toEqual([255, 0, 255]);
  await imageCommand([dir, "cut", "plain", "corner", "--add", "20,20 120,20 20,120", "--no-model"]);
  const corner = await part("corner");
  expect([corner(35, 35), corner(110, 110)]).toEqual([255, 0]);

  // --drop takes the ground out of a wide selection again.
  await imageCommand([dir, "cut", "plain", "bare", "--box", "150,80,100,60", "--no-model", "--drop", "#3060a0"]);
  const bare = await part("bare");
  expect([bare(190, 110), bare(160, 90)]).toEqual([255, 0]);

  // --crop counts in the file's own pixels, also when the picture is scaled down.
  const large = await add("large", "6000x3000", "x=1000:y=1000:w=500:h=500");
  const { pictures } = (await imageCommand([dir, "add", large, "--name", "crop", "--crop", "1000,1000,499.6,500"])) as any;
  expect(pictures[0]).toMatchObject({ width: 500, height: 500 });
  expect(pictures[0].palette[0].hex).toBe("#d03020");

  await imageCommand([dir, "add", await add("clear", "400x300", "x=120:y=100:w=80:h=80", "0x000000@0.0")]);
  await imageCommand([dir, "cut", "clear", "spot", "--box", "140,120,20,20", "--no-model"]);
  const plate = (await imageCommand([dir, "plate", "clear", "--no-model"])) as any;
  const px = pixels(await readFile(path.join(dir, plate.file)));
  expect([at(px, 20, 20)[3], at(px, 150, 130)[3]]).toEqual([0, 255]);

  // picture.json of a project from elsewhere must not name files outside.
  const file = path.join(dir, "scenes/images/plain/picture.json");
  const info = await readFile(file, "utf8");
  for (const src of ["../../../../ground.png", "/etc/hosts", "plates/../../x.png"]) {
    await writeFile(file, JSON.stringify({ ...JSON.parse(info), src }));
    await expect(imageCommand([dir, "view", "plain"])).rejects.toThrow("inside the picture's folder");
  }
}, 60000);

test("shot: frames are kept, a half frame is made again, one frame and all frames at the same time", async () => {
  const dir = await film("100% shots");
  // Stands in for Blender: writes one PNG per frame and keeps finished ones.
  const png = path.join(root, "frame.png"), fake = path.join(root, "blender");
  ffmpeg(["-f", "lavfi", "-i", "color=red:s=64x64", "-frames:v", "1", png]);
  await writeFile(fake, `#!${process.execPath}
const fs = require("node:fs"), a = process.argv.slice(2);
if (a[0] === "--version") { console.log("Blender 4.2.0"); process.exit(0); }
const e = a[a.indexOf("--python-expr") + 1], out = JSON.parse(/r\\.filepath = (.*)/.exec(e)[1]), n = +/s\\.frame_step = 1, (\\d+)/.exec(e)[1];
const one = a.indexOf("--render-frame"), list = one < 0 ? Array.from({ length: n }, (_, i) => i + 1) : [+a[one + 1]];
for (const i of list) { const f = out.replace("#####", String(i).padStart(5, "0")) + ".png"; if (!fs.existsSync(f)) { Bun.sleepSync(20); fs.copyFileSync(${JSON.stringify(png)}, f); console.log("Saved: " + f); } }
`);
  await chmod(fake, 0o755);
  const script = path.join(root, "wheel.py");
  await writeFile(script, "# the scene");
  const before = process.env.BLENDER_PATH;
  process.env.BLENDER_PATH = fake;
  try {
    const o = { size: "64x64", fps: 24, durationMs: 500 };
    expect((await renderShot(dir, script, { ...o, still: 5 })).cached).toBe(false);
    expect((await renderShot(dir, script, { ...o, still: 5 })).cached).toBe(true);
    // A link in the project must not make the tool write elsewhere.
    const outside = path.join(root, "outside.txt");
    await writeFile(outside, "mine");
    await mkdir(path.join(dir, "scenes/shots"), { recursive: true });
    await symlink(outside, path.join(dir, "scenes/shots/wheel.json"));
    const [all, still] = await Promise.all([renderShot(dir, script, o), renderShot(dir, script, { ...o, still: 3 })]);
    expect(all).toMatchObject({ frameCount: 12, cached: false });
    expect(still.cached).toBe(false);
    expect(await readFile(outside, "utf8")).toBe("mine");
    const folder = (all as { frames: string }).frames;
    await writeFile(path.join(folder, "00007.png"), (await readFile(png)).subarray(0, 60));
    expect(await renderShot(dir, script, o)).toMatchObject({ cached: false, frameCount: 12 });
    expect(await renderShot(dir, script, o)).toMatchObject({ cached: true });
    expect((await readFile(path.join(folder, "00007.png"))).equals(await readFile(png))).toBe(true);
    expect((await readdir(path.join(dir, "scenes/shots"))).sort()).toEqual(["wheel.json", "wheel.webm"]);
  } finally {
    if (before === undefined) delete process.env.BLENDER_PATH;
    else process.env.BLENDER_PATH = before;
  }
}, 60000);
