import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { createFilm } from "./film.js";
import { openReplayRenderer } from "./render.js";
import { serveReplay } from "./server.js";
import { loadBundle, mutateProject } from "./storage.js";
import { ReplayWorkspace } from "./workspace.js";

/** A film that is drawn on a canvas, edited by hand in Studio: click a layer, move it, turn it, rewrite it. */
let root: string, dir: string, browser: Browser, page: Page;
let preview: Awaited<ReturnType<typeof serveReplay>>;
const errors: string[] = [];
const W = 800, H = 600;
const pixels = (bytes: Buffer) => {
  const r = spawnSync(process.env.FFMPEG_PATH || "ffmpeg", ["-v", "error", "-i", "pipe:0", "-vf", `scale=${W}:${H}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"], { input: bytes, maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(String(r.stderr));
  return r.stdout;
};
const at = (px: Buffer, x: number, y: number) => [...px.subarray((Math.round(y) * W + Math.round(x)) * 4, (Math.round(y) * W + Math.round(x)) * 4 + 3)];
const near = (a: number[], b: number[], d = 16) => b.forEach((v, i) => expect(Math.abs(a[i]! - v)).toBeLessThanOrEqual(d));
const RED = [255, 0, 0], GREEN = [0, 255, 0], BLUE = [0, 0, 255], SKY = [32, 48, 64];

const scene = `<!doctype html><html><head><meta name="demohunter:duration" content="2000"></head><body style="margin:0;background:#000"><script type="module">
import { createStage } from "./kit/stage.js";
const stage = createStage({ background: "#000000" });
const paint = (color, tint) => ({ tint, tintAmount: 1, name: color });
stage.sprite("square", { width: 2000, depth: -800, ...paint("sky", "#203040") });
const red = stage.sprite("square", { width: 128, x: 200, y: 200, ...paint("red", "#ff0000") });
// A frame with an empty middle, over the red one.
const c = document.createElement("canvas"); c.width = c.height = 200; const g = c.getContext("2d");
g.fillStyle = "#00ff00"; g.fillRect(0, 0, 200, 200); g.clearRect(40, 40, 120, 120);
stage.sprite(c, { name: "frame", x: 200, y: 200 });
const far = stage.sprite("square", { width: 128, x: 600, y: 200, depth: -600, ...paint("far", "#0000ff") });
const bent = stage.sprite("square", { width: 128, x: 600, y: 450, name: "bent", deform: (p) => { p.x += 60; } });
stage.sprite("square", { width: 40, x: 60, y: 450, ...paint("twin", "#ffff00") });
stage.sprite("square", { width: 40, x: 60, y: 540, ...paint("twin", "#ffff00") });
stage.text("Hello there", { name: "title", font: "600 40px sans-serif", color: "#ffffff", x: 300, y: 450 });
window.evaluated = 0;
stage.play((ms) => { window.evaluated++; red.y = 200 + ms / 20; stage.camera.z = 200; });
</script></body></html>`;

const element = async (layer: string) => (await loadBundle(dir)).edits.elements.find((e) => e.target.selector === `stage-layer[data-layer="${layer}"]`);
async function until<T>(check: () => Promise<T>): Promise<NonNullable<T>> {
  const deadline = Date.now() + 10000;
  for (;;) {
    const value = await check();
    if (value) return value as NonNullable<T>;
    if (Date.now() > deadline) throw new Error(`Not reached: ${check}`);
    await Bun.sleep(40);
  }
}
const saved = () => page.locator("#element-save-state").filter({ hasText: /^Saved$/ }).waitFor();
/** A page point of the film, in window pixels. */
const spot = async (x: number, y: number) => {
  const box = (await page.locator(".scene-frame.visible").boundingBox())!;
  return [box.x + (x / W) * box.width, box.y + (y / H) * box.height, box.width / W] as const;
};
const boxOf = (layer: string) => page.frameLocator(".scene-frame.visible").locator(`stage-layer[data-layer="${layer}"]`).evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
const drag = async (from: readonly [number, number, number], dx: number, dy: number) => {
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move(from[0] + dx * from[2], from[1] + dy * from[2], { steps: 6 });
  await page.mouse.up();
};
const name = () => page.locator("#element-name").textContent();

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "dh-layers-"));
  dir = path.join(root, "film");
  await createFilm(dir, { title: "Layers", size: `${W}x${H}` });
  await writeFile(path.join(dir, "scenes/one.html"), scene);
  const file = path.join(dir, "edits.json"), edits = JSON.parse(await readFile(file, "utf8"));
  edits.clips = [{ id: "one", kind: "scene", src: "scenes/one.html", durationMs: 2000, title: "One" }];
  await writeFile(file, JSON.stringify(edits));
  preview = await serveReplay(dir, { port: 0 });
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(preview.url, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => (window as any).__replayLab?.state().ready);
  await page.evaluate(async () => { await (window as any).__replayLab.scenesReady(); (window as any).__replayLab.seek(0); });
  await page.locator('[data-tab="edit"]').click();
}, 60000);
afterAll(async () => {
  await browser?.close();
  await preview?.close();
  await rm(root, { recursive: true, force: true });
});

test("a click selects the layer that is drawn there, option-click the one behind", async () => {
  const red = await boxOf("red"), mid = [red.x + red.w / 2, red.y + red.h / 2] as const;
  // Through the empty middle of the frame: the red square.
  let p = await spot(...mid);
  await page.mouse.click(p[0], p[1]);
  expect(await name()).toContain("red");
  // On the green edge.
  const frame = await boxOf("frame");
  p = await spot(frame.x + 12, frame.y + 12);
  await page.mouse.click(p[0], p[1]);
  expect(await name()).toContain("frame");
  await page.keyboard.down("Alt");
  await page.mouse.click(p[0], p[1]);
  await page.keyboard.up("Alt");
  expect(await name()).toContain("sky");
  // The background fills the frame: a first drag does not move it.
  p = await spot(400, 60);
  await page.mouse.click(...((await spot(...mid)).slice(0, 2) as [number, number]));
  await drag(p, 40, 40);
  expect(await element("sky")).toBeUndefined();
  // Two layers with one name are two layers.
  expect(await page.locator(".direct-layer").allTextContents()).toEqual(expect.arrayContaining(["sprite · twin", "sprite · twin 2", "text · Hello there"]));
}, 30000);

test("drag, resize and turn; export shows the same", async () => {
  // Far away behind a moved camera: the layer still follows the pointer.
  const before = await boxOf("far");
  await drag(await spot(before.x + before.w / 2, before.y + before.h / 2), -50, 60);
  await until(() => element("far"));
  await saved();
  const after = await boxOf("far");
  expect(after.x - before.x).toBeCloseTo(-50, 0);
  expect(after.y - before.y).toBeCloseTo(60, 0);
  // The camera stands nearer, so the layer's own units are larger on the page.
  expect((await element("far"))!.transform!.x).toBeCloseTo(-50 / 1.138, 0);

  const corner = (await page.locator(".direct-handle.se").boundingBox())!, scale = (await spot(0, 0))[2];
  await drag([corner.x + 5, corner.y + 5, scale], 40, 40);
  await until(async () => ((await element("far"))!.transform!.scaleX > 1.1));
  await saved();
  const grown = await boxOf("far");
  expect(grown.w - after.w).toBeCloseTo(40, 0);
  expect(grown.h / grown.w).toBeCloseTo(after.h / after.w, 2);
  expect(grown.x - after.x).toBeCloseTo(0, 0);
  expect(grown.y - after.y).toBeCloseTo(0, 0);

  const turn = (await page.locator(".direct-handle.turn").boundingBox())!, middle = await spot(grown.x + grown.w / 2, grown.y + grown.h / 2);
  await page.mouse.move(turn.x + 5, turn.y + 5);
  await page.mouse.down();
  await page.mouse.move(middle[0] + 200, middle[1], { steps: 8 });
  await page.mouse.up();
  await until(async () => (await element("far"))!.style?.rotate);
  expect(Number.parseFloat((await element("far"))!.style!.rotate!)).toBeCloseTo(90, 0);
  await saved();
  // Turned: a corner pulled outwards along either side makes it larger, in its own shape.
  const { scaleX, scaleY } = (await element("far"))!.transform!, side = (await page.locator(".direct-handle.se").boundingBox())!;
  await drag([side.x + 5, side.y + 5, scale], 40, 0);
  const wide = await until(async () => { const t = (await element("far"))!.transform!; return t.scaleX > scaleX + 0.02 ? t : null; });
  expect(wide.scaleX / wide.scaleY).toBeCloseTo(scaleX / scaleY, 2);
  await saved();
  // And smaller when pulled inwards along one side.
  const back = (await page.locator(".direct-handle.se").boundingBox())!;
  await drag([back.x + 5, back.y + 5, scale], -40, 0);
  await until(async () => (await element("far"))!.transform!.scaleX < wide.scaleX - 0.02);
  await saved();
  await page.locator("#element-rotate").fill("0");
  await until(async () => (await element("far"))!.style?.rotate === undefined);
  await saved();

  const renderer = await openReplayRenderer(dir);
  try {
    const px = pixels(await renderer.frame(0));
    near(at(px, grown.x + grown.w / 2, grown.y + grown.h / 2), BLUE);
    near(at(px, before.x + before.w - 8, before.y + 8), SKY);
    expect(renderer.problems).toEqual([]);
  } finally {
    await renderer.close();
  }
}, 60000);

test("order, delay, bend, hide, undo and reset", async () => {
  const frame = await boxOf("frame"), red0 = await boxOf("red");
  let p = await spot(red0.x + red0.w / 2, red0.y + red0.h / 2);
  await page.mouse.click(p[0], p[1]);
  await page.locator("#element-forward").click();
  await until(async () => (await element("red"))?.style?.["--layer-above"] === "frame");
  await saved();
  // Half a second later than the scene: at 1000 ms the square is where it was at 500.
  await page.evaluate(() => (window as any).__replayLab.seek(1000));
  const early = await boxOf("red");
  await page.locator("#element-delay").fill("500");
  await until(async () => (await element("red"))?.style?.["--layer-delay"] === "500");
  await saved();
  const late = await boxOf("red");
  await page.evaluate(() => (window as any).__replayLab.seek(500));
  expect(late.y).toBeCloseTo((red0.y + early.y) / 2, 0);
  // A delay costs a few evaluations of the scene, not some for every step.
  const cost = await page.frames().find((f) => f.url().includes("scenes/one"))?.evaluate(async () => {
    const w = window as any, before = w.evaluated;
    await w.demohunterScene.seek?.(700);
    return w.evaluated - before;
  });
  expect(cost).toBeLessThanOrEqual(5);
  // Under it and over it again: the newest order counts.
  await page.keyboard.press("Escape");
  await page.locator(".direct-layer", { hasText: "frame" }).click();
  await page.locator("#element-forward").click();
  await until(async () => (await element("frame"))?.style?.["--layer-above"] === "red");
  await saved();
  await page.locator(".direct-layer", { hasText: "red" }).first().click();
  await page.locator("#element-forward").click();
  await until(async () => (await element("red"))?.style?.["--layer-above"] === "frame" && !(await element("frame"))?.style?.["--layer-above"]);
  await saved();

  const bent = await boxOf("bent");
  p = await spot(bent.x + bent.w / 2, bent.y + bent.h / 2);
  await page.mouse.click(p[0], p[1]);
  expect(await name()).toContain("bent");
  await page.locator("#element-bend").fill("0");
  await until(async () => (await element("bent"))?.style?.["--layer-bend"] === "0");
  await saved();
  expect((await boxOf("bent")).x).toBeLessThan(bent.x - 55);
  expect(await page.locator("#element-width").isVisible()).toBe(false);
  expect(await page.locator("#element-text").isVisible()).toBe(false);

  await page.keyboard.press("Escape");
  await page.locator("#stage").focus().catch(() => {});
  await page.locator(".direct-layer", { hasText: "twin 2" }).click();
  await page.locator("#element-hide").click();
  await until(async () => (await element("twin 2"))?.hidden);
  await saved();
  expect((await boxOf("twin 2")).w).toBe(0);
  expect((await boxOf("twin")).w).toBeGreaterThan(20);

  const renderer = await openReplayRenderer(dir);
  try {
    const px = pixels(await renderer.frame(1000));
    // The red square lies over the green frame now, 500 ms behind.
    near(at(px, late.x + 20, late.y + late.h - 20), RED);
    near(at(px, frame.x + 8, frame.y + 8), GREEN);
    near(at(px, 60, 560), SKY);
  } finally {
    await renderer.close();
  }
  await page.locator("#element-reset").click();
  await until(async () => !(await element("twin 2")));
  await saved();
  expect((await boxOf("twin 2")).w).toBeGreaterThan(20);
}, 60000);

test("words of the drawn picture are rewritten in place", async () => {
  const title = await boxOf("title");
  const p = await spot(title.x + title.w / 2, title.y + title.h / 2);
  await page.mouse.dblclick(p[0], p[1]);
  const field = page.frameLocator(".scene-frame.visible").locator("demohunter-text-editor textarea");
  await field.waitFor();
  expect(await field.inputValue()).toBe("Hello there");
  await field.fill("Good evening, everybody");
  await field.press("Enter");
  await until(async () => (await element("title"))?.text === "Good evening, everybody");
  await saved();
  expect((await boxOf("title")).w).toBeGreaterThan(title.w * 1.5);
  await page.locator("#element-color").fill("red");
  await until(async () => (await element("title"))?.style?.color === "#ff0000");
  await page.locator("#element-font-size").fill("80");
  await until(async () => (await element("title"))?.style?.["font-size"] === "80px");
  await saved();
  const big = await boxOf("title");
  expect(big.h / title.h).toBeCloseTo(2, 1);
  const renderer = await openReplayRenderer(dir);
  try {
    const px = pixels(await renderer.frame(500));
    let red = 0;
    for (let y = Math.ceil(big.y); y < big.y + big.h; y += 2) for (let x = Math.max(0, Math.ceil(big.x)); x < Math.min(W, big.x + big.w); x += 2) { const [r, g, b] = at(px, x, y); if (r! > 200 && g! < 60 && b! < 60) red++; }
    expect(red).toBeGreaterThan(200);
    expect(renderer.problems).toEqual([]);
  } finally {
    await renderer.close();
  }
  expect(errors).toEqual([]);
}, 60000);

test("a note on a layer reaches the agent with its file and lines", async () => {
  await page.locator("#tool-comment").click();
  const red = await boxOf("red"), p = await spot(red.x + red.w / 2, red.y + red.h / 2);
  await page.mouse.click(p[0], p[1]);
  expect(await page.locator("#comment-anchor").textContent()).toContain("red");
  await page.locator("#new-comment").fill("Fall a little faster");
  await page.locator("#add-comment").click();
  const thread = await until(async () => (await loadBundle(dir)).comments.threads[0]);
  expect(thread.target).toEqual({ scene: "scenes/one.html", selector: 'stage-layer[data-layer="red"]' });
  await page.locator("#scene-pins .comment-pin").waitFor();
  const workspace = await ReplayWorkspace.open(dir);
  const found = (await workspace.resolve(thread.id)) as any;
  expect(found).toMatchObject({ layer: "red", sceneFile: "scenes/one.html" });
  expect(found.lines[0].text).toContain('paint("red"');
  expect(await workspace.selection()).toMatchObject({ layer: "red", comments: [{ body: "Fall a little faster" }] });
  // The pin brings the layer back, from any place in the film.
  await page.evaluate(() => (window as any).__replayLab.seek(0));
  await page.locator(".comment-target").first().click();
  expect(await page.locator("#comment-anchor").textContent()).toContain("red");
  await expect(workspace.addComment({ expectedRevision: (await loadBundle(dir)).revision, target: { scene: "scenes/none.html", selector: "p" }, timeMs: 0, body: "x" })).rejects.toThrow();
}, 30000);

test("sounds and scenes move on the timeline, and the film after a scene moves with it", async () => {
  const wav = spawnSync(process.env.FFMPEG_PATH || "ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=440:duration=0.5", "-f", "wav", "pipe:1"], { maxBuffer: 1 << 26 }).stdout;
  await mkdir(path.join(dir, "audio"), { recursive: true });
  await writeFile(path.join(dir, "audio/tone.wav"), wav);
  await mutateProject(dir, undefined, "Add a scene and sounds", (draft) => {
    draft.edits.clips.push({ id: "two", kind: "scene", src: "scenes/one.html", durationMs: 2000, title: "Two" });
    draft.edits.audio = { music: [{ id: "bed", src: "audio/tone.wav", startMs: 0, offsetMs: 0, volume: 0.3, fadeInMs: 0, fadeOutMs: 0, duck: 1 }], sfx: [{ id: "a", src: "audio/tone.wav", title: "A line", atMs: 500, volume: 1 }, { id: "b", src: "audio/tone.wav", atMs: 3000, volume: 1 }] };
  });
  const block = (kind: string, id: string) => page.locator(`.lanes [data-kind="${kind}"][data-id="${id}"]`);
  const lanes = async () => (await page.locator("#lanes").boundingBox())!;
  // The timeline draws its blocks again after a save: ask until one is there.
  const place = (kind: string, id: string) => until(() => block(kind, id).boundingBox());
  await block("sfx", "a").waitFor();
  expect(await block("sfx", "a").textContent()).toBe("A line");
  // Drawn as long as it sounds: 0.5 s of 4 s.
  await until(async () => ((await place("sfx", "a")).width > (await lanes()).width / 9));
  const pull = async (kind: string, id: string, ms: number, total: number, side = 0.5) => {
    const box = await place(kind, id), width = (await lanes()).width;
    const x = box.x + (side === 1 ? box.width - 2 : box.width * side), y = box.y + box.height / 2;
    await page.keyboard.down("Alt");
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + (ms / total) * width, y, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up("Alt");
  };
  const audio = async () => (await loadBundle(dir)).edits.audio!;
  await pull("sfx", "a", 400, 4000);
  const moved = await until(async () => { const at = (await audio()).sfx[0]!.atMs; return at === 500 ? 0 : at; });
  expect(Math.abs(moved - 900)).toBeLessThan(12);
  expect(await page.locator("#item-title").inputValue()).toBe("A line");
  await page.locator("#item-volume").fill("40");
  await page.keyboard.press("Enter");
  await until(async () => (await audio()).sfx[0]!.volume === 0.4);
  // The first scene gets 1 s longer: the sound in the second one goes with it.
  await pull("clips", "one", 1000, 4000, 1);
  const longer = await until(async () => { const clip = (await loadBundle(dir)).edits.clips[0]!; return clip.kind === "scene" && clip.durationMs !== 2000 ? clip.durationMs : 0; });
  expect(Math.abs(longer - 3000)).toBeLessThan(20);
  expect((await audio()).sfx.map((s) => s.atMs)).toEqual([moved, 3000 + longer - 2000]);
  await page.keyboard.press("Meta+z");
  await until(async () => (await audio()).sfx[1]!.atMs === 3000);
  // Typed with a pause: one change, when it is complete.
  await block("clips", "one").dblclick();
  await page.locator("#item-length").fill("1");
  await Bun.sleep(700);
  expect((await loadBundle(dir)).edits.clips[0]).toMatchObject({ durationMs: 2000 });
  await page.locator("#item-length").fill("12");
  await page.keyboard.press("Enter");
  await until(async () => (await audio()).sfx[1]!.atMs === 13000);
  expect((await audio()).sfx[0]!.atMs).toBe(moved);
  await page.keyboard.press("Meta+z");
  await until(async () => (await audio()).sfx[1]!.atMs === 3000);
  // Music that plays to the end of the film still does after a new start.
  await block("music", "bed").click();
  await page.locator("#item-start").fill("1");
  await page.keyboard.press("Enter");
  await until(async () => (await audio()).music[0]!.startMs === 1000);
  expect((await audio()).music[0]!.endMs).toBeUndefined();
  // Not past the end of the film, where nobody can reach it.
  await pull("sfx", "b", 3000, 4000);
  await until(async () => (await audio()).sfx[1]!.atMs === 4000);
  // A sound's volume and a layer at once: both are saved, without a conflict.
  await page.evaluate(() => (window as any).__replayLab.seek(0));
  const red = await boxOf("red");
  await page.locator("#item-volume").fill("55");
  await drag(await spot(red.x + red.w / 2, red.y + red.h / 2), 30, 0);
  await until(async () => (await audio()).sfx[1]!.volume === 0.55 && (await element("red")));
  await saved();
  // Another block while a field has the focus: the panel shows the new one, and opens again.
  await block("sfx", "a").click();
  await page.locator("#item-start").click();
  await block("sfx", "b").click();
  expect(await page.locator("#item-start").inputValue()).toBe("4");
  await page.locator('[data-tab="comments"]').click();
  await block("sfx", "b").click();
  expect(await page.locator("#item-start").isVisible()).toBe(true);
  // Scrubbing on the scenes keeps the panel, the tool and the selection.
  await page.keyboard.press("c");
  await block("clips", "two").click();
  expect(await page.locator("#panel-comments").isVisible()).toBe(true);
  expect(await page.evaluate(() => document.body.dataset.tool)).toBe("comment");
  await page.keyboard.press("v");
  // What an agent gets as "this" is what the person sees selected.
  const view = async () => (await ReplayWorkspace.open(dir)).selection() as Promise<{ selection?: null }>;
  await page.evaluate(() => (window as any).__replayLab.seek(0));
  await page.mouse.click(...((await spot(red.x + red.w / 2 + 30, red.y + red.h / 2)).slice(0, 2) as [number, number]));
  await until(async () => JSON.stringify(await view()).includes('data-layer=\\"red'));
  await block("sfx", "b").focus();
  await page.keyboard.press("Enter");
  await until(async () => (await view()).selection === null);
  await page.locator("#item-remove").click();
  await until(async () => (await audio()).sfx.length === 1);
  const workspace = await ReplayWorkspace.open(dir), revision = (await loadBundle(dir)).revision;
  await expect(workspace.editItem(revision, "sfx", "a", { endMs: 5 })).rejects.toThrow("not a setting");
  await expect(workspace.editElement(revision, { scene: "scenes/one.html", selector: 'stage-layer[data-layer="red"]' }, { style: { color: "red" } })).rejects.toThrow("#rrggbb");
  await expect(workspace.editItem(revision, "clips", "one", {}, true)).rejects.toThrow("Remove a scene");
  expect(errors).toEqual([]);
}, 60000);

test("a scene's new length moves what is after it and keeps what is in it", async () => {
  const made = path.join(root, "ripple");
  await createFilm(made, { title: "Ripple", size: "320x180" });
  await writeFile(path.join(made, "scenes/one.html"), "<p>One</p>");
  await mkdir(path.join(made, "audio"), { recursive: true });
  await writeFile(path.join(made, "audio/tone.wav"), "");
  const over = (id: string, startMs: number, endMs: number) => ({ id, src: "scenes/one.html", startMs, endMs });
  const sound = (id: string, atMs: number) => ({ id, src: "audio/tone.wav", atMs, volume: 1 });
  const bed = { src: "audio/tone.wav", offsetMs: 0, volume: 0.3, fadeInMs: 0, fadeOutMs: 0, duck: 1 };
  await mutateProject(made, undefined, "Set up", (draft) => {
    draft.edits.clips = ["one", "two"].map((id) => ({ id, kind: "scene" as const, src: "scenes/one.html", durationMs: 8000 }));
    draft.edits.overlays = [over("early", 1000, 2000), over("cut", 4000, 7000), over("gone", 6000, 7000), over("across", 7000, 9000), over("late", 8000, 9000)];
    draft.edits.audio = { sfx: [sound("a", 3000), sound("b", 7000), sound("c", 8000)], music: [{ id: "all", startMs: 0, endMs: 16000, ...bed }, { id: "open", startMs: 0, ...bed }] };
  });
  const workspace = await ReplayWorkspace.open(made);
  const length = async (id: string, durationMs: number) => {
    await workspace.editItem((await loadBundle(made)).revision, "clips", id, { durationMs });
    const { overlays, audio } = (await loadBundle(made)).edits;
    return { overlays: overlays!.map((o) => [o.startMs, o.endMs]), sfx: audio!.sfx.map((s) => s.atMs), music: audio!.music.map((m) => m.endMs) };
  };
  expect(await length("one", 12000)).toEqual({ overlays: [[1000, 2000], [4000, 7000], [6000, 7000], [7000, 13000], [12000, 13000]], sfx: [3000, 7000, 12000], music: [20000, undefined] });
  expect(await length("one", 8000)).toEqual({ overlays: [[1000, 2000], [4000, 7000], [6000, 7000], [7000, 9000], [8000, 9000]], sfx: [3000, 7000, 8000], music: [16000, undefined] });
  // Shorter: what starts in the lost part stays in its scene, also when the scene gets longer again.
  const short = await length("one", 5000);
  expect(short).toEqual({ overlays: [[1000, 2000], [4000, 5000], [4000, 5000], [4999, 6000], [5000, 6000]], sfx: [3000, 4999, 5000], music: [13000, undefined] });
  expect((await length("one", 8000)).sfx).toEqual([3000, 4999, 8000]);
  // Music in the lost part keeps its length, as an overlay does.
  await mutateProject(made, undefined, "Music in the scene", (draft) => { draft.edits.audio!.music = [5000, 6000].map((startMs) => ({ id: `m${startMs}`, startMs, endMs: 8000, ...bed })); });
  await length("one", 5000);
  expect((await loadBundle(made)).edits.audio!.music.map((m) => [m.startMs, m.endMs])).toEqual([[2000, 5000], [3000, 5000]]);
  await length("one", 8000);
  await mutateProject(made, undefined, "Music for the film", (draft) => { draft.edits.audio!.music = [{ id: "all", startMs: 0, endMs: 16000, ...bed }, { id: "open", startMs: 0, ...bed }]; });
  // The last scene: the music that ended with the film still does.
  expect((await length("two", 9000)).music).toEqual([17000, undefined]);
});
