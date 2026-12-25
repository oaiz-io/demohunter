import { clipStart, isScene } from "../timeline-math.js";
import type { ReplayBundle } from "../model.js";
import { projectUrl } from "./transport.js";
import { effectiveElementEdit, elementKey, layerEdit, partTime, type ElementEdit, type LayerEdit } from "../element-edit-core.js";
import { poseAt, type Samples } from "../motion-edit.js";
import type { Target } from "../model.js";

/** A sound a scene page declares with `<audio data-start="1.2">`. */
export type SceneCue = {
  id: string;
  src: string;
  atMs: number;
  volume: number;
};

type Layer = {
  /** Scene file and asset stamp the visible iframe was loaded for. */
  version: string;
  trusted: boolean;
  kind: "scene" | "overlay";
  iframe: HTMLIFrameElement;
  /** Resolves when the newest iframe for this layer is ready (and shown). */
  loaded: Promise<void>;
  ready: boolean;
  startMs: number;
  endMs: number;
  zIndex: number;
  src: string;
  /** A replacement loading out of sight; swapped in once ready. */
  pending?: LoadingFrame;
  /** Stop waiting for the current iframe (see LoadingFrame). */
  release: () => void;
  /** Its canvases, which probably hold a WebGL context each. */
  heavy?: number;
  /** Closed to free its WebGL context; loads again near its time. */
  parked?: boolean;
  /** Its sounds, read before it was parked. */
  sounds?: Sound[];
};
type Sound = { key: string; src: string; startMs: number; volume: number };
/**
 * Chromium keeps 16 WebGL contexts in one page and silently drops the oldest
 * above that, which leaves a black picture. So pages with at most HEAVY
 * canvases together stay open (those nearest to the playhead), and LOADING
 * pages load at the same time: half as many when a page has more than one
 * canvas. Parked pages load again AHEAD_MS before they are needed.
 */
const HEAVY = 8,
  LOADING = 6,
  AHEAD_MS = 3000;
type LoadingFrame = {
  iframe: HTMLIFrameElement;
  loaded: Promise<void>;
  /** Stop waiting (the frame was discarded before it finished loading). */
  release: () => void;
};

/** One thing on screen in one frame, in page pixels. */
export interface SceneObject {
  name: string;
  visible: boolean;
  clip?: string;
  x?: number;
  y?: number;
  left?: number;
  top?: number;
  right?: number;
  bottom?: number;
  rotation?: number;
  scale?: number;
  opacity?: number;
  /** The stage's camera, as set by the scene. */
  camera?: Record<string, number>;
}
/**
 * HTML scenes (intro, outro, chapter cards) and transparent overlays. Every
 * page is a pure function of time: on each update all of its Web Animations
 * and CSS animations are paused and set to the local time, media elements are
 * seeked, and an optional `window.demohunterScene.seek(ms)` drives the rest.
 * Preview and export share this, so exports are frame-accurate.
 */
export class SceneLayer {
  private layers = new Map<string, Layer>();
  private active = false;
  private lastPosition = 0;
  private lastTotal = Infinity;
  private changes = 0;
  /** Work the last update started and the picture depends on. */
  private settling: Promise<unknown>[] = [];
  private loading = 0;
  /** Pages that may load at the same time. */
  private atOnce = LOADING;
  private queue: (() => void)[] = [];

  constructor(
    private root: HTMLElement,
    /** Edits to elements of scene pages, and what moves them at this moment. */
    private edits: () => SceneEdits = () => ({ elements: [], moves: [] }),
  ) {}

  /** Bring a page to its time, with the edits to its drawn layers. */
  private show(iframe: HTMLIFrameElement, localMs: number): Promise<unknown>[] {
    const stage = stageOf(iframe),
      edits = this.edits();
    if (stage)
      try {
        stage.edit(layerEdits(iframe, edits, localMs));
      } catch (error) {
        (iframe.contentWindow as Window & typeof globalThis).reportError(error);
      }
    return seekDocument(iframe, localMs, retimed(iframe, edits.elements));
  }

  /** The drawn layers of the page under a point, the top one first; undefined
   * when no kit stage is there. x, y: page pixels. */
  drawnAt(
    document: Document,
    x: number,
    y: number,
    all = false,
  ): Element[] | undefined {
    const layer = [...this.layers.values()].find(
      (l) => l.iframe.contentDocument === document,
    );
    const stage = layer && stageOf(layer.iframe);
    if (!stage) return undefined;
    return stage
      .pick(x, y, all)
      .map((name) => document.querySelector(layerSelector(name)))
      .filter((node) => node !== null);
  }

