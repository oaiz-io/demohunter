import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { createFilm } from "./film.js";
import type { Motion } from "./motion-edit.js";
import { openReplayRenderer } from "./render.js";
import { serveReplay } from "./server.js";
import { loadBundle, mutateProject } from "./storage.js";
import { ReplayWorkspace } from "./workspace.js";

/** The motion of a part, changed by hand in Studio: when, how fast, how far, and poses. */
let root: string, dir: string, browser: Browser, page: Page;
let preview: Awaited<ReturnType<typeof serveReplay>>;
const errors: string[] = [];
const W = 800, H = 600, D = 4000;

// The body goes right at 0.5-1 s and back at 2.5-3 s. The hat is its child and
// turns; the eye is not its child, but the code gives it the same place.
const drawn = `<!doctype html><html><head><meta name="demohunter:duration" content="${D}"></head><body style="margin:0;background:#000"><script type="module">
import { createStage } from "./kit/stage.js";
import { track, twos } from "./kit/move.js";
const stage = createStage({ background: "#203040" });
const box = (name, color, o) => stage.sprite("square", { name, tint: color, tintAmount: 1, width: 80, ...o });
const body = box("body", "#ff0000", { x: 200, y: 300 });
const hat = box("hat", "#00ff00", { parent: body, x: 0, y: -90, width: 40 });
const eye = box("eye", "#0000ff", { x: 200, y: 300, width: 20 });
const step = box("stepper", "#ffff00", { x: 100, y: 520, width: 40 });
const flag = box("flag", "#ff00ff", { x: 600, y: 480, deform: (p) => { p.x += push; } });
let push = 0;
const go = track([[500, 200], [1000, 500, "sine"], [2500, 500], [3000, 200, "sine"]]);
window.evaluated = 0;
stage.play((ms) => {
  window.evaluated++;
  body.x = go(ms); eye.x = body.x + 10;
  hat.rotation = 40 * Math.sin(Math.max(0, ms - 1200) / 200);
  step.x = 100 + twos(ms) / 10;
  push = ms / 40;
});
</script></body></html>`;
const html = `<!doctype html><html><head><meta name="demohunter:duration" content="${D}"><style>
body{margin:0;background:#fff;position:relative;width:${W}px;height:${H}px}
#card{position:absolute;left:100px;top:200px;width:80px;height:80px;background:#f00;animation:go 1000ms 1000ms linear both}
@keyframes go{to{transform:translateX(400px)}}
#still{position:absolute;left:20px;top:20px;width:40px;height:40px;background:#00f}
#brief{position:absolute;left:100px;top:20px;width:60px;height:60px;background:#0a0;animation:go 1000ms 500ms linear}
#tilt{position:absolute;left:100px;top:120px;width:80px;height:40px;background:#0a0;rotate:-20deg}
#outer{position:absolute;left:100px;top:320px;width:120px;height:80px;background:#ccc;animation:go 1000ms 500ms linear both}
#inner{width:40px;height:40px;background:#00f;animation:go 1000ms 500ms linear both}
#plain{width:30px;height:30px;background:#f0f}
#pop{position:absolute;left:300px;top:450px;width:100px;height:100px;background:#0ff;animation:pop 500ms 500ms linear both}
@keyframes pop{from{transform:scale(0)}to{transform:scale(1)}}
#kid{width:20px;height:20px;background:#000;animation:go 1000ms 1500ms linear both}
</style></head><body><div id="card"></div><div id="still"></div><div id="brief"></div><div id="tilt"></div><div id="outer"><div id="inner"></div><div id="plain"></div></div><div id="pop"><div id="kid"></div></div></body></html>`;

