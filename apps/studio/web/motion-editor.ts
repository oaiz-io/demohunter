import { elementKey, layerName, type ElementPatch } from "../element-edit-core.js";
import {
  NEUTRAL,
  amountOf,
  bendsInside,
  easeMove,
  easeOfMove,
  easePose,
  findMoves,
  foldDelay,
  holdToPoints,
  motionPatch,
  movePose,
  onTwos,
  pathPoints,
  poseAt,
  poseTimes,
  removePose,
  resting,
  retime,
  setAmount,
  setPose,
  setSpeed,
  shifter,
  tiedParts,
  type Motion,
  type MotionEase,
  type Move,
  type Pose,
  type Samples,
} from "../motion-edit.js";
import type { ReplayBundle, Target } from "../model.js";
import type { ElementEditor, PoseHold } from "./element-editor.js";
import { layerSelector, type PartMotion } from "./scenes.js";

type Hooks = {
  editor: () => ElementEditor;
  bundle: () => ReplayBundle;
  resolve: (target: Target) => Element | undefined;
  /** Read the motion of the part on screen now. */
  sample: (node: Element, target: Target) => PartMotion | undefined;
  /** Changes when pages load, or are replaced. */
  generation: () => number;
  /** The film's time, ms. */
  position: () => number;
  /** Go there now, and draw it. */
  seek: (ms: number) => void;
  /** Window pixels of a page point of the part's page. */
  toWindow: (node: Element, point: [number, number]) => [number, number] | undefined;
  moveSounds: (moves: { id: string; atMs: number }[]) => Promise<void>;
  redraw: () => void;
  toast: (text: string) => void;
};
type Chosen = { kind: "move"; index: number; by: "person" | "studio" } | { kind: "pose"; ms: number };
type Reading = PartMotion & {
  key: string;
  target: Target;
  own: Samples;
  moves: Move[];
  rest: ReturnType<typeof resting>;
  twos: boolean;
  ties: string[];
  points: number[];
};
type Drag = {
  pointer: number;
  x: number;
  moved: boolean;
  what: { kind: "move"; index: number; side: "body" | "start" | "end" } | { kind: "pose"; ms: number };
  /** Everything as it was when the drag began. */
  before: Map<string, Motion>;
  moves: Move[];
  hold: { drop: () => void; cancel: () => void };
  to?: Move;
  at?: number;
};
/** One save changes at most this many parts beside the chosen one. */
const MOST_TIES = 200;
const DRAG_PX = 3,
  EDGE_PX = 8,
  SNAP_PX = 6;
const EASES: [value: string, label: string][] = [
  ["", "As made"],
  ["in", "Soft start"],
  ["out", "Soft stop"],
  ["sine", "Soft start and stop"],
  ["inOut", "Slow, fast, slow"],
  ["anticipate", "Pull back first"],
  ["over", "Go a little past"],
];
const POSE_EASES: [value: string, label: string][] = [
  ["sine", "Softly"],
  ["linear", "Evenly"],
  ["in", "Soft start"],
  ["out", "Soft stop"],
  ["inOut", "Slow, fast, slow"],
  ["over", "Go a little past"],
  ["hold", "At once"],
];
const seconds = (ms: number) => String(Math.round(ms) / 1000);
const SVG = "http://www.w3.org/2000/svg";

/**
 * How the selected part moves: a strip at the scale of its scene, its path on
 * the picture, and a group in the Edit panel. Everything is read from the
 * running page; every change is `motion` on the part's edit (motion-edit.ts).
 */
export class MotionEditor {
  /** "Only here": a drag on the picture makes a pose at the playhead. */
  only = false;
  private reading?: Reading;
  private readKey = "";
  private readAt = 0;
  private chosen?: Chosen;
  private drag?: Drag;
  private drawn = "";
  /** The point of the path that a person took hold of, ms. */
  private dot?: number;
  /** Change parts that the code ties to this one too. */
  private together = true;
  private sounds: { id: string; atMs: number; from: number }[] = [];
  /** The time list that the sounds would follow. */
  private soundsFor = "";
  private strip: HTMLElement;
  private lane: HTMLElement;
  private group: HTMLElement;
  private path: SVGSVGElement;
  private playhead: HTMLElement;

