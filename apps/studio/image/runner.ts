import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright";
import { launchRenderBrowser } from "../render.js";

/**
 * Runs lab.js in a private headless Chromium page. The page reaches only this
 * loopback server: its two modules, the verified model files, the pictures
 * given to it, and one address per run to hand its results back.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const MAX_OUTPUT = 512 * 1024 * 1024;

export type Lab = {
  page: Page;
  /** Give the page a file; returns the URL lab.js can load. */
  input(file: string): string;
  /** A picture lab.js handed back with send(name, …). */
  output(name: string): Buffer;
};

export async function withLab<T>(
  models: Record<string, string>,
  run: (lab: Lab) => Promise<T>,
): Promise<T> {
  const secret = randomUUID();
  const inputs = new Map<string, string>();
  const outputs = new Map<string, Buffer>();
  const server: Server = createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      // Threads in the WASM fallback need a cross-origin isolated page.
      res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
      res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
      res.setHeader("Cache-Control", "no-store");
      const reply = (type: string, body: Buffer | string) => {
        res.setHeader("Content-Type", type);
        res.end(body);
      };
      const cookie = req.headers.cookie ?? "";
      if (req.method === "GET" && url.pathname === `/${secret}`) {
        res.setHeader("Set-Cookie", `lab=${secret}; HttpOnly; SameSite=Strict; Path=/`);
        return reply("text/html", "<!doctype html><title>lab</title>");
      }
      if (!cookie.includes(secret)) {
        res.statusCode = 403;
        return res.end();
      }
      const [, kind, name = ""] = /^\/(\w+)\/([\w.-]+)$/.exec(url.pathname) ?? [];
      if (req.method === "GET") {
        if (kind === "code" && ["lab.js", "fill.js"].includes(name))
          return reply("text/javascript", await readFile(path.join(here, name)));
        const file = kind === "model" ? models[name] : kind === "input" ? inputs.get(name) : undefined;
        if (file)
          return reply(
            /\.m?js$/.test(name) ? "text/javascript" : name.endsWith(".wasm") ? "application/wasm" : name.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream",
            await readFile(file),
          );
      }
      if (req.method === "POST" && kind === "output") {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          size += (chunk as Buffer).length;
          if (size > MAX_OUTPUT) throw new Error("Result too large.");
          chunks.push(chunk as Buffer);
        }
        outputs.set(name, Buffer.concat(chunks));
        return reply("text/plain", "ok");
      }
      res.statusCode = 404;
      res.end();
    })().catch(() => {
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const browser = await launchRenderBrowser().catch((error) => {
    server.close();
    throw error;
  });
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/${secret}`);
    await page.evaluate(async () => {
      (window as any).lab = await import("/code/lab.js" as string);
    });
    return await run({
      page,
      input(file) {
        const name = `${inputs.size}${path.extname(file).toLowerCase()}`;
        inputs.set(name, file);
        return `/input/${name}`;
      },
      output(name) {
        const bytes = outputs.get(name);
        if (!bytes) throw new Error(`The image page returned no ${name}.`);
        return bytes;
      },
    });
  } catch (error) {
    // Playwright prefixes page errors with its own call name.
    if (error instanceof Error)
      error.message = error.message.replace(/^page\.evaluate: (Error: )?/, "").split("\n    at ")[0]!;
    throw error;
  } finally {
    await browser.close();
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
