import { mkdtemp, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import { readArguments } from "../actor/command.js";
import { labRun } from "../lab.js";
import { FFMPEG, run } from "../shot.js";
import { ensureIgnoredFolder, ensureRealFolders, writeJson } from "../storage.js";
import { fft } from "./analyze.js";
import { decodeWav, encodeWav, peakAbs, type PcmAudio, type Stereo } from "./dsp.js";
import { atomicWrite } from "../storage.js";

export const madeHelp = `bun run studio sound <project-dir> make <name> --text "<what you hear>" [--seconds 4]
    [--takes 3] [--seed 1]   A real-sounding effect from words: audio/made/<name>.wav.
    Several takes: audio/made/<name>-<seed>.wav; use the best. "hears" is what a
    listener model hears in it. Needs the lab tool sound.
bun run studio sound <project-dir> listen <audio or video file>
    What one hears in a sound or in the finished film, for every 2 seconds.
bun run studio sound <project-dir> voice <name> --text "<line>" [--voice af_heart] [--speed 1]
    A spoken line, made on this computer: audio/voice/<name>.wav, and its mouth.
    Voices: af_* am_* (American), bf_* bm_* (British). Needs the lab tool sound.
bun run studio sound <project-dir> mouth <name> --from <audio file>
    The mouth of any spoken line, for hero.say("<name>") in a scene.`;

/** What the listener model hears → how sure it is, 0 to 1. */
type Hears = Record<string, number>;
const NAME = /^[a-z0-9][a-z0-9-]{0,60}$/i;
export const MOUTH_FPS = 30;
/** How far the mouth is open, wide (ee) and round (oo), and how loud the voice is; 30 values a second, 0 to 1. */
export interface Mouth { format: "demohunter.mouth"; version: 1; fps: number; durationMs: number; open: number[]; wide: number[]; round: number[]; loud: number[] }

/** Speech sounds, as the voice writes them → [open, wide, round]. */
const SHAPES: [sounds: string, shape: [number, number, number]][] = [
  ["mbp", [0, 0, 0]], ["fv", [0.12, 0.3, 0]], ["wʍ", [0.15, 0, 1]], ["uʊ", [0.25, 0, 1]], ["ɹr", [0.2, 0, 0.6]], ["oɔOY", [0.6, 0, 0.8]],
  ["ʃʒʧʤ", [0.2, 0, 0.7]], ["iɪjᵻ", [0.25, 1, 0]], ["eɛAɜɝ", [0.45, 0.7, 0]], ["szθð", [0.12, 0.6, 0]], ["tdnlɾTʔ", [0.22, 0.4, 0]], ["kɡgŋh", [0.3, 0.2, 0]],
  ["æaIW", [0.9, 0.35, 0]], ["ɑɒʌ", [1, 0, 0.1]], ["əɐᵊɚ", [0.4, 0.1, 0]],
];
const shapeOf = (sound: string) => SHAPES.find(([all]) => all.includes(sound))?.[1];

/** Soft moves between the values: a mouth needs about 60 ms to change. */
function soft(values: number[]): number[] {
  return values.map((_, i) => {
    let sum = 0, all = 0;
    for (const [k, w] of [[-2, 0.4], [-1, 1], [0, 1.6], [1, 1], [2, 0.4]] as const) if (values[i + k] !== undefined) { sum += values[i + k]! * w; all += w; }
    return Math.round((sum / all) * 100) / 100;
  });
}

/** Loudness and mouth from the sound alone: works for every language and every voice. */
export function mouthOfSound(audio: PcmAudio, sounds?: [start: number, end: number, sounds: string, word?: string][]): Mouth {
  const { sampleRate } = audio, size = 1024, mono = new Float32Array(audio.pcm[0]!.length), step = sampleRate / MOUTH_FPS;
  for (const c of audio.pcm) for (let i = 0; i < mono.length; i++) mono[i]! += c[i]! / audio.pcm.length;
  const count = Math.max(1, Math.ceil(mono.length / step)), loud: number[] = [], bright: number[] = [], low: number[] = [];
  for (let f = 0; f < count; f++) {
    const re = new Float64Array(size), im = new Float64Array(size), from = Math.round(f * step - size / 2);
    let power = 0;
    for (let i = 0; i < size; i++) { const v = mono[from + i] ?? 0; power += v * v; re[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1))); }
    fft(re, im);
    const band = (a: number, b: number) => { let n = 0; for (let k = Math.max(1, Math.round((a * size) / sampleRate)); k < Math.min(size / 2, (b * size) / sampleRate); k++) n += re[k]! ** 2 + im[k]! ** 2; return n; };
    // The second resonance of the voice is high for "ee" and low for "oo".
    const one = band(200, 900) + 1e-12, two = band(1700, 3200), three = band(900, 1700);
    loud.push(Math.sqrt(power / size)); bright.push(two / (one + two + three)); low.push(one / (one + two + three));
  }
  const top = [...loud].sort((a, b) => a - b)[Math.floor(loud.length * 0.95)]! || 1;
  const level = loud.map((v) => Math.min(1, (v / top) ** 0.7)), quiet = level.map((v) => (v < 0.12 ? 0 : v));
  let open = quiet.map((v, i) => v * (0.35 + 0.65 * Math.min(1, (1 - low[i]!) * 2.4))), wide = quiet.map((v, i) => Math.min(1, bright[i]! * 5) * (v > 0 ? 1 : 0)), round = quiet.map((v, i) => (v > 0 ? Math.max(0, low[i]! - 0.86) * 6 : 0));
  // Wide lips open less.
  open = open.map((v, i) => v * (1 - 0.5 * wide[i]!));
  if (sounds?.length) {
    open = open.map(() => 0); wide = wide.map(() => 0); round = round.map(() => 0);
    for (const [start, end, text] of sounds) {
      // Stress marks take no time; vowels take more than consonants.
      const list = [...text].map((c) => ({ shape: shapeOf(c), weight: /[iɪeɛæaɑɒʌɔoOuʊAIWYəɜɐ]/.test(c) ? 2 : 1 })).filter((c) => c.shape), total = list.reduce((n, c) => n + c.weight, 0);
      let at = start;
      for (const { shape, weight } of list) {
        const until = at + ((end - start) * weight) / total;
        for (let f = Math.round(at * MOUTH_FPS); f < Math.max(Math.round(at * MOUTH_FPS) + 1, Math.round(until * MOUTH_FPS)) && f < count; f++) { open[f] = shape![0] * (0.55 + 0.45 * level[f]!); wide[f] = shape![1]; round[f] = shape![2]; }
        at = until;
      }
    }
  }
  return { format: "demohunter.mouth", version: 1, fps: MOUTH_FPS, durationMs: Math.round((mono.length / sampleRate) * 1000), open: soft(open), wide: soft(wide), round: soft(round), loud: soft(level) };
}

