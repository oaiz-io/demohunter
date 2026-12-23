import { audioIsCurrent, clipDuration, narrationStart, totalDuration } from "../timeline-math.js";
import type { ReplayBundle } from "../model.js";
import type { AgentActivity } from "../contract.js";
import type { TimelinePatch } from "../workspace.js";
import { itemPlace, type ItemPlace, type ItemRef } from "./item-editor.js";

export type AgentMark = { timeMs: number; title: string };
type Hooks = {
  bundle: () => ReplayBundle;
  seek: (ms: number) => void;
  openThread: (threadId: string) => void;
  /** Thumbnail URL, or undefined for none (exports render no thumbnails). */
  frameUrl: (ms: number) => string | undefined;
  waveform: (audioPath: string) => Promise<Float32Array>;
  sceneTitle: (index: number) => string;
  sceneCues: () => { atMs: number; src: string }[];
  /** Length of a sound file, or undefined when it is not known (yet). */
  soundLength: (src: string) => number | undefined;
  /** Absent in exports: blocks can be selected, moved and trimmed. */
  edit?: {
    selected: () => ItemRef | undefined;
    select: (item: ItemRef | undefined) => void;
    save: (item: ItemRef, patch: TimelinePatch) => Promise<void>;
  };
};
/** Pixels: a drag starts, an end is grabbed, and an edge holds on. */
const DRAG_PX = 3,
  EDGE_PX = 7,
  SNAP_PX = 6;
type Drag = {
  item: ItemRef;
  place: ItemPlace;
  block: HTMLElement;
  mode: "move" | "start" | "end";
  x: number;
  moved: boolean;
  /** Times that an edge holds on to. */
  marks: number[];
  startMs: number;
  endMs: number;
};
const $ = <T extends HTMLElement = HTMLElement>(s: string) =>
  document.querySelector<T>(s)!;
const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
) => {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
};
const icon = (name: string) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
};
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const WRITE_TOOLS = new Set([
  "apply_element_edit",
  "animate_element",
  "update_timeline_item",
  "remove_timeline_item",
  "update_narration",
  "regenerate_narration",
]);

/** The edited timeline: ruler, scenes, camera, voice and notes lanes. Lanes are
 * positioned in percent of the output duration so they follow resizes. Camera
 * and Notes only show when they have something in them. */
