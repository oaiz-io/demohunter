import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { createHash } from "node:crypto";
import { lstat, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { z } from "zod";
import { loadBundle, readProjectFile, safeFile, writeJson } from "./storage.js";
import { sceneSelectionSchema, selectionSchema, targetSchema, validateBundle } from "./model.js";
import { elementPatchSchema } from "./element-edit.js";
import { regenerateNarration } from "./narration.js";
import type { SpeechKeyStore } from "./speech-keys.js";
import {
  ReplayWorkspace,
  readOptional,
  timelineKinds,
  timelinePatchSchema,
} from "./workspace.js";
import { readActivity } from "./activity.js";
import { contract } from "./contract.js";
import { historySummary } from "./storage.js";
import { fontFile } from "./fonts.js";
import { projectFrame, projectScreenshot } from "./poster.js";
import { elementSpans, type ElementSpans } from "./frame-key.js";
import { createRequire } from "node:module";
import { hostAllowed, scenesTrusted } from "./trust.js";
import { readFormat } from "./format.js";

const require = createRequire(import.meta.url);
/** The replay player ships with Studio; project folders never supply code. */
const rrwebDir = path.dirname(require.resolve("rrweb"));
const vendor: Record<string, [file: string, type: string]> = {
  "/vendor/rrweb.js": [path.join(rrwebDir, "rrweb.umd.cjs"), "text/javascript"],
  "/vendor/rrweb.css": [path.join(rrwebDir, "style.css"), "text/css"],
};
/** Captured asset URLs inside recordings and stylesheets (sha-named files). */
const assetUrl = /(?<![\w/])\/files\/assets\/(?=[0-9a-f]{20}\.)/g;

const here = path.dirname(fileURLToPath(import.meta.url));
const mime: Record<string, string> = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
  ".css": "text/css",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".opus": "audio/ogg",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".m4a": "audio/mp4",
  ".jpeg": "image/jpeg",
  ".avif": "image/avif",
  ".otf": "font/otf",
  ".json": "application/json",
  ".vtt": "text/vtt",
  ".html": "text/html; charset=utf-8",
};
let assetsPromise:
  | Promise<{ js: Uint8Array; html: string; css: Buffer }>
  | undefined;
function browserAssets() {
  if (assetsPromise) return assetsPromise;
  assetsPromise = (async () => {
    const compiled = await build({
      entryPoints: [path.join(here, "web/app.ts")],
      bundle: true,
      write: false,
      format: "iife",
      platform: "browser",
      target: "es2022",
      logLevel: "silent",
      minify: true,
    });
    return {
      js: compiled.outputFiles[0]!.contents,
      html: await readFile(path.join(here, "web/index.html"), "utf8"),
      css: Buffer.concat([
        await readFile(path.join(here, "web/style.css")),
        await readFile(path.join(here, "web/speech-keys.css")),
      ]),
    };
  })();
  // A failed build (e.g. a syntax error while developing) is retried.
  assetsPromise.catch(() => (assetsPromise = undefined));
  return assetsPromise;
}

