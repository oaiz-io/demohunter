import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  atomicWrite,
  ensureIgnoredFolder,
  ensureRealFolders,
  loadBundle,
  readProjectFile,
  withProjectLock,
  writeJson,
} from "../storage.js";
import { ensureModel, type ModelName } from "./models.js";
import { withLab, type Lab } from "./runner.js";
import { board, draw, drawFolder, drawSize, fitChange } from "./draw.js";

/**
 * `studio image`: prepare still pictures for the picture stage
 * (scenes/kit/stage.js). A picture is a folder, scenes/images/<name>/:
 *   picture.json   size, colours, and where every part sits in the picture
 *   picture.<ext>  the picture
 *   parts/<part>.png   cut-out parts, trimmed, with clean edges
 *   plates/<plate>.jpg the picture without some parts
 *   depth.png      estimated depth (white is near)
 */
const NAME = /^[a-z0-9][a-z0-9-]{0,60}$/;
const box = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});
/** A file inside the picture's own folder; a shared project cannot point out. */
const inFolder = z
  .string()
  .regex(/^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/, "must be a file inside the picture's folder");
export const pictureSchema = z.object({
  format: z.literal("demohunter.picture"),
  version: z.literal(1),
  name: z.string().regex(NAME),
  src: inFolder,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  credit: z.string().optional(),
  palette: z.array(z.object({ hex: z.string(), share: z.number() })),
  parts: z.array(
    box.extend({
      name: z.string().regex(NAME),
      src: inFolder,
      /** The selection, so the part can be cut again. */
      how: z.record(z.string(), z.unknown()).optional(),
    }),
  ),
  plates: z.array(
    z.object({
      name: z.string().regex(NAME),
      src: inFolder,
      without: z.array(z.string()),
    }),
  ),
  depth: inFolder.optional(),
});
export type Picture = z.infer<typeof pictureSchema>;
type Box = z.infer<typeof box>;
type Point = [number, number];

export type CutOptions = {
  boxes?: Box[];
  points?: Point[];
  avoid?: Point[];
  polygons?: Point[][];
  add?: Point[][];
  erase?: Point[][];
  colours?: string[];
  /** Colours of the ground to take out of the part again. */
  drop?: string[];
  tolerance?: number;
  dark?: number;
  light?: number;
  level?: "small" | "large";
  edge?: "sharp" | "smooth" | "keep";
  grow?: number;
  feather?: number;
  specks?: boolean;
  solid?: boolean;
  /** Limits on the depth map, 0 far to 100 near. */
  near?: number;
  far?: number;
  from?: string;
  model?: boolean;
};

const folderOf = (name: string) => `scenes/images/${name}`;
const checkName = (name: string | undefined, what: string): string => {
  if (!name || !NAME.test(name))
    throw new Error(
      `Give the ${what} a name of lowercase letters, digits and hyphens (got "${name ?? ""}").`,
    );
  return name;
};
const slug = (file: string) =>
  path
    .basename(file, path.extname(file))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "picture";

