// How a person's changes to motion work: pure functions of time, shared by
// the preview, export, frame images and the editor (no zod, no DOM).
// @ts-expect-error The scene kit is plain JavaScript without types.
import { track, twos } from "./scene-kit/move.js";
import type { ReplayEdits } from "./model.js";

export type Motion = NonNullable<ReplayEdits["elements"][number]["motion"]>;
export type MotionEase = NonNullable<NonNullable<Motion["time"]>[number][2]>;
export type MotionKeys = NonNullable<Motion["keys"]>;
export type PoseProp = keyof MotionKeys;
export type TimeKey = NonNullable<Motion["time"]>[number];
export const POSE_PROPS = ["x", "y", "scaleX", "scaleY", "rotation", "opacity"] as const satisfies readonly PoseProp[];
export type Pose = Record<PoseProp, number>;
/** What changes nothing: added to a place or an angle, multiplied otherwise. */
export const NEUTRAL: Pose = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 };

/** Lists are read on every frame: prepare each one once. */
const tracks = new WeakMap<object, (ms: number) => number>();
function curve(keys: readonly (readonly [number, number, MotionEase?])[], ease: MotionEase): (ms: number) => number {
  let fn = tracks.get(keys);
  if (!fn) {
    fn = track(keys.map(([at, value, how]) => [at, value, how ?? ease])) as (ms: number) => number;
    tracks.set(keys, fn);
  }
  return fn;
}
/** The moment of the scene, as it was made, that a part shows at `ms`. */
export const madeTime = (motion: Pick<Motion, "time" | "speed"> | undefined, ms: number): number =>
  Math.max(0, listed(motion, ms) * (motion?.speed ?? 1));
/** The same by the `time` list alone, before `speed`. */
function listed(motion: Pick<Motion, "time"> | undefined, ms: number): number {
  const keys = motion?.time;
  if (!keys?.length) return ms;
  const first = keys[0]!, last = keys.at(-1)!;
  if (ms < first[0]) return Math.max(0, first[1] - (first[0] - ms));
  if (ms >= last[0]) return Math.max(0, last[1] + ms - last[0]);
  return Math.max(0, curve(keys, "linear")(ms));
}
/** Time in the part's own steps. */
export const stepped = (motion: Pick<Motion, "fps"> | undefined, ms: number): number =>
  motion?.fps ? twos(ms, motion.fps) : ms;
/** What the added keys do at `ms`. */
export function poseAt(motion: Pick<Motion, "keys" | "fps"> | undefined, ms: number): Pose {
  const pose = { ...NEUTRAL };
  if (!motion?.keys) return pose;
  const at = stepped(motion, ms);
  for (const prop of POSE_PROPS) {
    const keys = motion.keys[prop];
    if (keys?.length) pose[prop] = curve(keys, "inOut")(at);
  }
  // An ease can go past its key; a size or an opacity below nothing cannot.
  pose.scaleX = Math.max(0.001, pose.scaleX);
  pose.scaleY = Math.max(0.001, pose.scaleY);
  pose.opacity = Math.max(0, pose.opacity);
  return pose;
}
export const hasPoses = (motion: Motion | undefined): boolean =>
  !!motion?.keys && POSE_PROPS.some((p) => motion.keys![p]?.length);

/* ---------- reading the motion of a part ---------- */

/** One part's own values, sampled every `step` ms from 0. */
export type Samples = { step: number; shown: boolean[]; values: Record<string, number[]> };
/** The smallest change that a person sees. */
const SEEN: Record<string, number> = { x: 4, y: 4, z: 8, scale: 0.015, scaleX: 0.015, scaleY: 0.015, skew: 0.8, rotation: 0.8, rotX: 0.8, rotY: 0.8, opacity: 0.04, drawn: 0.02, bendX: 4, bendY: 4 };
export type Move = { startMs: number; endMs: number };

