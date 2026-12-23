import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, lstat, mkdir, mkdtemp, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { modelFolder } from "./image/models.js";
import { childEnv, errorOf, run, tied } from "./shot.js";
import { acquireLock, atomicWrite } from "./storage.js";

/**
 * The lab: optional local AI tools, each one a separate program with its own
 * Python environment, source at a fixed commit and weights with a fixed
 * SHA-256. `studio lab add <tool>` installs one; nothing downloads by itself
 * and nothing is sent anywhere. A tool reads a request file and writes plain
 * files (.glb, .png, .json, .wav) into the project, so a film never needs the
 * lab again after they are made.
 */
export interface Weight { to: string; url: string; bytes: number; sha256: string }
export const LAB_TOOLS = ["motion", "rig", "model", "draw", "sound"] as const;
export type LabTool = (typeof LAB_TOOLS)[number];
interface Spec {
  title: string;
  does: string;
  licence: string;
  /** Works on Linux with an NVIDIA GPU too; not only on a Mac. */
  nvidia?: boolean;
  sources: { url: string; commit: string; to: string }[];
  /** After the packages: more commands in the tool's folder. {python} is its own; {lab} is Studio's lab folder. */
  after?: string[][];
}

const INDEX = "https://pypi.org/simple";
export const LAB: Record<LabTool, Spec> = {
  motion: {
    title: "Kimodo SOMA 1.2 (NVIDIA), with a small open text encoder",
    does: "Words, a path and poses → human motion that any actor can play.",
    licence: "NVIDIA Open Model License (commercial use allowed); encoder Apache-2.0",
    nvidia: true,
    sources: [
      { url: "https://github.com/nv-tlabs/kimodo", commit: "e1c219c99b4b94ba48be1fb6a1cbc64ecee4c954", to: "kimodo" },
      { url: "https://github.com/ubaada/kimodo-qwen-adapter", commit: "9d78389a1478e1e622adf80adf9448e449cb5973", to: "adapter" },
    ],
  },
  rig: {
    title: "SkinTokens (VAST)",
    does: "A 3D model → the same model with a skeleton.",
    licence: "MIT",
    nvidia: true,
    sources: [{ url: "https://github.com/VAST-AI-Research/SkinTokens", commit: "273b691d35989d71cd17ff2895fdc735097b92d1", to: "skintokens" }],
  },
  model: {
    title: "TRELLIS.2 4B (Microsoft)",
    does: "A picture of one thing or figure → a 3D model with colours.",
    licence: "MIT (also its cut-out model BiRefNet); its picture encoder has the Meta DINOv3 License (commercial use allowed) and comes from a copy, camenduru/dinov3-vitl16-pretrain-lvd1689m; the Python package easydict has the LGPL-3.0",
    sources: [
      { url: "https://github.com/sanchez-kim/trellis-silicon", commit: "eaae74ab54e355653c4ab8cc10c27e7461857564", to: "silicon" },
      { url: "https://github.com/microsoft/TRELLIS.2", commit: "75fbf0183001ed9876c8dbb35de6b68552ee08bd", to: "silicon/TRELLIS.2" },
      { url: "https://github.com/EasternJournalist/utils3d", commit: "9a4eb15e4021b67b12c460c7057d642626897ec8", to: "utils3d" },
    ],
    after: [
      ["uv", "pip", "install", "--quiet", "--no-deps", "--default-index", INDEX, "--build-constraints", "{lab}/build.txt", "--python", "{python}", "./silicon", "./utils3d"],
      ["{python}", "-I", "-c", "import os,sys; os.environ['TRELLIS2_ROOT']=os.path.abspath('silicon/TRELLIS.2'); from trellis_silicon.patches import main; sys.argv=['patch']; main()"],
    ],
  },
  draw: {
    title: "FLUX.2 klein 4B (Black Forest Labs)",
    does: "Words and up to four pictures → a new picture: another pose, view, expression or a hidden part.",
    licence: "Apache-2.0",
    sources: [],
  },
  sound: {
    title: "MOSS-SoundEffect 2 (OpenMOSS), the Kokoro voice and an Audio Spectrogram Transformer (MIT)",
    does: "Words → a real sound effect, or a spoken line with the shapes of its mouth; and what one hears in a sound.",
    licence: "Apache-2.0; the listener BSD-3-Clause; the Python package phonemizer-fork has the GPL-3.0-or-later",
    nvidia: true,
    sources: [{ url: "https://github.com/OpenMOSS/MOSS-TTS", commit: "6d24d68d3cb785c9ce8b627e18e1ae83c162c7f0", to: "moss-tts" }],
  },
};