export async function readPicture(dir: string, name: string): Promise<Picture> {
  checkName(name, "picture");
  let text: string;
  try {
    text = await readProjectFile(dir, `${folderOf(name)}/picture.json`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    throw new Error(`No picture "${name}" in this project. Add it: studio image <project> add <file>`);
  }
  return pictureSchema.parse(JSON.parse(text));
}
/** Several cuts can run at the same time: read, change and write as one. */
async function changePicture(dir: string, name: string, change: (p: Picture) => void) {
  return withProjectLock(dir, async () => {
    const picture = await readPicture(dir, name);
    change(picture);
    await writeJson(path.join(dir, folderOf(name), "picture.json"), pictureSchema.parse(picture));
    return picture;
  });
}
/** A file of the picture's folder, checked not to be a link. */
async function own(dir: string, name: string, src: string): Promise<string> {
  await readProjectFile(dir, `${folderOf(name)}/${src}`, null);
  return path.join(dir, folderOf(name), src);
}
function sourceOf(picture: Picture, from?: string): string {
  if (!from) return picture.src;
  const plate = picture.plates.find((p) => p.name === from);
  if (!plate)
    throw new Error(
      `No plate "${from}" of ${picture.name}. Plates: ${picture.plates.map((p) => p.name).join(", ") || "none"}.`,
    );
  return plate.src;
}
/** Pictures to look at (grids, proofs): runtime state, never in git. */
async function looks(dir: string, file: string, bytes: Uint8Array): Promise<string> {
  await ensureIgnoredFolder(dir, ".studio");
  const folder = await ensureRealFolders(dir, ".studio/looks");
  const target = path.join(folder, file);
  await atomicWrite(target, bytes);
  return target;
}
const load = (lab: Lab, file: string, key = "source", maxEdge = 0) =>
  lab.page.evaluate(
    async ([url, key, maxEdge]) => {
      const w = window as any;
      w[key as string] = await w.lab.load(url, maxEdge);
      return { width: w[key as string].width as number, height: w[key as string].height as number };
    },
    [lab.input(file), key, maxEdge] as const,
  );

const MAX_EDGE = 4096;
/** Copy pictures into the project, upright and at most 4096 px. */
export async function addPictures(
  dir: string,
  files: string[],
  options: { name?: string; credit?: string; crop?: Box } = {},
) {
  if (!files.length) throw new Error("Give at least one picture file.");
  if ((options.name || options.crop) && files.length > 1) throw new Error("--name and --crop need exactly one picture.");
  await loadBundle(dir);
  const names = files.map((f) => checkName(options.name ?? slug(f), "picture"));
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice) throw new Error(`Two pictures would be called "${twice}". Add them one by one with --name.`);
  return withLab({}, async (lab) => {
    const added = [];
    for (const [i, file] of files.entries()) {
      const name = names[i]!;
      const source = await realpath(path.resolve(file)).catch(() => {
        throw new Error(`No such picture: ${file}`);
      });
      if (await lstat(path.join(dir, folderOf(name))).catch(() => undefined))
        throw new Error(`This project already has a picture "${name}". Use --name, or remove ${folderOf(name)}/.`);
      // The crop is in the file's own pixels, so it comes before scaling down.
      let size = await load(lab, source, "source", options.crop ? 0 : MAX_EDGE);
      if (options.crop) {
        const [x, y, width, height] = [options.crop.x, options.crop.y, options.crop.width, options.crop.height].map(Math.round) as [number, number, number, number];
        if (x < 0 || y < 0 || width < 16 || height < 16 || x + width > size.width || y + height > size.height)
          throw new Error(`--crop must lie inside the picture (${size.width}x${size.height}).`);
        const k = Math.min(1, MAX_EDGE / Math.max(width, height));
        size = { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
        await lab.page.evaluate(({ x, y, width, height, size }) => {
          const w = window as any, c = new OffscreenCanvas(size.width, size.height), g = c.getContext("2d")!;
          g.imageSmoothingQuality = "high";
          g.drawImage(w.source, x, y, width, height, 0, 0, size.width, size.height);
          w.source = c;
        }, { x, y, width, height, size });
      }
      // PNG where the picture has clear areas, else JPEG without visible loss.
      const { clear, palette } = await lab.page.evaluate(async () => {
        const w = window as any, c = w.source;
        const probe = new OffscreenCanvas(Math.min(512, c.width), Math.min(512, c.height));
        const g = probe.getContext("2d")!;
        g.drawImage(c, 0, 0, probe.width, probe.height);
        const { data } = g.getImageData(0, 0, probe.width, probe.height);
        let clear = false;
        for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) { clear = true; break; }
        await w.lab.send("picture", c, clear ? "image/png" : "image/jpeg", 0.95);
        await w.lab.send("view", w.lab.view(c), "image/jpeg", 0.85);
        return { clear, palette: w.lab.palette(c) as Picture["palette"] };
      });
      const src = clear ? "picture.png" : "picture.jpg";
      const picture: Picture = pictureSchema.parse({
        format: "demohunter.picture",
        version: 1,
        name,
        src,
        ...size,
        ...(options.credit ? { credit: options.credit } : {}),
        palette,
        parts: [],
        plates: [],
      });
      const folder = await ensureRealFolders(dir, folderOf(name));
      await atomicWrite(path.join(folder, src), lab.output("picture"));
      await writeJson(path.join(folder, "picture.json"), picture);
      added.push({
        name,
        file: `${folderOf(name)}/${src}`,
        ...size,
        aspect: Math.round((size.width / size.height) * 1000) / 1000,
        palette,
        look: await looks(dir, `${name}.jpg`, lab.output("view")),
      });
    }
    return { pictures: added };
  });
}

