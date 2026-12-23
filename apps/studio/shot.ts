import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { access, open, readdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { acquireLock, ensureIgnoredFolder, ensureRealFolders, loadBundle, writeJson } from "./storage.js";
import { AGENT_HIDDEN_ENV } from "./agents.js";
import { NARRATION_PROVIDER_API_KEY_ENV } from "../../packages/tts-core/src/contracts.js";

/** `studio shot`: a Blender script → a video a scene plays frame-exactly.
 * Blender is the person's own program, started as a separate process. The
 * script builds the scene; this file sets size, rate and output. */
export interface ShotOptions {
  name?: string;
  durationMs?: number;
  fps?: number;
  size?: string;
  alpha?: boolean;
  draft?: boolean;
  /** Render one frame only and return its PNG. */
  still?: number;
  again?: boolean;
  onProgress?: (message: string) => void;
}

const PLACES = [
  "/Applications/Blender.app/Contents/MacOS/Blender",
  `${process.env.HOME}/Applications/Blender.app/Contents/MacOS/Blender`,
];
const WINDOWS = "C:\\Program Files\\Blender Foundation";
/** BLENDER_PATH, `blender` on PATH, or the usual places. */
export async function findBlender(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const onPath = (env.PATH ?? "").split(path.delimiter).filter(Boolean).map((p) => path.join(p, process.platform === "win32" ? "blender.exe" : "blender"));
  // Windows installs each version in its own folder ("Blender 5.1"): newest first.
  const versions = process.platform === "win32" ? await readdir(WINDOWS).catch(() => [] as string[]) : [];
  const windows = versions.sort((a, b) => b.localeCompare(a, "en", { numeric: true })).map((v) => path.join(WINDOWS, v, "blender.exe"));
  for (const file of env.BLENDER_PATH ? [env.BLENDER_PATH] : [...onPath, ...PLACES, ...windows])
    if (await access(file).then(() => true, () => false)) return file;
  throw new Error(
    env.BLENDER_PATH
      ? `BLENDER_PATH points to ${env.BLENDER_PATH}, which does not exist.`
      : "Shots need Blender 4.2 or newer. Install it (macOS: `brew install --cask blender`) or set BLENDER_PATH.",
  );
}

export function childEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of [...AGENT_HIDDEN_ENV, ...Object.values(NARRATION_PROVIDER_API_KEY_ENV)]) delete env[key];
  return env;
}
/** Nothing that we start may go on without us, or hold the memory of the
 * graphics chip. Returns a function that lets it go. */
export function tied(child: ChildProcess): () => void {
  const stop = () => child.kill("SIGKILL"), signals = ["SIGTERM", "SIGINT", "SIGHUP"] as const;
  const end = (signal: NodeJS.Signals) => { stop(); free(); if (!process.listenerCount(signal)) process.kill(process.pid, signal); };
  const free = () => { process.off("exit", stop); for (const s of signals) process.off(s, end); };
  process.once("exit", stop);
  for (const s of signals) process.on(s, end);
  return free;
}
export const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
/** A missing ffmpeg says what to do instead of "spawn ffmpeg ENOENT". */
export function ffmpegError(error: NodeJS.ErrnoException): Error {
  return error.code === "ENOENT"
    ? new Error("This needs ffmpeg. Install it (macOS: `brew install ffmpeg`) or set FFMPEG_PATH, then try again.")
    : error;
}
export async function run(program: string, args: string[], onLine?: (line: string) => void, cwd?: string, env = childEnv()): Promise<string> {
  return await new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: ["ignore", "pipe", "pipe"], env, cwd }), free = tied(child);
    let text = "", rest = "";
    const take = (d: Buffer) => {
      text = (text + d).slice(-12000);
      const lines = (rest + d).split("\n");
      rest = lines.pop()!;
      lines.forEach((l) => onLine?.(l));
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    child.once("error", (error) => { free(); reject(program === FFMPEG ? ffmpegError(error) : error); });
    child.once("close", (code) => (free(), code === 0 ? resolve(text) : reject(new Error(errorOf(text) || `${path.basename(program)} stopped with code ${code}.`))));
  });
}
/** The Python traceback in Blender's output, else its last lines. */
export function errorOf(log: string): string {
  const at = log.lastIndexOf("Traceback (most recent call last)");
  return (at >= 0 ? log.slice(at) : log.split("\n").slice(-12).join("\n")).trim().slice(0, 4000);
}