const HERE = path.join(import.meta.dirname, "lab");
/** Next to the models; inside the person's own folder if they chose one. */
const labFolder = () => (process.env.DEMOHUNTER_MODELS ? path.join(modelFolder(), "lab") : path.join(path.dirname(modelFolder()), "lab"));
const home = (tool: LabTool) => path.join(labFolder(), tool);
/** Programs start from here: it must be the person's own folder, not a link. */
async function ownFolder(folder: string): Promise<void> {
  for (const each of [path.dirname(folder), folder]) {
    await mkdir(each, { recursive: true, mode: 0o700 });
    const info = await lstat(each);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error(`${each} must be a folder, not a link.`);
    if (process.getuid && info.uid !== process.getuid()) throw new Error(`${each} belongs to another user.`);
  }
}
/** Only what is written here decides what is installed: no uv.toml of the
 * folder one stands in, and no UV_ settings that change the package index. */
const uv = (args: string[], cwd: string) =>
  run("uv", ["--no-config", ...args], undefined, cwd, Object.fromEntries(Object.entries(childEnv()).filter(([name]) => !/^(UV|PIP)_/.test(name))));
/** Packages without a ready-made file; build.txt fixes the programs that build them. */
const SOURCE_ONLY = ["antlr4-python3-runtime", "docopt"];
/** Let a tool write into a new, private folder and then put the files in
 * place. A link that waits at the name in a project is replaced, not followed. */
export async function freshly<T>(outs: string[], make: (temps: string[]) => Promise<T>): Promise<T> {
  const work = await mkdtemp(path.join(tmpdir(), "demohunter-lab-"));
  try {
    const temps = outs.map((out, i) => path.join(work, `${i}${path.extname(out)}`)), result = await make(temps);
    for (const [i, out] of outs.entries()) await atomicWrite(out, await readFile(temps[i]!));
    return result;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
/** In every folder that Studio may delete. */
const MARK = "demohunter-lab.txt";
const exists = (file: string) => access(file).then(() => true, () => false);
const python = (tool: LabTool) => path.join(home(tool), "env", "bin", "python");
const weightsOf = async (tool: LabTool): Promise<Weight[]> => (JSON.parse(await readFile(path.join(HERE, "weights.json"), "utf8")) as Record<string, Weight[]>)[tool] ?? [];
/** Changes when anything that must be installed changes. */
async function versionOf(tool: LabTool) {
  return createHash("sha256")
    .update(JSON.stringify([LAB[tool].sources, LAB[tool].after, await weightsOf(tool)]))
    .update(await readFile(path.join(HERE, `${tool}.txt`)))
    .update(await readFile(path.join(HERE, "build.txt")))
    .digest("hex").slice(0, 16);
}
const isReady = async (tool: LabTool) =>
  (await readFile(path.join(home(tool), "ready"), "utf8").catch(() => "")) === (await versionOf(tool));

const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;
/** Python packages on top of the weights, about. */
const PACKAGES = 1e9;
export const isLabTool = (name: unknown): name is LabTool => LAB_TOOLS.includes(name as LabTool);
/** Why a tool cannot run here, or undefined. Made for and tested on a Mac. */
export function labUnsupported(tool?: LabTool, platform = process.platform, arch = process.arch): string | undefined {
  if (platform === "darwin" && arch === "arm64") return undefined;
  const nvidia = LAB_TOOLS.filter((t) => LAB[t].nvidia);
  if (platform === "linux" && arch === "x64" && (!tool || LAB[tool].nvidia)) return undefined;
  return `The lab tools run on a Mac with Apple silicon (${nvidia.join(" and ")} also on Linux with an NVIDIA GPU, not tested by us). Everything else in Studio works here; bring your own .glb models, motions and pictures.`;
}

export async function labList() {
  return await Promise.all(
    LAB_TOOLS.map(async (tool) => {
      const { title, does, licence } = LAB[tool];
      const size = (await weightsOf(tool)).reduce((n, w) => n + w.bytes, 0) + PACKAGES;
      return { tool, does, model: title, licence, size: gigabytes(size), installed: await isReady(tool) };
    }),
  );
}

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const part of createReadStream(file, { highWaterMark: 1 << 22 })) hash.update(part as Buffer);
  return hash.digest("hex");
}

const PIECE = 16 * 1024 * 1024;
/** Many small pieces at a time: one connection to the model hosts is slow.
 * A stopped download goes on where it was. */