/** A grid in source pixels over (a part of) the picture. */
export async function viewPicture(
  dir: string,
  name: string,
  options: { box?: Box; from?: string; part?: string; parts?: boolean; grid?: boolean } = {},
) {
  const picture = await readPicture(dir, name);
  const part = options.part ? picture.parts.find((p) => p.name === options.part) : undefined;
  if (options.part && !part) throw new Error(`No part "${options.part}" of ${name}. Parts: ${picture.parts.map((p) => p.name).join(", ") || "none"}.`);
  const file = await own(dir, name, sourceOf(picture, options.from));
  const partFile = part && (await own(dir, name, part.src));
  return withLab({}, async (lab) => {
    await load(lab, file);
    await lab.page.evaluate(
      async ([box, marks, grid, part]) => {
        const w = window as any;
        // One part alone, at its place, on a colour that no picture has.
        if (part) w.source = w.lab.alone(await w.lab.load(part.url), part.x, part.y, w.source.width, w.source.height);
        await w.lab.send("view", w.lab.view(w.source, box, { marks, grid }), "image/jpeg", 0.88);
      },
      [
        options.box ?? (part && inside({ x: part.x - 20, y: part.y - 20, width: part.width + 40, height: part.height + 40 }, picture)),
        options.parts ? picture.parts.map((p) => ({ x: p.x, y: p.y, width: p.width, height: p.height, label: p.name })) : [],
        options.grid ?? true,
        part && { url: lab.input(partFile!), x: part.x, y: part.y },
      ] as const,
    );
    const b = options.box;
    const tag = [name, options.from, options.part, b && `${b.x}-${b.y}-${b.width}-${b.height}`, options.parts && "parts"].filter(Boolean).join("-");
    return {
      picture: name,
      width: picture.width,
      height: picture.height,
      ...(b ? { box: b } : {}),
      look: await looks(dir, `${tag}.jpg`, lab.output("view")),
    };
  });
}

const inside = (b: Box, size: { width: number; height: number }): Box => {
  const x = Math.max(0, b.x), y = Math.max(0, b.y);
  return { x, y, width: Math.min(size.width, b.x + b.width) - x, height: Math.min(size.height, b.y + b.height) - y };
};

/** One look at every cut part, to check edges and see what there is. */
export async function viewParts(dir: string, name: string) {
  const picture = await readPicture(dir, name);
  if (!picture.parts.length) throw new Error(`Picture "${name}" has no parts yet. Cut one first.`);
  const files = await Promise.all(picture.parts.map((p) => own(dir, name, p.src)));
  return withLab({}, async (lab) => {
    await lab.page.evaluate(
      async (parts) => {
        const w = window as any;
        const all = await Promise.all(parts.map(async (p) => ({ name: p.name, canvas: await w.lab.load(p.url, 1200) })));
        await w.lab.send("parts", w.lab.board(all), "image/jpeg", 0.88);
      },
      picture.parts.map((p, i) => ({ name: p.name, url: lab.input(files[i]!) })),
    );
    return {
      picture: name,
      parts: picture.parts.map(({ name, x, y, width, height }) => ({ name, x, y, width, height })),
      plates: picture.plates.map(({ name, without }) => ({ name, without })),
      look: await looks(dir, `${name}-all-parts.jpg`, lab.output("parts")),
    };
  });
}