/** The stretches in which the part moves, between rests. */
export function findMoves({ step, shown, values }: Samples, lengthMs: number): Move[] {
  const props = Object.entries(values).filter(([p]) => SEEN[p]);
  const n = shown.length, reach = Math.max(1, Math.round(84 / step));
  /** The largest visible change between two samples. */
  const change = (i: number, j: number) => Math.max(0, ...props.map(([p, v]) => Math.abs(v[j]! - v[i]!) / SEEN[p]!));
  const moves: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (!shown[i]) continue;
    const a = Math.max(0, i - reach), b = Math.min(n - 1, i + reach);
    if (!shown[a] || !shown[b] || change(a, b) < 1) continue;
    const last = moves.at(-1);
    // A short stop inside a move (a pose held for a moment) is part of it.
    if (last && a - last[1] <= Math.max(1, 90 / step) && shown.slice(last[1], a + 1).every(Boolean)) last[1] = b;
    else moves.push([a, b]);
  }
  const found = moves.map(([from, to]) => {
    let a = from, b = to, most = 0;
    for (let i = from; i <= to; i++) most = Math.max(most, change(from, i));
    // A soft start is a start when a little of the way is done.
    const little = Math.max(0.35, most * 0.012);
    while (a < b - 1 && change(from, a + 1) < little) a++;
    while (b > a + 1 && change(to, b - 1) < little) b--;
    return [a, b] as const;
  });
  // Very slow all the way: nothing to see from frame to frame, but it moves.
  if (!found.length) {
    const on = shown.flatMap((s, i) => (s ? [i] : []));
    if (on.length > 2 && props.some(([p, v]) => range(on.map((i) => v[i]!)) > SEEN[p]!)) found.push([on[0]!, on.at(-1)!]);
  }
  const end = (n - 1) * step;
  return found.map(([a, b]) => ({
    startMs: Math.round(a * step),
    // The last sample stands for the end of the scene.
    endMs: Math.round(b * step >= end - step / 2 ? lengthMs : b * step),
  }));
}
const range = (list: number[]) => list.reduce((m, v) => Math.max(m, v), -Infinity) - list.reduce((m, v) => Math.min(m, v), Infinity);
/** What moves at all, of the values that an amount can change. */
export const AMOUNT_PROPS = ["x", "y", "z", "scale", "scaleX", "scaleY", "skew", "rotation", "rotX", "rotY"] as const satisfies readonly (keyof NonNullable<Motion["amount"]>)[];
export function resting({ shown, values }: Samples): Partial<Record<(typeof AMOUNT_PROPS)[number], number>> {
  const rest: Partial<Record<(typeof AMOUNT_PROPS)[number], number>> = {};
  for (const prop of AMOUNT_PROPS) {
    const seen = values[prop]?.filter((_, i) => shown[i]) ?? [];
    if (seen.length < 2 || range(seen) < SEEN[prop]! / 4) continue;
    // Where it stands still the longest; of two such places, the one it starts
    // nearest to. A sway stands nowhere: its centre.
    const sorted = [...seen].sort((a, b) => a - b), n = sorted.length, narrow = range(seen) / 20;
    const places: { count: number; at: number }[] = [];
    for (let from = 0, to = 0; to < n; to++) {
      while (sorted[to]! - sorted[from]! > narrow) from++;
      places.push({ count: to - from + 1, at: sorted[(from + to) >> 1]! });
    }
    const most = places.reduce((m, p) => Math.max(m, p.count), 0);
    const from = (p: { at: number }) => Math.abs(p.at - seen[0]!);
    const at = most < n / 4 ? sorted[n >> 1]! : places.filter((p) => p.count >= most * 0.9).reduce((a, b) => (from(b) < from(a) ? b : a)).at;
    rest[prop] = Math.round(at * 1000) / 1000;
  }
  return rest;
}
/** The part moves on steps of 1/12 s: its values change on every second frame
 * of 24 only. */
