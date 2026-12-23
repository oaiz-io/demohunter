/** Writes weights.json: every file of the lab's models with its size and
 * SHA-256, at a fixed commit. Run by hand when a model changes:
 *   bun apps/studio/lab/pin.ts [tool] */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Weight } from "../lab.js";

/** tool → [repository, folder under the tool's weights, which files] */
const FROM: Record<string, [repo: string, to: string, files: RegExp][]> = {
  motion: [
    ["nvidia/Kimodo-SOMA-RP-v1.2", "Kimodo-SOMA-RP-v1.2", /\.(safetensors|yaml|json|npy)$/],
    ["ubaada/kimodo-qwen3-0.6b-adapter", "adapter", /^[^/]+\.(safetensors|json)$/],
    ["Qwen/Qwen3-Embedding-0.6B", "encoder", /^[^/]+\.(safetensors|json|txt)$/],
  ],
  rig: [
    ["VAST-AI/SkinTokens", ".", /^experiments\/.*\.ckpt$/],
    ["Qwen/Qwen3-0.6B", "models/Qwen3-0.6B", /^(config|generation_config)\.json$/],
  ],
  model: [
    ["microsoft/TRELLIS.2-4B", "trellis2", /^(?!.*(1024|_enc_)).*\.(safetensors|json)$/],
    ["microsoft/TRELLIS-image-large", "trellis1", /^ckpts\/ss_dec_.*\.(safetensors|json)$/],
    ["camenduru/dinov3-vitl16-pretrain-lvd1689m", "dinov3", /^[^/]+\.(safetensors|json)$/],
    ["ZhengPeng7/BiRefNet", "birefnet", /^[^/]+\.(safetensors|json|py)$/],
  ],
  sound: [
    ["OpenMOSS-Team/MOSS-SoundEffect-v2.0", "moss", /\.(safetensors|json|txt|pth)$/],
    ["hexgrad/Kokoro-82M", "kokoro", /^(config\.json|kokoro-v1_0\.pth|voices\/[ab][fm]_\w+\.pt)$/],
    ["MIT/ast-finetuned-audioset-10-10-0.4593", "ear", /^(model\.safetensors|(preprocessor_)?config\.json)$/],
  ],
  draw: [["mflux-community/flux2-klein-4b-mflux-q8", ".", /\.(safetensors|json|txt|jinja)$/]],
};

const file = path.join(import.meta.dirname, "weights.json");
const all: Record<string, Weight[]> = JSON.parse(await readFile(file, "utf8").catch(() => "{}"));
for (const tool of process.argv[2] ? [process.argv[2]] : Object.keys(FROM)) {
  all[tool] = [];
  for (const [repo, to, files] of FROM[tool]!) {
    const { sha } = (await (await fetch(`https://huggingface.co/api/models/${repo}`)).json()) as { sha: string };
    const tree = (await (await fetch(`https://huggingface.co/api/models/${repo}/tree/${sha}?recursive=true`)).json()) as { type: string; path: string; size: number; lfs?: { oid: string } }[];
    for (const f of tree.filter((f) => f.type === "file" && files.test(f.path))) {
      const url = `https://huggingface.co/${repo}/resolve/${sha}/${f.path}`;
      const sha256 = f.lfs?.oid ?? createHash("sha256").update(new Uint8Array(await (await fetch(url)).arrayBuffer())).digest("hex");
      all[tool]!.push({ to: path.posix.join(to, f.path), url, bytes: f.size, sha256 });
    }
  }
  console.log(tool, all[tool]!.length, "files", Math.round(all[tool]!.reduce((n, f) => n + f.bytes, 0) / 1e6), "MB");
}
await writeFile(file, `${JSON.stringify(all, null, 1)}\n`);