/** Cut one part out of a picture (or out of one of its plates). */
export async function cutPart(
  dir: string,
  name: string,
  part: string,
  options: CutOptions,
  onProgress?: (message: string) => void,
) {
  checkName(part, "part");
  const picture = await readPicture(dir, name);
  const prompted = !!(options.boxes?.length || options.points?.length);
  // An outline is exact by itself; a box or a point needs the model, unless a
  // colour or brightness limit makes the selection.
  const keyed = !!(options.colours?.length || options.dark !== undefined || options.light !== undefined || options.near !== undefined || options.far !== undefined);
  const model = options.model ?? (!!options.points?.length || (prompted && !options.polygons?.length && !keyed));
  if (!prompted && !options.polygons?.length && !keyed && !options.add?.length)
    throw new Error("Say what to cut: --box, --point, --outline, --colour, --dark, --light, --near or --far.");
  const outside = [...(options.points ?? []), ...(options.avoid ?? [])].find(([x, y]) => x < 0 || y < 0 || x > picture.width || y > picture.height);
  if (outside) throw new Error(`Point ${outside.join(",")} is outside the picture (${picture.width}x${picture.height}).`);
  const file = await own(dir, name, sourceOf(picture, options.from));
  const byDepth = options.near !== undefined || options.far !== undefined;
  if (byDepth && !picture.depth) throw new Error(`--near and --far need a depth map. Run: studio image <project> depth ${name}`);
  const models = model ? await ensureModel("segment", onProgress) : {};
  return withLab(models, async (lab) => {
    await load(lab, file);
    if (byDepth) await load(lab, await own(dir, name, picture.depth!), "depth");
    const result = await lab.page.evaluate(async (o) => {
      const w = window as any;
      const r = await w.lab.cut(w.source, { ...o, depth: w.depth });
      await w.lab.send("part", r.part, "image/png");
      await w.lab.send("proof", w.lab.proof(w.source, r), "image/jpeg", 0.88);
      return { x: r.x, y: r.y, width: r.width, height: r.height, share: r.share, touches: r.touches, notes: r.notes } as Box & {
        share: number;
        touches: string[];
        notes: { pieces: number; confidence?: number; choices?: { share: number; confidence: number }[][] };
      };
    }, { ...options, model });
    await ensureRealFolders(dir, `${folderOf(name)}/parts`);
    const src = `parts/${part}.png`;
    await atomicWrite(path.join(dir, folderOf(name), src), lab.output("part"));
    const { x, y, width, height } = result;
    await changePicture(dir, name, (p) => {
      const entry = { name: part, src, x, y, width, height, how: { ...options } as Record<string, unknown> };
      const index = p.parts.findIndex((q) => q.name === part);
      if (index < 0) p.parts.push(entry);
      else p.parts[index] = entry;
    });
    return {
      picture: name,
      part,
      file: `${folderOf(name)}/${src}`,
      x,
      y,
      width,
      height,
      sharePercent: result.share,
      pieces: result.notes.pieces,
      ...(result.notes.confidence !== undefined ? { confidence: result.notes.confidence, choices: result.notes.choices } : {}),
      ...((result.notes.confidence ?? 1) < 0.5
        ? { advice: "The model is not sure. Draw the box close around the thing (no wide margin), add --point on it and --not on what is wrong, or give an --outline." }
        : {}),
      ...(result.touches.length ? { cutByPictureEdge: result.touches } : {}),
      look: await looks(dir, `${name}-part-${part}.jpg`, lab.output("proof")),
    };
  });
}

/** The picture without some parts, with the holes filled. */
export async function makePlate(
  dir: string,
  name: string,
  options: { without?: string[]; as?: string; grow?: number; from?: string; model?: boolean; like?: (Box & { part?: string })[] } = {},
  onProgress?: (message: string) => void,
) {
  const picture = await readPicture(dir, name);
  const plate = checkName(options.as ?? "clean", "plate");
  const without = options.without?.length ? options.without : picture.parts.map((p) => p.name);
  if (!without.length) throw new Error("Cut at least one part first; the plate is the picture without it.");
  const parts = without.map((n) => {
    const part = picture.parts.find((p) => p.name === n);
    if (!part) throw new Error(`No part "${n}" of ${name}. Parts: ${picture.parts.map((p) => p.name).join(", ") || "none"}.`);
    return part;
  });
  const like = options.like ?? [];
  for (const b of like) {
    if (b.part && !without.includes(b.part))
      throw new Error(`--like ${b.part}: that part is not removed here. Removed: ${without.join(", ")}.`);
    if (b.x < 0 || b.y < 0 || b.x + b.width > picture.width || b.y + b.height > picture.height)
      throw new Error(`--like must lie inside the picture (${picture.width}x${picture.height}).`);
  }
  // Holes with a `like` area do not use the model; load it only for the others.
  const useModel = (options.model ?? true) && !like.some((b) => !b.part) && without.some((n) => !like.some((b) => b.part === n));
  const file = await own(dir, name, sourceOf(picture, options.from));
  const partFiles = await Promise.all(parts.map((p) => own(dir, name, p.src)));
  const models = useModel ? await ensureModel("fill", onProgress) : {};
  onProgress?.("Filling the picture behind the parts");
  // A picture with clear areas keeps them.
  const png = /\.png$/.test(sourceOf(picture, options.from));
  return withLab(models, async (lab) => {
    await load(lab, file);
    const result = await lab.page.evaluate(
      async ([parts, grow, model, like, png]) => {
        const w = window as any;
        const loaded = await Promise.all(parts.map(async (p) => ({ canvas: await w.lab.load(p.url), x: p.x, y: p.y, name: p.name })));
        const r = await w.lab.plate(w.source, loaded, { grow, model, like });
        await w.lab.send("plate", r.plate, png ? "image/png" : "image/jpeg", 0.95);
        await w.lab.send("view", w.lab.view(r.plate, undefined, { grid: false }), "image/jpeg", 0.88);
        return { regions: r.regions as number, share: r.share as number };
      },
      [
        parts.map((p, i) => ({ url: lab.input(partFiles[i]!), x: p.x, y: p.y, name: p.name })),
        options.grow ?? Math.max(4, Math.round(Math.max(picture.width, picture.height) * 0.003)),
        useModel,
        like,
        png,
      ] as const,
    );
    await ensureRealFolders(dir, `${folderOf(name)}/plates`);
    const src = `plates/${plate}.${png ? "png" : "jpg"}`;
    await atomicWrite(path.join(dir, folderOf(name), src), lab.output("plate"));
    await changePicture(dir, name, (p) => {
      const entry = { name: plate, src, without };
      const index = p.plates.findIndex((q) => q.name === plate);
      if (index < 0) p.plates.push(entry);
      else p.plates[index] = entry;
    });
    return {
      picture: name,
      plate,
      file: `${folderOf(name)}/${src}`,
      without,
      filledPercent: result.share,
      regions: result.regions,
      look: await looks(dir, `${name}-plate-${plate}.jpg`, lab.output("view")),
    };
  });
}

