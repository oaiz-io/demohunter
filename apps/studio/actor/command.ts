import { readFile } from "node:fs/promises";
import path from "node:path";
import { LAB_TOOLS, freshly, isLabTool, labAdd, labList, labRemove, labRun, labUnsupported } from "../lab.js";
import { board, draw, drawFolder } from "../image/draw.js";
import { withLab } from "../image/runner.js";
import { atomicWrite, ensureIgnoredFolder, ensureRealFolders } from "../storage.js";
import { addActor, addStandIn, checkName, lookActor, lookModels } from "./actor.js";
import { readGlb, skeletonOf } from "./glb.js";
import { makeMotion } from "./motion.js";

export const actorHelp = `bun run studio actor <project-dir> make <name> --from <picture.png> [--back <picture.png>]
    [--height 1.7] [--takes 3] [--seed 1] [--triangles 60000]
    A picture of one whole figure → a 3D model with a skeleton that turns, walks
    and acts: scenes/actors/<name>.glb. --back is the same figure from behind. With
    more than one take you get the models in one picture; then choose:
bun run studio actor <project-dir> make <name> --choose <seed>
    Needs the lab tools model and rig.
bun run studio actor <project-dir> stand <name> --from <picture.png> [--words "..."]
    [--takes 3] [--seed 1] [--view back]   First, when the figure sits, holds things
    or stands on something: draw it again, whole, standing with free arms. Then draw
    the best take from behind (--from <that take> --view back), and give both to
    make. Needs the lab tool draw.
bun run studio actor <project-dir> add <name> --model <file.glb> [--height <m>] [--turn <degrees>]
    Your own model. Without a skeleton it gets one (lab tool rig).
bun run studio actor <project-dir> stand-in <name> [--height 1.75] [--heads 7]
    [--skin #rrggbb] [--top #rrggbb] [--bottom #rrggbb]   A plain figure: to block a
    scene and to look at motions. Needs no lab tool.
bun run studio actor <project-dir> look <name>   All sides, with its joints.
bun run studio actor <project-dir> faces <name> --faces "blink=both eyes closed; happy=a big smile"
    [--takes 1] [--seed 1]   Draw states of its face; a scene mixes them.
    Needs the lab tool draw.
bun run studio actor <project-dir> bake <name> --motions a,b [--output <file.glb>]
    Actor and motions in one .glb, for Blender and other programs.
    Scenes play actors with kit/actor.js.`;
export const motionHelp = `bun run studio motion <project-dir> <name> --text "<phrase>; <phrase>" [--seconds 3,2]
    [--path "0:0,0 2:0,1.5 4:1,2,90"] [--takes 3] [--seed 1] [--start other@end]
    [--end other@0] [--actor <name>]   Words → human motion for any actor. One plain
    action in each phrase. --path: seconds:x,z[,facing] in metres and degrees.
    --actor: that actor plays the takes in one picture. Needs the lab tool motion.
bun run studio motion <project-dir> <name> --choose <take>   Keep a take:
    scenes/actors/motions/<name>.json.
bun run studio motion <project-dir> <name> --from <file.glb> [--actor <name>]
    Take the animations out of a file (Mixamo, Quaternius, your own).`;
export const labHelp = `bun run studio lab [add|remove <${LAB_TOOLS.join("|")}>]
    Optional local AI tools (Mac with Apple silicon). Without words: what there is,
    its size and licence. Each one installs once, in a folder of its own.`;

/** `--name value` pairs, `--name` alone, and the words between them. */
export function readArguments(args: string[], values: string[], switches: string[] = []) {
  const words: string[] = [], flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!, name = a.slice(2);
    if (!a.startsWith("--")) { words.push(a); continue; }
    if (switches.includes(name)) { flags[name] = "true"; continue; }
    const value = args[i + 1];
    if (!values.includes(name)) throw new Error(`Unknown flag ${a}. Flags: ${[...values, ...switches].map((v) => `--${v}`).join(", ")}.`);
    if (value === undefined || value.startsWith("--")) throw new Error(`${a} needs a value.`);
    flags[name] = value; i++;
  }
  const number = (name: string) => {
    if (flags[name] === undefined) return undefined;
    const n = Number(flags[name]);
    if (!Number.isFinite(n)) throw new Error(`--${name} needs a number.`);
    return n;
  };
  return { words, flags, number };
}
type Say = (message: string) => void;