const target = (layer: string) => ({ scene: "scenes/one.html", selector: `stage-layer[data-layer="${layer}"]` });
const motionOf = async (layer: string): Promise<Motion | undefined> => (await loadBundle(dir)).edits.elements.find((e) => e.target.selector === target(layer).selector)?.motion;
async function until<T>(check: () => Promise<T>): Promise<NonNullable<T>> {
  const deadline = Date.now() + 10000;
  for (;;) {
    const value = await check();
    if (value) return value as NonNullable<T>;
    if (Date.now() > deadline) throw new Error(`Not reached: ${check}`);
    await Bun.sleep(40);
  }
}
/** Change a part as an agent does, and wait until Studio shows it. */
const agent = async (part: string, patch: Parameters<ReplayWorkspace["editElement"]>[2]) => {
  const { revision } = await loadBundle(dir);
  await (await ReplayWorkspace.open(dir)).editElement(revision, part.startsWith("#") ? { scene: "scenes/two.html", selector: part } : target(part), patch);
  const now = (await loadBundle(dir)).revision;
  await page.waitForFunction((r) => (window as any).__replayLab.state().revision === r, now);
  await page.evaluate(() => (window as any).__replayLab.scenesReady());
};
const reset = async () => { for (const l of ["body", "hat", "eye", "stepper", "flag"]) await agent(l, { reset: true } as never).catch(() => {}); };
const seek = (ms: number) => page.evaluate((at) => (window as any).__replayLab.seek(at), ms);
const boxOf = (layer: string) => page.frameLocator(".scene-frame.visible").locator(`stage-layer[data-layer="${layer}"]`).evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; });
const placeAt = async (layer: string, ms: number) => { await seek(ms); return boxOf(layer); };
const select = async (layer: string) => { await page.locator(".direct-layer", { hasText: layer }).first().click(); await page.locator("#motion-part", { hasText: layer }).waitFor(); await settled(); };
const settled = async () => { await page.locator("#element-save-state").filter({ hasText: /^(Saved)?$/ }).waitFor({ state: "attached" }); await page.waitForTimeout(250); };
const moves = () => page.locator("#motion-lane [data-move]").evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.at!.split(" – ").map((v) => Math.round(Number.parseFloat(v) * 1000))));
const pull = async (on: ReturnType<Page["locator"]>, dx: number, dy = 0, side: "body" | "start" | "end" = "body", drop = true) => {
  const b = (await on.boundingBox())!, x = side === "start" ? b.x + 2 : side === "end" ? b.x + b.width - 2 : b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 5 });
  if (drop) await page.mouse.up();
};
/** Window pixels for a time on the strip. */
const px = async (ms: number) => ((await page.locator("#motion-lane").boundingBox())!.width * ms) / D;
const near = (a: number, b: number, by: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(by);

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "dh-motion-"));
  dir = path.join(root, "film");
  await createFilm(dir, { title: "Motion", size: `${W}x${H}` });
  await writeFile(path.join(dir, "scenes/one.html"), drawn);
  await writeFile(path.join(dir, "scenes/two.html"), html);
  const file = path.join(dir, "edits.json"), edits = JSON.parse(await readFile(file, "utf8"));
  edits.clips = ["one", "two"].map((id) => ({ id, kind: "scene", src: `scenes/${id}.html`, durationMs: D, title: id }));
  // 0.1 s of silence.
  const wav = Buffer.alloc(44 + 1600);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + 1600, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(1600, 40);
  await writeFile(path.join(dir, "tone.wav"), wav);
  edits.audio = { sfx: [{ id: "whoosh", src: "tone.wav", atMs: 2500, volume: 1 }, { id: "far", src: "tone.wav", atMs: 5000, volume: 1 }], music: [] };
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

test("a part's own time: its parent, and what the code ties to nothing, stay in the present", async () => {
  const hat = await placeAt("hat", 1500), body = await placeAt("body", 1500), start = await placeAt("body", 500);
  // Half a second late: the hat still sits on the body that has moved.
  await agent("hat", { style: { "--layer-delay": "500" } });
  const late = await placeAt("hat", 1100);
  near(late.x, (await boxOf("body")).x, 45);
  expect(body.x - start.x).toBeGreaterThan(250);
  near(late.w, 40, 1);
  await agent("hat", { style: { "--layer-delay": null }, motion: { time: [[0, 0], [2000, 1500]] } });
  // Its turn is that of 1500 at 2000, on the body of 2000.
  const turned = await placeAt("hat", 2000);
  near(turned.w, hat.w, 0.5);
  near(turned.x, hat.x, 1);
  // Bent by the code of another moment.
  const bent = await placeAt("flag", 1000);
  await agent("flag", { motion: { speed: 0.5 } });
  near((await placeAt("flag", 2000)).x, bent.x, 0.5);
  // A stepped part that is slower still moves on 12 steps in a second.
  await agent("stepper", { motion: { speed: 0.5 } });
  const seen = new Set<number>();
  for (let f = 0; f < 24; f++) seen.add(Math.round((await placeAt("stepper", (f * 1000) / 24 + 0.01)).x * 100));
  expect(seen.size).toBeLessThanOrEqual(13);
  expect(seen.size).toBeGreaterThan(10);
  // A frame depends on its time only.
  const once = await placeAt("hat", 1700);
  for (const t of [3500, 0, 2100]) await seek(t);
  expect(await placeAt("hat", 1700)).toEqual(once);
  await reset();
}, 60000);