export async function download(files: (Weight & { path: string })[], onProgress?: (done: number, total: number) => void, connections = 10) {
  const total = files.reduce((n, f) => n + f.bytes, 0);
  let have = 0;
  const jobs: { file: (typeof files)[number]; at: number; end: number; state: State }[] = [];
  interface State { handle: Awaited<ReturnType<typeof open>>; notes: string; done: Set<number>; left: number }
  for (const file of files) {
    if ((await stat(file.path).catch(() => undefined))?.size === file.bytes && (await sha256(file.path)) === file.sha256) { have += file.bytes; continue; }
    await mkdir(path.dirname(file.path), { recursive: true });
    const part = `${file.path}.part`, notes = `${part}.done`;
    const done = new Set((await exists(part)) ? (await readFile(notes, "utf8").catch(() => "")).split("\n").filter(Boolean).map(Number) : []);
    const handle = await open(part, (await exists(part)) ? "r+" : "w+", 0o600);
    const state: State = { handle, notes, done, left: 0 };
    for (let at = 0; at === 0 || at < file.bytes; at += PIECE) {
      const end = Math.min(file.bytes, at + PIECE);
      if (done.has(at)) have += end - at;
      else { state.left++; jobs.push({ file, at, end, state }); }
    }
    if (!state.left) { state.left = 1; jobs.push({ file, at: 0, end: Math.min(file.bytes, PIECE), state }); have -= Math.min(file.bytes, PIECE); }
  }
  onProgress?.(have, total);
  let failed: Error | undefined;
  const piece = async ({ file, at, end, state }: (typeof jobs)[number]) => {
    for (let attempt = 1; ; attempt++) {
      try {
        // A slow line may take long; only a line that sends nothing for a minute has stopped.
        const stop = new AbortController();
        let timer = setTimeout(() => stop.abort(new Error("no answer for a minute")), 60_000);
        const parts: Uint8Array[] = [];
        try {
          const response = await fetch(file.url, { headers: { Range: `bytes=${at}-${Math.max(at, end - 1)}` }, signal: stop.signal });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          for (const reader = response.body?.getReader(); reader; ) { const { done, value } = await reader.read(); if (done) break; parts.push(value); clearTimeout(timer); timer = setTimeout(() => stop.abort(new Error("no answer for a minute")), 60_000); }
        } finally { clearTimeout(timer); }
        const bytes = new Uint8Array(Buffer.concat(parts));
        // A server without ranges sends the whole of a small file: that is the piece.
        if (bytes.length !== end - at) throw new Error(`${bytes.length} bytes instead of ${end - at}`);
        await state.handle.write(bytes, 0, bytes.length, at);
        break;
      } catch (error) {
        if (failed || attempt === 5) throw new Error(`Could not download ${path.basename(file.path)}: ${error instanceof Error ? error.message : error}. Run the same command again; it goes on where it stopped.`);
        await new Promise((r) => setTimeout(r, 1000 * attempt * attempt));
      }
    }
    state.done.add(at);
    have += end - at;
    await writeFile(state.notes, [...state.done].join("\n"));
    onProgress?.(have, total);
    if (--state.left) return;
    await state.handle.close();
    const part = `${file.path}.part`, actual = await sha256(part);
    if (actual !== file.sha256) {
      await Promise.all([rm(part, { force: true }), rm(state.notes, { force: true })]);
      throw new Error(`${path.basename(file.path)} is not the file that Studio knows (SHA-256 ${actual}). It was removed; try again.`);
    }
    await rename(part, file.path);
    await rm(state.notes, { force: true });
  };
  await Promise.all(Array.from({ length: connections }, async () => {
    for (let job = jobs.shift(); job && !failed; job = jobs.shift())
      await piece(job).catch((error) => { failed ??= error as Error; });
  }));
  if (failed) throw failed;
}

