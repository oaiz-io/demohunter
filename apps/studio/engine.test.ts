import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { addStandIn } from "./actor/actor.js";
import { exportReplay } from "./export.js";
import { createFilm } from "./film.js";
import { measureFilm } from "./measure.js";
import { launchRenderBrowser, lostConnection, openReplayRenderer } from "./render.js";
// @ts-expect-error The scene kit is plain JavaScript without types.
import { track } from "./scene-kit/move.js";

/** Faults that a review of the render engine found: each one stays corrected. */
setDefaultTimeout(60_000);
const W = 400, H = 300;
let root: string;
const pixels = (bytes: Buffer) => {
  const r = spawnSync(process.env.FFMPEG_PATH || "ffmpeg", ["-v", "error", "-i", "pipe:0", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], { input: bytes, maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(String(r.stderr));
  return r.stdout;
};
const at = (px: Buffer, x: number, y: number) => [...px.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)];
const near = (a: number[], b: number[], d = 12) => b.forEach((v, i) => expect(Math.abs(a[i]! - v)).toBeLessThanOrEqual(d));
const page = (body: string, more = "") => `<!doctype html><html><head><meta name="demohunter:duration" content="1000"></head><body style="margin:0;background:#000">${more}<script type="module">
import { createStage } from "./kit/stage.js"; import { pins } from "./kit/move.js";
${body}
</script></body></html>`;
type Edits = { clips: object[]; overlays?: object[]; elements?: object[] };
const film = async (name: string, pages: Record<string, string>, change: (edits: Edits) => void = () => {}) => {
  const dir = path.join(root, name);
  await createFilm(dir, { title: name, size: `${W}x${H}` });
  for (const [file, html] of Object.entries(pages)) await writeFile(path.join(dir, `scenes/${file}.html`), html);
  const file = path.join(dir, "edits.json"), edits = JSON.parse(await readFile(file, "utf8")) as Edits;
  const first = Object.keys(pages)[0]!;
  edits.clips = [{ id: first, kind: "scene", src: `scenes/${first}.html`, durationMs: 1000 }];
  change(edits);
  await writeFile(file, JSON.stringify(edits));
  return dir;
};
const frames = async (dir: string, times: number[]) => {
  const renderer = await openReplayRenderer(dir);
  try {
    const out: Buffer[] = [];
    for (const t of times) out.push(await renderer.frame(t));
    return { out, problems: [...renderer.problems] };
  } finally {
    await renderer.close();
  }
};
beforeAll(async () => { root = await mkdtemp(path.join(tmpdir(), "dh-engine-")); });
afterAll(() => rm(root, { recursive: true, force: true }));

test("everything on screen is drawn, also over a page with many canvases", async () => {
  const many = `<!doctype html><body style="margin:0;background:#003000">${"<canvas width=20 height=20></canvas>".repeat(9)}</body>`;
  const dir = await film("many", { many, over: page(`const s = createStage({ background: "#ff0000" }); s.play(() => {});`) }, (edits) => {
    edits.overlays = [{ id: "o", src: "scenes/over.html", startMs: 0, endMs: 1000 }];
  });
  const { out, problems } = await frames(dir, [0, 500, 999]);
  for (const f of out) near(at(pixels(f), 200, 200), [255, 0, 0]);
  expect(problems).toEqual([]);
});

test("a page that loads its data before it makes the stage is waited for", async () => {
  const dir = await film("late", { late: page(`await new Promise((r) => setTimeout(r, 900));
const s = createStage({ background: "#00ff00" }); s.play(() => {});`) });
  const { out, problems } = await frames(dir, [0]);
  expect(problems).toEqual([]);
  near(at(pixels(out[0]!), 200, 150), [0, 255, 0]);
});

test("nothing that a frame changes stays: lists inside lists, pins of one frame, what a track gives", async () => {
  const pos = track([[0, [0, 0]], [1000, [100, 0]]]) as (ms: number) => number[];
  for (const ms of [0, 1000, 5000]) { const p = pos(ms); p[0]! += 40; expect(pos(ms)[0]).toBe(p[0]! - 40); }
  const dir = await film("state", { state: page(`const s = createStage({ background: "#000000" });
const box = s.sprite("square", { width: 80, x: 100, y: 150, uniforms: { u_own: [0, 0] }, glsl: "uniform vec2 u_own; vec4 paint(vec4 c, vec2 uv, vec2 px, float ms){ return vec4(u_own.x, 1., 0., c.a); }" });
const other = s.sprite("square", { width: 80, x: 300, y: 150 }), pose = pins([[0, 0], [60, 60]]);
s.play((ms) => {
  box.uniforms.u_own[0] += 0.2;
  // These pins belong to the layer only in some frames.
  if (ms > 100) other.deform = pose;
  if (ms > 500) pose.move(1, 40, 10);
});`) });
  const { out, problems } = await frames(dir, [0, 300, 700, 0, 300]);
  expect(problems).toEqual([]);
  expect(out[2]!.equals(out[1]!)).toBe(false);
  expect(out[3]!.equals(out[0]!)).toBe(true);
  expect(out[4]!.equals(out[1]!)).toBe(true);
  near(at(pixels(out[2]!), 100, 150), [51, 255, 0]);
});

test("a layer with a flow keeps one texture, however long the film is", async () => {
  const dir = await film("flow", { flow: page(`import { flow } from "./kit/stage.js";
const s = createStage({ background: "#204060" }), c = document.createElement("canvas");
c.width = c.height = 200; c.getContext("2d").fillRect(0, 0, 200, 200);
s.sprite(c, { flow: flow([{ path: [[-90, 0], [90, 0]], speed: 60, radius: 80 }]) });
window.made = 0; const make = s.gl.createTexture.bind(s.gl); s.gl.createTexture = () => { window.made++; return make(); };
s.play(() => {});`) });
  const renderer = await openReplayRenderer(dir);
  try {
    const made = () => renderer.page.evaluate(() => (document.querySelector<HTMLIFrameElement>("iframe.scene-frame")!.contentWindow as unknown as { made: number }).made);
    await renderer.frame(0);
    const first = await made();
    for (const t of [100, 400, 900]) await renderer.frame(t);
    expect(await made()).toBe(first);
    expect(renderer.problems).toEqual([]);
  } finally {
    await renderer.close();
  }
});

test("measure: actors that a frame does not draw, and a layer with a delay beside them", async () => {
  const dir = await film("cast", { cast: `<!doctype html><html><head><meta name="demohunter:duration" content="1000"></head><body style="margin:0;background:#fff"><script type="module">
import { createStage } from "./kit/stage.js"; import { createSet } from "./kit/actor.js";
const stage = createStage({ background: "#ffffff" }), set = createSet({ stage });
const sam = await set.actor("actors/sam.glb");
const live = stage.live(set, { name: "cast", opacity: 0 });
stage.sprite("square", { name: "box", width: 40, x: 40, y: 40 });
stage.play((ms) => { live.opacity = ms < 400 ? 0 : 1; sam.x = ms / 2000; });
</script></body></html>` }, (edits) => {
    edits.elements = [{ id: "late", target: { scene: "scenes/cast.html", selector: 'stage-layer[data-layer="box"]' }, style: { "--layer-delay": "200" } }];
  });
  await addStandIn(dir, "sam", { height: 1.8 });
  const seen = (await measureFilm(dir, { every: 200 })) as { problems?: string[]; objects: { name: string }[] };
  expect(seen.problems).toBeUndefined();
  expect(seen.objects.map((o) => o.name).join()).toContain("sam");
});

test("a cut message from the browser ends that browser: no crash, no endless wait", async () => {
  const browser = await launchRenderBrowser();
  const tab = await browser.newPage();
  const transport = (browser as any)._connection.toImpl(browser)._connection._transport;
  const waiting = tab.evaluate(() => new Promise(() => {})).then(() => "answered", (error) => error as Error);
  transport._waitForNextTask(() => JSON.parse('{"id":1,"result":"cu'));
  const error = await waiting;
  expect(error).toBeInstanceOf(Error);
  expect(lostConnection(error)).toBe(true);
  expect(browser.isConnected()).toBe(false);
});

test("export: the manifest names a scene that failed, and bad worker counts are refused", async () => {
  const dir = await film("broken", { broken: page(`throw new Error("no such colour");`) });
  const out = path.join(root, "broken-out"), made = await exportReplay(dir, out, { fps: 5 });
  expect(made.problems?.join()).toContain("no such colour");
  expect(JSON.parse(await readFile(path.join(out, "manifest.json"), "utf8")).problems).toEqual(made.problems);
  for (const workers of [Number.NaN, 0, 1.5]) await expect(exportReplay(dir, path.join(root, "never"), { workers })).rejects.toThrow("--workers");
});

test("a stopped shot stops Blender too", async () => {
  const pid = path.join(root, "pid"), blender = path.join(root, "blender");
  await writeFile(blender, `#!/bin/sh\necho $$ > "${pid}"\nexec sleep 60\n`, { mode: 0o755 });
  const code = `import { run } from ${JSON.stringify(path.join(import.meta.dirname, "shot.ts"))}; process.once("SIGTERM", () => process.exit(143)); await run(${JSON.stringify(blender)}, []);`;
  const child = spawn(process.execPath, ["-e", code], { stdio: "ignore" });
  let id = 0;
  for (let i = 0; i < 200 && !id; i++) { await Bun.sleep(50); id = Number(await readFile(pid, "utf8").catch(() => "0")); }
  expect(id).toBeGreaterThan(0);
  child.kill("SIGTERM");
  await new Promise((resolve) => child.once("close", resolve));
  const alive = () => { try { process.kill(id, 0); return true; } catch { return false; } };
  for (let i = 0; i < 40 && alive(); i++) await Bun.sleep(50);
  expect(alive()).toBe(false);
});

test("three.js is found when Studio lies in a folder with a space", async () => {
  const app = path.join(root, "DemoHunter Studio.app");
  await mkdir(app);
  await cp(path.join(import.meta.dirname, "three-kit.ts"), path.join(app, "three-kit.ts"));
  await writeFile(path.join(app, "storage.ts"), "export const atomicWrite = null, ensureRealFolders = null;");
  await writeFile(path.join(app, "package.json"), '{"type":"module"}');
  await symlink(path.join(import.meta.dirname, "node_modules"), path.join(app, "node_modules"));
  const r = spawnSync(process.execPath, ["-e", `const { threeBundle } = await import(${JSON.stringify(path.join(app, "three-kit.ts"))}); const t = await threeBundle(); console.log(t.length > 100000 && t.includes("Permission is hereby granted") && t.includes("GLTFLoader"));`], { encoding: "utf8" });
  expect(r.stderr).toBe("");
  expect(r.stdout.trim()).toBe("true");
});