  /** Bumps whenever pages load, swap or change visibility, so callers can
   * skip redrawing a paused frame that nothing touched. */
  get generation(): number {
    return this.changes;
  }

  /** True while an opaque scene covers the recording. */
  get covering(): boolean {
    return this.active;
  }

  documents(
    visibleOnly = true,
  ): { src: string; iframe: HTMLIFrameElement; document: Document }[] {
    return [...this.layers.values()]
      .sort(
        (a, b) =>
          Number(b.iframe.classList.contains("visible")) -
            Number(a.iframe.classList.contains("visible")) ||
          b.zIndex - a.zIndex,
      )
      .filter(
        (l) =>
          l.ready &&
          (!visibleOnly || l.iframe.classList.contains("visible")) &&
          l.iframe.contentDocument,
      )
      .map((l) => ({
        src: l.src,
        iframe: l.iframe,
        document: l.iframe.contentDocument!,
      }));
  }

  /**
   * Bring the layers in line with the bundle. `trusted` false loads pages in a
   * sandbox without scripts: Studio can still seek CSS and Web Animations
   * through the document, but the page's own code never runs.
   */
  load(bundle: ReplayBundle, trusted = true): void {
    this.changes++;
    const wanted = new Map<
      string,
      Pick<
        Layer,
        "src" | "kind" | "startMs" | "endMs" | "zIndex" | "version" | "trusted"
      >
    >();
    const { width, height } = bundle.project.viewport;
    // Scene pages only: new narration audio must not reload every scene.
    const version = bundle.scenesRevision ?? bundle.assetsRevision ?? "";
    for (const clip of bundle.edits.clips) {
      if (!isScene(clip)) continue;
      const startMs = clipStart(bundle.edits, clip.id) ?? 0;
      wanted.set(`scene:${clip.id}`, {
        version,
        trusted,
        src: clip.src,
        kind: "scene",
        startMs,
        endMs: startMs + clip.durationMs,
        zIndex: 1,
      });
    }
    (bundle.edits.overlays ?? []).forEach((overlay, i) =>
      wanted.set(`overlay:${overlay.id}`, {
        version,
        trusted,
        src: overlay.src,
        kind: "overlay",
        startMs: overlay.startMs,
        endMs: overlay.endMs,
        zIndex: 2 + i,
      }),
    );
    for (const [id, layer] of this.layers)
      if (!wanted.has(id)) {
        this.discard(layer.pending);
        this.close(layer);
        this.layers.delete(id);
      }
    for (const [id, spec] of wanted) {
      const existing = this.layers.get(id);
      if (existing) {
        const {
          version: nextVersion,
          src,
          trusted: nextTrusted,
          ...rest
        } = spec;
        Object.assign(existing, rest);
        existing.iframe.style.zIndex = String(spec.zIndex);
        // The viewport can change while pages are open.
        for (const frame of [existing.iframe, existing.pending?.iframe])
          if (frame)
            Object.assign(frame.style, {
              width: `${width}px`,
              height: `${height}px`,
            });
        const current = existing.pending
          ? existing.pending.iframe.dataset.version
          : existing.version;
        const sandboxed = (
          existing.pending?.iframe ?? existing.iframe
        ).hasAttribute("sandbox");
        if (
          current === nextVersion &&
          sandboxed === !spec.trusted &&
          (existing.pending?.iframe ?? existing.iframe).dataset.src === spec.src
        )
          continue;
        // Keep showing the old page until the replacement is ready, so a
        // change anywhere in the assets never blanks every scene.
        this.discard(existing.pending);
        const next = this.frame(spec, nextVersion, width, height);
        existing.pending = next;
        existing.loaded = next.loaded.then(() => {
          if (existing.pending !== next || this.layers.get(id) !== existing)
            return;
          const old = existing.iframe,
            release = existing.release;
          next.iframe.classList.toggle(
            "visible",
            old.classList.contains("visible"),
          );
          existing.iframe = next.iframe;
          existing.version = nextVersion;
          existing.src = src;
          existing.trusted = nextTrusted;
          existing.pending = undefined;
          existing.release = next.release;
          existing.parked = false;
          // The first page may never have finished loading before it was
          // replaced; the swapped-in one is ready.
          existing.ready = true;
          this.changes++;
          dropContexts(old);
          old.remove();
          release();
          this.opened(existing);
          if (next.iframe.classList.contains("visible"))
            this.show(
              next.iframe,
              Math.max(0, this.lastPosition - existing.startMs),
            );
        });
        continue;
      }
      const first = this.frame(spec, spec.version, width, height);
      const layer: Layer = {
        ...spec,
        iframe: first.iframe,
        release: first.release,
        ready: false,
        loaded: first.loaded.then(() => {
          if (layer.iframe !== first.iframe) return;
          layer.ready = true;
          this.changes++;
          this.opened(layer);
        }),
      };
      this.layers.set(id, layer);
    }
  }