export async function labAdd(tool: LabTool, onProgress: (message: string) => void = () => {}) {
  const why = labUnsupported(tool);
  if (why) throw new Error(why);
  if (await isReady(tool)) return { tool, installed: true, folder: home(tool) };
  if (!(await run("uv", ["--version"]).catch(() => undefined))) throw new Error("The lab needs uv, which installs Python packages in a folder of their own: `brew install uv`.");
  const folder = home(tool), spec = LAB[tool], weights = await weightsOf(tool);
  await ownFolder(folder);
  await writeFile(path.join(folder, MARK), "This folder belongs to DemoHunter Studio. `studio lab remove` deletes it.\n");
  const lock = await acquireLock(path.join(folder, ".lock"));
  if (!lock) throw new Error(`"${tool}" is being installed or used by another run.`);
  try {
    const size = weights.reduce((n, w) => n + w.bytes, 0);
    onProgress(`${spec.title}. ${spec.licence}. About ${gigabytes(size + PACKAGES)}, once, into ${folder}`);
    await rm(path.join(folder, "ready"), { force: true });
    for (const source of spec.sources) {
      const to = path.join(folder, source.to);
      if ((await run("git", ["-C", to, "rev-parse", "HEAD"]).catch(() => "")).trim() === source.commit) continue;
      onProgress(`Source: ${source.url}`);
      await rm(to, { recursive: true, force: true });
      await mkdir(to, { recursive: true });
      for (const args of [["init", "-q"], ["fetch", "-q", "--depth", "1", source.url, source.commit], ["checkout", "-q", "FETCH_HEAD"]]) await run("git", ["-C", to, ...args]);
    }
    onProgress("Python packages");
    if (!(await exists(python(tool)))) await uv(["venv", "--quiet", "--python", "3.11", path.join(folder, "env")], folder);
    await uv(["pip", "sync", "--quiet", "--require-hashes", "--default-index", INDEX, "--only-binary", ":all:", ...SOURCE_ONLY.flatMap((name) => ["--no-binary", name]), "--build-constraints", path.join(HERE, "build.txt"), "--python", python(tool), path.join(HERE, `${tool}.txt`)], folder);
    for (const [program, ...args] of spec.after ?? []) {
      const filled = args.map((s) => s.replaceAll("{python}", python(tool)).replaceAll("{lab}", HERE));
      if (program === "uv") await uv(filled, folder);
      else await run(program!.replaceAll("{python}", python(tool)), filled, undefined, folder);
    }
    let shown = 0;
    await download(weights.map((w) => ({ ...w, path: path.join(folder, "weights", w.to) })), (done, total) => {
      if (Date.now() - shown < 5000 && done < total) return;
      shown = Date.now();
      onProgress(`Model: ${gigabytes(done)} of ${gigabytes(total)}`);
    });
    await writeFile(path.join(folder, "ready"), await versionOf(tool));
    return { tool, installed: true, folder };
  } finally {
    await lock.release();
  }
}

export async function labRemove(tool: LabTool) {
  const folder = home(tool);
  if (!(await exists(folder))) return { tool, installed: false };
  await ownFolder(folder);
  if (!(await exists(path.join(folder, MARK))) && !(await exists(path.join(folder, "ready")))) throw new Error(`${folder} was not made by Studio. Remove it yourself if you do not need it.`);
  // Not under a running tool, and not under its installation.
  const busy = await acquireLock(path.join(path.dirname(folder), ".busy"));
  if (!busy) throw new Error("A lab tool is running. Remove it when that is finished.");
  try {
    if (!(await acquireLock(path.join(folder, ".lock")))) throw new Error(`"${tool}" is being installed by another run.`);
    await rm(folder, { recursive: true, force: true });
  } finally {
    await busy.release();
  }
  return { tool, installed: false };
}

/** Start a tool with a request; it says what it does on lines that begin with "@". */
export async function labRun<T extends object>(tool: LabTool, request: object, onProgress: (message: string) => void = () => {}): Promise<T[]> {
  const why = labUnsupported(tool);
  if (why) throw new Error(why);
  if (!(await isReady(tool))) {
    const { does, size, licence } = (await labList()).find((t) => t.tool === tool)!;
    throw new Error(`This needs the lab tool "${tool}" (${does} ${size}, ${licence}). Install it once: studio lab add ${tool}`);
  }
  const folder = home(tool);
  await ownFolder(folder);
  // One at a time: two of these fill the memory of a computer.
  let lock = await acquireLock(path.join(path.dirname(folder), ".busy"));
  if (!lock) onProgress("Waiting for another lab tool to finish");
  while (!lock) { await new Promise((r) => setTimeout(r, 1500)); lock = await acquireLock(path.join(path.dirname(folder), ".busy")); }
  const file = path.join(folder, `request-${randomUUID()}.json`), results: T[] = [];
  try {
    await writeFile(file, JSON.stringify(request), { mode: 0o600 });
    await new Promise<void>((resolve, reject) => {
      const child = spawn(python(tool), ["-I", "-B", path.join(HERE, `${tool}.py`), folder, path.join(folder, "weights"), file], { stdio: ["ignore", "pipe", "pipe"], env: childEnv(), cwd: path.join(folder, "weights") });
      const free = tied(child);
      let text = "", rest = "";
      const take = (d: Buffer) => {
        text = (text + d).slice(-20000);
        const lines = (rest + d).split("\n");
        rest = lines.pop()!;
        for (const line of lines) {
          if (!line.startsWith("@{")) continue;
          const said = JSON.parse(line.slice(1)) as { step?: string } & T;
          if (said.step) onProgress(said.step); else results.push(said);
        }
      };
      child.stdout.on("data", take);
      child.stderr.on("data", (d: Buffer) => { text = (text + d).slice(-20000); });
      child.once("error", (error) => { free(); reject(error); });
      child.once("close", (code) => { free(); code === 0 ? resolve() : reject(new Error(errorOf(text) || `The lab tool "${tool}" stopped with code ${code}.`)); });
    });
    return results;
  } finally {
    await rm(file, { force: true });
    await lock.release();
  }
}
