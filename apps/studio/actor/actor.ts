import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { launchRenderBrowser } from "../render.js";
import { atomicWrite, ensureIgnoredFolder, ensureRealFolders, loadBundle, safeFile, writeJson } from "../storage.js";
import { installSceneKit } from "../film.js";
import { installThree, threeBundle } from "../three-kit.js";
import { boundsOf, readGlb, skeletonOf, writeGlb, type Glb } from "./glb.js";
import { BODY, mapBones } from "./skeleton.js";
import { standIn, type StandInOptions } from "./stand-in.js";

/** Characters: a model with a skeleton in scenes/actors/<name>.glb, and what
 * Studio knows about it in <name>.json. scene-kit/actor.js plays them. */
export interface ActorFile {
  format: "demohunter.actor";
  version: 1;
  name: string;
  /** Metres. */
  height: number;
  kind: "human" | "four-legged" | "other";
  /** Body joint → bone name. Correct it by hand when the look sheet shows a wrong joint. */
  joints: Record<string, string>;
  /** Four-legged: each leg's bones from the body to the hoof. */
  legs?: Record<string, string[]>;
  tail?: string[];
  faces?: { name: string; src: string }[];
  faceView?: { x: number; y: number; width: number; height: number; near: number };
  /** Degrees that the model was turned about the vertical to face the viewer. */
  turned?: number;
  /** How it was made. */
  from?: Record<string, unknown>;
}
export const NAME = /^[a-z0-9][a-z0-9_-]{0,60}$/;
export function checkName(name: string | undefined, what: string): string {
  if (!name || !NAME.test(name)) throw new Error(`${what} needs a name of a–z, 0–9, - and _.`);
  return name;
}
const HERE = import.meta.dirname, KIT = path.join(HERE, "..", "scene-kit");

export async function readActor(dir: string, name: string): Promise<ActorFile> {
  const text = await readFile(path.join(dir, "scenes/actors", `${checkName(name, "An actor")}.json`), "utf8").catch(() => undefined);
  if (!text) {
    const have = (await readdir(path.join(dir, "scenes/actors")).catch(() => [] as string[])).filter((f) => f.endsWith(".glb")).map((f) => f.slice(0, -4));
    throw new Error(`No actor "${name}" in scenes/actors. ${have.length ? `Actors: ${have.join(", ")}.` : "Make one with: studio actor <dir> make <name> --from picture.png"}`);
  }
  return JSON.parse(text) as ActorFile;
}

/** Turn the whole model about the vertical, under everything it holds. */
export function turnModel(glb: Glb, degrees: number) {
  if (!degrees) return;
  const { json } = glb, scene = json.scenes![json.scene ?? 0]!, a = (degrees * Math.PI) / 360;
  json.nodes!.push({ name: "turned", rotation: [0, Math.sin(a), 0, Math.cos(a)], children: scene.nodes });
  scene.nodes = [json.nodes!.length - 1];
}

/** Put a model with a skeleton into the project as an actor. */
export async function addActor(dir: string, name: string, model: Buffer, options: { height?: number; turn?: number; from?: Record<string, unknown> } = {}) {
  checkName(name, "An actor");
  await loadBundle(dir);
  const glb = readGlb(model, "The model");
  const bones = skeletonOf(glb);
  if (!bones.length) throw new Error("The model has no skeleton. The lab tool rig gives it one: studio actor <dir> add <name> --model file.glb");
  const map = mapBones(bones), turn = options.turn ?? map.turn;
  turnModel(glb, turn);
  const box = boundsOf(glb), own = box.max[1] - box.min[1];
  const height = options.height ?? (own > 0.2 && own < 4 ? Math.round(own * 1000) / 1000 : map.kind === "human" ? 1.7 : 1);
  if (!(height > 0.01 && height < 1000)) throw new Error("--height is in metres.");
  const about: ActorFile = { format: "demohunter.actor", version: 1, name, height, kind: map.kind, joints: map.joints, ...(map.legs ? { legs: map.legs } : {}), ...(map.tail ? { tail: map.tail } : {}), ...(turn ? { turned: turn } : {}), ...(options.from ? { from: options.from } : {}) };
  const folder = await ensureRealFolders(dir, "scenes/actors");
  const { kept } = await installSceneKit(dir);
  await installThree(dir);
  await atomicWrite(path.join(folder, `${name}.glb`), writeGlb(glb));
  await writeJson(path.join(folder, `${name}.json`), about);
  const missing = map.kind === "human" ? BODY.filter((j) => !(j in map.joints)) : [];
  return { ...(kept ? { note: `This film has a scene kit of another version, so kit/actor.js can be old or missing. Update it: studio kit <dir> --refresh-kit` } : {}), actor: name, src: `scenes/actors/${name}.glb`, use: `actors/${name}.glb`, height, kind: map.kind, bones: bones.length, jointsFoundBy: map.by, ...(turn ? { turnedDegrees: turn } : {}), ...(missing.length ? { withoutJoints: missing } : {}) };
}
export const addStandIn = (dir: string, name: string, options: StandInOptions = {}) => addActor(dir, name, standIn(options), { height: options.height, from: { standIn: options } });