export async function labCommand(args: string[], say: Say): Promise<unknown> {
  const [what, tool] = args;
  if (!what || what === "list") return { ...(labUnsupported() ? { note: labUnsupported() } : {}), tools: await labList() };
  if (!["add", "remove"].includes(what) || !isLabTool(tool) || args.length > 2) throw new Error(labHelp);
  return what === "add" ? await labAdd(tool, say) : await labRemove(tool);
}
export async function motionCommand(args: string[], say: Say): Promise<unknown> {
  const { words, flags, number } = readArguments(args, ["text", "seconds", "path", "takes", "seed", "start", "end", "actor", "choose", "from"]);
  if (words.length !== 2) throw new Error(motionHelp);
  return await makeMotion(words[0]!, words[1]!, { ...flags, takes: number("takes"), seed: number("seed"), choose: number("choose"), onProgress: say });
}

/** Skeleton for a model that has none. */
async function rigged(dir: string, name: string, file: string, say: Say, seed = 1): Promise<{ data: Buffer; seed?: number }> {
  const data = await readFile(file).catch(() => { throw new Error(`No file at ${file}.`); });
  if (skeletonOf(readGlb(data, path.basename(file))).length) return { data };
  await ensureIgnoredFolder(dir, ".studio");
  const out = path.resolve(await ensureRealFolders(dir, ".studio/actors"), `${name}-rig.glb`);
  const [took] = await freshly([out], ([made]) => labRun<{ seed: number }>("rig", { model: path.resolve(file), out: made, seeds: [seed, seed + 1, seed + 2] }, say));
  return { data: await readFile(out), seed: took?.seed };
}

export async function actorCommand(args: string[], say: Say): Promise<unknown> {
  const { words, flags, number } = readArguments(args, ["from", "model", "height", "turn", "seed", "takes", "triangles", "heads", "skin", "top", "bottom", "motions", "output", "look", "faces", "words", "back", "choose", "view"]);
  const [dir, what, name] = words;
  if (!dir || !what || !name || words.length > 3) throw new Error(actorHelp);
  checkName(name, "An actor");
  const height = number("height"), seed = number("seed") ?? 1;
  if (what === "stand-in") {
    const made = await addStandIn(dir, name, { height, heads: number("heads"), ...Object.fromEntries(["skin", "top", "bottom"].flatMap((k) => (flags[k] ? [[k, flags[k]]] : []))) });
    return { ...made, ...(await lookActor(dir, name)) };
  }
  if (what === "add") {
    if (!flags.model) throw new Error("--model is the .glb file.");
    const { data } = await rigged(dir, name, flags.model, say, seed);
    return { ...(await addActor(dir, name, data, { height, turn: number("turn"), from: { model: path.basename(flags.model) } })), ...(await lookActor(dir, name)) };
  }
  if (what === "look") return await lookActor(dir, name, flags.look);
  if (what === "faces") return await (await import("./faces.js")).makeFaces(dir, name, flags.faces ?? "", { seed: number("seed"), takes: number("takes") }, say);
  if (what === "bake") return await (await import("./bake.js")).bakeActor(dir, name, (flags.motions ?? "").split(",").map((m) => m.trim()).filter(Boolean), flags.output);
  if (what === "stand") {
    if (!flags.from) throw new Error("--from is a picture of the figure.");
    return await standing(dir, name, path.resolve(flags.from), { words: flags.words, takes: number("takes"), seed, view: flags.view }, say);
  }
  if (what === "make") {
    await ensureIgnoredFolder(dir, ".studio");
    const folder = path.resolve(await ensureRealFolders(dir, ".studio/actors")), take = (n: number) => path.join(folder, `${name}-${n}.glb`);
    const finish = async (chosen: number, { height: tall, turn, ...about }: { height?: number; turn?: number; [key: string]: unknown }) => {
      const had = (JSON.parse(await readFile(path.join(dir, "scenes/actors", `${name}.json`), "utf8").catch(() => "{}")) as { faces?: string[] }).faces?.length;
      const rig = await rigged(dir, name, take(chosen), say);
      return { ...(had ? { note: `The faces of the earlier ${name} do not fit this model. Make them again: studio actor <dir> faces ${name} --faces "…"` } : {}), ...(await addActor(dir, name, rig.data, { height: height ?? tall, turn: number("turn") ?? turn, from: { ...about, seed: chosen } })), ...(await lookActor(dir, name)) };
    };
    const chosen = number("choose"), notes = path.join(folder, `${name}-takes.json`);
    if (chosen !== undefined) return await finish(chosen, JSON.parse(await readFile(notes, "utf8").catch(() => { throw new Error(`${name} has no takes yet. Make them with --from <picture>.`); })) as object as Record<string, unknown>);
    if (!flags.from) throw new Error("--from is a picture of one whole figure.");
    const takes = number("takes") ?? 1, seeds = Array.from({ length: takes }, (_, i) => seed + i), picture = path.resolve(flags.from), back = flags.back && path.resolve(flags.back);
    if (!(Number.isInteger(takes) && takes >= 1 && takes <= 6)) throw new Error("--takes is 1 to 6.");
    for (const file of [picture, back]) if (file) await readFile(file).catch(() => { throw new Error(`No picture at ${file}.`); });
    const made = await freshly(seeds.map(take), (outs) => labRun<{ seed: number; fits: number[] }>("model", { image: picture, ...(back ? { back } : {}), seeds, out: outs, faces: number("triangles") }, say));
    const about = { picture: path.basename(picture), ...(back ? { back: path.basename(back) } : {}), ...(height ? { height } : {}), ...(number("turn") === undefined ? {} : { turn: number("turn") }) };
    await atomicWrite(notes, JSON.stringify(about));
    if (takes === 1) return await finish(seed, about);
    const image = await lookModels(dir, Object.fromEntries(seeds.map((n) => [`seed ${n}`, take(n)])), `${name}-takes`);
    return { takes: made.map(({ seed, fits }) => ({ seed, outlineError: fits })), image, next: `studio actor <dir> make ${name} --choose <seed>` };
  }
  throw new Error(actorHelp);
}