  /** Remove a page for good. */
  private close(layer: Layer): void {
    dropContexts(layer.iframe);
    layer.iframe.remove();
    layer.release();
  }

  /** The last frame of the film is still on screen at its end. */
  private onScreen(layer: Layer): boolean {
    const at = this.lastPosition,
      end = this.lastTotal - 0.5;
    return (
      at >= layer.startMs &&
      (at < layer.endMs || (at >= end && layer.endMs >= end))
    );
  }
  /** How far a layer is from the playhead, in ms; 0 while it is on screen. */
  private distance(layer: Layer): number {
    const at = this.lastPosition;
    if (this.onScreen(layer)) return 0;
    // Films play forward: what is over is needed later than what comes.
    return at < layer.startMs ? layer.startMs - at : 2 * (at - layer.endMs) + 1;
  }
  /** The pages with a canvas that may be open now: what is on screen always
   * is, however many canvases that takes. */
  private near(): Set<Layer> {
    let open = 0;
    return new Set(
      [...this.layers.values()]
        .filter((l) => l.heavy)
        .sort((a, b) => this.distance(a) - this.distance(b))
        .filter((l) => (open += l.heavy!) <= HEAVY || !this.distance(l)),
    );
  }

  /** A page finished loading: keep the number of open WebGL pages down. */
  private opened(layer: Layer): void {
    layer.heavy = canvasesOf(layer.iframe).length;
    if (layer.heavy > 1) this.atOnce = LOADING / 2;
    if (!layer.heavy) return;
    const near = this.near();
    for (const other of this.layers.values()) {
      if (!other.heavy || !other.ready || other.pending || near.has(other)) continue;
      if (other.iframe.classList.contains("visible")) continue;
      other.sounds = soundsOf(other.iframe);
      other.parked = true;
      other.ready = false;
      this.close(other);
      this.changes++;
    }
  }

  /** Load a parked page again. */
  private wake(layer: Layer): void {
    const { width, height } = layer.iframe.style;
    const next = this.frame(layer, layer.version, parseFloat(width), parseFloat(height), true);
    layer.parked = false;
    layer.iframe = next.iframe;
    layer.release = next.release;
    layer.loaded = next.loaded.then(() => {
      if (layer.iframe !== next.iframe) return;
      layer.ready = true;
      this.changes++;
      this.opened(layer);
    });
  }

  /** A hidden iframe for a scene page; `loaded` resolves once it is frozen on
   * its first frame (fonts, images and the page's ready promise included). */
  private frame(
    spec: {
      src: string;
      kind: Layer["kind"];
      zIndex: number;
      trusted: boolean;
    },
    version: string,
    width: number,
    height: number,
    first = false,
  ): LoadingFrame {
    const iframe = document.createElement("iframe");
    iframe.className = `scene-frame ${spec.kind}`;
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    iframe.dataset.version = version;
    iframe.dataset.src = spec.src;
    // Untrusted folders: no scripts, but same-origin so Studio can seek the
    // page. Must be set before src or the first load would run scripts.
    if (!spec.trusted) iframe.setAttribute("sandbox", "allow-same-origin");
    Object.assign(iframe.style, {
      width: `${width}px`,
      height: `${height}px`,
      zIndex: String(spec.zIndex),
    });
    let release = () => {},
      state: "waiting" | "loading" | "done" = "waiting";
    const start = () => {
      if (state !== "waiting") return;
      state = "loading";
      this.loading++;
      iframe.src = projectUrl(`/files/${spec.src}?v=${version}`);
      this.root.append(iframe);
    };
    const loaded = new Promise<void>((resolve) => {
      release = () => {
        const counted = state === "loading";
        state = "done";
        resolve();
        // After the owner of this page has decided what to park.
        if (counted)
          setTimeout(() => {
            this.loading--;
            this.next();
          }, 0);
      };
      iframe.addEventListener(
        "load",
        async () => {
          const doc = iframe.contentDocument;
          const win = iframe.contentWindow as
            | (Window &
                typeof globalThis & {
                  demohunterScene?: { ready?: Promise<unknown>; taken?: boolean };
                })
            | null;
          // Scenes that fetch lifted elements register a ready promise.
          // Show the page anyway; the renderer reports the error.
          const scene = () => win?.demohunterScene;
          try {
            // A page may ask for more time while Studio waits: a script that
            // loads its data first, and then makes the stage.
            for (let last; scene()?.ready !== last; ) {
              last = scene()?.ready;
              await inTime(
                last,
                READY_MS,
                `The page was not ready after ${READY_MS / 1000} s: its demohunterScene.ready promise (or a promise given to hold()) never settled.`,
              );
            }
          } catch (error) {
            win?.reportError?.(error);
          }
          if (scene()) scene()!.taken = true;
          await doc?.fonts?.ready;
          await Promise.all(
            [...(doc?.images ?? [])].map((img) => img.decode().catch(() => {})),
          );
          // Freeze the page on its first frame right away: animations that
          // ran (and finished) in real time while the page waited could
          // otherwise be auto-removed by the browser as "replaced".
          this.show(iframe, 0);
          release();
        },
        { once: true },
      );
    });
    if (first) this.queue.unshift(start);
    else this.queue.push(start);
    this.next();
    return { iframe, loaded, release: () => release() };
  }