test("drag and stretch a move on its strip; the preview and the export are the same", async () => {
  const made = { mid: await placeAt("body", 750), second: await placeAt("body", 2750) };
  await seek(100);
  await select("body");
  const read = await moves();
  expect(read).toHaveLength(2);
  near(read[0]![0]!, 500, 45); near(read[0]![1]!, 1000, 45); near(read[1]![0]!, 2500, 45);
  expect(await page.locator("#motion-said").textContent()).toBe("2 moves");
  expect(await page.locator("#motion-ties").textContent()).toContain("eye");
  // 500 ms later; the eye goes with it in the same step.
  const before = (await loadBundle(dir)).revision;
  await pull(page.locator('[data-move="0"]'), await px(500));
  await until(() => motionOf("body"));
  await settled();
  expect((await loadBundle(dir)).revision).not.toBe(before);
  expect(await motionOf("eye")).toEqual((await motionOf("body"))!);
  near((await placeAt("body", 1250)).x, made.mid.x, 25);
  near((await placeAt("eye", 1250)).x, (await boxOf("body")).x + 10, 1);
  near((await placeAt("body", 2750)).x, made.second.x, 0.5);
  // Stretched to twice its length: half way at the middle.
  await pull(page.locator('[data-move="0"]'), await px(500), 0, "end");
  await settled();
  const at = (await moves())[0]!;
  near(at[1]! - at[0]!, 1000, 100);
  near((await placeAt("body", (at[0]! + at[1]!) / 2)).x, made.mid.x, 25);
  // Export draws the same picture.
  const ms = Math.round((at[0]! + at[1]!) / 2), shown = await placeAt("body", ms);
  const renderer = await openReplayRenderer(dir);
  try {
    const file = path.join(root, "frame.png");
    await writeFile(file, await renderer.frame(ms));
    const edges = await page.evaluate(async (data) => {
      const img = new Image(); img.src = data; await img.decode();
      const c = document.createElement("canvas"); c.width = 800; c.height = 600;
      const g = c.getContext("2d")!; g.drawImage(img, 0, 0, 800, 600);
      const row = g.getImageData(0, 330, 800, 1).data, on: number[] = [];
      for (let x = 0; x < 800; x++) if (row[x * 4]! > 200 && row[x * 4 + 1]! < 60 && row[x * 4 + 2]! < 60) on.push(x);
      return [on[0]!, on.at(-1)!];
    }, `data:image/png;base64,${(await readFile(file)).toString("base64")}`);
    near((edges[0]! + edges[1]!) / 2, shown.x, 1.5);
  } finally {
    await renderer.close();
  }
  // Both drags are taken back, one step each.
  await page.keyboard.press("Meta+z");
  await until(async () => Math.abs((await moves())[0]![1]! - 1500) <= 60);
  await page.keyboard.press("Meta+z");
  await until(async () => !(await motionOf("body")) && !(await motionOf("eye")) && Math.abs((await moves())[0]![0]! - 500) <= 45);
  // Escape in the middle of a drag leaves nothing.
  await pull(page.locator('[data-move="0"]'), await px(300), 0, "body", false);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await settled();
  expect(await motionOf("body")).toBeUndefined();
  near((await moves())[0]![0]!, 500, 45);
  expect(errors).toEqual([]);
}, 90000);

test("sounds follow a move when the person says so", async () => {
  await seek(100);
  await select("body");
  expect(await page.locator("#motion-sounds").isVisible()).toBe(false);
  // In two steps: the offer is for all of the way.
  for (const by of [150, 250]) { await pull(page.locator('[data-move="1"]'), await px(by)); await settled(); }
  const button = page.locator("#motion-sounds");
  expect(await button.textContent()).toContain("sound");
  await button.click();
  const sfx = await until(async () => { const l = (await loadBundle(dir)).edits.audio!.sfx; return l[0]!.atMs !== 2500 ? l : undefined; });
  near(sfx[0]!.atMs, 2900, 45);
  expect(sfx[1]!.atMs).toBe(5000);
  expect(await button.isVisible()).toBe(false);
  await settled();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Meta+z");
  await until(async () => !(await motionOf("body")) && (await loadBundle(dir)).edits.audio!.sfx[0]!.atMs === 2500);
}, 60000);