/** Estimate a depth map for relief and in-picture parallax. */
export async function makeDepth(dir: string, name: string, onProgress?: (message: string) => void) {
  const picture = await readPicture(dir, name);
  const file = await own(dir, name, picture.src);
  const models = await ensureModel("depth", onProgress);
  return withLab(models, async (lab) => {
    await load(lab, file);
    await lab.page.evaluate(async () => {
      const w = window as any;
      await w.lab.send("depth", await w.lab.depth(w.source), "image/png");
    });
    await atomicWrite(path.join(dir, folderOf(name), "depth.png"), lab.output("depth"));
    await changePicture(dir, name, (p) => {
      p.depth = "depth.png";
    });
    return {
      picture: name,
      file: `${folderOf(name)}/depth.png`,
      look: await looks(dir, `${name}-depth.png`, lab.output("depth")),
    };
  });
}

const sizeOf = (text: string) => {
  const m = /^(\d{2,4})x(\d{2,4})$/.exec(text);
  if (!m) throw new Error("--size is WIDTHxHEIGHT.");
  return { width: Number(m[1]), height: Number(m[2]) };
};
const takesOf = (takes: number | undefined, seed: number | undefined) => {
  const count = takes ?? 1, first = seed ?? 1;
  if (!(Number.isInteger(count) && count >= 1 && count <= 8)) throw new Error("--takes is 1 to 8.");
  if (!(Number.isInteger(first) && first >= 0)) throw new Error("--seed is a whole number.");
  return Array.from({ length: count }, (_, i) => first + i);
};

/** Draw a new picture from words, with other pictures as models (lab tool "draw"). */
export async function drawPicture(
  dir: string,
  name: string,
  options: { words?: string; like?: string[]; size?: string; takes?: number; seed?: number },
  onProgress?: (message: string) => void,
) {
  checkName(name, "picture");
  if (!options.words?.trim()) throw new Error("--words says what to draw.");
  if (await lstat(path.join(dir, folderOf(name))).catch(() => undefined)) throw new Error(`This project already has a picture "${name}".`);
  const like = options.like ?? [];
  if (like.length > 4) throw new Error("--like takes at most four pictures.");
  let shape = options.size ? sizeOf(options.size) : undefined;
  const images = await Promise.all(like.map(async (l) => {
    if (!NAME.test(l)) return await realpath(path.resolve(l)).catch(() => { throw new Error(`No such picture: ${l}`); });
    const p = await readPicture(dir, l);
    shape ??= { width: p.width, height: p.height };
    return await own(dir, l, p.src);
  }));
  const { width, height } = drawSize(shape?.width ?? 1536, shape?.height ?? 1024), seeds = takesOf(options.takes, options.seed), folder = await drawFolder(dir);
  const jobs = seeds.map((seed) => ({ prompt: options.words!, seed, out: path.join(folder, `${name}-${seed}.png`) }));
  await draw({ jobs, images, width, height }, onProgress);
  if (seeds.length === 1) return await addPictures(dir, [jobs[0]!.out], { name, credit: "Drawn with FLUX.2 klein 4B" });
  const look = await withLab({}, async (lab) => await looks(dir, `${name}-takes.jpg`, await board(lab, jobs.map((j) => ({ name: `seed ${j.seed}`, file: j.out })))));
  return { takes: jobs.map((j) => ({ seed: j.seed, file: j.out })), look, next: `Keep one: studio image <dir> add <file> --name ${name}` };
}

