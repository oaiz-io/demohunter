import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { atomicWrite, ensureRealFolders } from "./storage.js";

/** Put three.js into a project's scene kit as one file, so a film with actors
 * needs no network and no build step. Only projects that use actors get it. */
let bundled: Promise<string> | undefined;
export function threeBundle(): Promise<string> {
  return (bundled ??= (async () => {
    const require = createRequire(import.meta.url);
    const root = path.dirname(path.dirname(require.resolve("three")));
    const { version } = JSON.parse(await readFile(path.join(root, "package.json"), "utf8")) as { version: string };
    const out = await build({
      stdin: {
        contents: 'export * from "three"; export { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";',
        resolveDir: import.meta.dirname,
      },
      bundle: true, format: "esm", minify: true, write: false, legalComments: "none", target: "es2022",
    });
    const licence = (await readFile(path.join(root, "LICENSE"), "utf8")).trim().replaceAll("*/", "");
    return `/* three.js ${version} — https://threejs.org\n\n${licence}\n*/\n${out.outputFiles[0]!.text}`;
  })());
}
export async function installThree(dir: string): Promise<string> {
  const target = path.join(await ensureRealFolders(dir, "scenes/kit"), "three.js");
  const text = await threeBundle();
  if ((await readFile(target, "utf8").catch(() => "")) !== text) await atomicWrite(target, text);
  return "scenes/kit/three.js";
}