  constructor(private hooks: Hooks) {
    this.strip = document.querySelector<HTMLElement>("#motion-strip")!;
    this.strip.innerHTML = `<div class="motion-name"><strong id="motion-part"></strong><span id="motion-said"></span></div>
      <div id="motion-lane" class="motion-lane" role="group" aria-label="Motion of the selected part"></div>
      <button type="button" id="motion-only" class="motion-only" aria-pressed="false" title="What you drag on the picture changes this moment only, not the whole scene">Only here <kbd>K</kbd></button>`;
    this.lane = this.strip.querySelector<HTMLElement>("#motion-lane")!;
    this.playhead = document.createElement("i");
    this.playhead.className = "motion-playhead";
    this.group = document.querySelector<HTMLElement>("#motion-group")!;
    this.group.innerHTML = `<h3>Motion</h3><p id="motion-old" class="hint" hidden>To edit motion here, update the film's kit: studio kit &lt;project&gt; --refresh-kit</p>
      <div id="motion-fields"><div class="direct-grid" data-motion="move"><label>Start (s)<input id="motion-start" type="number" min="0" step="0.05"></label>
      <label>Length (s)<input id="motion-length" type="number" min="0.001" step="0.05"></label></div>
      <label class="direct-field" data-motion="move"><span id="motion-ease-label">Starts and stops</span><select id="motion-ease">${options(EASES)}</select></label>
      <div class="direct-grid" data-motion="pose"><label>Pose at (s)<input id="motion-pose" type="number" min="0" step="0.05"></label>
      <label>Gets there<select id="motion-pose-ease">${options(POSE_EASES)}</select></label></div>
      <div class="direct-grid" data-motion="all"><label>Speed (%)<input id="motion-speed" type="number" min="5" max="2000" step="5" title="All of its motion, from the start of the scene"></label>
      <label data-motion="amount">Amount (%)<input id="motion-amount" type="number" min="-2000" max="2000" step="5" title="How far it moves: 100 is as made, 0 is still"></label></div>
      <label id="motion-ties" class="motion-ties"><input type="checkbox" id="motion-together" checked><span></span></label>
      <div class="direct-actions"><button type="button" id="motion-sounds" hidden></button><button type="button" id="motion-remove-pose" data-motion="pose">Remove pose</button><button type="button" id="motion-reset">Reset motion</button></div></div>`;
    this.path = document.createElementNS(SVG, "svg");
    this.path.setAttribute("class", "motion-path");
    this.path.style.display = "none";
    document.querySelector("#canvas-wrap")!.append(this.path);
    this.strip.querySelector<HTMLElement>("#motion-only")!.onclick = () => this.setOnly(!this.only);
    this.listen();
    this.fields();
  }

  /* ----- reading ----- */
  private get target(): Target | undefined {
    const target = this.hooks.editor().selected?.target;
    return target?.scene ? target : undefined;
  }
  private node(target = this.target): Element | undefined {
    return target && this.hooks.resolve(target);
  }
  /** Bring what is shown in line with the selected part. Called for every
   * drawn frame; reads the page only when something changed. */
  update(playing: boolean): void {
    const target = this.target,
      node = this.node(target);
    if (!target || !node?.isConnected) {
      if (this.reading || !this.strip.hidden) this.close();
      return;
    }
    const editor = this.hooks.editor(),
      part = elementKey(target),
      key = [part, this.hooks.bundle().revision, this.hooks.generation(), editor.draftVersion].join("|");
    if (this.reading && this.reading.key !== part) this.close();
    // Not while a hand moves: then the strip shows where the hand is.
    if (key !== this.readKey && !playing && !this.drag && !editor.holding && (!this.reading || performance.now() - this.readAt > 120)) {
      this.readKey = key;
      this.read(node, target, part);
      this.readAt = performance.now();
    } else if (key !== this.readKey && !playing && !editor.holding) setTimeout(() => this.hooks.redraw(), 130);
    this.place();
    this.drawPath(playing);
  }
  private close(): void {
    // Letting go draws again: by then nothing may be open.
    const hold = this.drag?.hold;
    this.reading = this.chosen = this.drag = this.dot = undefined;
    this.readKey = this.drawn = "";
    this.sounds = [];
    this.strip.hidden = this.group.hidden = true;
    this.path.style.display = "none";
    this.setOnly(false);
    hold?.cancel();
  }
  private read(node: Element, target: Target, part: string): void {
    const found = this.hooks.sample(node, target);
    if (!found) return;
    const own = found.all[found.name],
      motion = this.motion(target),
      previous = this.reading;
    if (this.sounds.length && this.timeOf(target) !== this.soundsFor) this.sounds = [];
    const moves = own ? holdToPoints(findMoves(own, found.lengthMs), motion, found.step * 2.5) : [];
    this.reading = {
      ...found,
      key: part,
      target,
      own: own ?? { step: found.step, shown: [], values: {} },
      moves,
      rest: own ? resting(own) : {},
      twos: !!own && onTwos(found.close ?? own),
      ties: own && found.drawn ? tiedParts(found.name, found.all).slice(0, MOST_TIES) : [],
      points: moves.length || motion?.keys ? pathPoints(found.path) : [],
    };
    // The same move as before, wherever it is now.
    if (this.chosen?.kind === "move") {
      const was = previous?.moves[this.chosen.index];
      const index = was
        ? moves.reduce((best, m, i) => (apart(m, was) < apart(moves[best]!, was) ? i : best), 0)
        : 0;
      this.chosen = moves[index] ? { ...this.chosen, index } : undefined;
    } else if (this.chosen && !poseTimes(motion).some((p) => p.ms === (this.chosen as { ms: number }).ms)) this.chosen = undefined;
    this.chosen ??= this.nearest();
    this.drawn = "";
  }
  private nearest(): Chosen | undefined {
    const moves = this.reading!.moves,
      at = this.local();
    if (!moves.length) return;
    const far = (m: Move) => Math.max(0, m.startMs - at, at - m.endMs);
    return { kind: "move", by: "studio", index: moves.reduce((best, m, i) => (far(m) < far(moves[best]!) ? i : best), 0) };
  }
  /** The playhead in the scene's own time. */
  private local(): number {
    const { startMs, lengthMs } = this.reading!;
    return Math.max(0, Math.min(lengthMs, this.hooks.position() - startMs));
  }
  private motion(target: Target): Motion | undefined {
    return this.hooks.editor().editOf(target)?.motion;
  }