/** Change one place of a picture and keep it as a part that fits exactly: closed eyes, an open mouth, another hand. */
export async function swapPart(
  dir: string,
  name: string,
  part: string,
  options: { box?: Box; words?: string; from?: string; takes?: number; seed?: number; onlyChanged?: boolean; feather?: number },
  onProgress?: (message: string) => void,
) {
  checkName(part, "part");
  const picture = await readPicture(dir, name), { box } = options;
  if (!box) throw new Error("--box says which place to change.");
  if (!options.words?.trim()) throw new Error('--words says what is different there: "her eyes are closed".');
  if (box.x < 0 || box.y < 0 || box.x + box.width > picture.width || box.y + box.height > picture.height) throw new Error(`--box must lie inside the picture (${picture.width}x${picture.height}).`);
  // The model needs to see what is around it.
  const room = Math.max(box.width, box.height) * 0.9, wide = Math.max(box.width + room * 2, 320), high = Math.max(box.height + room * 2, 320);
  const around = inside({ x: Math.round(box.x + box.width / 2 - wide / 2), y: Math.round(box.y + box.height / 2 - high / 2), width: Math.round(wide), height: Math.round(high) }, picture);
  const { width, height } = drawSize(around.width, around.height), seeds = takesOf(options.takes, options.seed), folder = await drawFolder(dir), file = await own(dir, name, sourceOf(picture, options.from));
  const crop = path.join(folder, `${name}-${part}-now.png`);
  await withLab({}, async (lab) => {
    await load(lab, file);
    await lab.page.evaluate(async ([a, width, height]) => {
      const w = window as any, c = new OffscreenCanvas(width, height), g = c.getContext("2d")!;
      g.imageSmoothingQuality = "high"; g.drawImage(w.source, a.x, a.y, a.width, a.height, 0, 0, width, height);
      await w.lab.send("crop", c, "image/png");
    }, [around, width, height] as const);
    await atomicWrite(crop, lab.output("crop"));
  });
  const jobs = seeds.map((seed) => ({ prompt: `${options.words!.trim().replace(/[.]?$/, ".")} Everything else stays exactly the same: same place, same size, same style, same colours, same light.`, seed, out: path.join(folder, `${name}-${part}-${seed}.png`) }));
  await draw({ jobs, images: [crop], width, height }, onProgress);
  const kx = width / around.width, ky = height / around.height, keep = { x: (box.x - around.x) * kx, y: (box.y - around.y) * ky, width: box.width * kx, height: box.height * ky };
  return await withLab({}, async (lab) => {
    const made: { seed: number; name: string; png: Buffer; slipped: [number, number]; changed: number }[] = [];
    for (const [i, job] of jobs.entries()) made.push({ seed: seeds[i]!, name: seeds.length > 1 ? `${part}-${seeds[i]}` : part, ...(await fitChange(lab, crop, job.out, keep, options)) });
    await ensureRealFolders(dir, `${folderOf(name)}/parts`);
    for (const m of made) await atomicWrite(path.join(dir, folderOf(name), `parts/${m.name}.png`), m.png);
    await changePicture(dir, name, (p) => {
      for (const m of made) {
        const entry = { name: m.name, src: `parts/${m.name}.png`, ...box, how: { swap: options.words, seed: m.seed, from: options.from } as Record<string, unknown> };
        const index = p.parts.findIndex((q) => q.name === m.name);
        if (index < 0) p.parts.push(entry); else p.parts[index] = entry;
      }
    });
    // Before and after, in place.
    await load(lab, crop);
    await lab.page.evaluate(async ([parts, keep]) => {
      const w = window as any, all = [{ name: "now", canvas: w.source }];
      for (const p of parts) { const c = new OffscreenCanvas(w.source.width, w.source.height), g = c.getContext("2d")!; g.drawImage(w.source, 0, 0); g.drawImage(await w.lab.load(p.url), keep.x, keep.y, keep.width, keep.height); all.push({ name: p.name, canvas: c }); }
      await w.lab.send("board", w.lab.board(all), "image/jpeg", 0.9);
    }, [await Promise.all(made.map(async (m) => ({ name: m.name, url: lab.input(await own(dir, name, `parts/${m.name}.png`)) }))), keep] as const);
    return { picture: name, parts: made.map(({ name, seed, slipped, changed }) => ({ name, seed, slippedPx: slipped, changedPercent: changed })), box, look: await looks(dir, `${name}-swap-${part}.jpg`, lab.output("board")) };
  });
}