/** The figure of a picture, drawn again as the model maker needs it. */
async function standing(dir: string, name: string, picture: string, options: { words?: string; takes?: number; seed: number; view?: string }, say: Say) {
  await readFile(picture).catch(() => { throw new Error(`No picture at ${picture}.`); });
  const takes = options.takes ?? 3, folder = await drawFolder(dir);
  if (!(Number.isInteger(takes) && takes >= 1 && takes <= 6)) throw new Error("--takes is 1 to 6.");
  if (options.view && !["front", "back"].includes(options.view)) throw new Error("--view is front or back.");
  const behind = options.view === "back", as = behind ? "back" : "stand", words = options.words ? `${options.words.replace(/[.]?$/, ".")} ` : "";
  const prompt = behind ? `The same character seen exactly from behind: the back of the head, the back of the clothes, the heels. No face is visible. Same size and place in the picture, same standing pose with both arms diagonally down and the legs a little apart. Same clothes, same colours and same pattern, same style and material. ${words}Plain light grey background, soft even light, no shadow.` : `Full body view of the same character, from head to shoes, standing upright and facing the viewer. Both arms are straight and point diagonally down, away from the body, with empty open hands. The legs are a little apart and both feet stand flat. Same face, same clothes, same colours and same pattern, same style and material. ${words}No base, no pedestal, nothing behind the figure. Plain light grey background, soft even light, no shadow.`;
  const jobs = Array.from({ length: takes }, (_, i) => ({ prompt, seed: options.seed + i, out: path.join(folder, `${name}-${as}-${options.seed + i}.png`) }));
  await draw({ jobs, images: [picture], width: 832, height: 1248 }, say);
  const file = path.join(folder, `${name}-${as}.jpg`);
  await atomicWrite(file, await withLab({}, async (lab) => await board(lab, jobs.map((j) => ({ name: `seed ${j.seed}`, file: j.out })))));
  return { takes: jobs.map((j) => ({ seed: j.seed, file: j.out })), image: file, next: behind ? `studio actor <dir> make ${name} --from <front file> --back <the best file>` : `studio actor <dir> make ${name} --from <the best file>` };
}