  /* ----- changing ----- */
  /** The part, and those that go with it. */
  private parts(): { target: Target; own: Samples }[] {
    const r = this.reading!;
    return [
      { target: r.target, own: r.own },
      ...(this.together ? r.ties : []).map((name) => ({
        target: { scene: r.target.scene!, selector: layerSelector(name) },
        own: r.all[name]!,
      })),
    ];
  }
  /** Motions as they are, with a delay as a part of their time. */
  private before(): Map<string, Motion> {
    return new Map(
      this.parts().map(({ target }) => {
        const edit = this.hooks.editor().editOf(target),
          delay = Number.parseFloat(edit?.style?.["--layer-delay"] ?? "") || 0;
        return [elementKey(target), foldDelay(edit?.motion, delay, this.reading!.lengthMs)];
      }),
    );
  }
  private change(use: (motion: Motion, own: Samples) => Motion, before = this.before(), immediately = true): void {
    const r = this.reading;
    if (!r) return;
    this.hooks.editor().patchMotion(
      this.parts().map(({ target, own }) => ({
        target,
        patch: this.patchOf(target, use(before.get(elementKey(target)) ?? {}, own)),
      })),
      immediately,
    );
  }
  /** A motion that holds the part's delay too (before()), as a patch. */
  private patchOf(target: Target, motion: Motion): ElementPatch {
    const patch: ElementPatch = { motion: motionPatch(motion) };
    if (this.hooks.editor().editOf(target)?.style?.["--layer-delay"]) patch.style = { "--layer-delay": null };
    return patch;
  }
  private timeOf(target: Target): string {
    const { time, speed } = this.motion(target) ?? {};
    return JSON.stringify([time ?? null, speed ?? 1]);
  }
  private moveTo(index: number, to: Move, before?: Map<string, Motion>, moves = this.reading!.moves): void {
    const { lengthMs } = this.reading!;
    this.change((motion) => retime(motion, lengthMs, moves, index, to), before);
  }
  /** Sounds of the film that start with a move, after the move went elsewhere. */
  private listenFor(from: Move, to: Move, left: number, right: number): void {
    const { startMs, lengthMs } = this.reading!,
      shift = shifter(from, to, left, right);
    // What earlier changes would move, goes on from there.
    const offered = new Map(this.sounds.map((s) => [s.id, s]));
    this.sounds = (this.hooks.bundle().edits.audio?.sfx ?? []).flatMap(({ id, atMs }) => {
      const had = offered.get(id),
        at = (had?.atMs ?? atMs) - startMs;
      if (at < 0 || at > lengthMs || at < from.startMs - 120 || at > from.endMs + 120) return had ? [had] : [];
      // A sound just before the move leads into it: it keeps its distance.
      const next = at < from.startMs ? at + to.startMs - from.startMs : at > from.endMs ? at + to.endMs - from.endMs : shift(at);
      const atNew = Math.max(0, Math.round(startMs + next));
      return Math.abs(atNew - atMs) < 10 ? [] : [{ id, atMs: atNew, from: atMs }];
    });
    this.soundsFor = this.timeOf(this.reading!.target);
  }
  setOnly(on: boolean): void {
    if (on && !this.reading) return;
    this.only = on;
    this.strip.querySelector("#motion-only")!.setAttribute("aria-pressed", String(on));
    document.body.classList.toggle("only-here", on);
  }
  /** K: poses on or off for the selected part. */
  key(): boolean {
    if (!this.reading || this.strip.hidden) return false;
    this.setOnly(!this.only);
    return true;
  }
  /** What a drag on the picture holds, with "Only here" on. */
  pose(at?: { ms: number; apart: [number, number] }): PoseHold | undefined {
    if (!this.reading || (!at && !this.only)) return;
    // The part and its time are those of the start, whatever is selected later.
    const ms = Math.round(at?.ms ?? this.local()),
      { lengthMs, twos, target, key } = this.reading,
      parts = this.parts(),
      before = this.before(),
      now = (target: Target): Pose => poseAt({ ...before.get(elementKey(target)), fps: undefined }, ms);
    const start = now(target);
    return {
      start,
      set: (pose) => {
        const to: Partial<Pose> = {};
        // What a person did not touch keeps its keys as they are.
        for (const [prop, value] of Object.entries(pose) as [keyof Pose, number][])
          if (Math.abs(value - start[prop]) > 1e-4 || (this.motion(target)?.keys?.[prop]?.length ?? 0)) to[prop] = value;
        this.hooks.editor().patchMotion(
          parts.map(({ target }) => {
            const mine = now(target),
              next = Object.fromEntries(
                (Object.entries(to) as [keyof Pose, number][]).map(([p, v]) => [p, NEUTRAL[p] ? (mine[p] * v) / (start[p] || 1) : mine[p] + v - start[p]]),
              );
            const motion = setPose(before.get(elementKey(target)), lengthMs, ms, next, at?.apart);
            return { target, patch: this.patchOf(target, { ...motion, fps: motion.fps ?? (twos ? 12 : undefined) }) };
          }),
          false,
        );
        if (this.reading?.key === key) this.chosen = { kind: "pose", ms };
      },
    };
  }
  /** The stretch of film that a note is about, when the person chose a move. */
  get noteRange(): Move | undefined {
    const r = this.reading,
      move = this.chosen?.kind === "move" && this.chosen.by === "person" ? r?.moves[this.chosen.index] : undefined;
    return move && { startMs: Math.round(r!.startMs + move.startMs), endMs: Math.round(r!.startMs + move.endMs) };
  }