/** Whether a PNG was written to its end: a stopped render leaves a part. */
async function whole(file: string): Promise<boolean> {
  const handle = await open(file, "r").catch(() => undefined);
  if (!handle) return false;
  try {
    const { size } = await handle.stat();
    if (size < 57) return false;
    const end = Buffer.alloc(8);
    await handle.read(end, 0, 8, size - 8);
    return end.toString("latin1", 0, 4) === "IEND";
  } finally {
    await handle.close();
  }
}

/** Python that runs after the person's script: size, rate, range, output. */
export function settingsScript(o: { width: number; height: number; fps: number; frames: number; alpha: boolean; draft: boolean; output: string }): string {
  const lines = [
    "import bpy",
    "s = bpy.context.scene",
    "r = s.render",
    `r.resolution_x, r.resolution_y, r.resolution_percentage = ${o.width}, ${o.height}, ${o.draft ? 50 : 100}`,
    `r.fps, r.fps_base = ${o.fps}, 1`,
    `s.frame_start, s.frame_end, s.frame_step = 1, ${o.frames}, 1`,
    `r.film_transparent = ${o.alpha ? "True" : "r.film_transparent"}`,
    "getattr(r.image_settings, 'media_type', None) and setattr(r.image_settings, 'media_type', 'IMAGE')",
    "r.image_settings.file_format = 'PNG'",
    `r.image_settings.color_mode = '${o.alpha ? "RGBA" : "RGB"}'`,
    "r.image_settings.color_depth = '8'",
    // Finished frames stay, so an interrupted render goes on where it stopped.
    "r.use_overwrite, r.use_placeholder, r.use_persistent_data = False, False, True",
    `r.filepath = ${JSON.stringify(o.output)}`,
    ...(o.draft
      ? [
          "hasattr(s, 'cycles') and setattr(s.cycles, 'samples', min(s.cycles.samples, 16))",
          "hasattr(s, 'eevee') and hasattr(s.eevee, 'taa_render_samples') and setattr(s.eevee, 'taa_render_samples', min(s.eevee.taa_render_samples, 16))",
        ]
      : []),
  ];
  return lines.join("\n");
}

