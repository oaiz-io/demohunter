import { musicGain, totalDuration, voiceSpans } from "../timeline-math.js";
import type { ReplayBundle } from "../model.js";
import type { SceneCue } from "./scenes.js";
import { projectUrl } from "./transport.js";

/** Music beds and sound effects in the preview, mixed like the export:
 * the same fades and ducking under narration, effects fired on time. */
export class MotionAudio {
  private beds = new Map<string, HTMLAudioElement>();
  private samples = new Map<string, HTMLAudioElement>();
  /** Effects that sound now: each has its own player, so they can overlap. */
  private voices = new Set<HTMLAudioElement>();
  /** Counts stops: an effect that was still loading then must not start. */
  private run = 0;
  private lastMs = -1;

  pause(): void {
    for (const player of this.beds.values()) if (!player.paused) player.pause();
    this.silence();
    this.lastMs = -1;
  }

  private silence(): void {
    this.run++;
    for (const voice of this.voices) voice.pause();
    this.voices.clear();
  }

  sync(
    bundle: ReplayBundle,
    positionMs: number,
    playing: boolean,
    seek: boolean,
    sceneCues: SceneCue[],
  ): void {
    const total = totalDuration(bundle.edits),
      voice = voiceSpans(bundle),
      music = bundle.edits.audio?.music ?? [];
    // A rewritten file keeps its path, so its own stamp is part of the key
    // (other audio changing, e.g. new narration, leaves the bed playing).
    const stamp = (src: string) =>
      bundle.assetStamps?.[src] ?? bundle.assetsRevision ?? "";
    const wanted = new Set(music.map((m) => `${m.id}:${m.src}#${stamp(m.src)}`));
    for (const [key, player] of this.beds)
      if (!wanted.has(key)) {
        player.pause();
        this.beds.delete(key);
      }
    for (const bed of music) {
      const key = `${bed.id}:${bed.src}#${stamp(bed.src)}`;
      let player = this.beds.get(key);
      if (!player) {
        player = new Audio(this.url(bundle, bed.src));
        player.preload = "auto";
        this.beds.set(key, player);
      }
      const gain = musicGain(bed, positionMs, total, voice);
      const at = (positionMs - bed.startMs + bed.offsetMs) / 1000;
      const inside =
        positionMs >= bed.startMs && at < (player.duration || Infinity);
      player.volume = Math.max(0, Math.min(1, gain));
      if (!playing || !inside) {
        if (!player.paused) player.pause();
        continue;
      }
      if (seek || Math.abs(player.currentTime - at) > 0.25)
        player.currentTime = Math.max(0, at);
      if (player.paused) void player.play().catch(() => {});
    }
    // A fresh play or seek starts at the position itself, so a cue at 0 ms
    // sounds when playing from the start, and a longer effect that began
    // earlier goes on from there; afterwards cues fire as time passes.
    const restart = seek || this.lastMs < 0;
    if (restart || !playing) this.silence();
    if (playing && (restart || positionMs > this.lastMs)) {
      const cues = [
        ...(bundle.edits.audio?.sfx ?? []).map((s) => ({
          src: s.src,
          atMs: s.atMs,
          volume: s.volume,
        })),
        ...sceneCues,
      ];
      for (const cue of cues)
        if (restart && cue.atMs < positionMs - 0.5) this.resume(bundle, cue);
        else if (
          restart
            ? cue.atMs <= positionMs + 0.5
            : cue.atMs > this.lastMs &&
              cue.atMs <= positionMs &&
              positionMs - cue.atMs < 250
        )
          this.fire(this.sample(bundle, cue.src), cue.volume);
    }
    this.lastMs = playing ? positionMs : -1;
  }

  private sample(bundle: ReplayBundle, src: string): HTMLAudioElement {
    const url = this.url(bundle, src);
    let sample = this.samples.get(url);
    if (!sample) {
      sample = new Audio(url);
      sample.preload = "auto";
      this.samples.set(url, sample);
    }
    return sample;
  }

  /** Start an effect in its middle, once its length is known. */
  private resume(
    bundle: ReplayBundle,
    cue: { src: string; atMs: number; volume: number },
  ): void {
    const sample = this.sample(bundle, cue.src),
      run = this.run;
    const start = () => {
      if (run !== this.run) return;
      // The playhead moved on while the file was loading.
      const at = (this.lastMs - cue.atMs) / 1000;
      if (at < sample.duration) this.fire(sample, cue.volume, at);
    };
    if (sample.readyState >= 1) queueMicrotask(start);
    else sample.addEventListener("loadedmetadata", start, { once: true });
  }

  private fire(sample: HTMLAudioElement, volume: number, at = 0): void {
    const voice = sample.cloneNode() as HTMLAudioElement;
    voice.volume = Math.max(0, Math.min(1, volume));
    if (at > 0) voice.currentTime = at;
    this.voices.add(voice);
    voice.addEventListener("ended", () => this.voices.delete(voice), { once: true });
    void voice.play().catch(() => this.voices.delete(voice));
  }

  private url(bundle: ReplayBundle, src: string): string {
    return projectUrl(
      `/files/${src}?v=${bundle.assetStamps?.[src] ?? bundle.assetsRevision ?? ""}`,
    );
  }
}
