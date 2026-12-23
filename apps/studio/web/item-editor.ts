import { clipDuration, clipStart, totalDuration } from "../timeline-math.js";
import type { ReplayBundle } from "../model.js";
import type { TimelineKind, TimelinePatch } from "../workspace.js";

/** One block of the timeline. */
export type ItemRef = { kind: TimelineKind; id: string };
export type ItemPlace = {
  title: string;
  startMs: number;
  endMs?: number;
  /** Which ends can be dragged. */
  trims: ("start" | "end")[];
  moves: boolean;
  volume?: number;
  /** Plays to the end of the film, however long that gets. */
  open?: boolean;
  /** Named by the person: a recording clip or a camera move is not. */
  named: boolean;
};
type Change = (place: ItemPlace, kind: TimelineKind) => TimelinePatch;
type Hooks = {
  bundle: () => ReplayBundle;
  api: <T>(route: string, data: unknown) => Promise<T>;
  /** Save in the page's one queue, on the newest revision. */
  alongside: (save: (revision: string) => Promise<{ revision: string }>) => Promise<void>;
  error: (error: unknown) => void;
  /** Show the Edit panel. */
  open: () => void;
  changed: () => void;
  toast: (text: string) => void;
};
const fileName = (src: string) => src.split("/").pop()!.replace(/\.\w+$/, "");
const NAMES: Record<TimelineKind, string> = {
  clips: "Scene",
  overlays: "Overlay",
  camera: "Camera move",
  highlights: "Highlight",
  animations: "Animation",
  music: "Music",
  sfx: "Sound",
};

export function itemPlace(
  bundle: ReplayBundle,
  { kind, id }: ItemRef,
): ItemPlace | undefined {
  const { edits } = bundle;
  if (kind === "clips") {
    const clip = edits.clips.find((c) => c.id === id);
    if (!clip) return;
    const startMs = clipStart(edits, id) ?? 0,
      scene = clip.kind === "scene";
    return {
      title: scene ? (clip.title ?? fileName(clip.src)) : "Recording",
      startMs,
      endMs: startMs + clipDuration(clip),
      trims: scene ? ["end"] : [],
      moves: false,
      named: scene,
    };
  }
  if (kind === "sfx") {
    const cue = edits.audio?.sfx.find((c) => c.id === id);
    return (
      cue && {
        title: cue.title ?? fileName(cue.src),
        startMs: cue.atMs,
        trims: [],
        moves: true,
        volume: cue.volume,
        named: true,
      }
    );
  }
  if (kind === "music") {
    const bed = edits.audio?.music.find((c) => c.id === id);
    return (
      bed && {
        title: bed.title ?? fileName(bed.src),
        startMs: bed.startMs,
        endMs: bed.endMs ?? totalDuration(edits),
        open: bed.endMs === undefined,
        trims: ["start", "end"],
        moves: true,
        volume: bed.volume,
        named: true,
      }
    );
  }
  const item = edits[kind]?.find((c) => c.id === id);
  return (
    item && {
      title: ("title" in item && item.title) || NAMES[kind],
      startMs: item.startMs,
      endMs: item.endMs,
      trims: ["start", "end"],
      moves: true,
      named: kind === "overlays",
    }
  );
}

