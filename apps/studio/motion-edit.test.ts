import { expect, test } from "bun:test";
import { elementPatchSchema } from "./element-edit.js";
import { layerEdit, partTime, patchElement, type ElementEdit } from "./element-edit-core.js";
import { editsSchema } from "./model.js";
import * as M from "./motion-edit.js";
// @ts-expect-error The scene kit is plain JavaScript without types.
import { track } from "./scene-kit/move.js";

const D = 4000, STEP = 1000 / 24;
/** Sample a made motion as the editor reads it, with a change on top. */
const sample = (made: (ms: number) => Record<string, number>, motion?: M.Motion, shown = (_ms: number) => true): M.Samples => {
  const times = Array.from({ length: Math.floor(D / STEP + 1e-6) + 1 }, (_, i) => i * STEP), values: Record<string, number[]> = {};
  for (const t of times) for (const [k, v] of Object.entries(made(M.madeTime(motion, t)))) (values[k] ??= []).push(v);
  return { step: STEP, shown: times.map(shown), values };
};
const inAndOut = track([[500, 0], [1000, 200, "sine"], [2500, 200], [3000, 0, "sine"]]) as (ms: number) => number;
const near = (a: number, b: number, by = 60) => expect(Math.abs(a - b)).toBeLessThanOrEqual(by);

test("the time list: 1:1 around it, straight between points, eased when asked", () => {
  expect(M.madeTime(undefined, 700)).toBe(700);
  const motion: M.Motion = { time: [[0, 0], [1000, 500], [2000, 500], [2500, 1500, "sine"]] };
  expect(M.madeTime(motion, 500)).toBe(250);
  expect(M.madeTime(motion, 1500)).toBe(500);
  expect(M.madeTime(motion, 2250)).toBeCloseTo(1000, 5);
  expect(M.madeTime(motion, 2125)).toBeLessThan(750);
  expect(M.madeTime(motion, 3000)).toBe(2000);
  expect(M.madeTime({ time: [[300, 0]] }, 100)).toBe(0);
  expect(M.madeTime({ speed: 2 }, 700)).toBe(1400);
  // Backwards.
  expect(M.madeTime({ time: [[0, 1000], [1000, 0]] }, 250)).toBe(750);
});

test("moves are found between rests, also with a hand's shake and a cut", () => {
  const moves = M.findMoves(sample((t) => ({ x: inAndOut(t) + Math.sin(t) * 0.8, rotation: 3 })), D);
  expect(moves).toHaveLength(2);
  near(moves[0]!.startMs, 500, 90); near(moves[0]!.endMs, 1000, 90);
  near(moves[1]!.startMs, 2500, 90); near(moves[1]!.endMs, 3000, 90);
  // One wave without a rest is one move; a part that rests has none.
  expect(M.findMoves(sample((t) => ({ rotation: 10 * Math.sin(t / 200) })), D)).toEqual([{ startMs: 0, endMs: D }]);
  expect(M.findMoves(sample(() => ({ x: 5 })), D)).toEqual([]);
  // A very slow drift is one move too.
  expect(M.findMoves(sample((t) => ({ x: t / 200 })), D)).toHaveLength(1);
  // What is not on the picture does not move.
  expect(M.findMoves(sample((t) => ({ x: inAndOut(t) }), undefined, (t) => t > 1500 && t < 2300), D)).toEqual([]);
});

test("moving and stretching a move leaves the others where they are", () => {
  const made = (t: number) => ({ x: inAndOut(t) }), moves = [{ startMs: 500, endMs: 1000 }, { startMs: 2500, endMs: 3000 }];
  const at = (m: M.Motion, t: number) => inAndOut(M.madeTime(m, t));
  // Later, and twice as long.
  const one = M.retime(undefined, D, moves, 0, { startMs: 800, endMs: 1800 });
  expect(at(one, 800)).toBeCloseTo(0, 3);
  expect(at(one, 1300)).toBeCloseTo(100, 0);
  expect(at(one, 1800)).toBeCloseTo(200, 3);
  for (const t of [2500, 2750, 3000, 3900]) expect(at(one, t)).toBeCloseTo(inAndOut(t), 3);
  // Read again: the same moves, at the new places; and back again changes nothing.
  const again = M.holdToPoints(M.findMoves(sample(made, one), D), one, STEP * 2.5);
  expect(again).toEqual([{ startMs: 800, endMs: 1800 }, { startMs: 2500, endMs: 3000 }]);
  expect(M.retime(one, D, again, 0, moves[0]!).time).toBeUndefined();
  // Ten changes in a row do not make the list longer, or the motion wrong.
  let motion: M.Motion = {}, now = moves;
  for (let i = 0; i < 10; i++) {
    const to = { startMs: 300 + i * 40, endMs: 900 + i * 60 };
    motion = M.retime(motion, D, now, 0, to);
    now = [to, moves[1]!];
  }
  expect(motion.time!.length).toBeLessThanOrEqual(6);
  expect(at(motion, 300 + 9 * 40)).toBeCloseTo(0, 1);
  expect(at(motion, 900 + 9 * 60)).toBeCloseTo(200, 1);
  // Not over its neighbour, and not outside the scene.
  const far = M.retime(undefined, D, moves, 1, { startMs: 200, endMs: 9000 });
  expect(at(far, 1000)).toBeCloseTo(200, 3);
  expect(at(far, D)).toBeCloseTo(0, 3);
});