  /* ----- the strip ----- */
  private msAt(px: number): number {
    return (px / Math.max(1, this.lane.clientWidth)) * this.reading!.lengthMs;
  }
  private pct(ms: number): string {
    return `${(ms / this.reading!.lengthMs) * 100}%`;
  }
  private place(): void {
    const r = this.reading;
    if (!r) return;
    this.strip.hidden = !!r.old;
    this.group.hidden = false;
    this.playhead.style.left = this.pct(this.local());
    this.render();
  }
  private render(): void {
    const r = this.reading!;
    const motion = this.motion(r.target),
      poses = poseTimes(motion);
    const signature = JSON.stringify([this.lane.clientWidth, r.key, this.readKey, this.chosen, this.drag?.to, this.drag?.at, poses, this.sounds.length, this.together]);
    if (signature === this.drawn) return;
    this.drawn = signature;
    const label = layerName(r.target.selector) ?? this.hooks.editor().selected!.label;
    this.strip.querySelector("#motion-part")!.textContent = label;
    this.strip.querySelector<HTMLElement>("#motion-part")!.title = label;
    this.strip.querySelector("#motion-said")!.textContent = r.moves.length
      ? r.moves.length === 1 ? "1 move" : `${r.moves.length} moves`
      : poses.length ? "poses" : "at rest";
    this.renderLane(r, poses);
    this.renderFields(r, motion, poses);
  }
  private renderLane(r: Reading, poses: ReturnType<typeof poseTimes>): void {
    const focus = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("#motion-lane [data-move],#motion-lane [data-pose]")?.dataset;
    const items: HTMLElement[] = [];
    const every = [100, 200, 500, 1000, 2000, 5000, 10000].find((s) => (s / r.lengthMs) * this.lane.clientWidth >= 44) ?? Math.max(20000, r.lengthMs / 10);
    for (let ms = 0; ms < r.lengthMs; ms += every) {
      const tick = make("span", "motion-tick", `${ms / 1000}`);
      tick.style.left = this.pct(ms);
      items.push(tick);
    }
    // Where the part is on the picture at all.
    let from = -1;
    const shown = [...r.own.shown, false];
    shown.forEach((on, i) => {
      if (on && from < 0) from = i;
      if (on || from < 0) return;
      const bar = make("span", "motion-shown"),
        end = i === shown.length - 1 ? r.lengthMs : i * r.step;
      bar.style.left = this.pct(from * r.step);
      bar.style.width = this.pct(Math.max(0, end - from * r.step));
      items.push(bar);
      from = -1;
    });
    const held = this.drag?.what;
    r.moves.forEach((move, index) => {
      const at = held?.kind === "move" && held.index === index && this.drag!.to ? this.drag!.to : move;
      const block = make("button", "motion-move");
      block.type = "button";
      block.dataset.move = String(index);
      block.style.left = this.pct(at.startMs);
      block.style.width = this.pct(at.endMs - at.startMs);
      block.classList.toggle("selected", this.chosen?.kind === "move" && this.chosen.index === index);
      block.classList.toggle("dragging", at !== move);
      block.dataset.at = `${seconds(at.startMs)} – ${seconds(at.endMs)} s`;
      block.setAttribute("aria-label", `Move ${index + 1}, ${block.dataset.at}`);
      block.title = "Drag to move it in time, drag an end to stretch it";
      items.push(block);
    });
    for (const pose of poses) {
      const at = held?.kind === "pose" && held.ms === pose.ms && this.drag!.at !== undefined ? this.drag!.at : pose.ms;
      const dot = make("button", `motion-pose${pose.rest ? " rest" : ""}`);
      dot.type = "button";
      dot.dataset.pose = String(pose.ms);
      dot.style.left = this.pct(at);
      const chosen = this.chosen?.kind === "pose" && Math.abs(this.chosen.ms - pose.ms) <= 20;
      dot.classList.toggle("selected", chosen);
      dot.setAttribute("aria-label", `${pose.rest ? "As made" : "Pose"} at ${seconds(at)} s`);
      dot.title = pose.rest ? "From here it is as made. Drag to change when." : "A pose made by hand. Drag to change when.";
      items.push(dot);
    }
    this.lane.replaceChildren(...items, this.playhead);
    if (focus) this.lane.querySelector<HTMLElement>(focus.move !== undefined ? `[data-move="${focus.move}"]` : `[data-pose="${focus.pose}"]`)?.focus({ preventScroll: true });
  }
  private listen(): void {
    const lane = this.lane;
    lane.addEventListener("pointerdown", (event) => {
      const r = this.reading;
      if (event.button !== 0 || !r) return;
      event.preventDefault();
      const block = (event.target as HTMLElement).closest<HTMLElement>("[data-move],[data-pose]");
      lane.setPointerCapture(event.pointerId);
      if (!block) {
        this.scrubbing = true;
        this.scrub(event);
        return;
      }
      block.focus({ preventScroll: true });
      let what: Drag["what"];
      if (block.dataset.move !== undefined) {
        const index = Number(block.dataset.move),
          box = block.getBoundingClientRect(),
          edge = Math.min(EDGE_PX, box.width / 3);
        what = { kind: "move", index, side: event.clientX < box.left + edge ? "start" : event.clientX > box.right - edge ? "end" : "body" };
        this.chosen = { kind: "move", index, by: "person" };
      } else {
        what = { kind: "pose", ms: Number(block.dataset.pose) };
        this.chosen = { kind: "pose", ms: what.ms };
      }
      this.drag = { pointer: event.pointerId, x: event.clientX, moved: false, what, before: this.before(), moves: r.moves, hold: this.hooks.editor().hold(r.target) };
      this.render();
    });
    lane.addEventListener("pointermove", (event) => {
      if (this.scrubbing) this.scrub(event);
      else if (this.drag) this.pull(event);
      else lane.style.cursor = this.cursor(event);
    });
    const end = (keep: boolean) => {
      this.scrubbing = false;
      const d = this.drag;
      if (!d || !this.reading) return;
      this.drag = undefined;
      if (!keep || !d.moved) d.hold.cancel();
      else {
        if (d.what.kind === "move" && d.to) {
          const { index } = d.what;
          this.listenFor(d.moves[index]!, d.to, d.moves[index - 1]?.endMs ?? 0, d.moves[index + 1]?.startMs ?? this.reading.lengthMs);
          // Find it again where it is now.
          this.reading.moves = d.moves.map((m, i) => (i === index ? d.to! : m));
        }
        if (d.what.kind === "pose" && d.at !== undefined) this.chosen = { kind: "pose", ms: d.at };
        d.hold.drop();
      }
      // A click goes there, as on the timeline.
      if (keep && !d.moved) this.hooks.seek(this.reading.startMs + (d.what.kind === "pose" ? d.what.ms : Math.min(this.reading.lengthMs - 1, Math.max(0, this.msAt(d.x - lane.getBoundingClientRect().left)))));
      this.drawn = "";
      this.hooks.redraw();
    };
    lane.addEventListener("pointerup", () => end(true));
    lane.addEventListener("pointercancel", () => end(false));
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape" && this.drag) {
          event.preventDefault();
          event.stopImmediatePropagation();
          end(false);
        }
      },
      true,
    );
    // On a block: arrows move it, Delete takes a pose away.
    lane.addEventListener("keydown", (event) => {
      const r = this.reading,
        { move, pose } = (event.target as HTMLElement).dataset;
      if (!r || (move === undefined && pose === undefined)) return;
      const way = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0,
        by = way * (event.shiftKey ? 100 : 1000 / 24);
      if (way && !event.metaKey && !event.ctrlKey && !event.altKey) {
        if (move !== undefined) {
          const m = r.moves[Number(move)];
          if (!m) return;
          this.chosen = { kind: "move", index: Number(move), by: "person" };
          const [left, right] = this.room(Number(move)),
            step = Math.max(left - m.startMs, Math.min(right - m.endMs, by));
          this.shiftMove(Number(move), { startMs: m.startMs + step, endMs: m.endMs + step });
        } else this.shiftPose(Number(pose), Number(pose) + by);
      } else if ((event.key === "Delete" || event.key === "Backspace") && pose !== undefined) {
        this.change((motion) => removePose(motion, Number(pose)));
        this.chosen = undefined;
      } else if (event.key === "Enter") {
        this.chosen = move !== undefined ? { kind: "move", index: Number(move), by: "person" } : { kind: "pose", ms: Number(pose) };
        this.hooks.seek(r.startMs + (move !== undefined ? r.moves[Number(move)]!.startMs : Number(pose)));
      } else return;
      event.preventDefault();
      event.stopPropagation();
      this.hooks.redraw();
    });
    this.path.addEventListener("pointerdown", (event) => {
      const at = (event.target as SVGElement).dataset.at,
        r = this.reading;
      if (at === undefined || !r || event.button !== 0) return;
      const i = r.points.indexOf(Number(at)),
        ms = Math.min(r.lengthMs - 1, r.points[i]! * r.step),
        beside = (n: number | undefined, other: number) => (n === undefined ? other : n * r.step);
      event.preventDefault();
      event.stopPropagation();
      this.dot = ms;
      this.hooks.seek(r.startMs + ms);
      // Between the points beside it, the path bends to the new place.
      this.hooks.editor().begin(event, "move", this.pose({ ms, apart: [beside(r.points[i - 1], ms - 500), beside(r.points[i + 1], ms + 500)] }));
    });
  }
  private scrubbing = false;
  private scrub(event: PointerEvent): void {
    const r = this.reading;
    if (!r) return;
    const at = this.msAt(event.clientX - this.lane.getBoundingClientRect().left);
    this.hooks.seek(r.startMs + Math.max(0, Math.min(r.lengthMs - 1, at)));
  }
  private cursor(event: PointerEvent): string {
    const block = (event.target as HTMLElement).closest<HTMLElement>("[data-move]");
    if (!block) return "";
    const box = block.getBoundingClientRect(),
      edge = Math.min(EDGE_PX, box.width / 3);
    return event.clientX < box.left + edge || event.clientX > box.right - edge ? "ew-resize" : "grab";
  }
  /** The time between the moves beside one. */
  private room(index: number, moves = this.reading!.moves): [number, number] {
    return [moves[index - 1]?.endMs ?? 0, moves[index + 1]?.startMs ?? this.reading!.lengthMs];
  }
  /** Times that an end holds on to: the playhead, sounds, speech and scenes. */
  private marks(): number[] {
    const { startMs } = this.reading!,
      { edits } = this.hooks.bundle();
    return [this.hooks.position(), ...(edits.audio?.sfx ?? []).map((s) => s.atMs)].map((ms) => ms - startMs);
  }
  private pull(event: PointerEvent): void {
    const d = this.drag!;
    if (event.pointerId !== d.pointer || (!d.moved && Math.abs(event.clientX - d.x) < DRAG_PX)) return;
    d.moved = true;
    let by = this.msAt(event.clientX - d.x);
    const what = d.what,
      edges = what.kind === "pose" ? [what.ms] : what.side === "start" ? [d.moves[what.index]!.startMs] : what.side === "end" ? [d.moves[what.index]!.endMs] : [d.moves[what.index]!.startMs, d.moves[what.index]!.endMs];
    if (!event.altKey) {
      const near = edges.flatMap((edge) => this.marks().map((m) => m - edge)).sort((a, b) => Math.abs(a - by) - Math.abs(b - by))[0];
      if (near !== undefined && Math.abs(near - by) < this.msAt(SNAP_PX)) by = near;
    }
    if (what.kind === "pose") {
      const { lengthMs } = this.reading!;
      d.at = movePose(d.before.get(elementKey(this.reading!.target))!, lengthMs, what.ms, what.ms + by).ms;
      this.change((motion) => movePose(motion, lengthMs, what.ms, d.at!).motion, d.before);
    } else {
      const m = d.moves[what.index]!,
        [left, right] = this.room(what.index, d.moves),
        least = Math.min(40, m.endMs - m.startMs);
      if (what.side === "body") by = Math.max(left - m.startMs, Math.min(right - m.endMs, by));
      d.to = {
        startMs: Math.round(what.side === "end" ? m.startMs : Math.max(left, Math.min(m.endMs + (what.side === "body" ? by : -least), m.startMs + by))),
        endMs: Math.round(what.side === "start" ? m.endMs : Math.min(right, Math.max(m.startMs + (what.side === "body" ? by : least), m.endMs + by))),
      };
      this.moveTo(what.index, d.to, d.before, d.moves);
    }
    this.render();
  }
  private shiftMove(index: number, to: Move): void {
    const r = this.reading!,
      from = r.moves[index]!,
      [left, right] = this.room(index);
    const next = { startMs: Math.max(left, Math.round(to.startMs)), endMs: Math.min(right, Math.round(to.endMs)) };
    if (next.endMs - next.startMs < 1) return;
    this.moveTo(index, next);
    this.listenFor(from, next, left, right);
    r.moves = r.moves.map((m, i) => (i === index ? next : m));
    this.drawn = "";
  }
  private shiftPose(ms: number, to: number): void {
    const { lengthMs, target } = this.reading!;
    const at = movePose(this.motion(target)!, lengthMs, ms, to).ms;
    this.change((motion) => movePose(motion, lengthMs, ms, at).motion);
    this.chosen = { kind: "pose", ms: at };
  }

  /* ----- the group in the panel ----- */
  private field<T extends HTMLElement = HTMLInputElement>(id: string): T {
    return this.group.querySelector<T>(`#motion-${id}`)!;
  }
  private fields(): void {
    // A value counts when it is complete: Enter, or leaving the field.
    const number = (id: string, use: (value: number) => void) => {
      const input = this.field(id);
      input.onkeydown = (event) => {
        if (event.key === "Enter") input.blur();
      };
      input.onchange = () => {
        const ok = !input.validity.badInput && !input.validity.rangeOverflow && !input.validity.rangeUnderflow && input.value !== "";
        if (ok && this.reading) use(input.valueAsNumber);
        this.drawn = "";
        this.hooks.redraw();
      };
    };
    const move = () => (this.chosen?.kind === "move" ? this.reading?.moves[this.chosen.index] : undefined);
    number("start", (value) => {
      const m = move();
      if (!m) return;
      const [left, right] = this.room((this.chosen as { index: number }).index),
        length = m.endMs - m.startMs,
        startMs = Math.max(left, Math.min(right - length, value * 1000));
      this.shiftMove((this.chosen as { index: number }).index, { startMs, endMs: startMs + length });
    });
    number("length", (value) => {
      const m = move();
      if (m) this.shiftMove((this.chosen as { index: number }).index, { startMs: m.startMs, endMs: m.startMs + value * 1000 });
    });
    this.field<HTMLSelectElement>("ease").onchange = (event) => {
      const m = move(),
        ease = (event.target as HTMLSelectElement).value as MotionEase | "";
      if (m) this.change((motion) => easeMove(motion, this.reading!.lengthMs, m, ease || undefined));
    };
    number("pose", (value) => {
      if (this.chosen?.kind === "pose") this.shiftPose(this.chosen.ms, value * 1000);
    });
    this.field<HTMLSelectElement>("pose-ease").onchange = (event) => {
      const ms = this.chosen?.kind === "pose" ? this.chosen.ms : undefined;
      if (ms !== undefined) this.change((motion) => easePose(motion, ms, (event.target as HTMLSelectElement).value as MotionEase));
    };
    number("speed", (value) => this.change((motion) => setSpeed(motion, value / 100)));
    number("amount", (value) => this.change((motion, own) => setAmount(motion, resting(own), value / 100)));
    this.field("together").onchange = (event) => {
      this.together = (event.target as HTMLInputElement).checked;
    };
    this.field("remove-pose").onclick = () => {
      const ms = this.chosen?.kind === "pose" ? this.chosen.ms : undefined;
      if (ms === undefined) return;
      this.chosen = undefined;
      this.change((motion) => removePose(motion, ms));
    };
    this.field("reset").onclick = () => {
      this.chosen = undefined;
      this.sounds = [];
      this.change(() => ({}));
    };
    this.field("sounds").onclick = () => {
      // Not one that went elsewhere since.
      const now = new Map((this.hooks.bundle().edits.audio?.sfx ?? []).map((s) => [s.id, s.atMs]));
      const moves = this.sounds.filter(({ id, from }) => now.get(id) === from).map(({ id, atMs }) => ({ id, atMs }));
      this.sounds = [];
      this.drawn = "";
      void this.hooks.moveSounds(moves);
    };
  }
  private renderFields(r: Reading, motion: Motion | undefined, poses: ReturnType<typeof poseTimes>): void {
    this.field<HTMLElement>("old").hidden = !r.old;
    this.field<HTMLElement>("fields").hidden = !!r.old;
    if (r.old) return;
    const m = this.chosen?.kind === "move" ? (this.drag?.to ?? r.moves[this.chosen.index]) : undefined,
      pose = this.chosen?.kind === "pose" ? poses.find((p) => Math.abs(p.ms - (this.chosen as { ms: number }).ms) <= 20) : undefined,
      moves = r.moves.length > 0;
    const show = (part: string, on: boolean) => this.group.querySelectorAll<HTMLElement>(`[data-motion="${part}"]`).forEach((n) => (n.hidden = !on));
    show("move", !!m);
    show("pose", !!pose);
    show("all", moves);
    show("amount", r.drawn && (Object.keys(r.rest).length > 0 || !!motion?.amount));
    const set = (id: string, value: string) => {
      const field = this.field<HTMLInputElement | HTMLSelectElement>(id);
      if (document.activeElement !== field || field instanceof HTMLSelectElement) field.value = value;
    };
    if (m) {
      this.field("ease").parentElement!.hidden = bendsInside(motion, m);
      set("start", seconds(m.startMs));
      set("length", seconds(m.endMs - m.startMs));
      const ease = easeOfMove(motion, m) ?? "",
        select = this.field<HTMLSelectElement>("ease");
      // An agent can use an ease that the list does not have.
      select.innerHTML = options(EASES.some(([v]) => v === ease) ? EASES : [...EASES, [ease, ease]]);
      select.value = ease;
    }
    if (pose) {
      set("pose", seconds(pose.ms));
      const ease = pose.ease ?? "inOut",
        select = this.field<HTMLSelectElement>("pose-ease");
      select.innerHTML = options(POSE_EASES.some(([v]) => v === ease) ? POSE_EASES : [...POSE_EASES, [ease, ease]]);
      select.value = ease;
    }
    set("speed", String(Math.round((motion?.speed ?? 1) * 100)));
    set("amount", String(Math.round(amountOf(motion) * 100)));
    const ties = this.field<HTMLElement>("ties");
    ties.hidden = !r.ties.length;
    ties.querySelector("span")!.textContent = `With it: ${r.ties.slice(0, 4).join(", ")}${r.ties.length > 4 ? ` and ${r.ties.length - 4} more` : ""}`;
    ties.title = "The scene moves these parts together";
    this.field("together").checked = this.together;
    const sounds = this.field<HTMLElement>("sounds");
    sounds.hidden = !this.sounds.length;
    sounds.textContent = this.sounds.length === 1 ? "Move its sound too" : `Move its ${this.sounds.length} sounds too`;
    this.field<HTMLElement>("reset").hidden = !motion && !this.hooks.editor().editOf(r.target)?.style?.["--layer-delay"];
  }

  /* ----- the path on the picture ----- */
  private drawPath(playing: boolean): void {
    const r = this.reading,
      node = this.node();
    const on = r && node && !playing && !r.old && r.points.length > 1 && !document.querySelector<HTMLElement>("#panel-edit")!.hidden && !this.hooks.editor().editingText;
    const wrap = document.querySelector("#canvas-wrap")!.getBoundingClientRect(),
      view = document.querySelector("#viewport")!.getBoundingClientRect();
    const at = on ? r.path.map((p) => { const w = p && this.hooks.toWindow(node, p); return w ? ([w[0] - wrap.left, w[1] - wrap.top] as const) : null; }) : [];
    const seen = at.filter((p) => p !== null),
      size = Math.max(0, ...["0", "1"].map((k) => { const list = seen.map((p) => p[Number(k) as 0 | 1]); return Math.max(...list) - Math.min(...list); }));
    if (!on || seen.length < 2 || size < 8) {
      this.path.style.display = "none";
      return;
    }
    let d = "";
    at.forEach((p, i) => { if (p) d += `${at[i - 1] ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`; });
    this.path.style.display = "";
    // A little outside the picture is still in reach; what is further is not.
    const box = [view.left - wrap.left - 24, view.top - wrap.top - 24, view.right - wrap.left + 24, view.bottom - wrap.top + 24] as const;
    this.path.style.clipPath = `polygon(${box[0]}px ${box[1]}px, ${box[2]}px ${box[1]}px, ${box[2]}px ${box[3]}px, ${box[0]}px ${box[3]}px)`;
    // A dot that lies on the part as it is now would take the drag that is
    // meant for the part: only the dot that a person took hold of may do that.
    const local = this.local(),
      now = at[Math.min(at.length - 1, Math.round(local / r.step))],
      mine = this.chosen?.kind === "pose" ? this.chosen.ms : this.dot;
    const covers = (i: number) =>
      !!now && Math.hypot(at[i]![0] - now[0], at[i]![1] - now[1]) < 14 && !(mine !== undefined && Math.abs(mine - local) < 2 && Math.abs(i * r.step - local) <= r.step);
    const dots = r.points.map((i) => at[i] && !covers(i) && `<circle cx="${at[i]![0].toFixed(1)}" cy="${at[i]![1].toFixed(1)}" r="4.5" data-at="${i}"><title>${seconds(i * r.step)} s. Drag to change the path here</title></circle>`).filter(Boolean).join("");
    const html = `<path d="${d}"></path>${dots}`;
    // Not while a dot is held: its element has the pointer.
    if (this.path.dataset.drawn !== html) {
      this.path.dataset.drawn = html;
      this.path.innerHTML = html;
    }
  }
}
const apart = (a: Move, b: Move) => Math.abs(a.startMs - b.startMs) + Math.abs(a.endMs - b.endMs);
const options = (list: [string, string][]) => list.map(([value, label]) => `<option value="${value}">${label}</option>`).join("");
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  n.className = className;
  if (text) n.textContent = text;
  return n;
};
