// Pure element-edit helpers shared by the server and the browser client
// (no zod, so the client bundles stay small).
import type { ElementPatch } from "./element-edit.js";
export type { ElementPatch };
import type { ReplayEdits, Target } from "./model.js";
import { madeTime, poseAt, stepped, type Motion } from "./motion-edit.js";

export type ElementEdit = ReplayEdits["elements"][number];
export function elementKey(target: Target): string {
  return JSON.stringify([
    target.scene ?? null,
    target.ref ?? null,
    target.nodeId ?? null,
    target.documentId ?? null,
    target.selector ?? null,
  ]);
}
export function effectiveElementEdit(
  elements: ElementEdit[],
  target: Target,
): ElementEdit | undefined {
  let result: ElementEdit | undefined;
  for (const edit of elements)
    if (elementKey(edit.target) === elementKey(target))
      result = {
        ...result,
        ...edit,
        style: { ...result?.style, ...edit.style },
        transform: edit.transform ?? result?.transform,
        motion: edit.motion ?? result?.motion,
      };
  return result;
}
/** Patch only this target, preserving unrelated elements and properties. */
export function patchElement(
  elements: ElementEdit[],
  target: Target,
  patch: ElementPatch,
  id: string,
): void {
  const matching = elements.filter(
    (edit) => elementKey(edit.target) === elementKey(target),
  );
  if (patch.reset) {
    for (let i = elements.length - 1; i >= 0; i--)
      if (elementKey(elements[i]!.target) === elementKey(target))
        elements.splice(i, 1);
    matching.length = 0;
    if (
      !Object.keys(patch).some(
        (key) =>
          key !== "reset" && patch[key as keyof ElementPatch] !== undefined,
      )
    )
      return;
  }
  let edit = matching.at(-1);
  if (!edit) {
    edit = { id, target };
    elements.push(edit);
    matching.push(edit);
  }
  if (patch.text === null) for (const e of matching) delete e.text;
  else if (patch.text !== undefined) edit.text = patch.text;
  if (patch.hidden !== undefined) edit.hidden = patch.hidden;
  for (const [name, value] of Object.entries(patch.style ?? {})) {
    if (value === null)
      for (const e of matching) {
        if (e.style) delete e.style[name];
      }
    else (edit.style ??= {})[name] = value;
  }
  if (patch.transform === null) for (const e of matching) delete e.transform;
  else if (patch.transform)
    edit.transform = {
      x: 0,
      y: 0,
      scaleX: 1,
      scaleY: 1,
      ...effectiveElementEdit(elements, target)?.transform,
      ...patch.transform,
    };
  if (patch.motion !== undefined) {
    const motion = { ...effectiveElementEdit(elements, target)?.motion, ...patch.motion };
    for (const e of matching) delete e.motion;
    for (const key of Object.keys(motion) as (keyof typeof motion)[])
      if (motion[key] === null || motion[key] === undefined) delete motion[key];
    if (patch.motion && Object.keys(motion).length) edit.motion = motion as Motion;
  }
}

/** The layer that a scene target means, if it means one. */
export function layerName(selector: string | undefined): string | undefined {
  return /^stage-layer\[data-layer="((?:[^"\\]|\\.)*)"\]$/
    .exec(selector ?? "")?.[1]
    ?.replace(/\\(?:([0-9a-f]{1,6})\s?|(.))/gi, (_, code, char) =>
      code ? String.fromCodePoint(Math.min(0x10ffff, Number.parseInt(code, 16))) : char,
    );
}
/** An edit as the stage of a drawn scene (scene-kit/stage.js) takes it. */
export type LayerEdit = {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotate: number;
  opacity: number;
  hidden?: boolean;
  text?: string;
  color?: string;
  size?: number;
  bend?: number;
  /** ms that the layer is behind the scene (before it: less than 0). */
  delay?: number;
  /** The moment that the layer shows at another moment of the scene. */
  clock?: (ms: number) => number;
  /** How far it moves from a resting value. */
  amount?: [prop: string, by: number, around: number][];
  above?: string;
  below?: string;
  /** Not drawn while its words are rewritten above it. */
  unseen?: boolean;
};
const number = (value: string | undefined, fallback: number) => {
  const n = Number.parseFloat(value ?? "");
  return Number.isFinite(n) ? n : fallback;
};
/** The moment of the scene that an edited part shows at `ms`. */
export function partTime(edit: ElementEdit, ms: number): number {
  const late = Math.max(0, ms - number(edit.style?.["--layer-delay"], 0));
  return edit.motion ? madeTime(edit.motion, stepped(edit.motion, late)) : late;
}
/** One layer's setting at `ms` from the same edit an HTML element gets. */
export function layerEdit(edit: ElementEdit, ms = 0): LayerEdit {
  const style = edit.style ?? {},
    t = edit.transform,
    pose = poseAt(edit.motion, ms),
    delay = ms - partTime(edit, ms),
    amount = Object.entries(edit.motion?.amount ?? {});
  const opacity = number(style.opacity, 1);
  return {
    x: (t?.x ?? 0) + pose.x,
    y: (t?.y ?? 0) + pose.y,
    scaleX: (t?.scaleX ?? 1) * pose.scaleX,
    scaleY: (t?.scaleY ?? 1) * pose.scaleY,
    rotate: number(style.rotate, 0) + pose.rotation,
    opacity: Math.min(1, Math.max(0, style.opacity?.trim().endsWith("%") ? opacity / 100 : opacity)) * pose.opacity,
    hidden:
      edit.hidden ||
      style.display === "none" ||
      style.visibility === "hidden" ||
      undefined,
    text: edit.text,
    color: hexColor(style.color),
    size: style["font-size"]
      ? Math.max(1, number(style["font-size"], 16))
      : undefined,
    bend: style["--layer-bend"]
      ? Math.max(0, Math.min(4, number(style["--layer-bend"], 1)))
      : undefined,
    delay: Math.abs(delay) < 0.01 ? undefined : delay,
    clock: edit.motion?.time || edit.motion?.speed ? (at) => partTime(edit, at) : undefined,
    amount: amount.length ? amount.map(([prop, a]) => [prop, a!.by, a!.around]) : undefined,
    above: style["--layer-above"] || undefined,
    below: style["--layer-below"] || undefined,
    unseen: style["-webkit-text-fill-color"] === "transparent" || undefined,
  };
}
/** The stage takes #rrggbb; people and agents write any hex or rgb(). */
export function hexColor(value: string | undefined): string | undefined {
  const text = value?.trim() ?? "";
  if (/^#[0-9a-f]{6}$/i.test(text)) return text.toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(text);
  if (short)
    return `#${short
      .slice(1)
      .map((c) => c + c)
      .join("")}`.toLowerCase();
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(text);
  return rgb
    ? `#${rgb
        .slice(1, 4)
        .map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0"))
        .join("")}`
    : undefined;
}