test("a move that starts with the scene, or ends with it, waits at that end", () => {
  const made = (t: number) => t / 10, moves = [{ startMs: 0, endMs: D }];
  const m = M.retime(undefined, D, moves, 0, { startMs: 1000, endMs: 3000 });
  expect(made(M.madeTime(m, 900))).toBe(0);
  expect(made(M.madeTime(m, 2000))).toBeCloseTo(200, 0);
  expect(made(M.madeTime(m, 3000))).toBeCloseTo(400, 0);
  expect(made(M.madeTime(m, 3900))).toBeCloseTo(400, 0);
});

test("easing, speed and delay work together", () => {
  const moves = [{ startMs: 500, endMs: 1000 }];
  const eased = M.easeMove(undefined, D, moves[0]!, "in");
  expect(M.easeOfMove(eased, moves[0]!)).toBe("in");
  expect(M.madeTime(eased, 600)).toBeLessThan(560);
  expect(M.madeTime(eased, 1000)).toBeCloseTo(1000, 3);
  expect(M.easeMove(eased, D, moves[0]!, undefined).time).toBeUndefined();
  // An eased move that is moved keeps its ease.
  const later = M.retime(eased, D, moves, 0, { startMs: 700, endMs: 1200 });
  expect(M.easeOfMove(later, { startMs: 700, endMs: 1200 })).toBe("in");
  // Twice as fast from the start: everything at half its time, poses too.
  const posed = M.setPose(later, D, 1600, { x: 30 }), fast = M.setSpeed(posed, 2);
  for (const t of [100, 400, 550, 1500]) expect(M.madeTime(fast, t)).toBeCloseTo(M.madeTime(later, t * 2), -1);
  expect(M.poseAt(fast, 800).x).toBeCloseTo(30, 5);
  expect(M.setSpeed(fast, 1)).toEqual({ ...posed, speed: undefined });
  // A delay as a list is the same delay.
  for (const [motion, delay] of [[undefined, 400], [undefined, -300], [later, 250], [later, -600]] as const) {
    const list = M.foldDelay(motion, delay, D);
    for (let t = 0; t < D; t += 130) expect(M.madeTime(list, t)).toBeCloseTo(M.madeTime(motion, Math.max(0, t - delay)), -1);
  }
});

test("a pose bends the motion around one moment only", () => {
  const one = M.setPose(undefined, D, 1000, { rotation: 20, x: 0 });
  expect(one.keys).toEqual({ rotation: [[500, 0], [1000, 20, "sine"], [1500, 0, "sine"]] });
  expect(M.poseAt(one, 1000)).toEqual({ ...M.NEUTRAL, rotation: 20 });
  for (const t of [0, 499, 1500, 3000]) expect(M.poseAt(one, t)).toEqual(M.NEUTRAL);
  // Again at the same place: a new value. Beside it: a second one in between.
  expect(M.setPose(one, D, 1010, { rotation: 5 }).keys!.rotation).toEqual([[500, 0], [1000, 5, "sine"], [1500, 0, "sine"]]);
  expect(M.setPose(one, D, 1200, { rotation: 5 }).keys!.rotation!.map((k) => k[0])).toEqual([500, 1000, 1200, 1500]);
  // Further on: as made in between, when there is room.
  expect(M.setPose(one, D, 3000, { rotation: 5 }).keys!.rotation!.map((k) => k[0])).toEqual([500, 1000, 1500, 2500, 3000, 3500]);
  expect(M.setPose(one, D, 1700, { rotation: 5 }).keys!.rotation!.map((k) => k[0])).toEqual([500, 1000, 1500, 1700, 2200]);
  // At the ends of the scene it holds.
  expect(M.poseAt(M.setPose(undefined, D, 0, { scaleX: 2 }), 0).scaleX).toBe(2);
  expect(M.poseAt(M.setPose(undefined, D, D, { x: 50 }), D).x).toBe(50);
  // Moved, eased, removed.
  const moved = M.movePose(one, D, 1000, 1300);
  expect(moved.ms).toBe(1300);
  expect(M.movePose(one, D, 1000, 9000).ms).toBe(1480);
  expect(M.easePose(one, 1000, "hold").keys!.rotation![1]).toEqual([1000, 20, "hold"]);
  expect(M.removePose(one, 1000).keys).toBeUndefined();
  expect(M.poseTimes(one).map((p) => [p.ms, p.rest])).toEqual([[500, true], [1000, false], [1500, true]]);
  // A move takes its poses along.
  const with_ = M.retime(M.setPose(undefined, D, 750, { x: 9 }, [500, 1000]), D, [{ startMs: 500, endMs: 1000 }], 0, { startMs: 1500, endMs: 2500 });
  expect(with_.keys!.x!.map((k) => k[0])).toEqual([1500, 2000, 2500]);
});

