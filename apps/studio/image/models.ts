import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { chmod, lstat, mkdir, open, readdir, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

/**
 * The local vision models of `studio image`, and the runtime that runs them
 * in the Chromium Studio already installs. Nothing here is an npm dependency:
 * files download once, when a tool first needs them, into a private per-user
 * cache. Every file is pinned by version and SHA-256, so a changed or damaged
 * download is refused. Pictures never leave the computer.
 */
export type ModelFile = { url: string; sha256: string; bytes: number };
export type ModelName = "segment" | "depth" | "fill";

const ORT = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist";
const SAM =
  "https://huggingface.co/onnx-community/sam2.1-hiera-small-ONNX/resolve/e0218acf80c8609ba2c7e53ef9666927653193fa/onnx";

/** ONNX Runtime Web 1.31.1 (MIT). */
const RUNTIME: Record<string, ModelFile> = {
  "ort.webgpu.min.mjs": {
    url: `${ORT}/ort.webgpu.min.mjs`,
    sha256: "329cd956772397a1aedd668e911195d39afefb182f6fc14aafa4f08ac8d8f379",
    bytes: 70742,
  },
  "ort-wasm-simd-threaded.asyncify.mjs": {
    url: `${ORT}/ort-wasm-simd-threaded.asyncify.mjs`,
    sha256: "59cf781530e1a16df2a291d78798e3ec1152467edaec402d6f9599d85047c302",
    bytes: 53457,
  },
  "ort-wasm-simd-threaded.asyncify.wasm": {
    url: `${ORT}/ort-wasm-simd-threaded.asyncify.wasm`,
    sha256: "ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec",
    bytes: 28747738,
  },
};

export const MODELS: Record<
  ModelName,
  { title: string; license: string; files: Record<string, ModelFile> }
> = {
  segment: {
    title: "SAM 2.1 Hiera small",
    license: "Apache-2.0",
    files: {
      "sam-encoder.onnx": {
        url: `${SAM}/vision_encoder_fp16.onnx`,
        sha256: "f236074c31a7ba9d1e00362e8c29cb95bf9dcdd61e208048493902878d9dc4db",
        bytes: 422501,
      },
      "vision_encoder_fp16.onnx_data": {
        url: `${SAM}/vision_encoder_fp16.onnx_data`,
        sha256: "557e013522bace72a6b8441f66747f1c4b2a237d1e3c86f84dba86b6d814ec1f",
        bytes: 81182784,
      },
      "sam-decoder.onnx": {
        url: `${SAM}/prompt_encoder_mask_decoder.onnx`,
        sha256: "079c59b261f723ff5c6a125e69b0170a957b21c58738c28d2b0394ecd0587d7f",
        bytes: 213114,
      },
      "prompt_encoder_mask_decoder.onnx_data": {
        url: `${SAM}/prompt_encoder_mask_decoder.onnx_data`,
        sha256: "f9e59a584ab8ced21fa812c211bc01084204db1c9e92a5ef4fb3a49972b4e864",
        bytes: 20958208,
      },
    },
  },
  depth: {
    title: "Depth Anything V2 Small",
    license: "Apache-2.0",
    files: {
      "depth.onnx": {
        url: "https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_fp16.onnx",
        sha256: "2df6223f206b5164e21f664ace61dabeb9bb6a49b8b5a3e00510b4807d0f5b04",
        bytes: 49642442,
      },
    },
  },
  fill: {
    title: "LaMa (big-lama)",
    license: "Apache-2.0 code; trained on Places2",
    files: {
      "lama.onnx": {
        url: "https://huggingface.co/Carve/LaMa-ONNX/resolve/c3c0c9e468934d62e79c329e35d82dd09ff8c444/lama_fp32.onnx",
        sha256: "1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6",
        bytes: 208044816,
      },
    },
  },
};

/** Private per-user folder for the models (DEMOHUNTER_MODELS overrides). */
export function modelFolder(): string {
  if (process.env.DEMOHUNTER_MODELS)
    return path.resolve(process.env.DEMOHUNTER_MODELS);
  const base =
    process.platform === "darwin"
      ? path.join(homedir(), "Library/Caches")
      : process.env.XDG_CACHE_HOME || path.join(homedir(), ".cache");
  return path.join(base, "demohunter-studio", "models");
}

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

/** Files already checked by this process: hashing 200 MB takes a moment. */
const checked = new Set<string>();

async function ensureFile(
  folder: string,
  name: string,
  spec: ModelFile,
  onProgress?: (message: string) => void,
): Promise<string> {
  const target = path.join(folder, `${spec.sha256.slice(0, 12)}-${name}`);
  if (checked.has(target)) return target;
  const info = await lstat(target).catch(() => undefined);
  if (info?.isFile() && (await sha256(target)) === spec.sha256) {
    checked.add(target);
    return target;
  }
  if (info) await rm(target, { recursive: false, force: true });
  onProgress?.(
    `Downloading ${name}${spec.bytes > 1e6 ? ` (${Math.round(spec.bytes / 1e6)} MB)` : ""}, once`,
  );
  const response = await fetch(spec.url).catch((error) => {
    throw new Error(
      `Could not download ${name}: ${error instanceof Error ? error.message : error}. The first use of a vision model needs the network; polygon, colour and brightness cuts and --no-model do not.`,
    );
  });
  if (!response.ok || !response.body)
    throw new Error(`Could not download ${name} (HTTP ${response.status}).`);
  // What a stopped download left behind.
  for (const old of await readdir(folder)) {
    const file = path.join(folder, old);
    if (!old.startsWith(`${path.basename(target)}.`) || !old.endsWith(".tmp")) continue;
    const { mtimeMs } = await lstat(file).catch(() => ({ mtimeMs: Date.now() }));
    if (Date.now() - mtimeMs > 3_600_000) await rm(file, { force: true });
  }
  const temp = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    const hash = createHash("sha256");
    const handle = await open(temp, "wx", 0o600);
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        hash.update(chunk);
        await handle.write(chunk);
      }
    } finally {
      await handle.close();
    }
    if (hash.digest("hex") !== spec.sha256)
      throw new Error(
        `${name} does not match its pinned checksum. Nothing was installed; try again later.`,
      );
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
  checked.add(target);
  return target;
}

/** The runtime plus one model: name → verified local file. */
export async function ensureModel(
  model: ModelName,
  onProgress?: (message: string) => void,
): Promise<Record<string, string>> {
  const folder = modelFolder();
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const info = await lstat(folder);
  if (info.isSymbolicLink() || !info.isDirectory())
    throw new Error(`${folder} must be a folder, not a link.`);
  await chmod(folder, 0o700).catch(() => {});
  const wanted = { ...RUNTIME, ...MODELS[model].files };
  const files: Record<string, string> = {};
  await Promise.all(
    Object.entries(wanted).map(async ([name, spec]) => {
      files[name] = await ensureFile(folder, name, spec, onProgress);
    }),
  );
  return files;
}