  /** Start waiting pages while there is room. */
  private next(): void {
    while (this.loading < this.atOnce && this.queue.length) this.queue.shift()!();
  }

  private discard(frame: LoadingFrame | undefined): void {
    if (!frame) return;
    dropContexts(frame.iframe);
    frame.iframe.remove();
    frame.release();
  }

  /** Recording blur/dim requested by the overlays at an output time. */
  backdrop(
    bundle: ReplayBundle,
    positionMs: number,
  ): { blur: number; dim: number } {
    let blur = 0,
      dim = 0;
    for (const overlay of bundle.edits.overlays ?? []) {
      const b = overlay.backdrop;
      if (!b || positionMs < overlay.startMs || positionMs >= overlay.endMs)
        continue;
      const edge = Math.min(
        1,
        (positionMs - overlay.startMs) / Math.max(1, b.easeMs),
        (overlay.endMs - positionMs) / Math.max(1, b.easeMs),
      );
      const k = edge * edge * (3 - 2 * edge);
      blur = Math.max(blur, b.blur * k);
      dim = Math.max(dim, b.dim * k);
    }
    return { blur, dim };
  }

  /** Show and seek the layers at an output time. */
  update(positionMs: number, totalMs: number): void {
    let covering = false;
    this.lastPosition = positionMs;
    this.lastTotal = totalMs;
    this.settling = [];
    for (const layer of this.layers.values()) {
      const visible = this.onScreen(layer);
      if (visible && layer.parked) this.wake(layer);
      // Export waits for the page and then draws this frame again.
      if (visible && exact && !layer.ready) this.settling.push(layer.loaded);
      // A page that is still loading would show as a blank card.
      const shown = visible && layer.ready;
      if (layer.iframe.classList.contains("visible") !== shown) {
        layer.iframe.classList.toggle("visible", shown);
        this.changes++;
      }
      if (!shown) continue;
      if (layer.kind === "scene") covering = true;
      this.settling.push(
        ...this.show(
          layer.iframe,
          Math.max(0, positionMs - layer.startMs),
        ),
      );
    }
    for (const layer of [...this.layers.values()].some((l) => l.parked) ? this.near() : [])
      if (layer.parked && layer.startMs > positionMs && layer.startMs - positionMs < AHEAD_MS)
        this.wake(layer);
    this.active = covering;
    this.root.classList.toggle("covering", covering);
  }

  /** Resolves when every scene page, font and image has loaded, including
   * replacements started while waiting. */
  async ready(): Promise<void> {
    for (let round = 0; round < 5; round++) {
      const loading = [...this.layers.values()].map((layer) => layer.loaded);
      await Promise.all(loading);
      const settled = [...this.layers.values()].every(
        (layer, i) => layer.loaded === loading[i],
      );
      if (settled) return;
    }
  }

  /** Resolves when the frame of the last update is complete: videos have
   * reached their frame, and scenes whose seek returned a promise are done.
   * Export and screenshots wait for this; the live preview does not. A page
   * may have opened meanwhile (`generation` changed): then draw again. */
  async settled(): Promise<void> {
    await Promise.all(this.settling);
  }