test("amount: around where the part rests", () => {
  // An entrance ends in its place, a sway has its centre there.
  expect(M.resting(sample((t) => ({ x: track([[0, 900], [800, 100, "out"]])(t) as number, rotation: 5 + 3 * Math.sin(t / 150), y: 2 })))).toMatchObject({ x: 100 });
  const rest = M.resting(sample((t) => ({ rotation: 5 + 3 * Math.sin(t / 150) })));
  expect(rest.rotation!).toBeCloseTo(5, 0);
  const half = M.setAmount(undefined, rest, 0.5);
  expect(half.amount!.rotation).toEqual({ by: 0.5, around: rest.rotation! });
  // The centre stays the one that was read first.
  expect(M.setAmount(half, { rotation: 99 }, 2).amount!.rotation!.around).toBe(rest.rotation!);
  expect(M.setAmount(half, rest, 1).amount).toBeUndefined();
  expect(M.amountOf(half)).toBe(0.5);
});

test("steps and ties are read from the samples", () => {
  const twos = (t: number) => Math.floor(t * 0.012 + 1e-6) / 0.012;
  expect(M.onTwos(sample((t) => ({ x: 0.1 * twos(t) })))).toBe(true);
  expect(M.onTwos(sample((t) => ({ x: 0.1 * t })))).toBe(false);
  const all = {
    head: sample((t) => ({ x: inAndOut(t), y: 0, rotation: 0 })),
    eye: sample((t) => ({ x: 300 + inAndOut(t), y: 7, rotation: 9 }), undefined, (t) => t > 400),
    far: sample((t) => ({ x: 0.4 * inAndOut(t), y: 0, rotation: 0 })),
    cloud: sample((t) => ({ x: t / 20, y: 0, rotation: 0 })),
    rock: sample(() => ({ x: 0, y: 0, rotation: 0 })),
  };
  expect(M.tiedParts("head", all)).toEqual(["eye", "far"]);
  expect(M.tiedParts("rock", all)).toEqual([]);
});

test("the path has a point where it turns", () => {
  const path = Array.from({ length: 41 }, (_, i): [number, number] => (i <= 20 ? [i * 10, 0] : [200, (i - 20) * 10]));
  expect(M.pathPoints(path)).toEqual([0, 20, 40]);
  expect(M.pathPoints([null, ...path.slice(0, 5), null])).toEqual([1, 5]);
  const wild = Array.from({ length: 300 }, (_, i): [number, number] => [Math.sin(i / 3) * 200, Math.cos(i / 4) * 200]);
  expect(M.pathPoints(wild).length).toBeLessThanOrEqual(9);
});