export async function createReplayHandler(
  projectDir: string,
  options: {
    basePath?: string;
    library?: boolean;
    /** Studio library root: agents connect to the workspace, not one demo. */
    workspaceRoot?: string;
    /** The --host the service listens on (loopback names are always allowed). */
    host?: string;
    /** Saved speech API keys (default: the person's Keychain or key file). */
    speechKeys?: SpeechKeyStore;
  } = {},
) {
  const basePath = options.basePath ?? "";
  const dir = path.resolve(projectDir);
  await loadBundle(dir);
  const workspace = await ReplayWorkspace.open(dir);
  const assets = await browserAssets();
  const appJs = assets.js;
  const html = assets.html
    .replaceAll('href="/', `href="${basePath}/`)
    .replaceAll('src="/', `src="${basePath}/`);
  const css = assets.css;
  let narrating = false,
    narrationMessage = "",
    narrationError = "";
  const jobs = new Set<Promise<unknown>>();
  /** When each recorded element is on the page (for thumbnail keys). */
  let spans: ElementSpans | undefined;
  let exportState: {
    running: boolean;
    message: string;
    error?: string;
    directory?: string;
  } = { running: false, message: "" };

  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self'; frame-src 'self' about: blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    );
    try {
      if (!hostAllowed(req, options.host))
        return json(res, { error: "Unknown host." }, 421);
      // Other sites may link to Studio (a page navigation) but never call it.
      if (req.headers["sec-fetch-site"] === "cross-site" && req.headers["sec-fetch-mode"] !== "navigate")
        return json(res, { error: "Cross-site requests are disabled." }, 403);
      const url = new URL(req.url ?? "/", "http://localhost");
      if (req.method === "GET" && vendor[url.pathname]) {
        const [file, type] = vendor[url.pathname]!;
        res.setHeader("Cache-Control", "public, max-age=86400");
        return send(res, await readFile(file), type);
      }
      if (req.method === "POST") {
        // Local write endpoints may only be called from this editor or a local CLI.
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host)
          return json(res, { error: "Cross-origin writes are disabled." }, 403);
        if (req.headers["sec-fetch-site"] === "cross-site")
          return json(res, { error: "Cross-site writes are disabled." }, 403);
      }
      if (req.method === "GET" && url.pathname === "/")
        return send(
          res,
          html.replace(
            'href="#studio-library"',
            options.library ? 'href="/"' : 'href="#" hidden',
          ),
          "text/html",
        );
      if (req.method === "GET" && url.pathname === "/app.js")
        return sendTagged(req, res, appJs, "text/javascript");
      if (req.method === "GET" && url.pathname === "/style.css")
        return sendTagged(req, res, css, "text/css");
      if (req.method === "GET" && url.pathname.startsWith("/fonts/")) {
        const font = fontFile(url.pathname.slice("/fonts/".length));
        if (!font) return json(res, { error: "Not found" }, 404);
        res.setHeader("Cache-Control", "public, max-age=86400");
        return send(res, await font, "font/woff2");
      }
      if (req.method === "GET" && url.pathname === "/api/frame") {
        const t = Number(url.searchParams.get("t") ?? 0);
        if (!Number.isFinite(t) || t < 0)
          return json(res, { error: "Invalid frame time" }, 400);
        // A thumbnail the page no longer waits for is not rendered.
        const gone = new AbortController();
        res.once("close", () => {
          if (!res.writableFinished) gone.abort();
        });
        spans ??= elementSpans(workspace.index);
        const frame = await projectFrame(dir, t, { spans, signal: gone.signal });
        // The URL names the revision (`r`): the image may be kept for good
        // only when it shows exactly that revision.
        res.setHeader(
          "Cache-Control",
          url.searchParams.get("r") === frame.revision
            ? "private, max-age=31536000, immutable"
            : "no-store",
        );
        return send(res, frame.bytes, "image/jpeg");
      }
      if (req.method === "GET" && url.pathname === "/api/screenshot") {
        // Full-size PNG from the warm renderer, for MCP get_screenshot.
        const t = Number(url.searchParams.get("t") ?? 0);
        if (!Number.isFinite(t) || t < 0)
          return json(res, { error: "Invalid frame time" }, 400);
        const shot = await projectScreenshot(
          dir,
          t,
          url.searchParams.get("expectedRevision") ?? undefined,
        );
        res.setHeader("X-DemoHunter-Revision", shot.revision);
        return send(res, shot.bytes, "image/png");
      }
      if (req.method === "GET" && url.pathname === "/api/contract")
        return json(res, contract);
      if (req.method === "GET" && url.pathname === "/api/activity")
        return json(res, await readActivity(dir));
      if (req.method === "GET" && url.pathname === "/api/project")
        return json(res, await loadBundle(dir));
      if (req.method === "GET" && url.pathname === "/api/workspace")
        // Large (the element index) and mostly the same: revalidated, 304
        // when the body is unchanged.
        return jsonTagged(req, res, {
          index: workspace.index,
          projectDir: dir,
          captureBundle: (await readFormat(dir))?.formatVersion === 2 ? "capture.dhcapture" : undefined,
          // Workspace-scoped: the MCP server edits whichever demo is open
          // in Studio, so one connection serves every demo in the library.
          connection: options.workspaceRoot
            ? {
                command: process.execPath,
                // Agents' renders (screenshots, lifts) obey the same trust.
                args: [
                  path.join(here, "cli.ts"),
                  "mcp",
                  options.workspaceRoot,
                  ...(scenesTrusted(dir) ? [] : ["--restricted"]),
                ],
                scope: "workspace",
                name: `demohunter-${
                  path
                    .basename(options.workspaceRoot)
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, "-")
                    .replace(/^-|-$/g, "")
                    .slice(0, 40) || "studio"
                }`,
              }
            : {
                command: process.execPath,
                args: [
                  path.join(here, "cli.ts"),
                  "mcp",
                  dir,
                  ...(scenesTrusted(dir) ? [] : ["--restricted"]),
                ],
                scope: "project",
              },
          // Scene pages run scripts only in trusted folders.
          trusted: scenesTrusted(dir),
          sourceBoundary:
            "Captured HTML is a recording artifact. Original source locations are available only when explicitly annotated by the app.",
        });
      if (req.method === "GET" && url.pathname === "/api/history")
        return json(res, await workspace.history());
      if (req.method === "GET" && url.pathname === "/api/events")
        return sendTagged(
          req,
          res,
          (await readProjectFile(dir, "events.json")).replace(
            assetUrl,
            `${basePath}/files/assets/`,
          ),
          "application/json",
        );
      if (req.method === "GET" && url.pathname === "/api/status") {
        try {
          const history = await historySummary(dir);
          return jsonRevalidated(req, res, {
            revision: (await loadBundle(dir)).revision,
            narrating,
            narrationMessage,
            narrationError,
            command: await readOptional(dir, "preview-command.json"),
            historyCount: history.length,
            history: history.slice(0, 50),
            activity: await readActivity(dir),
            export: exportState,
          });
        } catch (error) {
          return jsonRevalidated(req, res, {
            error: message(error),
            narrating,
            narrationMessage,
            narrationError,
          });
        }
      }
      if (req.method === "POST" && url.pathname === "/api/export") {
        if (exportState.running)
          return json(res, { error: "An export is already running." }, 409);
        // Claim the slot before any await, so a double click can't start two.
        const previous = exportState;
        exportState = { running: true, message: "Preparing saved replay…" };
        try {
        const input = z
          .object({
            revision: z.string(),
            fps: z.number().int().min(1).max(60).default(24),
            strictAudio: z.boolean().default(false),
          })
          .strict()
          .parse(await body(req));
        const current = await loadBundle(dir);
        if (current.revision !== input.revision) {
          exportState = previous;
          return json(
            res,
            {
              error:
                "Project changed. Review the latest revision before exporting.",
            },
            409,
          );
        }
        // A repository can't redirect exports elsewhere with a link.
        const exportsDir = path.join(dir, "exports");
        if ((await lstat(exportsDir).catch(() => undefined))?.isSymbolicLink()) {
          exportState = previous;
          return json(res, { error: "exports/ must be a folder inside the project, not a link." }, 400);
        }
        const destination = path.join(exportsDir, `export-${Date.now()}`);
        const job = import("./export.js")
          .then(({ exportReplay }) =>
            exportReplay(dir, destination, {
              fps: input.fps,
              strictAudio: input.strictAudio,
              expectedRevision: input.revision,
              onProgress: (message) => {
                exportState.message = message;
              },
            }),
          )
          .then((result) => {
            exportState = {
              running: false,
              message: result.problems?.length
                ? `Export ready, but a scene had an error: ${result.problems[0]}`
                : "Export ready",
              ...(result.problems?.length ? { problems: result.problems } : {}),
              directory: result.directory,
            };
          })
          .catch((error) => {
            exportState = {
              running: false,
              message: "Export failed",
              error: message(error),
            };
          })
          .finally(() => jobs.delete(job));
        jobs.add(job);
        return json(res, { ok: true }, 202);
        } catch (error) {
          exportState = previous;
          throw error;
        }
      }
      if (
        req.method === "GET" &&
        url.pathname.startsWith("/api/export/download/")
      ) {
        const name = url.pathname.split("/").at(-1)!;
        if (
          !["video.mp4", "captions.vtt", "manifest.json"].includes(name) ||
          !exportState.directory
        )
          return json(res, { error: "Export not available" }, 404);
        const file = await safeFile(
          dir,
          path.relative(dir, path.join(exportState.directory, name)),
        );
        res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
        return send(
          res,
          await readFile(file),
          mime[path.extname(file)] ?? "application/json",
        );
      }
      if (req.method === "POST" && url.pathname === "/api/selection") {
        const value = await body(req);
        if (typeof value === "object" && value !== null && "clear" in value) {
          z.object({ clear: z.literal(true) })
            .strict()
            .parse(value);
          await unlink(path.join(dir, "selection.json")).catch((error) => {
            if (error.code !== "ENOENT") throw error;
          });
          return json(res, { ok: true });
        }
        if (typeof value === "object" && value !== null && "target" in value) {
          await writeJson(
            path.join(dir, "selection.json"),
            sceneSelectionSchema.parse(value),
          );
          return json(res, { ok: true });
        }
        const selection = selectionSchema.parse(value);
        if (selection.elementRef) workspace.element(selection.elementRef);
        await writeJson(path.join(dir, "selection.json"), selection);
        return json(res, { ok: true });
      }
      if (req.method === "POST" && url.pathname === "/api/preview-state") {
        const value = z
          .object({
            outputMs: z.number().finite().nonnegative(),
            sourceMs: z.number().finite().nonnegative(),
            playing: z.boolean(),
            elementRef: z.string().optional(),
            html: z.string().max(30000).optional(),
            styles: z.record(z.string(), z.string()).optional(),
            bounds: z
              .object({
                x: z.number(),
                y: z.number(),
                width: z.number(),
                height: z.number(),
              })
              .optional(),
            acknowledgedCommand: z.string().optional(),
          })
          .strict()
          .parse(await body(req));
        if (value.elementRef) workspace.element(value.elementRef);
        await writeJson(path.join(dir, "preview-state.json"), {
          ...value,
          updatedAt: new Date().toISOString(),
        });
        return json(res, { ok: true });
      }
      if (req.method === "POST" && url.pathname === "/api/comments") {
        const value = z
          .discriminatedUnion("action", [
            z
              .object({
                action: z.literal("add"),
                expectedRevision: z.string(),
                elementRef: z.string().optional(),
                target: targetSchema.optional(),
                timeMs: z.number().finite().nonnegative(),
                endMs: z.number().finite().nonnegative().optional(),
                body: z.string().min(1).max(10000),
                author: z.string().optional(),
              })
              .strict(),
            z
              .object({
                action: z.literal("update"),
                expectedRevision: z.string(),
                threadId: z.string(),
                status: z.enum(["open", "resolved"]).optional(),
                reply: z.string().min(1).max(10000).optional(),
                author: z.string().optional(),
              })
              .strict(),
          ])
          .parse(await body(req));
        return json(
          res,
          value.action === "add"
            ? await workspace.addComment(value)
            : await workspace.commentAction(value),
        );
      }
      if (req.method === "POST" && url.pathname === "/api/element-edit") {
        const input = z
          .object({
            revision: z.string(),
            target: targetSchema,
            patch: elementPatchSchema,
            // Parts that change with it: one step to undo.
            also: z
              .array(z.object({ target: targetSchema, patch: elementPatchSchema }).strict())
              .max(200)
              .optional(),
          })
          .strict()
          .parse(await body(req));
        const result = await workspace.editElement(
          input.revision,
          input.target,
          input.patch,
          input.also,
        );
        return json(res, { revision: result.revision });
      }
      if (req.method === "POST" && url.pathname === "/api/timeline") {
        const input = z
          .object({
            revision: z.string(),
            kind: z.enum(timelineKinds),
            id: z.string().max(200),
            patch: timelinePatchSchema.default({}),
            remove: z.boolean().default(false),
          })
          .strict()
          .parse(await body(req));
        const result = await workspace.editItem(
          input.revision,
          input.kind,
          input.id,
          input.patch,
          input.remove,
        );
        return json(res, { revision: result.revision });
      }
      if (req.method === "POST" && url.pathname === "/api/undo") {
        const value = z
          .object({
            revision: z.string(),
            steps: z.number().int().min(1).max(50).default(1),
          })
          .strict()
          .parse(await body(req));
        return json(res, {
          revision: (await workspace.undo(value.revision, value.steps))
            .revision,
        });
      }
      if (req.method === "POST" && url.pathname === "/api/save") {
        const request = z
          .object({
            file: z.enum([
              "edits.json",
              "narration.json",
              "project.json",
              "comments.json",
            ]),
            value: z.unknown(),
            revision: z.string(),
          })
          .strict()
          .parse(await body(req));
        const result = await workspace.change(
          request.revision,
          `Save ${request.file}`,
          (draft) => {
            const key = (
              {
                "edits.json": "edits",
                "narration.json": "narration",
                "project.json": "project",
                "comments.json": "comments",
              } as const
            )[request.file];
            Object.assign(draft, { [key]: request.value });
          },
        );
        return json(res, { ok: true, revision: result.revision });
      }
      if (req.method === "POST" && url.pathname === "/api/narrate") {
        const request = z
          .object({ segmentIds: z.array(z.string()).min(1).optional() })
          .strict()
          .parse(await body(req));
        if (narrating)
          return json(
            res,
            { error: "Narration is already regenerating." },
            409,
          );
        narrating = true;
        narrationError = "";
        narrationMessage = "Resolving narration…";
        const job = regenerateNarration(dir, {
          fit: true,
          segmentIds: request.segmentIds,
          speechKeys: options.speechKeys,
          onProgress: (text) => {
            narrationMessage = text;
          },
        })
          .then((result) => {
            narrationMessage = `${result.generated} segments ready${result.skipped ? `; ${result.skipped} changed during synthesis, retry to regenerate` : ""}.`;
          })
          .catch((error) => {
            narrationError = message(error);
          })
          .finally(() => {
            narrating = false;
            jobs.delete(job);
          });
        jobs.add(job);
        return json(res, { ok: true }, 202);
      }
      if (req.method === "GET" && url.pathname.startsWith("/files/")) {
        // Normalise before the allow-list, so "scenes/..%2fproject.json"
        // can't reach other project files.
        const relative = path.posix.normalize(
          decodeURIComponent(url.pathname.slice("/files/".length)),
        );
        if (
          !/^(assets|audio|scenes)\//.test(relative) ||
          relative.split("/").includes("..") ||
          relative.includes("\0")
        )
          return json(res, { error: "Unknown file." }, 404);
        const extension = path.extname(relative).toLowerCase();
        if (relative.startsWith("scenes/")) {
          // Scene pages are project code (like tour files): inline scripts and
          // styles run, but only local files load, so renders stay offline. In
          // folders that aren't trusted the editor sandboxes them (no scripts).
          res.setHeader(
            "Content-Security-Policy",
            `${scenesTrusted(dir) ? "" : "sandbox allow-same-origin; "}default-src 'self'; script-src 'self'${scenesTrusted(dir) ? " 'unsafe-inline' 'wasm-unsafe-eval'" : ""}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'self'`,
          );
          if (!scenesTrusted(dir) && [".js", ".mjs"].includes(extension))
            return json(res, { error: "Scene scripts are off for this folder." }, 403);
        } else {
          // Captured assets and audio are passive data: never scripts or
          // pages, and inert even when opened directly.
          if ([".js", ".mjs", ".html", ".htm", ".xhtml"].includes(extension))
            return json(res, { error: "Unknown file." }, 404);
          res.setHeader(
            "Content-Security-Policy",
            "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; font-src 'self' data:",
          );
        }
        const file = relative.startsWith("assets/") ? relative : await safeFile(dir, relative);
        if (path.extname(file).toLowerCase() !== extension)
          return json(res, { error: "Unknown file." }, 404);
        let data = relative.startsWith("assets/")
          ? await readProjectFile(dir, relative, null)
          : await readFile(file);
        if (extension === ".css" && basePath)
          data = Buffer.from(
            data.toString().replace(assetUrl, `${basePath}/files/assets/`),
          );
        // The type follows the requested name, and a link may not change it
        // (a.json pointing at b.js must not be served as a script).
        const type = mime[extension] ?? "application/octet-stream";
        res.setHeader("Accept-Ranges", "bytes");
        // Captured assets are named by their content hash: the same URL is
        // always the same bytes. Audio and scenes change in place (no-store).
        if (/^assets\/[0-9a-f]{20}\.[\w]+$/.test(relative))
          res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
        if (req.headers.range) {
          const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
          const start = Number(match?.[1]);
          const end = match?.[2] ? Number(match[2]) : data.length - 1;
          if (!match || start > end || end >= data.length) {
            res.setHeader("Content-Range", `bytes */${data.length}`);
            return send(res, "", type, 416);
          }
          res.setHeader(
            "Content-Range",
            `bytes ${start}-${end}/${data.length}`,
          );
          return send(res, data.subarray(start, end + 1), type, 206);
        }
        // Audio and scene files change in place: revalidated by body hash.
        // Not a big one (a 3D model): when a page that loads it closes, the
        // browser's cache fails the same load of the other pages.
        if (!relative.startsWith("assets/") && data.length < 1_000_000)
          return sendTagged(req, res, data, type);
        return send(res, data, type);
      }
      return json(res, { error: "Not found." }, 404);
    } catch (error) {
      return json(
        res,
        { error: message(error) },
        (error as { status?: number }).status ??
          ((error as NodeJS.ErrnoException).code === "ENOENT" ? 404 : 400),
      );
    }
  };
  return {
    handler,
    projectDir: dir,
    close: async () => {
      await Promise.all([...jobs]);
    },
  };
}