export function onTwos({ step, shown, values }: Samples): boolean {
  if (Math.abs(step - 1000 / 24) > 0.01) return false;
  let on = 0, off = 0;
  for (const list of Object.values(values))
    for (let i = 1; i < list.length; i++)
      if (shown[i] && shown[i - 1] && Math.abs(list[i]! - list[i - 1]!) > 1e-6) i % 2 ? off++ : on++;
  return on > 5 && off < on * 0.05;
}
/** Parts whose place follows this one, because the code ties them together. */
export function tiedParts(name: string, all: Record<string, Samples>): string[] {
  const me = all[name];
  if (!me) return [];
  const speed = (s: Samples, prop: string) => s.values[prop]!.slice(1).map((v, i) => v - s.values[prop]![i]!);
  const moving = (s: Samples, props: string[]) => props.filter((p) => s.values[p] && range(s.values[p]!.filter((_, i) => s.shown[i])) > SEEN[p]! * 2);
  const place = moving(me, ["x", "y"]), props = place.length ? place : moving(me, ["rotation"]);
  if (!props.length) return [];
  return Object.entries(all).flatMap(([other, s]) => {
    if (other === name) return [];
    const same = props.every((prop) => {
      if (!s.values[prop]) return false;
      let ab = 0, aa = 0, bb = 0;
      const a = speed(me, prop), b = speed(s, prop);
      for (let i = 0; i < a.length; i++) {
        if (!me.shown[i] || !me.shown[i + 1] || !s.shown[i] || !s.shown[i + 1]) continue;
        ab += a[i]! * b[i]!; aa += a[i]! ** 2; bb += b[i]! ** 2;
      }
      return aa > SEEN[prop]! ** 2 / 4 && bb > 0 && ab / Math.sqrt(aa * bb) > 0.995;
    });
    return same ? [other] : [];
  });
}
/** The points of a path that say the most, at most `most` of them. */
export function pathPoints(path: ([number, number] | null)[], most = 9): number[] {
  const kept = new Set<number>();
  const runs: [number, number][] = [];
  path.forEach((p, i) => {
    if (!p) return;
    if (runs.length && runs.at(-1)![1] === i - 1) runs.at(-1)![1] = i;
    else runs.push([i, i]);
  });
  const all = path.filter((p) => p !== null), size = all.length ? Math.max(range(all.map((p) => p[0])), range(all.map((p) => p[1]))) : 0;
  const tolerance = Math.max(4, size * 0.05);
  // Split where the path leaves the straight, even line the most.
  const queue = runs.filter(([a, b]) => b > a);
  for (const [a, b] of queue) kept.add(a).add(b);
  while (queue.length && kept.size < most) {
    const spans = queue.map(([a, b]) => {
      let worst = 0, at = a;
      for (let i = a + 1; i < b; i++) {
        const t = (i - a) / (b - a), p = path[i]!, from = path[a]!, to = path[b]!;
        const off = Math.hypot(p[0] - from[0] - (to[0] - from[0]) * t, p[1] - from[1] - (to[1] - from[1]) * t);
        if (off > worst) [worst, at] = [off, i];
      }
      return { worst, at };
    });
    const i = spans.reduce((m, s, j) => (s.worst > spans[m]!.worst ? j : m), 0);
    if (spans[i]!.worst <= tolerance) break;
    const [a, b] = queue[i]!, { at } = spans[i]!;
    kept.add(at);
    queue.splice(i, 1, [a, at], [at, b]);
  }
  return [...kept].sort((a, b) => a - b);
}

/* ---------- changing it ---------- */

const SAME_MS = 20;
const round = (n: number, by = 1) => Math.round(n * by) / by;
/** A list without points that change nothing. */
function tidy(keys: TimeKey[]): Motion["time"] {
  const out: TimeKey[] = [];
  keys.forEach((key, i) => {
    const before = out.at(-1), after = keys[i + 1];
    if (before && Math.abs(before[0] - key[0]) < 0.5 && Math.abs(before[1] - key[1]) < 0.5) return;
    if (before && after && !key[2] && !after[2] && after[0] > before[0]) {
      const t = (key[0] - before[0]) / (after[0] - before[0]);
      if (key[0] > before[0] && key[0] < after[0] && Math.abs(before[1] + (after[1] - before[1]) * t - key[1]) < 0.5) return;
    }
    out.push(key);
  });
  return out.every(([at, made, ease]) => Math.abs(at - made) < 0.5 && (!ease || ease === "linear")) ? undefined : out;
}
/** The time list with points at `cuts`, over the whole scene. An eased
 * stretch that is cut becomes short straight pieces. */