export class Timeline {
  private lanes = $("#lanes");
  private dragging = false;
  /** One thumbnail element per scene, reused across renders so the image
   * stays on screen while a fresher one loads. */
  private thumbs = new Map<
    string,
    {
      el: HTMLElement;
      at: number;
      visual: string;
      token: number;
      /** The image still loading for this scene. */
      image?: HTMLImageElement;
    }
  >();
  /** Frames already fetched, by clip, time and visual state. */
  private thumbUrls = new Map<string, string>();
  private thumbToken = 0;
  private signature = "";
  constructor(private hooks: Hooks) {
    this.lanes.addEventListener("pointerdown", (event) => {
      if ((event.target as HTMLElement).closest(".note-mark")) return;
      if (event.button !== 0) return;
      if (this.grab(event)) return;
      this.dragging = true;
      this.lanes.setPointerCapture(event.pointerId);
      this.seekTo(event);
    });
    // A click on a scene goes there; a double-click opens it. The pointer is
    // captured, so the event itself does not say which block it was.
    this.lanes.addEventListener("dblclick", (event) => {
      const block = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>('[data-kind="clips"]');
      if (block) this.choose(block);
    });
    this.lanes.addEventListener("keydown", (event) => {
      const block = event.target as HTMLElement;
      if (event.key !== "Enter" || !block.dataset.kind) return;
      event.preventDefault();
      this.choose(block);
    });
    this.lanes.addEventListener("pointermove", (event) => {
      if (this.drag) this.pull(event);
      else if (this.dragging) this.seekTo(event);
      else this.lanes.style.cursor = this.cursor(event);
    });
    this.lanes.addEventListener("pointerup", () => {
      this.dragging = false;
      this.drop();
    });
    const stop = () => {
      this.dragging = false;
      if (!this.drag) return;
      this.drag = undefined;
      this.render(this.lastMarks);
    };
    this.lanes.addEventListener("pointercancel", stop);
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || !this.drag) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        stop();
      },
      true,
    );
    new ResizeObserver(() => this.renderRuler()).observe(this.lanes);
  }
  private drag?: Drag;
  private lastMarks: AgentMark[] = [];
  private msAt(px: number): number {
    return (px / this.lanes.clientWidth) * totalDuration(this.hooks.bundle().edits);
  }
  /** The block under the pointer, and which part of it. */
  private hit(event: PointerEvent) {
    const block = (event.target as HTMLElement).closest<HTMLElement>("[data-kind][data-id]");
    if (!block || !this.hooks.edit) return;
    const item = { kind: block.dataset.kind, id: block.dataset.id } as ItemRef,
      place = itemPlace(this.hooks.bundle(), item);
    if (!place) return;
    const box = block.getBoundingClientRect(),
      edge = Math.min(EDGE_PX, box.width / 3);
    const mode =
      place.trims.includes("end") && event.clientX > box.right - edge
        ? "end"
        : place.trims.includes("start") && event.clientX < box.left + edge
          ? "start"
          : "move";
    return { block, item, place, mode } as const;
  }
  /** Open a block in the Edit panel. A recording has nothing to set there. */
  private choose(block: HTMLElement): void {
    const item = { kind: block.dataset.kind, id: block.dataset.id } as ItemRef;
    if (itemPlace(this.hooks.bundle(), item)?.named !== false || item.kind !== "clips")
      this.hooks.edit?.select(item);
  }
  private cursor(event: PointerEvent): string {
    const hit = this.hit(event);
    if (!hit) return "";
    return hit.mode !== "move" ? "ew-resize" : hit.place.moves ? "grab" : "";
  }
  /** Take hold of a block. A scene's body still scrubs, as the ruler does. */
  private grab(event: PointerEvent): boolean {
    const hit = this.hit(event);
    if (!hit) {
      this.hooks.edit?.select(undefined);
      return false;
    }
    if (hit.mode === "move" && !hit.place.moves) {
      // Scrubbing leaves the open panel and the tool alone.
      const open = this.hooks.edit!.selected();
      if (open && !$("#panel-edit").hidden && (open.kind !== hit.item.kind || open.id !== hit.item.id)) this.choose(hit.block);
      return false;
    }
    this.hooks.edit!.select(hit.item);
    const bundle = this.hooks.bundle(),
      total = totalDuration(bundle.edits),
      startMs = hit.place.startMs,
      endMs = hit.place.endMs ?? startMs;
    const marks = [0, total, this.position];
    let at = 0;
    for (const clip of bundle.edits.clips) marks.push((at += clipDuration(clip)));
    for (const block of this.lanes.querySelectorAll<HTMLElement>("[data-kind][data-id]")) {
      if (block === hit.block || block.dataset.kind === "clips") continue;
      const place = itemPlace(bundle, { kind: block.dataset.kind, id: block.dataset.id } as ItemRef);
      if (place) marks.push(place.startMs, ...(place.endMs === undefined ? [] : [place.endMs]));
    }
    this.drag = {
      ...hit,
      // The end of a scene moves the scenes after it: hold on to the playhead.
      marks: hit.item.kind === "clips" ? [this.position] : marks,
      // The block may be drawn again while it is held.
      block: this.blockOf(hit.item) ?? hit.block,
      x: event.clientX,
      moved: false,
      startMs,
      endMs,
    };
    this.lanes.setPointerCapture(event.pointerId);
    return true;
  }
  private blockOf(item: ItemRef) {
    return [...this.lanes.querySelectorAll<HTMLElement>(`[data-kind="${item.kind}"]`)].find(
      (block) => block.dataset.id === item.id,
    );
  }
  private pull(event: PointerEvent): void {
    const d = this.drag!;
    if (!d.moved && Math.abs(event.clientX - d.x) < DRAG_PX) return;
    d.moved = true;
    let by = this.msAt(event.clientX - d.x);
    const edges = d.mode === "end" ? [d.place.endMs!] : d.mode === "start" || d.place.endMs === undefined ? [d.place.startMs] : [d.place.startMs, d.place.endMs];
    if (!event.altKey) {
      const near = edges
        .flatMap((edge) => d.marks.map((mark) => mark - edge))
        .sort((a, b) => Math.abs(a - by) - Math.abs(b - by))[0];
      if (near !== undefined && Math.abs(near - by) < this.msAt(SNAP_PX)) by = near;
    }
    const least = 100,
      total = Math.max(this.msAt(this.lanes.clientWidth), d.place.endMs ?? d.place.startMs);
    d.startMs = d.place.startMs;
    d.endMs = d.place.endMs ?? d.startMs;
    // Only a scene makes the film longer; the rest stays where it can be reached.
    if (d.mode === "end") {
      d.endMs = Math.max(d.startMs + least, d.endMs + by);
      if (d.item.kind !== "clips") d.endMs = Math.min(total, d.endMs);
    }
    else if (d.mode === "start") d.startMs = Math.max(0, Math.min(d.endMs - least, d.startMs + by));
    else {
      by = Math.max(-d.startMs, Math.min(total - d.endMs, by));
      d.startMs += by;
      d.endMs += by;
    }
    d.block.classList.add("dragging");
    d.block.style.left = this.pct(d.startMs);
    if (d.place.endMs !== undefined) d.block.style.width = `calc(${this.pct(d.endMs - d.startMs)} - 2px)`;
    d.block.dataset.at = d.mode === "end" ? seconds(d.endMs - d.startMs) : clockMs(d.startMs);
  }
  private drop(): void {
    const d = this.drag;
    this.drag = undefined;
    if (!d) return;
    if (!d.moved) {
      // A plain click also goes there.
      this.hooks.seek(this.msAt(d.x - this.lanes.getBoundingClientRect().left));
      return;
    }
    const start = Math.round(d.startMs),
      end = Math.round(d.endMs);
    const patch: TimelinePatch =
      d.item.kind === "sfx"
        ? { atMs: start }
        : d.item.kind === "clips"
          ? { durationMs: end - start }
          : d.mode === "start"
            ? { startMs: start }
            : d.mode === "end"
              ? { endMs: end }
              : // Music without an end plays to the film's end.
                { startMs: start, ...(this.openEnded(d.item) ? {} : { endMs: end }) };
    void this.hooks.edit!.save(d.item, patch).finally(() => this.render(this.lastMarks));
  }
  private openEnded(item: ItemRef): boolean {
    return (
      item.kind === "music" &&
      this.hooks.bundle().edits.audio?.music.find((m) => m.id === item.id)?.endMs === undefined
    );
  }
  /** Mark a block as one that a person can edit. */
  private item(block: HTMLElement, kind: ItemRef["kind"], id: string): void {
    block.dataset.kind = kind;
    block.dataset.id = id;
    if (this.hooks.edit) block.tabIndex = 0;
  }
  /** Outline the selected block. */
  showSelected(): void {
    const selected = this.hooks.edit?.selected();
    for (const block of this.lanes.querySelectorAll<HTMLElement>("[data-kind]"))
      block.classList.toggle("selected", block.dataset.kind === selected?.kind && block.dataset.id === selected?.id);
  }
  private position = 0;
  private seekTo(event: PointerEvent) {
    const rect = this.lanes.getBoundingClientRect();
    const ratio = Math.min(
      1,
      Math.max(0, (event.clientX - rect.left) / rect.width),
    );
    this.hooks.seek(ratio * totalDuration(this.hooks.bundle().edits));
  }
  private pct(ms: number) {
    return `${(ms / totalDuration(this.hooks.bundle().edits)) * 100}%`;
  }
  render(marks: AgentMark[] = []) {
    this.lastMarks = marks;
    // The held block must stay under the pointer; drop() draws again.
    if (this.drag) return;
    const bundle = this.hooks.bundle();
    const duration = totalDuration(bundle.edits);
    $("#duration-label").textContent = `/ ${clockMs(duration)}`;
    this.renderRuler();
    // Scenes
    const scenes = $("#clip-track");
    scenes.replaceChildren();
    let offset = 0;
    const visual = visualKey(bundle);
    for (const [i, clip] of bundle.edits.clips.entries()) {
      const start = offset,
        length = clipDuration(clip);
      offset += length;
      const notes = bundle.comments.threads.filter(
        (t) => t.status === "open" && t.timeMs >= start && t.timeMs < offset,
      ).length;
      const block = el(
        "button",
        clip.kind === "scene" ? "clip-block scene" : "clip-block",
      );
      block.dataset.start = String(start);
      block.dataset.end = String(offset);
      // Drawn again after a change: the scene at the playhead stays marked.
      block.classList.toggle("active", this.position >= start && this.position < offset);
      block.dataset.clip = clip.id;
      this.item(block, "clips", clip.id);
      block.style.left = this.pct(start);
      block.style.width = `calc(${this.pct(length)} - 2px)`;
      const title = this.hooks.sceneTitle(i);
      block.title = `${title} · ${clockMs(start)}`;
      const at = Math.round(start + Math.min(1500, length / 2));
      const thumb = this.thumbFor(clip.id, at, visual);
      const text = el("span", "clip-text");
      text.append(
        el("strong", undefined, title),
        el(
          "span",
          undefined,
          `${seconds(length)}${clip.kind !== "scene" && clip.rate !== 1 ? ` · ${clip.rate}×` : ""}${notes ? ` · ${notes} note${notes === 1 ? "" : "s"}` : ""}`,
        ),
      );
      block.append(thumb, text);
      scenes.append(block);
    }
    for (const id of [...this.thumbs.keys()])
      if (!bundle.edits.clips.some((c) => c.id === id)) this.thumbs.delete(id);
    // Camera and effects
    const effects = $("#effect-track");
    effects.replaceChildren();
    // Overlapping effects stack in rows so none hides another.
    const rows: number[] = [];
    const all = [
      ...bundle.edits.camera.map((e) => ["zoom", e] as const),
      ...bundle.edits.highlights.map((e) => ["highlight", e] as const),
      ...(bundle.edits.animations ?? []).map((e) => ["animate", e] as const),
      ...(bundle.edits.overlays ?? []).map((e) => ["overlay", e] as const),
    ].sort((a, b) => a[1].startMs - b[1].startMs);
    for (const [kind, effect] of all) {
      let row = rows.findIndex((end) => end <= effect.startMs);
      if (row < 0) row = rows.push(0) - 1;
      rows[row] = effect.endMs;
      const block = el("button", "effect-block");
      this.item(
        block,
        ({ zoom: "camera", highlight: "highlights", animate: "animations", overlay: "overlays" } as const)[kind],
        effect.id,
      );
      block.style.left = this.pct(effect.startMs);
      block.style.width = `calc(${this.pct(effect.endMs - effect.startMs)} - 2px)`;
      block.style.top = `${row * 26}px`;
      block.style.height = "22px";
      block.append(
        icon(kind === "zoom" ? "zoom" : "highlight"),
        el(
          "span",
          undefined,
          kind === "zoom"
            ? `Zoom ${(effect as { scale: number }).scale}×`
            : kind === "highlight"
              ? "Highlight"
              : kind === "overlay"
                ? ((effect as { title?: string }).title ?? "Overlay")
                : "Animation",
        ),
      );
      block.title = `${block.textContent} · ${clockMs(effect.startMs)}–${clockMs(effect.endMs)}`;
      effects.append(block);
    }
    $("#tracks").style.setProperty(
      "--camera-h",
      `${Math.max(1, rows.length) * 26 - 4}px`,
    );
    effects.hidden = $("#camera-label").hidden = !all.length;
    // Voice; a film whose voices are sounds has no such lane.
    const voice = $("#voice-track");
    voice.hidden = document.querySelector<HTMLElement>(".label-voice")!.hidden =
      !bundle.narration.segments.length &&
      !!(bundle.edits.audio?.sfx ?? []).length;
    voice.replaceChildren();
    const starts = bundle.narration.segments
      .map((s) => (s.text.trim() ? narrationStart(bundle.edits, s) : undefined))
      .filter((t): t is number => t !== undefined)
      .sort((a, b) => a - b);
    for (const segment of bundle.narration.segments) {
      const start = narrationStart(bundle.edits, segment);
      if (start === undefined || !segment.text.trim()) continue;
      const current = audioIsCurrent(bundle.project, segment);
      // Long speech is shown up to the next segment.
      const next = starts.find((t) => t > start) ?? duration;
      const length = Math.max(
        200,
        Math.min(
          next - start,
          segment.audio?.durationMs ?? estimateSpeechMs(segment.text),
        ),
      );
      const block = el(
        "div",
        `voice-block ${!segment.audio ? "draft" : current ? "current" : "stale"}`,
      );
      block.dataset.segment = segment.id;
      block.style.left = this.pct(start);
      block.style.width = `calc(${this.pct(length)} - 2px)`;
      block.title = segment.text;
      if (!segment.audio) block.textContent = "Draft · no audio yet";
      else {
        const canvas = el("canvas");
        block.append(canvas);
        void this.drawWave(canvas, segment.audio.path, !current);
        if (!current) block.append(el("span", "tag stale", "Stale"));
      }
      voice.append(block);
    }
    // Music and sound effects
    const sound = $("#sound-track");
    sound.replaceChildren();
    for (const bed of bundle.edits.audio?.music ?? []) {
      const end = Math.min(duration, bed.endMs ?? duration);
      if (end <= bed.startMs) continue;
      const block = el("div", "music-block");
      this.item(block, "music", bed.id);
      block.style.left = this.pct(bed.startMs);
      block.style.width = `calc(${this.pct(end - bed.startMs)} - 2px)`;
      block.title = `${bed.src} · volume ${bed.volume}`;
      block.append(
        el(
          "span",
          undefined,
          bed.title ??
            bed.src
              .split("/")
              .pop()!
              .replace(/\.\w+$/, ""),
        ),
      );
      sound.append(block);
    }
    const cues = [
      ...(bundle.edits.audio?.sfx ?? []).map((s) => ({ ...s, scene: false })),
      ...this.hooks.sceneCues().map((s) => ({ ...s, id: "", title: undefined, scene: true })),
    ].sort((a, b) => a.atMs - b.atMs);
    // Sounds lie in as many rows as sound together; music under them.
    const free: number[] = [];
    const least = this.msAt(8) || 0;
    for (const cue of cues) {
      const length = this.hooks.soundLength(cue.src) ?? 0,
        name = cue.title ?? cue.src.split("/").pop()!.replace(/\.\w+$/, "");
      let row = free.findIndex((end) => end <= cue.atMs);
      if (row < 0) row = free.length < SOUND_ROWS ? free.push(0) - 1 : free.indexOf(Math.min(...free));
      free[row] = cue.atMs + Math.max(length, least);
      const mark = el("span", cue.scene ? "sfx-mark scene-cue" : "sfx-mark");
      if (!cue.scene) this.item(mark, "sfx", cue.id);
      mark.style.left = this.pct(Math.min(duration, cue.atMs));
      mark.style.top = `${row * SOUND_ROW_PX}px`;
      mark.style.width = `max(6px, calc(${this.pct(Math.min(length, duration - cue.atMs))} - 2px))`;
      mark.title = `${name} · ${clockMs(cue.atMs)}`;
      mark.append(el("span", undefined, name));
      sound.append(mark);
    }
    const beds = sound.querySelectorAll<HTMLElement>(".music-block");
    beds.forEach((bed) => (bed.style.top = `${free.length * SOUND_ROW_PX}px`));
    $("#tracks").style.setProperty(
      "--sound-h",
      `${Math.max(1, free.length + (beds.length ? 1 : 0)) * SOUND_ROW_PX - 2}px`,
    );
    sound.hidden = $("#sound-label").hidden =
      !(bundle.edits.audio?.music ?? []).length && !cues.length;
    // Notes and agent changes
    const notes = $("#notes-track");
    notes.replaceChildren();
    for (const [i, thread] of bundle.comments.threads.entries()) {
      const pin = el(
        "button",
        `note-mark pin${thread.status === "resolved" ? " resolved" : ""}`,
        thread.status === "resolved" ? "" : String(i + 1),
      );
      pin.style.left = this.pct(Math.min(duration, thread.timeMs));
      pin.title = thread.body;
      pin.setAttribute(
        "aria-label",
        `Note ${i + 1}: ${thread.body.slice(0, 80)}`,
      );
      pin.onclick = () => this.hooks.openThread(thread.id);
      notes.append(pin);
    }
    for (const mark of marks) {
      const diamond = el("span", "agent-mark");
      diamond.style.left = this.pct(Math.min(duration, mark.timeMs));
      diamond.title = mark.title;
      notes.append(diamond);
    }
    notes.hidden = $("#notes-label").hidden =
      !bundle.comments.threads.length && !marks.length;
    this.signature = bundle.revision;
    this.showSelected();
  }
  private renderRuler() {
    if (!this.signature && !this.hooks.bundle) return;
    const bundle = this.hooks.bundle();
    if (!bundle) return;
    const duration = totalDuration(bundle.edits);
    const width = this.lanes.clientWidth || 800;
    const step =
      [1, 2, 5, 10, 15, 30, 60, 120, 300].find(
        (s) => (s * 1000 * width) / duration >= 64,
      ) ?? 600;
    const ruler = $("#ruler");
    ruler.replaceChildren();
    for (let s = 0; s * 1000 <= duration; s += step) {
      const tick = el("span", undefined, `${s}s`);
      tick.style.left = this.pct(s * 1000);
      if (s * 1000 > duration - (duration * 30) / width) {
        tick.style.left = "auto";
        tick.style.right = "0";
      }
      ruler.append(tick);
    }
  }
  /** Per-frame state: playhead, active scene, agent stripes. */
  update(
    position: number,
    activity: AgentActivity | undefined,
    sceneOf: (a: AgentActivity) => string | undefined,
  ) {
    const bundle = this.hooks.bundle();
    this.position = position;
    $("#playhead").style.left = this.pct(position);
    const working =
      activity &&
      activity.status === "running" &&
      WRITE_TOOLS.has(activity.tool)
        ? sceneOf(activity)
        : undefined;
    for (const block of document.querySelectorAll<HTMLElement>(".clip-block")) {
      block.classList.toggle(
        "active",
        position >= Number(block.dataset.start) &&
          (position < Number(block.dataset.end) ||
            (Number(block.dataset.end) >= totalDuration(bundle.edits) &&
              position >= Number(block.dataset.end))),
      );
      block.classList.toggle("agent-working", block.dataset.clip === working);
    }
    for (const block of document.querySelectorAll<HTMLElement>(".voice-block"))
      block.classList.toggle(
        "agent-working",
        !!activity?.segmentId &&
          activity.status === "running" &&
          block.dataset.segment === activity.segmentId,
      );
  }
  // Thumbnails render slowly; few at a time so they never take the
  // browser's connections from scene pages, audio or status polls.
  private thumbQueue: (() => Promise<void>)[] = [];
  private thumbsLoading = 0;
  /** The scene's thumbnail element; only fetches when what it shows changed. */
  private thumbFor(clipId: string, at: number, visual: string): HTMLElement {
    let state = this.thumbs.get(clipId);
    if (!state) {
      state = { el: el("span", "clip-thumb"), at, visual: "", token: 0 };
      this.thumbs.set(clipId, state);
    }
    if (state.at === at && state.visual === visual) return state.el;
    // A scene that already shows a thumbnail waits until edits stop (an
    // element drag saves several revisions); the first one loads at once.
    const update = !!state.visual;
    state.at = at;
    state.visual = visual;
    const cacheKey = `${clipId}:${at}:${visual}`;
    const cached = this.thumbUrls.get(cacheKey);
    const token = (state.token = ++this.thumbToken);
    if (cached) {
      state.el.style.backgroundImage = `url("${cached}")`;
      return state.el;
    }
    // A newer frame replaces one that is still loading.
    if (state.image) state.image.src = "";
    state.image = undefined;
    const url = this.hooks.frameUrl(at);
    if (url) {
      if (!update) this.loadThumb(state, token, cacheKey, url);
      else
        setTimeout(() => {
          if (state!.token === token) this.loadThumb(state!, token, cacheKey, url);
        }, THUMB_SETTLE_MS);
    }
    return state.el;
  }
  private loadThumb(
    state: { el: HTMLElement; token: number; visual?: string; image?: HTMLImageElement },
    token: number,
    cacheKey: string,
    url: string,
  ) {
    const load = async () => {
      // Superseded by a newer frame for this scene, or the scene is gone.
      if (state.token !== token) return;
      const image = new Image();
      state.image = image;
      image.src = url;
      try {
        await image.decode();
        if (state.image === image) state.image = undefined;
        if (this.thumbUrls.size > 200) this.thumbUrls.clear();
        this.thumbUrls.set(cacheKey, url);
        if (state.token === token)
          state.el.style.backgroundImage = `url("${url}")`;
      } catch {
        // No thumbnail this time (the block still shows its title); the next
        // render tries again instead of treating this frame as loaded.
        if (state.token === token) state.visual = "";
      }
    };
    this.thumbQueue.push(load);
    this.pumpThumbs();
  }
  private pumpThumbs() {
    while (this.thumbsLoading < 2 && this.thumbQueue.length) {
      const next = this.thumbQueue.shift()!;
      this.thumbsLoading++;
      void next().finally(() => {
        this.thumbsLoading--;
        this.pumpThumbs();
      });
    }
  }
  private async drawWave(
    canvas: HTMLCanvasElement,
    audioPath: string,
    stale: boolean,
  ) {
    try {
      const data = await this.hooks.waveform(audioPath);
      const ratio = window.devicePixelRatio || 1;
      const width = canvas.clientWidth || 120,
        height = canvas.clientHeight || 30;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      const ctx = canvas.getContext("2d")!;
      ctx.scale(ratio, ratio);
      ctx.fillStyle = stale ? "#d9412b" : "#3d3d3d";
      const bars = Math.max(4, Math.floor((width - 8) / 4));
      const step = Math.max(1, Math.floor(data.length / bars));
      for (let i = 0; i < bars; i++) {
        let peak = 0;
        for (
          let j = i * step;
          j < Math.min(data.length, (i + 1) * step);
          j += 4
        )
          peak = Math.max(peak, Math.abs(data[j]!));
        const h = Math.max(2, Math.min(height - 8, peak * (height - 8) * 2.4));
        ctx.beginPath();
        ctx.roundRect(4 + i * 4, (height - h) / 2, 2, h, 1);
        ctx.fill();
      }
    } catch {
      canvas.remove();
    }
  }
}
/** Quiet time after the last edit before changed thumbnails load again. */
const THUMB_SETTLE_MS = 1200;
/** Rows of the sound lane, and how high one is. */
const SOUND_ROWS = 5,
  SOUND_ROW_PX = 18;
/** What a rendered frame depends on; comments, narration text and audio do not.
 * Scene pages count only when the project has scenes or overlays. */
function visualKey(bundle: ReplayBundle): string {
  const { audio: _audio, ...edits } = bundle.edits;
  const pages =
    bundle.edits.clips.some((c) => c.kind === "scene") ||
    !!bundle.edits.overlays?.length;
  const text = JSON.stringify([
    bundle.project.viewport,
    bundle.css,
    edits,
    pages ? (bundle.scenesRevision ?? bundle.assetsRevision) : undefined,
  ]);
  // A short stable hash keeps the per-frame cache keys small.
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++)
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}
export function estimateSpeechMs(text: string) {
  // Same estimate the capture uses for draft timing.
  return Math.max(1400, text.trim().split(/\s+/).filter(Boolean).length * 360);
}
export function clockMs(ms: number) {
  const total = Math.max(0, ms) / 1000;
  return `${Math.floor(total / 60)
    .toString()
    .padStart(2, "0")}:${(total % 60).toFixed(1).padStart(4, "0")}`;
}