/* ---------- command line ---------- */
export const imageHelp = `bun run studio image <project-dir> <action> …   Prepare pictures for a film
  add <file…> [--name <name>] [--crop x,y,w,h] [--credit "<source and licence>"]
  view <picture> [--box x,y,w,h] [--from <plate>] [--parts | --part <part>] [--no-grid]
      A look at the picture with a grid in source pixels: read positions here.
      --part: that part alone on magenta; with --box you see its edge close.
  cut <picture> <part> [--box x,y,w,h]… [--point x,y]… [--not x,y]…
      [--outline "x,y x,y …"]… [--add "x,y …"]… [--erase "x,y …"]…
      [--colour #rrggbb]… [--drop #rrggbb]… [--tolerance 12] [--dark 50] [--light 70]
      [--near 40] [--far 60]
      [--level small|large] [--grow px] [--feather px] [--edge sharp|smooth|keep]
      [--solid] [--specks] [--from <plate>] [--model|--no-model]
      Box and points use a local model (SAM 2.1); outlines, colours and
      brightness (0–100) do not. Several boxes make one part.
      --drop takes a colour out again: the plain ground that shows through a handle
      or between two legs.
      --near and --far select on the depth map (0 far, 100 near): land from sky.
      --solid fills what the part encloses (a drawn thing cut as its line only).
  parts <picture>   One look at every part cut so far.
  plate <picture> [--without part,part] [--as <name>] [--from <plate>] [--grow px] [--no-model]
        [--like [part:]x,y,w,h]…
      The picture without those parts (default: all), holes filled.
      --like: copy the filling only from this area (a patch came out as sky,
      but it must be water: point at good water). With a part name it is for
      the hole of that part only: --like dog:10,20,300,200.
  depth <picture>   Estimated depth map, white is near.
  draw <new-picture> --words "…" [--like picture-or-file]… [--size WxH] [--takes 1] [--seed 1]
      A new picture from words, and up to four pictures to follow: the same figure in
      another pose, from the side, a wider place. Needs the lab tool draw.
  swap <picture> <part> --box x,y,w,h --words "her eyes are closed" [--from <plate>]
       [--takes 1] [--seed 1] [--only-changed] [--feather px]
      The same place drawn again with one thing different, as a part that fits on the
      picture exactly: blinks, mouths, another hand. Fade between it and the picture.
      --only-changed keeps just what is different. Needs the lab tool draw.`;

const numbers = (text: string, count: number, flag: string): number[] => {
  const list = text.trim().split(/[\s,]+/).map(Number);
  if (list.length !== count || list.some((n) => !Number.isFinite(n)))
    throw new Error(`${flag} needs ${count} numbers separated by commas (got "${text}").`);
  return list;
};
const polygonOf = (text: string, flag: string): Point[] => {
  const points = text.trim().split(/[\s;]+/).map((pair) => numbers(pair, 2, flag) as Point);
  if (points.length < 3) throw new Error(`${flag} needs at least 3 points: "x,y x,y x,y".`);
  return points;
};