test("only here: a pose at the playhead, and a point of the path", async () => {
  await seek(1800);
  await select("hat");
  await page.keyboard.press("k");
  expect(await page.locator("#motion-only").getAttribute("aria-pressed")).toBe("true");
  const from = await boxOf("hat"), early = await placeAt("hat", 300);
  await seek(1800);
  const scale = (await page.locator(".scene-frame.visible").boundingBox())!.width / W;
  await pull(page.locator(".direct-outline").first(), 0, -60 * scale);
  await settled();
  const keys = (await motionOf("hat"))!.keys!;
  expect(Object.keys(keys)).toEqual(["y"]);
  near((await placeAt("hat", 1800)).y, from.y - 60, 1.5);
  near((await placeAt("hat", 300)).y, early.y, 0.1);
  expect(await page.locator("#motion-lane [data-pose]").count()).toBe(3);
  // Off again: a drag is for the whole scene.
  await page.keyboard.press("k");
  expect(await page.locator("#motion-only").getAttribute("aria-pressed")).toBe("false");
  // A pose goes with Delete; its rests go with it.
  await seek(1800);
  await page.locator("#motion-lane .motion-pose:not(.rest)").focus();
  await page.keyboard.press("Delete");
  await until(async () => !(await motionOf("hat")));
  await settled();
  // A dot of the path is a pose too, without "Only here".
  await select("body");
  const dots = page.locator(".motion-path circle");
  expect(await dots.count()).toBeGreaterThanOrEqual(2);
  await pull(dots.nth(1), 0, 50 * scale);
  await settled();
  expect((await motionOf("body"))?.keys?.y?.length).toBeGreaterThanOrEqual(2);
  expect(await motionOf("eye")).toEqual((await motionOf("body"))!);
  await page.locator("#motion-reset").click();
  await until(async () => !(await motionOf("body")) && !(await motionOf("eye")));
  expect(errors).toEqual([]);
}, 90000);

test("speed, amount and start in the panel; a note knows the move", async () => {
  await reset();
  await seek(100);
  await select("body");
  const far = (await placeAt("body", 1500)).x, near0 = (await placeAt("body", 100)).x;
  const set = async (id: string, value: string) => { await page.locator(id).fill(value); await page.locator(id).press("Enter"); await settled(); };
  await set("#motion-amount", "50");
  near((await placeAt("body", 1500)).x - (await placeAt("body", 100)).x, (far - near0) / 2, 1);
  await set("#motion-amount", "100");
  expect(await motionOf("body")).toBeUndefined();
  await set("#motion-speed", "200");
  near((await placeAt("body", 700)).x, far, 0.5);
  await set("#motion-speed", "100");
  await page.locator('[data-move="0"]').click();
  await set("#motion-start", "0.2");
  near((await moves())[0]![0]!, 200, 45);
  // The end of the move is where a note about it ends.
  await page.keyboard.press("Escape");
  await select("body");
  await page.locator('[data-move="0"]').click();
  await page.locator(".direct-outline").first().waitFor();
  await page.locator("#toolbar-note").click();
  await page.locator("#new-comment").fill("Make it feel tired");
  await page.locator("#add-comment").click();
  const thread = await until(async () => (await loadBundle(dir)).comments.threads.find((t) => JSON.stringify(t).includes("tired")));
  near(thread.timeMs!, 200, 45);
  near(thread.endMs!, 700, 90);
  await page.keyboard.press("Escape");
  await page.keyboard.press("v");
  await page.locator('[data-tab="edit"]').click();
  await reset();
  expect(errors).toEqual([]);
}, 90000);