export async function renderShot(dir: string, script: string, options: ShotOptions = {}) {
  const project = path.resolve(dir);
  // From where the command runs, else from the project (shots/wheel.py).
  const exists = (p: string) => access(p).then(() => true, () => false);
  const file = [path.resolve(script), path.resolve(project, script)][(await exists(path.resolve(script))) ? 0 : 1]!;
  if (!(await exists(file))) throw new Error(`No script at ${path.resolve(script)} or ${file}.`);
  const bundle = await loadBundle(project);
  const name = options.name ?? path.basename(file).replace(/\.py$/i, "");
  if (!/^[a-z0-9][a-z0-9_-]{0,60}$/.test(name)) throw new Error("A shot name uses a–z, 0–9, - and _. Give one with --name.");
  const [width, height] = (options.size ?? `${bundle.project.viewport.width}x${bundle.project.viewport.height}`).split("x").map(Number);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width! < 16 || height! < 16 || width! > 8192 || height! > 8192) throw new Error("--size is WIDTHxHEIGHT.");
  const fps = options.fps ?? 24, durationMs = options.durationMs ?? 4000;
  if (!Number.isInteger(fps) || fps < 1 || fps > 120) throw new Error("--fps is a whole number from 1 to 120.");
  const frames = Math.round((durationMs * fps) / 1000);
  if (!(frames >= 1 && frames <= 20000)) throw new Error("--duration is in ms and must hold at least one frame.");
  if (options.still !== undefined && !(Number.isInteger(options.still) && options.still >= 1 && options.still <= frames)) throw new Error(`--still is a frame number from 1 to ${frames}.`);
  const source = await readFile(file, "utf8");
  const blender = await findBlender();
  // Not after an hour of rendering.
  if (!options.still) await run(FFMPEG, ["-version"]);
  const version = (await run(blender, ["--version"])).split("\n").find((l) => /^Blender /.test(l))?.trim() ?? "Blender";
  const settings = { width: width!, height: height!, fps, frames, alpha: !!options.alpha, draft: !!options.draft };
  const key = createHash("sha256").update(JSON.stringify([source, settings, version])).digest("hex").slice(0, 16);
  await ensureIgnoredFolder(project, ".studio");
  // Single frames have their own folder, so a look at one frame and a full
  // render of the same shot can run at the same time.
  const all = await ensureRealFolders(project, `.studio/shots/${name}-${key}`);
  const folder = options.still ? await ensureRealFolders(project, `.studio/shots/${name}-${key}/still`) : all;
  const fileOf = (frame: number) => `${String(frame).padStart(5, "0")}.png`;
  const lock = await acquireLock(path.join(folder, ".render.lock"));
  if (!lock) throw new Error(`Shot "${name}" is being rendered by another run. Wait for it, or give this one another --name.`);
  try {
    // Finished frames stay; a frame that was half written is made again.
    const done = async () => (await readdir(folder)).filter((f) => /^\d{5}\.png$/.test(f)).sort();
    for (const f of await done()) if (options.again || !(await whole(path.join(folder, f)))) await rm(path.join(folder, f));
    const started = performance.now();
    if (options.still && !options.again) {
      const ready = [folder, all].map((d) => path.join(d, fileOf(options.still!)));
      for (const still of ready) if (await whole(still)) return { name, blender: version, script: file, cached: true, renderMs: 0, still };
    }
    const missing = options.still ? true : (await done()).length < frames;
    if (missing) {
      const args = [
        "--background", "--factory-startup", "--python-exit-code", "1",
        "--python", file,
        "--python-expr", settingsScript({ ...settings, output: path.join(folder, "#####") }),
        ...(options.still ? ["--render-frame", String(options.still)] : ["--render-anim"]),
        // For the script: sys.argv after "--".
        "--", "--frames", String(frames), "--fps", String(fps), "--width", String(width), "--height", String(height), "--project", project,
      ];
      let count = (await done()).length;
      await run(blender, args, (line) => {
        if (/^(Time|Saved)/.test(line.trim()) && /Saved: /.test(line)) options.onProgress?.(`Frame ${++count} of ${options.still ? 1 : frames}`);
      });
    }
    const common = { name, blender: version, script: file, cached: !missing, renderMs: Math.round(performance.now() - started) };
    if (options.still) {
      const png = path.join(folder, fileOf(options.still));
      if (!(await whole(png))) throw new Error("Blender finished without a picture. Does the script add a camera (scene.camera)?");
      return { ...common, still: png };
    }
    const made = await done();
    if (made.length !== frames) throw new Error(`Blender made ${made.length} of ${frames} frames. Does the script add a camera (scene.camera)?`);
    // Every frame a key frame, so a scene can seek to any of them quickly.
    const out = await ensureRealFolders(project, "scenes/shots");
    const target = path.join(out, `${name}.webm`);
    options.onProgress?.("Encoding");
    // Made beside the frames and then moved: a half file in scenes/ would count
    // as a change of the project. Relative names: ffmpeg reads % in a path.
    await run(FFMPEG, [
      "-v", "error", "-y", "-framerate", String(fps), "-i", "%05d.png",
      "-vf", `scale=out_color_matrix=bt709:out_range=tv,format=${options.alpha ? "yuva420p" : "yuv420p"}`,
      "-c:v", "libvpx-vp9", "-g", "1", "-crf", options.draft ? "30" : "14", "-b:v", "0", "-row-mt", "1", "-cpu-used", "4", ...(options.alpha ? ["-auto-alt-ref", "0"] : []),
      "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "shot.webm",
    ], undefined, folder);
    await rename(path.join(folder, "shot.webm"), target);
    // How it was made, beside it: a shot can be rendered again from this.
    await writeJson(path.join(out, `${name}.json`), { format: "demohunter.shot", version: 1, name, ...settings, durationMs: Math.round((frames * 1000) / fps), blender: version, scriptSha256: createHash("sha256").update(source).digest("hex") });
    return { ...common, ...settings, durationMs: Math.round((frames * 1000) / fps), src: `scenes/shots/${name}.webm`, use: `shots/${name}.webm`, frames: folder, frameCount: frames };
  } finally {
    await lock.release();
  }
}