/** Cut silence off the start, fade the ends, and bring the loudest point to −3 dB. */
export function tidySound(audio: PcmAudio): { audio: PcmAudio; hitMs: number } {
  const { sampleRate } = audio, source = audio.pcm.length > 1 ? audio.pcm : [audio.pcm[0]!, audio.pcm[0]!], all = source as Stereo;
  const peak = peakAbs(all) || 1, n = all[0].length;
  let first = 0, last = n - 1;
  const heard = (i: number, k: number) => Math.max(Math.abs(all[0][i]!), Math.abs(all[1][i]!)) > peak * k;
  while (first < n && !heard(first, 0.01)) first++;
  while (last > first && !heard(last, 0.003)) last--;
  first = Math.max(0, first - Math.round(sampleRate * 0.01)); last = Math.min(n - 1, last + Math.round(sampleRate * 0.05));
  const length = last - first + 1, fade = Math.min(length / 4, sampleRate * 0.02), gain = 0.708 / peak;
  const pcm = all.map((c) => { const out = new Float32Array(length); for (let i = 0; i < length; i++) out[i] = c[first + i]! * gain * Math.min(1, i / (sampleRate * 0.003), (length - 1 - i) / fade); return out; });
  let hit = 0;
  for (let i = 0; i < length; i++) if (Math.abs(pcm[0]![i]!) > Math.abs(pcm[0]![hit]!)) hit = i;
  return { audio: { pcm, sampleRate }, hitMs: Math.round((hit / sampleRate) * 1000) };
}

