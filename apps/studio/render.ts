import { chromium, type CDPSession } from "playwright";
import { serveReplay } from "./server.js";
import { loadBundle, RevisionConflict } from "./storage.js";
import { childEnv } from "./shot.js";
import { sceneAt, totalDuration } from "./model.js";
export type RenderBrowser = Awaited<ReturnType<typeof chromium.launch>>;
/** Full Chromium in new headless mode renders frames ~4–6× faster than the
 * stripped headless shell; fall back where it is not installed. */
export function launchRenderBrowser(): Promise<RenderBrowser> {
  // Pages of a film never need the person's API keys, nor does the browser.
  const env = childEnv() as Record<string, string>;
  return chromium
    .launch({ channel: "chromium", env })
    .catch(() => chromium.launch({ env }))
    .then(guarded);
}
/** On a busy Mac a write in the browser's pipe can fail halfway (ENOBUFS), and
 * the next message is cut. Playwright throws that parse error where nobody can
 * catch it: the command dies, or waits for a lost answer for ever. End this one
 * browser instead; then every waiting call fails with "browser has been
 * closed", and the caller can start again. */
export function guarded(browser: RenderBrowser): RenderBrowser {
  type Inside = { _connection?: { toImpl?: (b: unknown) => { _connection?: { _transport?: { _waitForNextTask?: (fn: () => void) => void } }; options?: { browserProcess?: { kill?: () => Promise<void> } } } | undefined } };
  const inside = (browser as unknown as Inside)._connection?.toImpl?.(browser),
    transport = inside?._connection?._transport,
    kill = inside?.options?.browserProcess?.kill;
  // Another Playwright, made otherwise: leave it as it is.
  if (typeof transport?._waitForNextTask !== "function" || !kill) return browser;
  transport._waitForNextTask = (fn) =>
    void setImmediate(() => {
      try {
        fn();
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        void kill().catch(() => {});
      }
    });
  return browser;
}
/** Errors of the pipes between Studio, the browser and ffmpeg. */
export function lostConnection(error: unknown): boolean {
  const text = `${(error as NodeJS.ErrnoException)?.code ?? ""} ${(error as Error)?.message ?? error}`;
  return /ENOBUFS|EPIPE|ECONNRESET|Target (page, context or browser has been )?(closed|crashed)|browser has been closed|Page crashed|Encoder closed early|write after end/i.test(text);
}
/** Shared deterministic player for screenshots and exports. It publishes no
 * selection/activity/playhead and never visits the original application.
 *
 * With `browser`, the player opens in a new context of that (long-lived)
 * browser and closing it leaves the browser running. `deviceScaleFactor`
 * below 1 renders small images (thumbnails) at the full layout size. */