  /** The part's moment of the film, in its own page's time. */
  localTime(node: Element): number | undefined {
    const layer = this.layerOf(node);
    return layer && Math.max(0, this.lastPosition - layer.startMs);
  }
  private layerOf(node: Element): Layer | undefined {
    return [...this.layers.values()].find((l) => l.iframe.contentDocument === node.ownerDocument);
  }
  /** Read how a part moves, from the page itself. */
  motionOf(
    node: Element,
    target: Target,
    /** Runs `read` on the page without the edits that are written on it. */
    bare: (read: () => void) => void = (read) => read(),
  ): PartMotion | undefined {
    const layer = this.layerOf(node);
    if (!layer?.ready) return;
    const { iframe, startMs } = layer,
      // An overlay may be written to end long after the film.
      lengthMs = Math.min(layer.endMs, this.lastTotal) - startMs;
    if (!(lengthMs > 0)) return;
    const // Two samples to a step of a part that moves on twos.
      step = Math.max(1000 / 24, lengthMs / MOST_SAMPLES),
      times = Array.from({ length: Math.floor(lengthMs / step + 1e-6) + 1 }, (_, i) => i * step);
    const { elements } = this.edits(),
      // What a hand adds on top is not a part of how it moves.
      without = elements.map((e) => {
        if (e.target.scene !== layer.src || (!e.motion?.keys && !e.transform && !e.style?.rotate)) return e;
        const { rotate: _, ...style } = e.style ?? {};
        return { ...e, transform: undefined, style, motion: e.motion && { ...e.motion, keys: undefined } };
      });
    const drawn = node.localName === LAYER_TAG,
      base = { lengthMs, startMs, step, drawn };
    if (drawn) {
      const name = (node as HTMLElement).dataset.layer!,
        stage = stageOf(iframe);
      if (!stage?.motion) return { ...base, name, all: {}, path: [], old: true };
      const plain = stage.motion(name, times, (ms) => layerEdits(iframe, { elements: without, moves: [] }, ms));
      if (!plain) return;
      const posed = without.some((e, i) => e !== elements[i]) ? stage.motion(name, times, (ms) => layerEdits(iframe, { elements, moves: [] }, ms)) : plain;
      return {
        ...base,
        name,
        all: Object.fromEntries(Object.entries(plain.all).map(([n, s]) => [n, { step, ...s }])),
        close: closeUp(plain.all[name], step, (at) => stage.motion!(name, at, (ms) => layerEdits(iframe, { elements: without, moves: [] }, ms))?.all[name]),
        path: posed?.path ?? [],
      };
    }
    // An element of the page: its animations, and those of what it is in.
    const doc = node.ownerDocument,
      others = retimed(iframe, elements),
      now = this.localTime(node)!,
      edit = effectiveElementEdit(elements, target);
    const shown: boolean[] = [],
      values: Samples["values"] = { x: [], y: [], scale: [], rotation: [], opacity: [] },
      path: PathPoint[] = [];
    const middle = () => {
      const r = node.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, on: r.width > 0 && r.height > 0, size: r.width * r.height };
    };
    const seen = middle(),
      still = poseAt(edit?.motion, now);
    bare(() => {
      try {
        seekAnimations(doc, now, others);
        // Where a hand put it, for all of its path.
        const made = middle(),
          offset = made.on && seen.on ? [seen.x - made.x - still.x, seen.y - made.y - still.y] : [0, 0];
        const style = doc.defaultView!.getComputedStyle(node);
        // When it is the largest: there what it stands in is open.
        let rest = now,
          largest = 0;
        for (const ms of times) {
          seekAnimations(doc, ms, others);
          const all = middle(),
            pose = poseAt(edit?.motion, ms),
            opacity = Number(style.opacity);
          shown.push(all.on && style.visibility !== "hidden" && opacity > 0.001);
          values.opacity!.push(opacity);
          path.push(shown.at(-1) ? [all.x + offset[0]! + pose.x, all.y + offset[1]! + pose.y] : null);
          if (shown.at(-1) && all.size > largest * 1.001) [largest, rest] = [all.size, ms];
        }
        // Its own motion: what it stands in rests meanwhile.
        for (const ms of times) {
          seekAnimations(doc, ms, others, { node, at: rest });
          const { x, y } = middle(),
            m = new DOMMatrixReadOnly(style.transform === "none" ? undefined : style.transform);
          for (const [k, v] of [["x", x], ["y", y], ["scale", Math.hypot(m.a, m.b)], ["rotation", (Math.atan2(m.b, m.a) * 180) / Math.PI]] as const)
            values[k]!.push(v);
        }
      } finally {
        seekAnimations(doc, now, others);
      }
    });
    return { ...base, name: "", all: { "": { step, shown, values } }, path };
  }

  /** What is where in the frame shown now: the stage's layers and the page
   * elements with an id or data-track. For `studio measure`. */
  objects(): SceneObject[] {
    const found: SceneObject[] = [];
    for (const [id, layer] of this.layers) {
      if (!layer.iframe.classList.contains("visible")) continue;
      const doc = layer.iframe.contentDocument,
        win = layer.iframe.contentWindow as
          | (Window & { demohunterScene?: { objects?: () => SceneObject[] } })
          | null;
      if (!doc || !win) continue;
      const add = (o: SceneObject) => found.push({ ...o, clip: id });
      for (const o of win.demohunterScene?.objects?.() ?? []) add(o);
      const elements = [
        ...doc.body.querySelectorAll<HTMLElement>("[id],[data-track]"),
      ].filter((e) => !/^(canvas|script|style|link|template)$/i.test(e.tagName));
      for (const e of elements.slice(0, 80)) {
        const r = e.getBoundingClientRect();
        let opacity = 1,
          turn = 0,
          hidden = r.width < 1 || r.height < 1;
        for (let p: Element | null = e; p && !hidden; p = p.parentElement) {
          const style = win.getComputedStyle(p);
          opacity *= Number(style.opacity);
          hidden = style.display === "none" || style.visibility === "hidden";
          if (style.transform !== "none") {
            const m = new DOMMatrixReadOnly(style.transform);
            turn += (Math.atan2(m.b, m.a) * 180) / Math.PI;
          }
          if (style.rotate !== "none") turn += parseFloat(style.rotate) || 0;
        }
        add({
          name: `#${e.dataset.track || e.id}`,
          visible: !hidden && opacity > 0.01,
          x: r.x + r.width / 2,
          y: r.y + r.height / 2,
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          rotation: turn,
          scale: e.offsetWidth ? r.width / e.offsetWidth : 1,
          opacity,
        });
      }
    }
    return found;
  }

  /** Sounds declared inside scene pages, in output time. */
  cues(): SceneCue[] {
    const cues: SceneCue[] = [];
    for (const [id, layer] of this.layers) {
      const sounds = layer.ready ? soundsOf(layer.iframe) : (layer.sounds ?? []);
      for (const s of sounds)
        cues.push({ id: `${id}:${s.key}`, src: s.src, atMs: layer.startMs + s.startMs, volume: s.volume });
    }
    return cues.sort((a, b) => a.atMs - b.atMs);
  }
}