/** Start, length, volume and name of the block selected on the timeline. */
export class ItemEditor {
  selected?: ItemRef;
  private rendered = "";
  /** Saves what is typed in the field that has the focus. */
  private typed?: () => Promise<void>;
  private saving = 0;
  private form = document.createElement("form");
  constructor(
    private root: HTMLElement,
    private hooks: Hooks,
  ) {
    this.form.id = "item-form";
    this.form.hidden = true;
    this.form.innerHTML = `<p id="item-name" class="mono"></p>
      <label class="direct-field" data-item="title">Name<input id="item-title" maxlength="300"></label>
      <div class="direct-grid"><label data-item="start">Start (s)<input id="item-start" type="number" min="0" step="0.05"></label>
      <label data-item="end">Length (s)<input id="item-length" type="number" min="0.1" step="0.05"></label>
      <label data-item="volume">Volume (%)<input id="item-volume" type="number" min="0" max="100" step="5"></label></div>
      <div class="direct-actions" data-item="remove"><button type="button" id="item-remove">Remove</button></div>
      <p class="hint" data-item="scene">A longer or shorter scene moves everything after it. What the scene draws keeps its own time.</p>
      <p class="hint" data-item="move">Drag the block on the timeline to move it. It holds on to the playhead and to other blocks; Option turns that off.</p>`;
    root.querySelector(".direct-scroll")!.prepend(this.form);
    this.form.onsubmit = (event) => event.preventDefault();
    // A value counts when it is complete (Enter, or leaving the field): "12"
    // is not first 1 second and then 12, and it is one step to undo.
    const field = (id: string, use: (input: HTMLInputElement) => Change) => {
      const input = this.form.querySelector<HTMLInputElement>(`#item-${id}`)!;
      const commit = async () => {
        this.typed = undefined;
        const item = this.selected;
        if (!item) return;
        if (input.validity.valid || (input.validity.stepMismatch && !input.validity.rangeUnderflow && !input.validity.rangeOverflow))
          await this.save(item, use(input)).catch(this.hooks.error);
        this.rendered = "";
        this.render();
      };
      input.oninput = () => (this.typed = commit);
      input.onchange = () => void this.typed?.();
      input.onkeydown = (event) => {
        if (event.key === "Enter") input.blur();
      };
      if (input.type === "number") input.required = true;
    };
    const film = () => totalDuration(this.hooks.bundle().edits);
    field("start", (input) => {
      const ms = Math.round(input.valueAsNumber * 1000);
      return (place, kind) => {
        const length = (place.endMs ?? place.startMs) - place.startMs,
          at = Math.min(ms, Math.max(0, Math.round(film() - (place.open ? 100 : length))));
        return kind === "sfx" ? { atMs: at } : { startMs: at, ...(place.open ? {} : { endMs: Math.round(at + length) }) };
      };
    });
    field("length", (input) => {
      const ms = Math.round(input.valueAsNumber * 1000);
      return (place, kind) => (kind === "clips" ? { durationMs: ms } : { endMs: Math.round(Math.min(place.startMs + ms, Math.max(film(), place.endMs ?? 0))) });
    });
    field("volume", (input) => {
      const volume = Math.round(input.valueAsNumber) / 100;
      return () => ({ volume });
    });
    field("title", (input) => {
      const title = input.value;
      return () => ({ title });
    });
    this.form.querySelector<HTMLElement>("#item-remove")!.onclick = () => {
      const item = this.selected;
      if (!item) return;
      this.select(undefined);
      void this.save(item, () => ({}), true)
        .then(() => this.hooks.toast("Removed. ⌘Z brings it back"))
        .catch(this.hooks.error);
    };
  }
  private place() {
    return this.selected && itemPlace(this.hooks.bundle(), this.selected);
  }
  select(item: ItemRef | undefined): void {
    if (this.selected?.id === item?.id && this.selected?.kind === item?.kind) {
      if (item) this.hooks.open();
      return;
    }
    void this.flush();
    // A field that keeps the focus would keep the value of the old item too.
    const field = document.activeElement;
    if (field instanceof HTMLElement && this.form.contains(field)) field.blur();
    this.selected = item;
    this.rendered = "";
    if (item) this.hooks.open();
    this.render();
    this.hooks.changed();
  }
  /** Save what is still being typed. */
  async flush(): Promise<void> {
    await this.typed?.();
  }
  get dirty(): boolean {
    return !!this.typed || this.saving > 0;
  }
  /** The change is worked out when its turn comes, from the item as it is then. */
  async save(item: ItemRef, change: Change, remove = false): Promise<void> {
    this.saving++;
    try {
      await this.hooks.alongside((revision) => {
        const place = itemPlace(this.hooks.bundle(), item);
        if (!place) throw new Error("This item is not on the timeline any more.");
        return this.hooks.api("/api/timeline", { revision, ...item, patch: change(place, item.kind), remove });
      });
    } finally {
      this.saving--;
    }
  }
  render(): void {
    const place = this.place();
    if (this.selected && !place) {
      this.selected = undefined;
      this.hooks.changed();
    }
    this.form.hidden = !place;
    this.root.classList.toggle("timeline-item", !!place);
    if (!place || !this.selected) return;
    const kind = this.selected.kind,
      key = JSON.stringify([this.selected, place]);
    if (key === this.rendered) return;
    this.rendered = key;
    this.form.querySelector("#item-name")!.textContent = `${NAMES[kind]} · ${this.selected.id}`;
    const show = (part: string, on: boolean) =>
      this.form.querySelectorAll<HTMLElement>(`[data-item="${part}"]`).forEach((n) => (n.hidden = !on));
    show("title", place.named);
    show("start", place.moves);
    show("end", place.trims.includes("end"));
    show("volume", place.volume !== undefined);
    show("remove", kind !== "clips");
    show("scene", kind === "clips" && place.trims.length > 0);
    show("move", place.moves);
    const set = (id: string, value: string) => {
      const input = this.form.querySelector<HTMLInputElement>(`#item-${id}`)!;
      if (document.activeElement !== input) input.value = value;
    };
    set("title", place.title);
    set("start", String(Math.round(place.startMs) / 1000));
    if (place.endMs !== undefined)
      set("length", String(Math.round(place.endMs - place.startMs) / 1000));
    if (place.volume !== undefined) set("volume", String(Math.round(place.volume * 100)));
  }
}