test("an element with a CSS animation has a strip too; one at rest can get poses", async () => {
  await seek(D + 1500);
  const card = page.frameLocator(".scene-frame.visible").locator("#card"), x = () => card.evaluate((e) => e.getBoundingClientRect().x);
  near(await x(), 300, 1);
  const b = (await page.locator(".scene-frame.visible").boundingBox())!, s = b.width / W;
  await page.mouse.click(b.x + 340 * s, b.y + 240 * s);
  await page.locator('[data-move="0"]').waitFor();
  await settled();
  const read = (await moves())[0]!;
  near(read[0]!, 1000, 45); near(read[1]!, 2000, 45);
  expect(await page.locator("#motion-amount").isVisible()).toBe(false);
  await pull(page.locator('[data-move="0"]'), await px(1000));
  await settled();
  await seek(D + 1500);
  near(await x(), 100, 25);
  await seek(D + 2500);
  near(await x(), 300, 25);
  const shown = await x(), renderer = await openReplayRenderer(dir);
  try {
    const png = (await renderer.frame(D + 2500)).toString("base64");
    const left = await page.evaluate(async (data) => {
      const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
      const c = document.createElement("canvas"); c.width = 800; c.height = 600;
      const g = c.getContext("2d")!; g.drawImage(img, 0, 0, 800, 600);
      const row = g.getImageData(0, 240, 800, 1).data;
      for (let i = 0; i < 800; i++) if (row[i * 4]! > 200 && row[i * 4 + 1]! < 60) return i;
      return -1;
    }, png);
    near(left, shown, 1.5);
  } finally {
    await renderer.close();
  }
  await page.mouse.click(b.x + 40 * s, b.y + 40 * s);
  await page.locator("#motion-said", { hasText: "at rest" }).waitFor();
  await page.keyboard.press("k");
  await pull(page.locator(".direct-outline").first(), 100 * s);
  await settled();
  const still = page.frameLocator(".scene-frame.visible").locator("#still"), sx = () => still.evaluate((e) => e.getBoundingClientRect().x);
  near(await sx(), 120, 1.5);
  await seek(D + 100);
  near(await sx(), 20, 0.5);
  await page.keyboard.press("k");
  expect(errors).toEqual([]);
}, 90000);

test("page elements: an animation that is over comes back, own motion only, hand edits stay out of it", async () => {
  const boxIn = async (selector: string, ms: number) => { await seek(D + ms); return page.frameLocator(".scene-frame.visible").locator(selector).evaluate((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }); };
  // Without a fill: past its end the browser forgets the animation.
  near((await boxIn("#brief", 1000)).x, 300, 1);
  await select("brief");
  near((await boxIn("#brief", 1000)).x, 300, 1);
  await agent("#brief", { motion: { time: [[0, 0], [1000, 0], [4000, 3000]] } });
  near((await boxIn("#brief", 3900)).x, 100, 1);
  near((await boxIn("#brief", 2000)).x, 300, 1);
  await agent("#brief", { reset: true });
  // Moved by hand, or with a pose: its moves are still there.
  await agent("#card", { reset: true });
  await agent("#card", { transform: { x: 0, y: 30 }, motion: { keys: { y: [[0, 0], [2500, 30], [4000, 0]] } } });
  await select("card");
  expect(await moves()).toHaveLength(1);
  await agent("#card", { reset: true });
  // What only stands in something that moves has no motion of its own.
  await seek(D + 100);
  await select("plain");
  expect(await moves()).toEqual([]);
  // Its moves are there also while what it stands in is closed.
  await seek(D + 100);
  await select("kid");
  expect(await moves()).toHaveLength(1);
  // The page's own turn stays under a pose, which goes along the page.
  const tilt = await boxIn("#tilt", 100);
  await agent("#tilt", { motion: { keys: { x: [[2000, 0], [2500, 50], [3000, 0]] } } });
  const moved = await boxIn("#tilt", 2500);
  near(moved.x - tilt.x, 50, 0.5);
  near(moved.y, tilt.y, 0.5);
  await agent("#tilt", { motion: { keys: { x: [[2000, 0], [2500, 50], [3000, 0]], rotation: [[2000, 0], [2500, 20], [3000, 0]] } } });
  expect(await boxIn("#tilt", 100)).toEqual(tilt);
  near((await boxIn("#tilt", 2500)).w, 80, 0.5);
  await agent("#tilt", { reset: true });
  // Two entries for one element in the file count together.
  await mutateProject(dir, undefined, "Two entries", (draft) => {
    const to = { scene: "scenes/two.html", selector: "#tilt" };
    draft.edits.elements.push({ id: "t1", target: to, motion: { keys: { y: [[0, 9]] } } }, { id: "t2", target: to, motion: { speed: 2 } });
  });
  await until(async () => page.evaluate((r) => (window as any).__replayLab.state().revision === r, (await loadBundle(dir)).revision));
  expect(await boxIn("#tilt", 100)).toEqual(tilt);
  await agent("#tilt", { reset: true });
  // The innermost edit counts, in any order of the list.
  await agent("#inner", { motion: { time: [[0, 0], [2000, 0], [4000, 2000]] } });
  await agent("#still", { motion: { speed: 1.5 } });
  await agent("#outer", { motion: { speed: 2 } });
  const outer = await boxIn("#outer", 1000);
  near(outer.x, 500, 1);
  near((await boxIn("#inner", 1000)).x, outer.x, 1);
  for (const id of ["#inner", "#still", "#outer"]) await agent(id, { reset: true });
  expect(errors).toEqual([]);
}, 90000);