/** What Studio changes in scene pages: saved or drafted edits, and
 * `edits.animations` at this moment. */
export type SceneEdits = {
  elements: ElementEdit[];
  moves: { target: ElementEdit["target"]; x: number; y: number; scale: number; rotate: number; opacity: number }[];
};
/** The stages of a page (scene-kit/stage.js), when its kit can be edited. */
type Stage = {
  edit(edits: Record<string, LayerEdit>): void;
  pick(x: number, y: number, all?: boolean): string[];
  /** Page px → the layer's own x, y: a 2×2 matrix. */
  unit(name: string): [number, number, number, number];
  neighbour(name: string, way: 1 | -1): string | undefined;
  /** Absent in copies of the kit from before motion could be edited. */
  motion?(
    name: string,
    times: number[],
    editsAt: (ms: number) => Record<string, LayerEdit>,
  ): { all: Record<string, Omit<Samples, "step">>; path: PathPoint[] } | undefined;
};
type PathPoint = [number, number] | null;
/** How a part of a page moves, sampled over its scene. */
export type PartMotion = {
  lengthMs: number;
  /** Where its scene (or overlay) starts in the film. */
  startMs: number;
  name: string;
  /** Its own values, without the poses made by hand; of a drawn page, those of
   * every other layer too. */
  all: Record<string, Samples>;
  /** Page pixels, one for each sample, with the poses. */
  path: PathPoint[];
  step: number;
  /** A stretch of the part's own values at 24 frames, when `step` is longer. */
  close?: Samples;
  drawn: boolean;
  /** The film's kit is too old for this. */
  old?: boolean;
};
export const LAYER_TAG = "stage-layer";
export const layerSelector = (name: string) =>
  `${LAYER_TAG}[data-layer="${name.replace(/["\\\n]/g, (c) => (c === "\n" ? "\\a " : `\\${c}`))}"]`;