function withPoints(motion: Motion | undefined, lengthMs: number, cuts: number[]): TimeKey[] {
  const old = (motion?.time ?? []).filter(([at]) => at >= 0);
  const near = (at: number) => old.some(([k]) => Math.abs(k - at) < 0.5);
  const extra = new Set([0, ...cuts, lengthMs].filter((at) => !near(at)));
  for (let i = 1; i < old.length; i++) {
    const [a] = old[i - 1]!, [b, , ease] = old[i]!;
    if (ease && ease !== "linear" && [...extra].some((c) => c > a && c < b))
      for (let k = 1; k < 12; k++) extra.add(round(a + ((b - a) * k) / 12));
  }
  const cut = (a: number, b: number) => [...extra].some((c) => c > a && c < b);
  const points: TimeKey[] = old.map(([at, made, ease], i) =>
    ease && i && cut(old[i - 1]![0], at) ? [at, made] : ([at, made, ease].slice(0, ease ? 3 : 2) as TimeKey),
  );
  for (const at of extra) points.push([at, round(listed(motion, at), 10)]);
  // Two keys at one time are a jump: their order stays.
  return points.map((p, i) => ({ p, i })).sort((a, b) => a.p[0] - b.p[0] || a.i - b.i).map(({ p }) => p);
}
/** Where a moment goes when a move becomes `to`; its neighbours stay. */
export function shifter(move: Move, to: Move, left: number, right: number): (ms: number) => number {
  const line = (ms: number, a: number, b: number, c: number, d: number) => (b - a < 0.5 ? c : c + ((ms - a) / (b - a)) * (d - c));
  return (ms) =>
    ms < left || ms > right ? ms
      : ms < move.startMs ? line(ms, left, move.startMs, left, to.startMs)
        : ms <= move.endMs ? line(ms, move.startMs, move.endMs, to.startMs, to.endMs)
          : line(ms, move.endMs, right, to.endMs, right);
}
/** Move or stretch one move of a part between its neighbours. What it does
 * before and after stays; its poses go with it. */
export function retime(motion: Motion | undefined, lengthMs: number, moves: Move[], index: number, to: Move): Motion {
  const move = moves[index]!, left = moves[index - 1]?.endMs ?? 0, right = moves[index + 1]?.startMs ?? lengthMs;
  const start = Math.max(left, Math.min(right - 1, to.startMs)), end = Math.min(right, Math.max(start + 1, to.endMs));
  // A move that is cut at a rest starts on a point that is there already.
  const points = withPoints(motion, lengthMs, [left, move.startMs, move.endMs, right]);
  const shift = shifter(move, { startMs: start, endMs: end }, left, right);
  // A move that begins with the scene still waits before it, when it is later.
  const time: TimeKey[] = points.map(([at, made, ...ease]) => [round(shift(at)), made, ...ease] as TimeKey);
  if (move.startMs - left < 0.5 && start > left) time.splice(time.findIndex(([at]) => at >= start - 0.5), 0, [left, round(listed(motion, left), 10)]);
  if (right - move.endMs < 0.5 && end < right) time.splice(time.findLastIndex(([at]) => at <= end + 0.5) + 1, 0, [right, round(listed(motion, right), 10)]);
  return { ...motion, time: tidy(time), keys: moveKeys(motion?.keys, shift) };
}
export function moveKeys(keys: MotionKeys | undefined, shift: (ms: number) => number): MotionKeys | undefined {
  if (!keys) return undefined;
  return Object.fromEntries(
    Object.entries(keys).map(([p, list]) => [p, list!.map(([at, ...rest]) => [round(shift(at)), ...rest])]),
  ) as MotionKeys;
}
/** How a move starts and stops. */
export function easeMove(motion: Motion | undefined, lengthMs: number, move: Move, ease: MotionEase | undefined): Motion {
  const points = withPoints(motion, lengthMs, [move.startMs, move.endMs]);
  const inside = points.filter(([at]) => at <= move.startMs + 0.5 || at >= move.endMs - 0.5);
  const end = inside.findIndex(([at]) => at >= move.endMs - 0.5);
  inside[end] = [inside[end]![0], inside[end]![1], ...(ease && ease !== "linear" ? [ease] : [])] as TimeKey;
  return { ...motion, time: tidy(inside) };
}
/** The time list bends inside the move, so one ease cannot say how it goes. */
export const bendsInside = (motion: Motion | undefined, move: Move): boolean =>
  !!motion?.time?.some(([at]) => at > move.startMs + 60 && at < move.endMs - 60);