test("a delay, a place given by hand and another writer survive an edit of the motion", async () => {
  await reset();
  // Each pose keeps the delay as it is, once.
  await agent("hat", { style: { "--layer-delay": "500" } });
  await seek(2500);
  await select("hat");
  await page.keyboard.press("k");
  for (let i = 0; i < 2; i++) { await page.locator(".direct-outline").first().focus(); await page.keyboard.press("ArrowDown"); await settled(); }
  await page.keyboard.press("k");
  const hat = (await loadBundle(dir)).edits.elements.find((e) => e.target.selector === target("hat").selector)!;
  expect(hat.style?.["--layer-delay"]).toBeUndefined();
  expect(hat.motion).toMatchObject({ time: [[0, 0], [500, 0], [4500, 4000]] });
  // Less motion: the place that a hand gave does not move.
  await agent("body", { transform: { x: 100 } });
  const rest = await placeAt("body", 200), far = await placeAt("body", 1500);
  await select("body");
  await page.locator("#motion-amount").fill("50");
  await page.locator("#motion-amount").press("Enter");
  await settled();
  const middle = (await motionOf("body"))!.amount!.x!.around, now = await placeAt("body", 1500);
  near(Math.min(Math.abs(middle - 200), Math.abs(middle - 500)), 0, 1);
  near(now.x - (await placeAt("body", 200)).x, (far.x - rest.x) / 2, 1);
  await reset();
  // An agent saves between the press and the first movement: a choice, not a loss.
  await seek(100);
  await select("stepper");
  const b = (await page.locator('[data-move="0"]').boundingBox())!, x = b.x + b.width - 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  const keys = { y: [[0, 0], [2000, 7], [4000, 0]] as [number, number][] };
  await agent("stepper", { motion: { keys } });
  await page.mouse.move(x - 60, y, { steps: 4 }); await page.mouse.up();
  await page.locator("#element-conflict").waitFor();
  expect(await motionOf("stepper")).toEqual({ keys });
  await page.locator("#element-discard").click();
  await reset();
  // The same on the picture, with a pose in the hand: it stays with its part.
  await seek(1800);
  await select("body");
  await page.keyboard.press("k");
  await pull(page.locator(".direct-outline").first(), 0, -30, "body", false);
  await seek(D + 500);
  const p = (await page.locator(".scene-frame.visible").boundingBox())!;
  await page.mouse.move(p.x + 100, p.y + 100, { steps: 3 });
  await page.mouse.up();
  await settled();
  expect((await loadBundle(dir)).edits.elements.filter((e) => e.motion).map((e) => e.target.scene)).not.toContain("scenes/two.html");
  await reset();
  // The selection goes away in the middle of a drag: nothing breaks, nothing is saved.
  await seek(100);
  await select("body");
  await pull(page.locator('[data-move="0"]'), 40, 0, "body", false);
  await seek(D + 500);
  await page.mouse.up();
  await settled();
  expect(await motionOf("body")).toBeUndefined();
  expect(errors).toEqual([]);
}, 90000);

test("an agent gets a clear answer for what cannot be", async () => {
  const w = await ReplayWorkspace.open(dir), edit = async (t: object, motion: object) => w.editElement((await loadBundle(dir)).revision, t as never, { motion } as never);
  await expect(edit({ selector: "#x" }, { speed: 2 })).rejects.toThrow();
  await expect(edit({ scene: "scenes/two.html", selector: "#card" }, { amount: { x: { by: 2, around: 0 } } })).rejects.toThrow("layer");
  await expect(edit(target("body"), { speed: -1 })).rejects.toThrow();
  await expect(edit(target("body"), { keys: { x: [[500, 1], [100, 2]] } })).rejects.toThrow();
  await expect(edit(target("body"), { time: [[0, 0], [100, 50, "bounce"]] })).rejects.toThrow();
}, 30000);