export function stageOf(iframe: HTMLIFrameElement | undefined): Stage | undefined {
  return (
    iframe?.contentWindow as
      | (Window & { demohunterScene?: { layers?: Stage } })
      | null
      | undefined
  )?.demohunterScene?.layers;
}
function layerEdits(
  iframe: HTMLIFrameElement,
  { elements, moves }: SceneEdits,
  localMs: number,
): Record<string, LayerEdit> {
  const found: Record<string, LayerEdit> = {};
  const src = iframe.dataset.src;
  const names = (target: ElementEdit["target"]) => {
    if (target.scene !== src || !target.selector) return [];
    try {
      return [
        ...iframe.contentDocument!.querySelectorAll<HTMLElement>(target.selector),
      ]
        .filter((node) => node.localName === LAYER_TAG)
        .map((node) => node.dataset.layer!);
    } catch {
      return [];
    }
  };
  for (const target of new Map(
    elements.map((edit) => [elementKey(edit.target), edit.target]),
  ).values())
    for (const name of names(target))
      found[name] = layerEdit(effectiveElementEdit(elements, target)!, localMs);
  for (const move of moves)
    for (const name of names(move.target)) {
      const e = (found[name] ??= layerEdit({ id: "move", target: move.target }));
      e.x += move.x;
      e.y += move.y;
      e.scaleX *= move.scale;
      e.scaleY *= move.scale;
      e.rotate += move.rotate;
      e.opacity *= move.opacity;
    }
  return found;
}

/** A long scene is sampled at longer steps. */
const MOST_SAMPLES = 480;
/** Export and screenshots: every video frame counts. The live preview skips
 * seeks shorter than a frame, which it could not show in time anyway. */
const exact = new URLSearchParams(location.search).get("render") === "1";
/** Chromium shows the frame before when currentTime is exactly on a frame
 * boundary (times are rounded to microseconds), so aim just inside it. */
const INTO_FRAME_S = 0.001;
/** A scene that never settles must not hang an export. */
const SETTLE_MS = 10_000,
  READY_MS = 60_000;

