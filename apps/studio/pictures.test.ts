import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createFilm } from "./film.js";
import { imageCommand } from "./image/picture.js";
import { openReplayRenderer, renderReplayFrame } from "./render.js";
import { measureFilm } from "./measure.js";
import { exportReplay } from "./export.js";
import { loadBundle } from "./storage.js";
import { restrictFolder } from "./trust.js";

/** A film with a picture: blue ground, a red square at 120–200 × 100–180. No model is needed. */
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
let root: string, dir: string, source: string;
const ffmpeg = (args: string[], input?: Buffer) => {
  const r = spawnSync(FFMPEG, ["-v", "error", ...args], { input, maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(String(r.stderr));
  return r.stdout;
};
const pixels = (bytes: Buffer, w: number, h: number) => ffmpeg(["-i", "pipe:0", "-vf", `scale=${w}:${h}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"], bytes);
const at = (px: Buffer, w: number, x: number, y: number) => [...px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
const near = (a: number[], b: number[], d = 14) => b.forEach((v, i) => expect(Math.abs(a[i]! - v)).toBeLessThanOrEqual(d));
const scene = async (body: string, duration = 1000) => {
  await writeFile(
    path.join(dir, "scenes/opening.html"),
    `<!doctype html><html><head><meta name="demohunter:duration" content="${duration}"></head><body style="margin:0"><script type="module">
import { createStage } from "./kit/stage.js"; import { onSeek } from "./kit/motion.js";
${body}
</script></body></html>`,
  );
  const edits = JSON.parse(await readFile(path.join(dir, "edits.json"), "utf8"));
  edits.clips[0].durationMs = duration;
  await writeFile(path.join(dir, "edits.json"), JSON.stringify(edits));
};
const frames = async (times: number[]) => {
  const { revision } = await loadBundle(dir);
  const renderer = await openReplayRenderer(dir, revision);
  try {
    const out: Buffer[] = [];
    for (const t of times) out.push(await renderer.frame(t));
    return { frames: out, problems: renderer.problems };
  } finally {
    await renderer.close();
  }
};

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "dh-pictures-"));
  dir = path.join(root, "film");
  await createFilm(dir, { title: "Square", size: "400x300" });
  source = path.join(root, "My Square!.png");
  ffmpeg(["-f", "lavfi", "-i", "color=0x3060a0:s=400x300,format=rgb24", "-vf", "drawbox=x=120:y=100:w=80:h=80:color=0xd03020:t=fill", "-frames:v", "1", source]);
  await imageCommand(["" + dir, "add", source, "--credit", "Made here"]);
}, 60000);
afterAll(() => rm(root, { recursive: true, force: true }));

test("image: cut by colour, look at the parts, and rebuild what was behind", async () => {
  const info = async () => JSON.parse(await readFile(path.join(dir, "scenes/images/my-square/picture.json"), "utf8"));
  expect(await info()).toMatchObject({ name: "my-square", width: 400, height: 300, credit: "Made here", parts: [], plates: [] });

  const cut = (await imageCommand([dir, "cut", "my-square", "box", "--colour", "#d03020"])) as any;
  expect((await lstat(cut.look)).isFile()).toBe(true);
  const part = (await info()).parts[0];
  expect(Math.abs(part.x - 120)).toBeLessThanOrEqual(3);
  expect(Math.abs(part.width - 80)).toBeLessThanOrEqual(6);
  // An outline limits the same colour to its lower half.
  await imageCommand([dir, "cut", "my-square", "low", "--colour", "#d03020", "--outline", "100,140 220,140 220,200 100,200"]);
  expect((await info()).parts[1].height).toBeLessThan(50);

  await imageCommand([dir, "plate", "my-square", "--without", "box", "--as", "ground", "--no-model"]);
  const plate = pixels(await readFile(path.join(dir, "scenes/images/my-square/plates/ground.jpg")), 400, 300);
  near(at(plate, 400, 160, 140), [0x30, 0x60, 0xa0]);
  const one = (await imageCommand([dir, "view", "my-square", "--part", "box", "--box", "110,90,40,40", "--no-grid"])) as any;
  const close = pixels(await readFile(one.look), 160, 160);
  near(at(close, 160, 8, 80), [0xff, 0, 0xc8], 20);
  near(at(close, 160, 140, 140), [0xd0, 0x30, 0x20], 20);
  await expect(imageCommand([dir, "view", "my-square", "--part", "ghost"])).rejects.toThrow('No part "ghost"');
  const all = (await imageCommand([dir, "parts", "my-square"])) as any;
  expect((await lstat(all.look)).isFile()).toBe(true);
}, 60000);

test("image: --like fills only from the area that it names", async () => {
  const two = path.join(root, "two.png");
  // Left half green, right half blue; the red box stands on the border.
  ffmpeg(["-f", "lavfi", "-i", "color=0x30a050:s=400x300,format=rgb24", "-vf", "drawbox=x=200:y=0:w=200:h=300:color=0x3060a0:t=fill,drawbox=x=160:y=100:w=80:h=80:color=0xd03020:t=fill", "-frames:v", "1", two]);
  await imageCommand([dir, "add", two]);
  await imageCommand([dir, "cut", "two", "box", "--colour", "#d03020"]);
  await imageCommand([dir, "plate", "two", "--as", "green", "--like", "0,0,150,300"]);
  const plate = pixels(await readFile(path.join(dir, "scenes/images/two/plates/green.jpg")), 400, 300);
  near(at(plate, 400, 225, 140), [0x30, 0xa0, 0x50], 20);
  await expect(imageCommand([dir, "plate", "two", "--like", "300,0,200,10"])).rejects.toThrow("inside the picture");
  // Each part can have its own area: here the box is cut in a left and a right half.
  await imageCommand([dir, "cut", "two", "left", "--colour", "#d03020", "--outline", "150,90 200,90 200,190 150,190"]);
  await imageCommand([dir, "cut", "two", "right", "--colour", "#d03020", "--outline", "200,90 250,90 250,190 200,190"]);
  await imageCommand([dir, "plate", "two", "--without", "left,right", "--as", "swap", "--like", "left:250,0,150,300", "--like", "right:0,0,150,300"]);
  const swap = pixels(await readFile(path.join(dir, "scenes/images/two/plates/swap.jpg")), 400, 300);
  near(at(swap, 400, 178, 140), [0x30, 0x60, 0xa0], 20);
  near(at(swap, 400, 222, 140), [0x30, 0xa0, 0x50], 20);
  await expect(imageCommand([dir, "plate", "two", "--without", "left", "--like", "right:0,0,9,9"])).rejects.toThrow("not removed here");
}, 60000);

test("image: bad input says what to do, and links do not lead out of the project", async () => {
  const run = (...args: string[]) => imageCommand([dir, ...args]);
  await expect(run("add", source)).rejects.toThrow("already has a picture");
  await expect(run("add", path.join(root, "none.png"))).rejects.toThrow("No such picture");
  await expect(run("cut", "my-square", "../x", "--colour", "#d03020")).rejects.toThrow();
  await expect(run("view", "../film")).rejects.toThrow();
  await expect(run("cut", "nothing", "a")).rejects.toThrow('No picture "nothing"');
  await expect(run("cut", "my-square", "a", "--colour", "#ffffff")).rejects.toThrow("Nothing was selected");
  await expect(run("plate", "my-square", "--without", "ghost")).rejects.toThrow('No part "ghost"');
  await expect(run("cut", "my-square", "a", "--box", "1,2")).rejects.toThrow("4 numbers");
  await expect(run("dance", "my-square")).rejects.toThrow("Unknown action");
  const text = path.join(root, "words.png");
  await writeFile(text, "not a picture");
  await expect(run("add", text)).rejects.toThrow("not a picture");
  // A planted folder link must not make the tools read or write elsewhere.
  const outside = path.join(root, "outside");
  await mkdir(outside);
  await symlink(outside, path.join(dir, "scenes/images/linked"));
  await expect(run("cut", "linked", "a", "--dark", "50")).rejects.toThrow();
  await expect(run("add", source, "--name", "linked")).rejects.toThrow();
  expect(await readFile(path.join(outside, "picture.json"), "utf8").catch(() => "none")).toBe("none");
  await rm(path.join(dir, "scenes/images/linked"));
}, 60000);

test("stage: rest is the picture, a frame is a pure function of time", async () => {
  await scene(`const stage = createStage({ background: "#000000" });
const p = await stage.picture("images/my-square");
const ground = p.plate("ground", { depth: -300 }), box = p.part("box", { depth: 200 });
stage.play((ms) => { if (ms > 100) { box.x = 100; box.rotation = ms; } if (ms > 600) stage.camera.x = 80; });`);
  const { frames: f, problems } = await frames([0, 500, 900, 500, 0]);
  expect(problems).toEqual([]);
  const rest = pixels(f[0]!, 400, 300);
  near(at(rest, 400, 160, 140), [0xd0, 0x30, 0x20]);
  near(at(rest, 400, 110, 140), [0x30, 0x60, 0xa0]);
  near(at(rest, 400, 210, 140), [0x30, 0x60, 0xa0]);
  // What a frame sets does not stay for the next one.
  expect(f[3]!.equals(f[1]!)).toBe(true);
  expect(f[4]!.equals(f[0]!)).toBe(true);
  near(at(pixels(f[1]!, 400, 300), 400, 260, 140), [0xd0, 0x30, 0x20]);

  const seen = (await measureFilm(dir, { every: 100 })) as any;
  expect(seen.objects.find((o: any) => o.name === "my-square/box")).toMatchObject({ from: [160, 140] });
  expect(seen.cameras[0].moves).toHaveProperty("x");
  const again = (await measureFilm(dir, { every: 100, against: seen.motion })) as any;
  expect(again.sinceEarlier).toMatchObject({ pictureChangedMs: [], movedMost: [], added: [], removed: [] });
}, 90000);

test("scene errors are reported, and an async seek is waited for", async () => {
  await scene(`const stage = createStage({}); const box = stage.sprite("square", { width: 50 });
stage.play(() => { box.roation = 3; });`);
  expect((await frames([0, 100])).problems.join("\n")).toMatch(/roation/);
  await scene(`await createStage({}).picture("images/none");`);
  expect((await frames([0])).problems.join("\n")).toMatch(/No picture at images\/none/);
  await scene(`document.body.style.background = "#000"; onSeek(async (ms) => {
  await new Promise((r) => setTimeout(r, 40)); document.body.style.background = ms > 500 ? "#00ff00" : "#ff0000"; });`);
  const { frames: f } = await frames([100, 900, 200]);
  near(at(pixels(f[0]!, 400, 300), 400, 9, 9), [255, 0, 0]);
  near(at(pixels(f[1]!, 400, 300), 400, 9, 9), [0, 255, 0]);
  near(at(pixels(f[2]!, 400, 300), 400, 9, 9), [255, 0, 0]);
}, 60000);

test("video in a scene shows the right frame, also on the stage and in a blurred export", async () => {
  // Frame n of the clip is grey 40 + 8n.
  await mkdir(path.join(dir, "scenes/shots"), { recursive: true });
  ffmpeg(["-f", "lavfi", "-i", "color=black:s=64x48:r=24:d=1", "-vf", "geq=lum='40+8*N':cb=128:cr=128", "-c:v", "libvpx-vp9", "-g", "1", "-lossless", "1", "-y", path.join(dir, "scenes/shots/count.webm")]);
  await scene(`document.body.style.background = "#000";
const v = document.createElement("video"); v.src = "shots/count.webm"; v.muted = true; v.style.cssText = "position:absolute;left:0;top:0;width:200px;height:300px;object-fit:fill"; document.body.append(v);
const stage = createStage({ background: "transparent" }); stage.film("shots/count.webm", { x: 300, y: 150, width: 200, height: 300 }); stage.play(() => {});`);
  const n = [0, 1, 5, 6, 13, 20];
  const { frames: f, problems } = await frames(n.map((i) => (i * 1000) / 24));
  expect(problems).toEqual([]);
  const greys = f.map((bytes) => { const px = pixels(bytes, 400, 300); return [at(px, 400, 100, 150)[0]!, at(px, 400, 300, 150)[0]!]; });
  for (let i = 1; i < n.length; i++)
    for (const side of [0, 1]) expect(Math.round((greys[i]![side]! - greys[0]![side]!) / (8 * 1.164))).toBe(n[i]!);

  const out = path.join(root, "out");
  const made = await exportReplay(dir, out, { fps: 24, motionBlur: 4 } as any);
  expect((made as any).problems).toBeUndefined();
  const probe = spawnSync(process.env.FFPROBE_PATH || "ffprobe", ["-v", "error", "-select_streams", "v", "-count_frames", "-show_entries", "stream=nb_read_frames,color_space,color_range", "-of", "default=nw=1", path.join(out, "video.mp4")]).stdout.toString();
  expect(probe).toContain("nb_read_frames=24");
  expect(probe).toContain("color_space=bt709");
}, 90000);

test("a folder that is not trusted: scripts stay off, the stage does not run", async () => {
  const other = path.join(root, "untrusted");
  await createFilm(other, { title: "Other", size: "400x300" });
  await writeFile(path.join(other, "scenes/opening.html"), `<!doctype html><body style="margin:0;background:#00ff00"><script type="module">document.body.style.background = "#ff0000";</script></body>`);
  restrictFolder(other);
  const { bytes } = await renderReplayFrame(other, { outputMs: 0 });
  near(at(pixels(Buffer.from(bytes), 400, 300), 400, 200, 150), [0, 255, 0]);
}, 60000);