export function easeOfMove(motion: Motion | undefined, move: Move): MotionEase | undefined {
  return motion?.time?.find(([at]) => Math.abs(at - move.endMs) < 60)?.[2];
}
/** All of a part's motion faster or slower, from the start of the scene. */
export function setSpeed(motion: Motion | undefined, speed: number): Motion {
  const by = speed / (motion?.speed ?? 1);
  const time = motion?.time?.map(([at, made, ...ease]) => [round(at / by), round(made / by, 10), ...ease] as TimeKey);
  return { ...motion, speed: speed === 1 ? undefined : speed, time: time && tidy(time), keys: moveKeys(motion?.keys, (at) => at / by) };
}
/** Put a pose at `ms`: `pose` is what the keys must do there. The part is as
 * it was at the times in `apart`, or from the poses that are nearer. */
export function setPose(motion: Motion | undefined, lengthMs: number, ms: number, pose: Partial<Pose>, apart: [number, number] = [ms - 500, ms + 500]): Motion {
  const keys: MotionKeys = { ...motion?.keys };
  const at = round(Math.max(0, Math.min(lengthMs, ms)));
  for (const prop of POSE_PROPS) {
    const value = pose[prop];
    if (value === undefined) continue;
    const by = prop === "x" || prop === "y" || prop === "rotation" ? 10 : 1000;
    const list = [...(keys[prop] ?? [])], key: [number, number, MotionEase] = [at, round(value, by), "sine"];
    const same = list.findIndex(([k]) => Math.abs(k - at) <= SAME_MS);
    if (same >= 0) list[same] = [list[same]![0], key[1], ...(list[same]![2] ? [list[same]![2]] : [])] as typeof key;
    else {
      if (key[1] === NEUTRAL[prop] && !list.length) continue;
      const after = list.findIndex(([k]) => k > at), i = after < 0 ? list.length : after;
      const before = list[i - 1], next = list[i];
      // Beside it the part is as it was: at rest, or in the pose that it held.
      // On its way between two poses, this is one more point of that way.
      const was = list.length ? curve(keys[prop]!, "inOut") : () => NEUTRAL[prop], way = !!before && !!next && Math.abs(before[1] - next[1]) > 1e-3;
      const [from, to] = [round(apart[0]), round(apart[1])], add: (typeof list)[number][] = [key];
      if (!way && from > (before?.[0] ?? 0) + SAME_MS) add.unshift(before ? [from, round(was(from), by), "sine"] : [from, round(was(from), by)]);
      if (!way && to < (next?.[0] ?? lengthMs) - SAME_MS) add.push([to, round(was(to), by), "sine"]);
      list.splice(i, 0, ...add);
    }
    keys[prop] = list;
  }
  return { ...motion, keys: used(keys) };
}
/** The times at which there is a pose, and whether it changes something. */
export function poseTimes(motion: Motion | undefined): { ms: number; rest: boolean; ease?: MotionEase }[] {
  const found = new Map<number, { ms: number; rest: boolean; ease?: MotionEase }>();
  for (const prop of POSE_PROPS)
    for (const [at, value, ease] of motion?.keys?.[prop] ?? []) {
      const known = found.get(at);
      found.set(at, { ms: at, rest: (known?.rest ?? true) && value === NEUTRAL[prop], ease: known?.ease ?? ease });
    }
  return [...found.values()].sort((a, b) => a.ms - b.ms);
}
const eachPose = (motion: Motion, ms: number, change: (key: [number, number, MotionEase?]) => [number, number, MotionEase?] | undefined): Motion => ({
  ...motion,
  keys: used(
    Object.fromEntries(
      Object.entries(motion.keys ?? {}).map(([p, list]) => [p, list!.flatMap((key) => (key[0] === ms ? (change(key) ? [change(key)!] : []) : [key]))]),
    ) as MotionKeys,
  ),
});
export const removePose = (motion: Motion, ms: number): Motion => eachPose(motion, ms, () => undefined);
export const easePose = (motion: Motion, ms: number, ease: MotionEase): Motion => eachPose(motion, ms, ([at, value]) => [at, value, ease]);
/** To another time, between the poses beside it. */
export function movePose(motion: Motion, lengthMs: number, ms: number, to: number): { motion: Motion; ms: number } {
  const times = poseTimes(motion).map((p) => p.ms), i = times.indexOf(ms);
  const least = (times[i - 1] ?? -SAME_MS) + SAME_MS, most = (times[i + 1] ?? lengthMs + SAME_MS) - SAME_MS;
  // Poses that stand close together leave no room.
  const at = least > most ? ms : round(Math.max(least, Math.min(most, to)));
  return { ms: at, motion: eachPose(motion, ms, ([, value, ease]) => (ease ? [at, value, ease] : [at, value])) };
}
/** Without lists that change nothing. */
function used(keys: MotionKeys): MotionKeys | undefined {
  const left = Object.entries(keys).filter(([p, list]) => list?.some(([, value]) => value !== NEUTRAL[p as PoseProp]));
  return left.length ? (Object.fromEntries(left) as MotionKeys) : undefined;
}
/** All of it smaller or larger, around where the part rests. */
export function setAmount(motion: Motion | undefined, rest: ReturnType<typeof resting>, by: number): Motion {
  const known = motion?.amount ?? {};
  // `rest` was read from the changed motion: it is the same middle.
  const around = { ...rest, ...Object.fromEntries(Object.entries(known).map(([p, a]) => [p, a!.around])) };
  const amount = Object.fromEntries(Object.entries(around).map(([p, value]) => [p, { by, around: value }]));
  return { ...motion, amount: by === 1 || !Object.keys(amount).length ? undefined : (amount as Motion["amount"]) };
}
export const amountOf = (motion: Motion | undefined): number => Object.values(motion?.amount ?? {})[0]?.by ?? 1;
/** A motion as a patch: what it does not have is taken away. */
export function motionPatch({ speed, time, amount, keys, fps }: Motion): { [K in keyof Motion]-?: NonNullable<Motion[K]> | null } | null {
  // Steps alone are what the part does already.
  if (!speed && !time && !amount && !keys) return null;
  return { speed: speed ?? null, time: time ?? null, amount: amount ?? null, keys: keys ?? null, fps: fps ?? null };
}
/** A delay of the whole part as a time list, so that single moves can change. */
export function foldDelay(motion: Motion | undefined, delay: number, lengthMs: number): Motion {
  if (!delay) return { ...motion };
  const old: TimeKey[] = motion?.time ?? [[0, 0], [lengthMs, lengthMs]];
  let time = old.map(([at, made, ...ease]) => [round(at + delay), made, ...ease] as TimeKey);
  if (delay > 0) {
    if (old[0]![0] > 0) time.unshift([round(delay), round(listed(motion, 0), 10)]);
    // It waits in its first moment.
    time.unshift([0, time[0]![1]]);
  } else {
    const first = Math.max(0, listed(motion, -delay));
    time = [[0, round(first, 10)], ...time.filter(([at]) => at > 0)];
  }
  return { ...motion, time: tidy(time) };
}
/** The ends of moves that were changed before are where their points are. */
export function holdToPoints(moves: Move[], motion: Motion | undefined, reach: number): Move[] {
  const points = (motion?.time ?? []).map(([at]) => at);
  const near = (ms: number) => points.filter((p) => Math.abs(p - ms) <= reach).sort((a, b) => Math.abs(a - ms) - Math.abs(b - ms))[0] ?? ms;
  return moves.map((m) => {
    const startMs = near(m.startMs), endMs = near(m.endMs);
    return endMs > startMs ? { startMs, endMs } : m;
  });
}