test("stored: fields replace fields, null takes away, only scenes have it", () => {
  const target = { scene: "scenes/one.html", selector: 'stage-layer[data-layer="arm"]' }, elements: ElementEdit[] = [];
  const patch = (motion: unknown) => patchElement(elements, target, elementPatchSchema.parse({ motion }), "a");
  patch({ time: [[0, 0], [1000, 500]], keys: { x: [[0, 0], [500, 9]] } });
  patch({ speed: 2, keys: null });
  expect(elements[0]!.motion).toEqual({ time: [[0, 0], [1000, 500]], speed: 2 });
  expect(partTime(elements[0]!, 500)).toBe(500);
  patch({ time: null, speed: null });
  expect(elements[0]!.motion).toBeUndefined();
  patch({ speed: 3 });
  patch(null);
  expect(elements[0]!.motion).toBeUndefined();
  const edits = (motion: unknown, t: object = target) => editsSchema.safeParse({ clips: [{ id: "a", kind: "scene", src: "scenes/one.html", durationMs: 1000 }], elements: [{ id: "a", target: t, motion }], camera: [], highlights: [] }).success;
  expect(edits({ speed: 2 })).toBe(true);
  expect(edits({ speed: 2 }, { ref: "el-1" })).toBe(false);
  for (const wrong of [{ time: [[500, 0], [100, 0]] }, { time: [] }, { time: [[0, -5]] }, { keys: { x: [[0, 1, "swing"]] } }, { keys: { depth: [[0, 1]] } }, { amount: { x: { by: 2 } } }, { speed: 0 }, { wobble: 1 }]) expect(edits(wrong)).toBe(false);
  // Together with the settings that were there before.
  const both = layerEdit({ id: "a", target, transform: { x: 10, y: 0, scaleX: 2, scaleY: 1 }, style: { "--layer-delay": "100", rotate: "5deg", opacity: "0.5" }, motion: { keys: { x: [[0, 4]], scaleX: [[0, 0.5]], rotation: [[0, 1]], opacity: [[0, 0.5]] }, amount: { x: { by: 0.5, around: 3 } } } }, 1000);
  expect(both).toMatchObject({ x: 14, scaleX: 1, rotate: 6, opacity: 0.25, delay: 100, amount: [["x", 0.5, 3]] });
});

test("what does not fit is not made", () => {
  // Poses close together: no room, no change.
  const tight: M.Motion = { keys: { x: [[1000, 1], [1010, 2], [1015, 3]] } };
  expect(M.movePose(tight, D, 1010, 1500)).toEqual({ motion: tight, ms: 1010 });
  // The slowest speed on a long scene is still a valid edit, and can be undone.
  const long: M.Motion = { time: [[0, 0], [1000, 2000], [600000, 600000]] }, slow = M.setSpeed(long, 0.05);
  expect(elementPatchSchema.safeParse({ motion: slow }).success).toBe(true);
  expect(M.setSpeed(slow, 1)).toMatchObject(long);
  // One ease cannot say how a list that bends inside a move goes.
  expect(M.bendsInside({ time: [[500, 500], [700, 600], [1000, 1000]] }, { startMs: 500, endMs: 1000 })).toBe(true);
  expect(M.bendsInside({ time: [[500, 500], [1000, 1000]] }, { startMs: 500, endMs: 1000 })).toBe(false);
});

test("less or more motion is measured from where the part stands", () => {
  const rest = (made: (t: number) => number) => M.resting(sample((t) => ({ x: made(t) }))).x!;
  // Away and back, as long in one place as in the other: where it begins.
  near(rest(track([[500, 200], [1000, 500, "sine"], [2500, 500], [3000, 200, "sine"]])), 200, 5);
  // An entrance: where it ends. A sway: its centre.
  near(rest(track([[0, -400], [600, 300, "out"]])), 300, 5);
  near(rest((t) => 50 + 10 * Math.sin(t / 150)), 50, 2);
});

test("a pose for one moment leaves a held pose, and a long rest, as they are", () => {
  const y = (m: M.Motion, t: number) => M.poseAt(m, t).y;
  // It goes up and stays there; then a nudge at 3 s.
  const held: M.Motion = { keys: { y: [[800, 0], [1000, -60, "sine"]] } }, nudged = M.setPose(held, D, 3000, { y: -70 });
  expect(y(nudged, 3000)).toBe(-70);
  for (const t of [0, 900, 1500, 2000, 2500, 3500, 4000]) expect(y(nudged, t)).toBeCloseTo(y(held, t), 5);
  // Between two poses that are the same, and before the first one.
  const twice: M.Motion = { keys: { y: [[0, 10], [100, 10], [3900, 10]] } }, between = M.setPose(twice, D, 2000, { y: 30 });
  for (const t of [50, 1000, 1500, 2500, 3950]) expect(y(between, t)).toBeCloseTo(10, 5);
  const late: M.Motion = { keys: { y: [[3000, 25], [3500, 0]] } }, first = M.setPose(late, D, 1000, { y: 5 });
  for (const t of [0, 500, 1500, 2800, 3200]) expect(y(first, t)).toBeCloseTo(y(late, t), 5);
  // On its way from one pose to another: a point of that way, no stop.
  const way: M.Motion = { keys: { y: [[0, 0], [4000, 100, "linear"]] } };
  expect(M.setPose(way, D, 2000, { y: 80 }).keys!.y).toHaveLength(3);
});