export async function imageCommand(
  args: string[],
  onProgress: (message: string) => void = () => {},
): Promise<unknown> {
  const switches = ["--parts", "--no-grid", "--specks", "--solid", "--model", "--no-model", "--only-changed"];
  const valued = ["--words", "--size", "--takes", "--seed", "--name", "--part", "--credit", "--crop", "--box", "--from", "--point", "--not", "--outline", "--add", "--erase", "--colour", "--color", "--drop", "--tolerance", "--dark", "--light", "--near", "--far", "--level", "--grow", "--feather", "--edge", "--without", "--as", "--like"];
  const positions: string[] = [];
  const flags = new Map<string, string[]>();
  for (let i = 0; i < args.length; i++) {
    const value = args[i]!;
    if (!value.startsWith("--")) positions.push(value);
    else if (switches.includes(value)) flags.set(value, ["true"]);
    else if (valued.includes(value) && args[i + 1] !== undefined && !args[i + 1]!.startsWith("--"))
      flags.set(value, [...(flags.get(value) ?? []), args[++i]!]);
    else throw new Error(`Unknown or incomplete flag: ${value}\n\n${imageHelp}`);
  }
  const [project, action, picture, part] = positions;
  if (!project || !action) throw new Error(imageHelp);
  const dir = path.resolve(project);
  await loadBundle(dir);
  const all = (flag: string) => flags.get(flag) ?? [];
  const one = (flag: string) => flags.get(flag)?.at(-1);
  const number = (flag: string) => {
    const text = one(flag);
    return text === undefined ? undefined : numbers(text, 1, flag)[0]!;
  };
  const toBox = (text: string): Box => {
    const [x, y, width, height] = numbers(text, 4, "--box") as [number, number, number, number];
    if (width <= 0 || height <= 0) throw new Error("--box is x,y,width,height with a positive size.");
    return { x, y, width, height };
  };
  const model = flags.has("--no-model") ? false : flags.has("--model") ? true : undefined;
  const pick = <T extends string>(flag: string, choices: readonly T[]): T | undefined => {
    const value = one(flag);
    if (value !== undefined && !choices.includes(value as T)) throw new Error(`${flag} is one of ${choices.join(", ")}.`);
    return value as T | undefined;
  };
  if (action === "add") return addPictures(dir, positions.slice(2), { name: one("--name"), credit: one("--credit"), crop: one("--crop") ? toBox(one("--crop")!) : undefined });
  if (positions.length > (["cut", "swap"].includes(action) ? 4 : 3)) throw new Error(`Too many arguments.\n\n${imageHelp}`);
  if (!picture) throw new Error(`Which picture?\n\n${imageHelp}`);
  if (action === "view")
    return viewPicture(dir, picture, {
      box: one("--box") ? toBox(one("--box")!) : undefined,
      from: one("--from"),
      part: one("--part"),
      parts: flags.has("--parts"),
      grid: !flags.has("--no-grid"),
    });
  if (action === "draw") return drawPicture(dir, picture, { words: one("--words"), like: all("--like"), size: one("--size"), takes: number("--takes"), seed: number("--seed") }, onProgress);
  if (action === "swap")
    return swapPart(dir, picture, part ?? "", { box: one("--box") ? toBox(one("--box")!) : undefined, words: one("--words"), from: one("--from"), takes: number("--takes"), seed: number("--seed"), onlyChanged: flags.has("--only-changed"), feather: number("--feather") }, onProgress);
  if (action === "parts") return viewParts(dir, picture);
  if (action === "cut")
    return cutPart(
      dir,
      picture,
      part ?? "",
      {
        boxes: all("--box").map(toBox),
        points: all("--point").map((t) => numbers(t, 2, "--point") as Point),
        avoid: all("--not").map((t) => numbers(t, 2, "--not") as Point),
        polygons: all("--outline").map((t) => polygonOf(t, "--outline")),
        add: all("--add").map((t) => polygonOf(t, "--add")),
        erase: all("--erase").map((t) => polygonOf(t, "--erase")),
        colours: [...all("--colour"), ...all("--color")],
        drop: all("--drop"),
        tolerance: number("--tolerance"),
        dark: number("--dark"),
        light: number("--light"),
        near: number("--near"),
        far: number("--far"),
        level: pick("--level", ["small", "large"] as const),
        edge: pick("--edge", ["sharp", "smooth", "keep"] as const),
        grow: number("--grow"),
        feather: number("--feather"),
        specks: flags.has("--specks") || undefined,
        solid: flags.has("--solid") || undefined,
        from: one("--from"),
        model,
      },
      onProgress,
    );
  if (action === "plate")
    return makePlate(
      dir,
      picture,
      {
        without: one("--without")?.split(",").map((s) => s.trim()).filter(Boolean),
        as: one("--as"),
        grow: number("--grow"),
        from: one("--from"),
        model,
        like: all("--like").map((text) => {
          const [, part, box] = /^(?:([^:]*):)?(.*)$/s.exec(text)!;
          return { ...toBox(box!), ...(part === undefined ? {} : { part: checkName(part.trim(), "part") }) };
        }),
      },
      onProgress,
    );
  if (action === "depth") return makeDepth(dir, picture, onProgress);
  throw new Error(`Unknown action: ${action}\n\n${imageHelp}`);
}
export type { ModelName };