export async function madeCommand(args: string[], say: (message: string) => void): Promise<unknown> {
  const { words, flags, number } = readArguments(args, ["text", "seconds", "takes", "seed", "voice", "speed", "from"]);
  const [dir, what, name] = words;
  if (!dir || !what || !name || words.length > 3) throw new Error(madeHelp);
  if (what !== "listen" && !NAME.test(name)) throw new Error("A sound name uses letters, digits and dashes.");
  const text = (flags.text ?? "").trim();
  if (!["mouth", "listen"].includes(what) && !text) throw new Error("--text is needed.");
  if (text.length > 2000) throw new Error("--text is too long: at most 2000 letters. Make one sound for each line.");
  await ensureIgnoredFolder(dir, ".studio");
  const work = await mkdtemp(path.join(path.resolve(await ensureRealFolders(dir, ".studio/sound")), "work-"));
  try {
    /** For the listener: 16 kHz, one channel. */
    const plain = async (file: string, out: string) => { await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", out]); return out; };
    if (what === "listen") {
      const [heard] = await labRun<{ hears: Hears; moments: { atMs: number; hears: Hears }[] }>("sound", { listen: [await plain(path.resolve(name), path.join(work, "ear.wav"))], moments: true }, say);
      return { file: name, hears: heard!.hears, moments: heard!.moments };
    }
    if (what === "make") {
      const seconds = number("seconds") ?? 4, takes = number("takes") ?? 1, seed = number("seed") ?? 1;
      if (!(seconds >= 0.5 && seconds <= 30)) throw new Error("--seconds is 0.5 to 30.");
      if (!(Number.isInteger(takes) && takes >= 1 && takes <= 8)) throw new Error("--takes is 1 to 8.");
      const effects = Array.from({ length: takes }, (_, i) => ({ text, seconds, seed: seed + i, out: path.join(work, `${i}.wav`) }));
      await labRun("sound", { effects }, say);
      const folder = await ensureRealFolders(dir, "audio/made"), made: { src: string; durationMs: number; loudestMs: number; hears?: Hears }[] = [], ears: string[] = [];
      for (const [i, e] of effects.entries()) {
        const { audio, hitMs } = tidySound(decodeWav(new Uint8Array(await readFile(e.out)))), file = takes > 1 ? `${name}-${e.seed}.wav` : `${name}.wav`;
        await atomicWrite(path.join(folder, file), Buffer.from(encodeWav(audio)));
        made.push({ src: `audio/made/${file}`, durationMs: Math.round((1000 * audio.pcm[0]!.length) / audio.sampleRate), loudestMs: hitMs });
        ears.push(await plain(path.join(folder, file), path.join(work, `ear-${i}.wav`)));
      }
      const heard = await labRun<{ hears: Hears }>("sound", { listen: ears }, say);
      for (const [i, h] of heard.entries()) made[i]!.hears = h.hears;
      return { made };
    }
    const mouths = () => ensureRealFolders(dir, "scenes/actors/mouths");
    const use = `In a scene: await hero.say("${name}", { at: 0 }), and the sound at the same time.`;
    if (what === "voice") {
      const voice = flags.voice ?? "af_heart", speed = number("speed") ?? 1, out = path.join(work, "line.wav");
      if (!/^[ab][fm]_[a-z]+$/.test(voice)) throw new Error("--voice is af_heart, am_michael, bf_emma, bm_george, … (af, am, bf, bm).");
      if (!(speed >= 0.5 && speed <= 2)) throw new Error("--speed is 0.5 to 2.");
      const [line] = await labRun<{ sounds: [number, number, string, string][] }>("sound", { voice: [{ text, voice, speed, out }] }, say);
      const audio = decodeWav(new Uint8Array(await readFile(out))), mouth = mouthOfSound(audio, line!.sounds);
      await writeJson(path.join(await mouths(), `${name}.json`), mouth);
      await rename(out, path.join(await ensureRealFolders(dir, "audio/voice"), `${name}.wav`));
      return { src: `audio/voice/${name}.wav`, durationMs: mouth.durationMs, words: line!.sounds.map(([start, , , word]) => ({ word, atMs: Math.round(start * 1000) })), use };
    }
    if (what === "mouth") {
      if (!flags.from) throw new Error("--from is an audio file.");
      const wav = path.join(work, "in.wav");
      await run(FFMPEG, ["-hide_banner", "-loglevel", "error", "-i", path.resolve(flags.from), "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", wav]);
      const mouth = mouthOfSound(decodeWav(new Uint8Array(await readFile(wav))));
      await writeJson(path.join(await mouths(), `${name}.json`), mouth);
      return { mouth: `scenes/actors/mouths/${name}.json`, durationMs: mouth.durationMs, use };
    }
    throw new Error(madeHelp);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
