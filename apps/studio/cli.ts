import { LocalLibrary } from "./library.js";
import { serveLibrary } from "./library-server.js";
import { exportReplay } from "./export.js";
import { contract } from "./contract.js";
import { packCapture } from "./capture-bundle.js";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
} from "node:fs/promises";
import { fitTempo, renderKit, writeWav } from "./sound/score.js";
import { SPACES } from "./sound/dsp.js";
import { NATURE_KINDS, natureHelp, parseForce, renderNature, type NatureKind } from "./sound/nature.js";
import { liftElement } from "./lift.js";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../../packages/cli/src/config/load-config.js";
import { loadAuthoredModule } from "../../packages/cli/src/utils/load-authored-module.js";
import { captureReplay } from "./capture.js";
import { createDemo } from "./demo.js";
import { regenerateNarration } from "./narration.js";
import { ensureRealFolders, loadBundle, readProjectFile } from "./storage.js";
import { totalDuration, audioIsCurrent, sceneSelectionSchema, selectionSchema } from "./model.js";
import type { DemoHunterTour } from "@demohunter/sdk";
import { runReplayMcp } from "./mcp.js";
import { restrictFolder } from "./trust.js";
import { listWorktrees } from "./git.js";
import { ReplayWorkspace } from "./workspace.js";
import { createInvoiceDemo } from "./invoice-demo.js";
import { createFilm, installSceneKit } from "./film.js";
import { writeSheets } from "./sheet.js";
import { renderShot } from "./shot.js";
import { measureFilm } from "./measure.js";
import { imageCommand, imageHelp } from "./image/picture.js";
import { madeCommand, madeHelp } from "./sound/made.js";
import { actorCommand, actorHelp, labCommand, labHelp, motionCommand, motionHelp } from "./actor/command.js";

const help = `DemoHunter Studio — local-first demo workspace

bun run studio [workspace-directory] [--port 4310] [--host 127.0.0.1] [--restricted]
    Open Studio with every demo in the workspace (default: current directory).

bun run studio new <new-project-dir> [--title "<title>"] [--size 1920x1080]
    A film with no recording: HTML scene clips only (any WxH, for example
    1080x1920 or 1080x1080). Adds the scene kit, scenes/opening.html and PLAN.md.
bun run studio capture <tour.ts> [--project <new-dir>]
bun run studio demo [--sample invoices|fractions] [--project <new-dir>]
bun run studio narrate <project-dir> [--fit] [--cache-dir <dir>]
bun run studio inspect <project-dir>
bun run studio pack <project-dir>            Bundle a v1 capture; keep edits and media
bun run studio kit <project-dir> [--mood calm|bright|cinematic] [--seed 1] [--hits ms,ms [--list]] [--refresh-kit]
    Add the scene kit (scenes/kit/: motion.js, show.js, show.css) and a license-free
    score with matching sound effects (audio/score-<mood>.wav, audio/sfx/).
    --hits: output times of the film's big moments; the tempo and the start are chosen
    so that bars land there. Prints startMs for the music and how far off each is.
    A scene kit of another version stays; --refresh-kit replaces it.
    --list: only print the best fit of every mood, write nothing.
${natureHelp}
${madeHelp}
bun run studio lift <project-dir> --at <output-ms> (--ref <element-ref> | --selector <css>) --name <name>
    Copy a recorded element, as it looks then, into scenes/lifts/<name>.html
    so a scene can pick it up from the page and animate it.
bun run studio sheet <project-dir> [--at <ms,ms,…> | --every <ms> | --cuts] [--phone | --full]
    [--output <new-dir>]   Contact sheets (JPEG) of the edited film: by default
    a tile a few frames into and in the middle of every clip and overlay.
    --cuts: a strip of frames across every seam. --phone: frames 360 px wide.
    --at … --full: each frame at the film's full size in its own file, to judge
    cut edges, seams and type.
    Prints JSON with the sheet files and each tile's time, clip and position.
bun run studio measure <project-dir> [--from <ms>] [--to <ms>] [--every <ms>]
    [--track <name,name>] [--against <motion.json>]   Motion in numbers: each stage
    layer and each element with an id: path, speed, rests, rotation, size; the
    camera; where the picture is still or jumps. Writes a picture of the paths.
    --against: what changed since an earlier measurement.
${imageHelp}
${actorHelp}
${motionHelp}
${labHelp}
bun run studio shot <project-dir> <script.py> [--name <name>] [--duration <ms>]
    [--fps 24] [--size <WxH>] [--alpha] [--draft] [--still <frame>] [--again]
    Render a Blender script to scenes/shots/<name>.webm, which a scene plays
    exactly. Uses your own Blender (BLENDER_PATH). --still: one frame to look at.
    --draft: half size, few samples. Finished frames are kept and reused.
bun run studio export <project-dir> --output <new-directory> [--fps 24] [--strict-audio]
    [--lufs -16] [--crf 18] [--workers 4]   (YouTube: --fps 30 --lufs -14 --crf 16)
    [--master]                         Also write master.mov (ProRes 422 HQ,
                                       10-bit) for an edit suite or a grade
    [--motion-blur 8] [--shutter 0.5]   Average that many pictures per frame;
    each one costs a full render, so use it for the final export.
bun run studio list [workspace-directory]    JSON library discovery for agents/CI
bun run studio mcp [workspace-directory]     Agent-facing stdio MCP server; edits
    the demo open in Studio (or one passed as \`project\`). A project directory
    binds it to that demo only.
bun run studio resolve <project-dir> <element-link>
bun run studio contract

Capture uses draft narration timing and needs no API key. Narrate explicitly
uses the project's TTS settings, the speech key saved in Studio (else the environment), and existing cache.
Saved demos can be exported without the source application.`;