export async function serveReplay(
  projectDir: string,
  options: { port?: number; host?: string } = {},
) {
  const replay = await createReplayHandler(projectDir, { host: options.host });
  const dir = replay.projectDir;
  const server = createServer(replay.handler);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 4310, options.host ?? "127.0.0.1", resolve);
  });
  const port = (server.address() as { port: number }).port;
  const hostname =
    options.host && !["0.0.0.0", "127.0.0.1", "::"].includes(options.host)
      ? options.host
      : "localhost";
  return {
    server,
    url: `http://${hostname}:${port}`,
    projectDir: dir,
    close: async () => {
      await replay.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function send(
  res: ServerResponse,
  data: string | Uint8Array,
  contentType: string,
  status = 200,
): void {
  res.writeHead(status, { "Content-Type": contentType });
  res.end(data);
}
const tags = new WeakMap<object, string>();
/** Fixed bytes for the life of the process (bundles, CSS): an ETag, and the
 * browser asks again each time (`no-cache`), so a restart with new code is
 * never hidden; an unchanged file is a bodiless 304. */
export function sendTagged(
  req: IncomingMessage,
  res: ServerResponse,
  data: Uint8Array | string,
  type: string,
): void {
  // The tag is the hash of the body sent now, so it can never vouch for
  // older content.
  let tag = typeof data === "string" ? undefined : tags.get(data);
  if (!tag) {
    tag = `"${createHash("sha1").update(data).digest("base64url")}"`;
    if (typeof data !== "string") tags.set(data, tag);
  }
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("ETag", tag);
  if (req.headers["if-none-match"] === tag) {
    res.writeHead(304);
    res.end();
    return;
  }
  send(res, data, type);
}
function jsonTagged(req: IncomingMessage, res: ServerResponse, value: unknown): void {
  sendTagged(req, res, JSON.stringify(value), "application/json");
}
/** Polled state: never stored (no-store), but the poller sends back the
 * last ETag and an unchanged body costs a 304. The tag hashes the body
 * computed now, so it never vouches for an older state. */
function jsonRevalidated(
  req: IncomingMessage,
  res: ServerResponse,
  value: unknown,
): void {
  const text = JSON.stringify(value);
  const tag = `"${createHash("sha1").update(text).digest("base64url")}"`;
  res.setHeader("ETag", tag);
  if (req.headers["if-none-match"] === tag) {
    res.setHeader("Cache-Control", "no-store");
    res.writeHead(304);
    res.end();
    return;
  }
  send(res, text, "application/json");
}
function json(res: ServerResponse, value: unknown, status = 200): void {
  send(res, JSON.stringify(value), "application/json", status);
}
async function body(req: IncomingMessage): Promise<unknown> {
  let length = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const data = Buffer.from(chunk);
    length += data.length;
    if (length > 1_000_000) throw new Error("Request is too large.");
    chunks.push(data);
  }
  const text = Buffer.concat(chunks).toString();
  return text ? JSON.parse(text) : {};
}