/** Wait for a page's promise, but not for ever: then fail with `message`. */
async function inTime(
  wait: unknown,
  ms: number,
  message: string,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      wait,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** The sounds a page declares, in its own time. */
function soundsOf(iframe: HTMLIFrameElement): Sound[] {
  const found: Sound[] = [];
  iframe.contentDocument
    ?.querySelectorAll<HTMLAudioElement>("audio[data-start]")
    .forEach((audio, i) => {
      const start = Number(audio.dataset.start);
      const src = projectPath(audio.currentSrc || audio.src);
      if (!Number.isFinite(start) || !src) return;
      found.push({
        key: audio.id || String(i),
        src,
        startMs: start * 1000,
        volume: Math.max(0, Math.min(1, Number(audio.dataset.volume ?? 1))),
      });
    });
  return found;
}

/** Give a page's WebGL contexts back now; the browser would do it later. */
function dropContexts(iframe: HTMLIFrameElement): void {
  const scene = (iframe.contentWindow as SceneWindow | null)?.demohunterScene;
  if (scene) scene.parked = true;
  for (const canvas of canvasesOf(iframe)) {
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
type SceneWindow = Window & { demohunterScene?: { parked?: boolean; canvases?: HTMLCanvasElement[] } };
/** The canvases of a page, and those that its scene kit keeps off the page. */
function canvasesOf(iframe: HTMLIFrameElement): HTMLCanvasElement[] {
  const kept = (iframe.contentWindow as SceneWindow | null)?.demohunterScene?.canvases ?? [];
  return [...new Set([...(iframe.contentDocument?.querySelectorAll("canvas") ?? []), ...kept])];
}

type Retimed = { node: Element; edit: ElementEdit };
/** The page elements whose motion has another time, the outer ones first. */
function retimed(iframe: HTMLIFrameElement, elements: ElementEdit[]): Retimed[] {
  const found: Retimed[] = [];
  for (const { target } of elements.filter((e) => e.motion && e.target.scene === iframe.dataset.src)) {
    const edit = effectiveElementEdit(elements, target)!;
    if (!edit.motion?.time && !edit.motion?.speed && !edit.motion?.fps) continue;
    try {
      for (const node of iframe.contentDocument!.querySelectorAll(target.selector!))
        if (node.localName !== LAYER_TAG) found.push({ node, edit });
    } catch {
      // A selector that this page cannot read changes nothing.
    }
  }
  const depth = (node: Node | null) => {
    let n = 0;
    for (; node; node = node.parentNode) n++;
    return n;
  };
  return found.map((f) => ({ ...f, depth: depth(f.node) })).sort((a, b) => a.depth - b.depth);
}
/** The animations of each page. The browser forgets one that is past its end
 * and does not fill, but an earlier moment needs it again. */
const known = new WeakMap<Document, Set<Animation>>();
/** CSS and Web Animations of a page to a moment. */
function seekAnimations(
  doc: Document,
  localMs: number,
  others: Retimed[],
  /** What is not in this element stays at another moment. */
  only?: { node: Element; at: number },
): void {
  const running = doc.getAnimations(),
    css = (doc.defaultView as (Window & typeof globalThis) | null)?.CSSAnimation;
  let all = known.get(doc);
  // One that the page starts later, from its own seek, is the page's to keep.
  if (!all) known.set(doc, (all = new Set(running)));
  else for (const animation of running) if (css && animation instanceof css) all.add(animation);
  for (const animation of new Set([...all, ...running])) {
    const on = (animation.effect as KeyframeEffect | null)?.target;
    // Cancelled, or its element is gone: the page took it away.
    if (animation.playState === "idle" || (on && !on.isConnected)) {
      all.delete(animation);
      continue;
    }
    if (animation.playState !== "paused") {
      animation.pause();
      animation.persist();
    }
    const at = only && !(on && only.node.contains(on)) ? only.at : localMs,
      own = on && others.findLast(({ node }) => node.contains(on));
    animation.currentTime = own ? partTime(own.edit, at) : at;
  }
}
/** Two seconds of a long scene at 24 frames, where the part changes the most:
 * what moves on steps cannot be seen in samples that lie further apart. */
function closeUp(
  found: { shown: boolean[]; values: Record<string, number[]> } | undefined,
  step: number,
  read: (times: number[]) => { shown: boolean[]; values: Record<string, number[]> } | undefined,
): Samples | undefined {
  const frame = 1000 / 24;
  if (!found || step <= frame + 0.01) return;
  const n = found.shown.length,
    wide = Math.max(1, Math.round(2000 / step));
  let best = 0,
    most = 0;
  for (let i = 0; i < n; i += wide) {
    let sum = 0;
    for (const list of Object.values(found.values))
      for (let k = i + 1; k < Math.min(n, i + wide); k++)
        if (found.shown[k] && found.shown[k - 1] && Math.abs(list[k]! - list[k - 1]!) > 1e-6) sum++;
    if (sum > most) [most, best] = [sum, i];
  }
  if (!most) return;
  const from = Math.round((best * step) / (2 * frame)) * 2,
    seen = read(Array.from({ length: 49 }, (_, i) => (from + i) * frame).filter((ms) => ms <= (n - 1) * step));
  return seen && { step: frame, ...seen };
}

/** Bring a page to a local time. Returns what the picture still waits for. */
function seekDocument(
  iframe: HTMLIFrameElement,
  localMs: number,
  /** Elements whose own animations are at another moment. */
  others: Retimed[] = [],
): Promise<unknown>[] {
  const waits: Promise<unknown>[] = [];
  const doc = iframe.contentDocument,
    win = iframe.contentWindow as
      | (Window & { demohunterScene?: { seek?: (ms: number) => unknown } })
      | null;
  if (!doc || !win) return waits;
  seekAnimations(doc, localMs, others);
  doc.querySelectorAll<HTMLMediaElement>("video").forEach((video) => {
    if (!video.paused) video.pause();
    const target = localMs / 1000 + INTO_FRAME_S;
    if (Math.abs(video.currentTime - target) > (exact ? 0.0005 : 0.02))
      video.currentTime = target;
    if (exact && video.seeking)
      waits.push(
        inTime(
          new Promise<void>((resolve) => {
            video.addEventListener("seeked", () => resolve(), { once: true });
            video.addEventListener("error", () => resolve(), { once: true });
          }),
          SETTLE_MS,
          `A video did not reach ${Math.round(localMs)} ms in ${SETTLE_MS / 1000} s, so this frame may be wrong.`,
        ).catch((error) =>
          (win as Window & typeof globalThis).reportError(error),
        ),
      );
  });
  try {
    const drawn = win.demohunterScene?.seek?.(localMs);
    if (typeof (drawn as Promise<unknown> | undefined)?.then === "function")
      waits.push(
        exact
          ? inTime(
              drawn,
              SETTLE_MS,
              `The scene did not finish its frame at ${Math.round(localMs)} ms in ${SETTLE_MS / 1000} s, so this frame may be wrong.`,
            ).catch((error) =>
              (win as Window & typeof globalThis).reportError(error),
            )
          : (drawn as Promise<unknown>).then(undefined, (error) =>
              console.error(error),
            ),
      );
  } catch (error) {
    if (exact) (win as Window & typeof globalThis).reportError(error);
    else console.error(error);
  }
  return waits;
}

/** `/projects/<id>/files/audio/x.wav` → `audio/x.wav`. */
function projectPath(url: string): string | undefined {
  try {
    const pathname = decodeURIComponent(new URL(url, location.href).pathname);
    const index = pathname.indexOf("/files/");
    return index < 0 ? undefined : pathname.slice(index + "/files/".length);
  } catch {
    return undefined;
  }
}