const commands = new Set([
  "new",
  "sheet",
  "measure",
  "shot",
  "capture",
  "pack",
  "demo",
  "narrate",
  "inspect",
  "export",
  "list",
  "mcp",
  "resolve",
  "contract",
  "kit",
  "sound",
  "lift",
  "image",
  "actor",
  "motion",
  "lab",
]);

/** Bun 1.2 fails to spawn browsers with Playwright's pipes, which breaks
 * thumbnails, lifts and exports; require a version known to work. */
export function checkBun(version = (globalThis as { Bun?: { version: string } }).Bun?.version) {
  if (!version) return;
  const [major = 0, minor = 0] = version.split(".").map(Number);
  if (major < 1 || (major === 1 && minor < 3))
    throw new Error(
      `DemoHunter Studio needs Bun 1.3 or newer (found ${version}). Run \`bun upgrade\`.`,
    );
}

/** The part of the help about one command. */
export function helpOf(command: string): string | undefined {
  const starts = [...help.matchAll(/^bun run studio (\S+)/gm)];
  const parts = starts.flatMap((m, i) => (m[1] === command ? [help.slice(m.index, starts[i + 1]?.index).trimEnd()] : []));
  return parts.length ? parts.join("\n") : undefined;
}

export async function main(args: string[]): Promise<void> {
  if (args[0] === "--help" || args[0] === "help") {
    console.log(help);
    return;
  }
  if (args.includes("--help")) {
    console.log(args[0] === "image" ? imageHelp : (helpOf(args[0]!) ?? help));
    return;
  }
  checkBun();
  // These read their own arguments (image: repeated --box, --point and --outline).
  const made = args[0] === "sound" && ["make", "voice", "mouth", "listen"].includes(args[2] ?? "");
  const own = made ? madeCommand : { image: imageCommand, actor: actorCommand, motion: motionCommand, lab: labCommand }[args[0] ?? ""];
  if (own) {
    console.log(JSON.stringify(await own(args.slice(1), (message) => console.error(message)), null, 2));
    return;
  }
  // Anything that is not a command opens Studio: `bun run studio [workspace]`.
  const [command, ...rest] = commands.has(args[0] ?? "")
    ? args
    : ["studio", ...args];
  const positions: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < rest.length; i++) {
    const value = rest[i]!;
    if (["--fit", "--strict-audio", "--master", "--restricted", "--cuts", "--phone", "--full", "--alpha", "--draft", "--again", "--list", "--refresh-kit"].includes(value)) {
      flags.set(value.slice(2), "true");
      continue;
    }
    if (value.startsWith("--")) {
      if (
        ![
          "--project",
          "--port",
          "--host",
          "--cache-dir",
          "--sample",
          "--output",
          "--fps",
          "--mood",
          "--seed",
          "--lufs",
          "--crf",
          "--workers",
          "--motion-blur",
          "--shutter",
          "--at",
          "--ref",
          "--selector",
          "--name",
          "--title",
          "--size",
          "--every",
          "--from",
          "--to",
          "--track",
          "--against",
          "--duration",
          "--still",
          "--seconds",
          "--hits",
          "--force",
          "--rate",
          "--pitch",
        ].includes(value) ||
        !rest[i + 1] ||
        rest[i + 1]!.startsWith("--")
      )
        throw new Error(`Unknown or incomplete flag: ${value}`);
      flags.set(value.slice(2), rest[++i]!);
    } else positions.push(value);
  }
  // Playwright closes its browsers on SIGTERM but lets the process live, and an
  // export would then open new ones: stop at once. "studio" closes on its own.
  if (command !== "studio")
    for (const signal of ["SIGTERM", "SIGHUP"] as const)
      process.once(signal, () => process.exit(signal === "SIGTERM" ? 143 : 129));
  const port = Number(flags.get("port") ?? 4310);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error("Port must be an integer from 0 to 65535.");
  if (command === "contract") {
    console.log(JSON.stringify(contract, null, 2));
    return;
  }
  if (command === "list") {
    console.log(
      JSON.stringify(
        await (await LocalLibrary.open(positions[0] ?? process.cwd())).scan(),
        null,
        2,
      ),
    );
    return;
  }
  if (command === "studio") {
    if (positions.length > 1) throw new Error(help);
    const app = await serveLibrary(positions[0] ?? process.cwd(), {
      port,
      host: flags.get("host"),
      // The desktop app opens folders it hasn't been told to trust this way:
      // scene pages render without running their scripts.
      restricted: flags.has("restricted"),
    });
    // The desktop app keeps stdin open; if it dies (even force-killed), the
    // pipe closes and the service follows instead of lingering.
    if (process.env.DEMOHUNTER_EXIT_WITH_STDIN === "1") {
      process.stdin.on("end", () => void app.close().finally(() => process.exit(0)));
      process.stdin.resume();
    }
    // Close cleanly (session files, browsers) when stopped by the desktop
    // app or Ctrl-C.
    for (const signal of ["SIGTERM", "SIGINT"] as const)
      process.once(signal, () => {
        void app.close().finally(() => process.exit(0));
        setTimeout(() => process.exit(0), 3000).unref();
      });
    // One failed render or browser launch must not take the service down.
    process.on("uncaughtException", (error) =>
      console.error("Studio error:", error),
    );
    process.on("unhandledRejection", (error) =>
      console.error("Studio error:", error),
    );
    console.log(
      `DemoHunter Studio: ${app.url}\nWorkspace: ${app.library.root}\nNo account or hosted service required.\nStudio is in alpha: expect rough edges.`,
    );
    return;
  }
  if (command === "demo") {
    const dir = path.resolve(
      flags.get("project") ??
        `.demohunter/replays/${flags.get("sample") ?? "invoices"}-${Date.now()}`,
    );
    await mkdir(path.dirname(dir), { recursive: true });
    const sample = flags.get("sample") ?? "invoices";
    if (!["invoices", "fractions"].includes(sample))
      throw new Error("Choose --sample invoices or --sample fractions.");
    console.log(`Capturing ${sample} as DOM events (no video)…`);
    if (sample === "fractions") await createDemo(dir);
    else await createInvoiceDemo(dir);
    console.log(`Created ${dir}\nOpen Studio: bun run studio`);
    return;
  }
  if (command === "mcp") {
    if (positions.length > 1) throw new Error(help);
    // Scene scripts stay off in this agent's renders too.
    if (flags.has("restricted")) {
      const root = path.resolve(positions[0] ?? process.cwd());
      restrictFolder(root);
      for (const w of (await listWorktrees(root)) ?? []) restrictFolder(w.path);
    }
    await runReplayMcp(positions[0] ?? process.cwd());
    return;
  }
  if (!positions[0] || positions.length > (["resolve", "shot", "sound"].includes(command!) ? 2 : 1))
    throw new Error(help);
  const target = path.resolve(positions[0]);
  if (command === "pack") {
    console.log(JSON.stringify(await packCapture(target), null, 2));
    return;
  }
  if (command === "resolve") {
    if (!positions[1]) throw new Error(help);
    console.log(
      JSON.stringify(
        await (await ReplayWorkspace.open(target)).resolve(positions[1]),
        null,
        2,
      ),
    );
    return;
  }
  if (command === "new") {
    console.log(
      JSON.stringify(
        await createFilm(target, {
          title: flags.get("title"),
          size: flags.get("size"),
        }),
        null,
        2,
      ),
    );
    return;
  }
  const number = (value: string) => {
    const n = Number(value.trim());
    if (!value.trim() || !Number.isFinite(n))
      throw new Error(`Not a number of milliseconds: ${value}`);
    return n;
  };
  if (command === "shot") {
    if (!positions[1]) throw new Error(help);
    const n = (name: string) =>
      flags.has(name) ? number(flags.get(name)!) : undefined;
    console.log(
      JSON.stringify(
        await renderShot(target, positions[1], {
          name: flags.get("name"),
          durationMs: n("duration"),
          fps: n("fps"),
          size: flags.get("size"),
          alpha: flags.has("alpha"),
          draft: flags.has("draft"),
          still: n("still"),
          again: flags.has("again"),
          onProgress: (message) => console.error(message),
        }),
        null,
        2,
      ),
    );
    return;
  }
  if (command === "measure") {
    const ms = (name: string) =>
      flags.has(name) ? number(flags.get(name)!) : undefined;
    console.log(
      JSON.stringify(
        await measureFilm(target, {
          from: ms("from"),
          to: ms("to"),
          every: ms("every"),
          track: flags.get("track")?.split(",").filter(Boolean),
          against: flags.get("against"),
        }),
        null,
        1,
      )
        // Pairs of numbers on one line: shorter to read.
        .replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g, "[$1, $2]"),
    );
    return;
  }
  if (command === "sheet") {
    console.log(
      JSON.stringify(
        await writeSheets(target, {
          at: flags.has("at") ? flags.get("at")!.split(",").map(number) : undefined,
          every: flags.has("every") ? number(flags.get("every")!) : undefined,
          cuts: flags.has("cuts"),
          phone: flags.has("phone"),
          full: flags.has("full"),
          output: flags.get("output"),
        }),
        null,
        2,
      ),
    );
    return;
  }
  if (command === "capture") {
    const loadedConfig = await loadConfig(process.cwd());
    const loaded = await loadAuthoredModule(target);
    const tour = loaded.default as DemoHunterTour;
    if (
      !tour ||
      typeof tour.run !== "function" ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tour.id)
    )
      throw new Error(
        "Expected a default-exported DemoHunter tour with a safe id and run function.",
      );
    const dir = path.resolve(
      flags.get("project") ?? `.demohunter/replays/${tour.id}-${Date.now()}`,
    );
    await mkdir(path.dirname(dir), { recursive: true });
    await captureReplay({
      loadedConfig,
      tourFile: { path: target, tour },
      projectDir: dir,
    });
    console.log(
      `Captured editable replay: ${dir}\nOpen Studio: bun run studio`,
    );
    return;
  }
  if (command === "export") {
    console.log(
      JSON.stringify(
        await exportReplay(
          target,
          flags.get("output") ??
            `.demohunter/exports/${path.basename(target)}-${Date.now()}`,
          {
            fps: Number(flags.get("fps") ?? 24),
            strictAudio: flags.has("strict-audio"),
            lufs: flags.has("lufs") ? Number(flags.get("lufs")) : undefined,
            crf: flags.has("crf") ? Number(flags.get("crf")) : undefined,
            motionBlur: flags.has("motion-blur")
              ? Number(flags.get("motion-blur"))
              : undefined,
            master: flags.has("master"),
            shutter: flags.has("shutter") ? Number(flags.get("shutter")) : undefined,
            workers: flags.has("workers")
              ? Number(flags.get("workers"))
              : undefined,
            onProgress: (message) => console.error(message),
          },
        ),
        null,
        2,
      ),
    );
    return;
  }
  if (command === "narrate") {
    console.log(
      await regenerateNarration(target, {
        fit: flags.has("fit"),
        cacheDir: flags.get("cache-dir"),
        onProgress: console.log,
      }),
    );
    return;
  }
  if (command === "lift") {
    console.log(
      JSON.stringify(
        await liftElement(target, {
          atMs: Number(flags.get("at")),
          ref: flags.get("ref"),
          selector: flags.get("selector"),
          name: flags.get("name") ?? "",
        }),
        null,
        2,
      ),
    );
    return;
  }
  if (command === "kit") {
    const bundle = await loadBundle(target);
    const mood = flags.get("mood") ?? "calm";
    if (!["calm", "bright", "cinematic"].includes(mood))
      throw new Error("Choose --mood calm, bright or cinematic.");
    const seed = Number(flags.get("seed") ?? 1);
    if (flags.has("list")) {
      if (!flags.has("hits")) throw new Error("--list compares how the moods fit: give --hits too.");
      const hits = flags.get("hits")!.split(",").map(Number), endingMs = Math.round(totalDuration(bundle.edits));
      const fits = (["calm", "bright", "cinematic"] as const).map((mood) => {
        const fit = fitTempo({ hits, endingMs, mood });
        return { mood, bpm: fit.bpm, startMs: fit.startMs, worstOffMs: Math.max(...fit.landings.map((l) => Math.abs(l.offMs))), offMs: fit.landings.map((l) => l.offMs) };
      });
      console.log(JSON.stringify({ hits, fits: fits.sort((a, b) => a.worstOffMs - b.worstOffMs) }, null, 2));
      return;
    }
    // The whole kit: motion.js (timing) and show.js/show.css (proven moves).
    const scripts = await installSceneKit(target, flags.has("refresh-kit"));

    // Music resolves on the tonic at the end of the edited timeline.
    const total = Math.round(totalDuration(bundle.edits));
    const fitted = flags.has("hits")
      ? fitTempo({ hits: flags.get("hits")!.split(",").map(Number), endingMs: total, mood: mood as "calm" })
      : undefined;
    const work = await mkdtemp(path.join(target, ".kit-"));
    try {
      const kit = await renderKit(work, {
        bpm: fitted?.bpm,
        startMs: fitted?.startMs,
        durationMs: total - (fitted?.startMs ?? 0) + 1500,
        endingMs: total - (fitted?.startMs ?? 0),
        mood: mood as "calm",
        seed,
      });
      await ensureRealFolders(target, "audio/sfx");
      await rename(
        path.join(work, "music.wav"),
        path.join(target, `audio/score-${mood}.wav`),
      );
      await rename(
        path.join(work, "cues.json"),
        path.join(target, `audio/score-${mood}.cues.json`),
      );
      for (const name of await readdir(path.join(work, "sfx")))
        await rename(
          path.join(work, "sfx", name),
          path.join(target, "audio/sfx", name),
        );
      console.log(
        JSON.stringify(
          {
            music: `audio/score-${mood}.wav`,
            cues: `audio/score-${mood}.cues.json`,
            sfx: (await readdir(path.join(target, "audio/sfx"))).map(
              (n) => `audio/sfx/${n}`,
            ),
            kit: "scenes/kit/motion.js",
            ...(scripts.kept && {
              kitNote:
                "scenes/kit/ is another version than this Studio's and was not changed, so finished scenes stay the same. To replace it: --refresh-kit, then look at every scene again.",
            }),
            key: kit.key,
            bpm: kit.bpm,
            ...(fitted && { startMs: fitted.startMs, landings: fitted.landings }),
          },
          null,
          2,
        ),
      );
    } finally {
      await rm(work, { recursive: true, force: true });
    }
    return;
  }
  if (command === "sound") {
    await loadBundle(target);
    const kind = positions[1] as NatureKind | undefined;
    if (!kind || !NATURE_KINDS.includes(kind) || positions.length > 2) throw new Error(natureHelp);
    const name = flags.get("name") ?? kind;
    if (!/^[a-z0-9][a-z0-9-]{0,60}$/i.test(name)) throw new Error("--name uses letters, digits and dashes.");
    const number = (flag: string) => {
      const value = flags.get(flag);
      if (value === undefined) return undefined;
      if (!Number.isFinite(Number(value))) throw new Error(`--${flag} needs a number.`);
      return Number(value);
    };
    const mood = flags.get("mood") ?? "calm";
    const space = { calm: SPACES.plate, bright: SPACES.room, cinematic: SPACES.hall }[mood as "calm"];
    if (!space) throw new Error("Choose --mood calm, bright or cinematic.");
    const sound = renderNature(kind, {
      seconds: number("seconds"),
      force: flags.has("force") ? parseForce(flags.get("force")!) : undefined,
      rate: number("rate"),
      pitch: number("pitch"),
      seed: number("seed"),
      space,
    });
    await ensureRealFolders(target, "audio/world");
    const src = `audio/world/${name}.wav`;
    const work = await mkdtemp(path.join(target, ".kit-"));
    try {
      await writeWav(path.join(work, "sound.wav"), sound);
      await rename(path.join(work, "sound.wav"), path.join(target, src));
    } finally {
      await rm(work, { recursive: true, force: true });
    }
    console.log(JSON.stringify({ src, durationMs: Math.round((1000 * sound.pcm[0].length) / sound.sampleRate), anchorMs: sound.anchorMs }, null, 2));
    return;
  }
  if (command === "inspect") {
    const bundle = await loadBundle(target);
    let selection: unknown = null;
    try {
      const saved = JSON.parse(await readProjectFile(target, "selection.json"));
      selection = sceneSelectionSchema.safeParse(saved).data ?? selectionSchema.safeParse(saved).data ?? null;
    } catch {
      /* No element selected yet. */
    }
    console.log(
      JSON.stringify(
        {
          projectDir: target,
          title: bundle.project.title,
          durationMs: totalDuration(bundle.edits),
          clips: bundle.edits.clips,
          selectedElement: selection,
          narration: bundle.narration.segments.map((segment) => ({
            id: segment.id,
            text: segment.text,
            status: !segment.audio
              ? "draft"
              : audioIsCurrent(bundle.project, segment)
                ? "ready"
                : "stale",
          })),
          warnings: bundle.project.capture.warnings,
        },
        null,
        2,
      ),
    );
    return;
  }
  throw new Error(help);
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
