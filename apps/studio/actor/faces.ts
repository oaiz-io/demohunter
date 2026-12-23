import path from "node:path";
import { board, draw, drawFolder, fitChange } from "../image/draw.js";
import { withLab } from "../image/runner.js";
import { atomicWrite, ensureRealFolders, writeJson } from "../storage.js";
import { NAME, picture, readActor, withLook, type ActorFile } from "./actor.js";

/** "blink=eyes closed; happy=a big smile" → names and words. */
export function parseFaces(text: string): { name: string; words: string }[] {
  const all = text.split(";").map((t) => t.trim()).filter(Boolean).map((t) => {
    const at = t.indexOf("="), name = (at < 0 ? t.replace(/\s+/g, "-") : t.slice(0, at)).trim().toLowerCase(), words = (at < 0 ? t : t.slice(at + 1)).trim();
    if (!NAME.test(name) || !words) throw new Error(`"${t}": write name=words, for example blink=both eyes closed.`);
    return { name, words };
  });
  if (!all.length) throw new Error('--faces: "blink=both eyes closed; happy=a big happy smile; open=the mouth is open, saying ah".');
  if (new Set(all.map((f) => f.name)).size !== all.length) throw new Error("Two faces have the same name.");
  return all;
}

/** Draw states of an actor's face (lab tool "draw") on its own front. Only what changes is kept, so states can be mixed. */
export async function makeFaces(dir: string, name: string, text: string, options: { seed?: number; takes?: number } = {}, say?: (message: string) => void) {
  const about = await readActor(dir, name), wanted = parseFaces(text), folder = await drawFolder(dir), url = `/actors/${name}.glb`, seed = options.seed ?? 1, takes = options.takes ?? 1;
  if (!(Number.isInteger(takes) && takes >= 1 && takes <= 6)) throw new Error("--takes is 1 to 6.");
  type Look = { look: { face(u: string, o: object): Promise<NonNullable<ActorFile["faceView"]>>; faces(u: string, o: object, n: string[]): Promise<void> } };
  const now = path.join(folder, `${name}-face.png`);
  const view = await withLook(dir, async (page) => {
    const view = await page.evaluate((url) => (window as never as Look).look.face(url, {}), url);
    const data = (await page.evaluate("document.querySelector('#page').toDataURL('image/png')")) as string;
    await atomicWrite(now, Buffer.from(data.slice(data.indexOf(",") + 1), "base64"));
    return view;
  });
  const jobs = wanted.flatMap((f) => Array.from({ length: takes }, (_, i) => ({ ...f, prompt: `The same character, ${f.words.replace(/[.]?$/, ".")} Nothing else changes: same head, same position, same size, same style, same colours, same plain background.`, seed: seed + i, out: path.join(folder, `${name}-${f.name}-${seed + i}.png`) })));
  await draw({ jobs: jobs.map(({ prompt, seed, out }) => ({ prompt, seed, out })), images: [now], width: 1024, height: 1024 }, say);
  if (takes > 1) {
    const look = await withLab({}, async (lab) => await board(lab, [{ name: "now", file: now }, ...jobs.map((j) => ({ name: `${j.name} ${j.seed}`, file: j.out }))]));
    const file = path.join(folder, `${name}-faces.jpg`);
    await atomicWrite(file, look);
    return { actor: name, takes: jobs.map((j) => ({ face: j.name, seed: j.seed })), image: file, next: "Run again with --takes 1 and the --seed that you like, for each face." };
  }
  await ensureRealFolders(dir, `scenes/actors/${name}-faces`);
  const made = await withLab({}, async (lab) => {
    const out = [];
    for (const j of jobs) {
      const { png, changed } = await fitChange(lab, now, j.out, { x: 0, y: 0, width: 1024, height: 1024 }, { onlyChanged: true, feather: 8 });
      const src = `${name}-faces/${j.name}.png`;
      await atomicWrite(path.join(dir, "scenes/actors", src), png);
      out.push({ name: j.name, src, changedPercent: changed });
    }
    return out;
  });
  const faces = [...(about.faces ?? []).filter((f) => !made.some((m) => m.name === f.name)), ...made.map(({ name, src }) => ({ name, src }))];
  await writeJson(path.join(dir, "scenes/actors", `${name}.json`), { ...about, faces, faceView: view });
  const image = await withLook(dir, async (page) => {
    await page.evaluate(([url, names]) => (window as never as Look).look.faces(url as string, {}, names as string[]), [url, faces.map((f) => f.name)] as const);
    return await picture(dir, page, `${name}-faces`);
  });
  return { actor: name, faces: made, image, use: `hero.face = "${made[0]!.name}", or a mix: { ${made.map((m) => `${m.name}: 1`).slice(0, 2).join(", ")} }` };
}