export async function openReplayRenderer(
  dir: string,
  expectedRevision?: string,
  options: { browser?: RenderBrowser; deviceScaleFactor?: number } = {},
) {
  return open(dir, expectedRevision, options).catch((error) => {
    // A browser that stopped while it started says nothing about the film.
    if (options.browser || !lostConnection(error)) throw error;
    return open(dir, expectedRevision, options);
  });
}
async function open(
  dir: string,
  expectedRevision: string | undefined,
  options: { browser?: RenderBrowser; deviceScaleFactor?: number },
) {
  let bundle = await loadBundle(dir);
  if (expectedRevision && bundle.revision !== expectedRevision)
    throw new RevisionConflict("The project changed before rendering.");
  const preview = await serveReplay(dir, { port: 0 });
  let browser: RenderBrowser | undefined;
  let context: Awaited<ReturnType<RenderBrowser["newContext"]>> | undefined;
  /** The scene pages of the last picture. */
  let shown: string | undefined;
  let devtools: CDPSession | undefined;
  const closeAll = async () => {
    if (options.browser) await context?.close().catch(() => {});
    else await browser?.close();
    await preview.close();
  };
  try {
    browser = options.browser ?? (await launchRenderBrowser());
    context = await browser.newContext({
      viewport: {
        width: bundle.project.viewport.width,
        height: bundle.project.viewport.height,
      },
      deviceScaleFactor: options.deviceScaleFactor ?? 1,
    });
    const page = await context.newPage();
    // A broken scene script leaves an empty picture. Say which page and why.
    const problems: string[] = [];
    const report = (text: string) => {
      const line = text.replaceAll(preview.url, "").trim().slice(0, 600);
      if (problems.length < 20 && !problems.includes(line)) problems.push(line);
    };
    page.on("pageerror", (error) => {
      const at = /\/files\/([^\s?)]+)[^\s)]*?(:\d+:\d+)?\)?$/m.exec(
        error.stack ?? "",
      );
      report(`${at ? `${at[1]}${at[2] ?? ""}: ` : ""}${error.message}`);
    });
    const prepare = async () => {
      // Not its "load": with scene pages coming in, the browser sometimes never
      // reports that. What a frame needs is waited for below.
      await page.goto(`${preview.url}/?render=1`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(
        () => (window as any).__replayLab?.state().ready === true,
      );
      await page.evaluate((size) => {
        const stage = document.querySelector<HTMLElement>("#stage")!;
        stage.style.cssText = `position:fixed;left:0;top:0;width:${size.width}px;height:${size.height}px;z-index:2147483647;flex:none;min-height:0;overflow:hidden;border:0;border-radius:0;box-sizing:content-box`;
        document.body.style.overflow = "hidden";
        const style = document.createElement("style");
        style.textContent =
          "#viewport{left:0!important;top:0!important;transform:none!important;border-radius:0!important;box-shadow:none!important}#selection-box,#hover-box,#agent-target,#comment-pins,.canvas-label,.replayer-mouse{display:none!important}";
        document.head.append(style);
      }, bundle.project.viewport);
      await page.evaluate(() => (window as any).__replayLab.scenesReady());
      await page.evaluate(async () => {
        const doc =
          document.querySelector<HTMLIFrameElement>(
            "#replay iframe",
          )?.contentDocument;
        await doc?.fonts.ready;
        await Promise.all(
          [...(doc?.images ?? [])].map((img) => img.decode().catch(() => {})),
        );
      });
    };
    await prepare();
    return {
      get bundle() {
        return bundle;
      },
      page,
      /** Script errors in scene and overlay pages so far. */
      problems,
      /** Load the project again in the same page (after an edit): much
       * cheaper than a new browser. */
      reload: async () => {
        bundle = await loadBundle(dir);
        await page.setViewportSize({
          width: bundle.project.viewport.width,
          height: bundle.project.viewport.height,
        });
        await prepare();
        shown = undefined;
      },
      frame: async (
        outputMs: number,
        /** quick: a PNG with the same pixels that is bigger, but written many times faster. */
        shot: { format?: "png" | "jpeg"; quality?: number; quick?: boolean } = {},
      ) => {
        if (
          !Number.isFinite(outputMs) ||
          outputMs < 0 ||
          outputMs > totalDuration(bundle.edits)
        )
          throw new Error("Frame time is outside the edited timeline.");
        // seek() updates the DOM synchronously; the screenshot itself
        // produces a fresh frame, so no animation-frame wait is needed.
        // Videos and scenes that draw asynchronously report when they are done.
        // The browser can put the first WebGL picture of a page on the screen
        // too late when the computer is busy, and then keep it: the screenshot
        // shows the moment before. So a page that is new is drawn twice.
        const pages = [
          sceneAt(bundle.edits, outputMs)?.clip.id,
          ...(bundle.edits.overlays ?? [])
            .filter((o) => o.startMs <= outputMs && outputMs < o.endMs)
            .map((o) => o.id),
        ].join();
        const fresh = pages !== shown;
        shown = pages;
        await page.evaluate(
          async ([time, fresh]) => {
            for (let i = fresh ? 2 : 1; i > 0; i--) {
              (window as any).__replayLab.seek(time);
              await (window as any).__replayLab.scenesSettled();
              for (let k = 0; fresh && k < 2; k++)
                await new Promise((r) => requestAnimationFrame(r));
            }
          },
          [outputMs, fresh] as const,
        );
        // Playwright's "disabled" mode finish()es every animation in every
        // frame, which would freeze scene and overlay pages at their end
        // state for the rest of the export. With scenes in the project the
        // pages are seeked per frame (and the paused replay holds still).
        const scene =
          bundle.edits.clips.some((c) => c.kind === "scene") ||
          (bundle.edits.overlays ?? []).length > 0;
        if (shot.quick && scene) {
          devtools ??= await page.context().newCDPSession(page);
          const { data } = await devtools.send("Page.captureScreenshot", {
            format: "png",
            optimizeForSpeed: true,
          });
          return Buffer.from(data, "base64");
        }
        return page.screenshot({
          type: shot.format ?? "png",
          quality: shot.format === "jpeg" ? (shot.quality ?? 90) : undefined,
          animations: scene ? "allow" : "disabled",
          timeout: 15000,
        });
      },
      sceneCues: () =>
        page.evaluate(
          () =>
            (window as any).__replayLab.sceneCues() as {
              id: string;
              src: string;
              atMs: number;
              volume: number;
            }[],
        ),
      /** A recorded element at an output time, as standalone styled HTML. */
      snapshot: async (outputMs: number, target: Record<string, unknown>) => {
        await page.evaluate(async (time) => {
          (window as any).__replayLab.seek(time);
          await new Promise<void>((r) =>
            requestAnimationFrame(() => requestAnimationFrame(() => r())),
          );
        }, outputMs);
        return page.evaluate(
          (target) =>
            (window as any).__replayLab.snapshot(target) as
              | {
                  html: string;
                  rect: { x: number; y: number; width: number; height: number };
                  fontsCss: string;
                }
              | undefined,
          target,
        );
      },
      checkRevision: async () => {
        if ((await loadBundle(dir)).revision !== bundle.revision)
          throw new RevisionConflict(
            "The project changed while rendering. Retry for a consistent revision.",
          );
      },
      close: closeAll,
    };
  } catch (error) {
    await closeAll();
    throw error;
  }
}
export async function renderReplayFrame(
  dir: string,
  options: {
    outputMs?: number;
    elementRef?: string;
    expectedRevision?: string;
    timeoutMs?: number;
  } = {},
) {
  // Frames share one global queue; a render that never settles (for example
  // when the project folder is replaced mid-render) must not block it.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("Frame render timed out.")),
      options.timeoutMs ?? 60_000,
    );
  });
  const opening = openReplayRenderer(dir, options.expectedRevision);
  let renderer: Awaited<typeof opening> | undefined;
  try {
    renderer = await Promise.race([opening, timeout]);
    const outputMs = options.outputMs ?? 0;
    const bytes = await Promise.race([renderer.frame(outputMs), timeout]);
    await renderer.checkRevision();
    return { bytes, revision: renderer.bundle.revision, outputMs };
  } finally {
    clearTimeout(timer);
    if (renderer) await renderer.close().catch(() => {});
    else
      void opening.then(
        (late) => late.close().catch(() => {}),
        () => {},
      );
  }
}