/** Runs look.html with the project's actors in a private page without network. */
export async function withLook<T>(dir: string, run: (page: import("playwright").Page) => Promise<T>, motions: Record<string, string> = {}, models: Record<string, string> = {}): Promise<T> {
  const browser = await launchRenderBrowser();
  try {
    const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage(), problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    await page.route("**/*", async (route) => {
      const { pathname, host } = new URL(route.request().url());
      if (host !== "look.invalid") return void (await route.abort());
      const type = { ".js": "text/javascript", ".html": "text/html", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg" }[path.extname(pathname)] ?? "application/octet-stream";
      try {
        const body = pathname === "/" ? await readFile(path.join(HERE, "look.html"))
          : pathname === "/kit/three.js" ? await threeBundle()
          : /^\/kit\/[\w-]+\.js$/.test(pathname) ? await readFile(path.join(KIT, path.basename(pathname)))
          : pathname.startsWith("/actors/motions/") && motions[path.basename(pathname, ".json")] ? await readFile(motions[path.basename(pathname, ".json")]!)
          : pathname.startsWith("/models/") && models[path.basename(pathname)] ? await readFile(models[path.basename(pathname)]!)
          : /^\/actors\/[\w./-]+$/.test(pathname) ? await readFile(await safeFile(dir, `scenes${pathname}`))
          : undefined;
        await (body === undefined ? route.fulfill({ status: 404 }) : route.fulfill({ body, contentType: pathname === "/" ? "text/html" : type }));
      } catch { await route.fulfill({ status: 404 }); }
    });
    await page.goto("http://look.invalid/");
    await page.waitForFunction("window.ready === true", undefined, { timeout: 30_000 }).catch(() => { throw new Error(problems[0] ?? "The look page did not start."); });
    return await run(page);
  } finally {
    await browser.close();
  }
}
export const picture = async (dir: string, page: import("playwright").Page, name: string) => {
  await ensureIgnoredFolder(dir, ".studio");
  const folder = await ensureRealFolders(dir, ".studio/look"), file = path.join(folder, `${name}.jpg`);
  const data = await page.evaluate("document.querySelector('#page').toDataURL('image/jpeg', 0.9)") as string;
  await atomicWrite(file, Buffer.from(data.slice(data.indexOf(",") + 1), "base64"));
  return file;
};

/** All sides of an actor with its joints. */
export async function lookActor(dir: string, name: string, look = "soft") {
  const { joints } = await readActor(dir, name);
  return await withLook(dir, async (page) => {
    const info = await page.evaluate(([url, look, joints]) => (window as never as { look: { sides(u: string, o: object, j: object): Promise<object> } }).look.sides(url as string, { look }, joints as object), [`/actors/${name}.glb`, look, joints] as const);
    return { actor: name, image: await picture(dir, page, name), ...info };
  });
}
/** Models without a skeleton, to choose between them: label → file. */
export async function lookModels(dir: string, files: Record<string, string>, as: string) {
  const named = Object.entries(files).map(([label, file], i) => ({ label, file, url: `${i}.glb` }));
  return await withLook(dir, async (page) => {
    await page.evaluate((rows) => (window as never as { look: { models(r: object[]): Promise<void> } }).look.models(rows), named.map(({ label, url }) => ({ label, url: `/models/${url}` })));
    return await picture(dir, page, as);
  }, {}, Object.fromEntries(named.map(({ url, file }) => [url, file])));
}
/** Motions played by an actor, one strip each: label → file. */
export async function lookMotions(dir: string, name: string, files: Record<string, string>, as: string) {
  await readActor(dir, name);
  return await withLook(dir, async (page) => {
    const rows = await page.evaluate(([url, names]) => (window as never as { look: { motions(u: string, o: object, n: string[]): Promise<object[]> } }).look.motions(url as string, {}, names as string[]), [`/actors/${name}.glb`, Object.keys(files)] as const);
    return { image: await picture(dir, page, `motion-${as}`), rows };
  }, files);
}
