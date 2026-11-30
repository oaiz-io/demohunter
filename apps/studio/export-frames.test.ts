import { expect, test } from "bun:test";
import { exportFrames } from "./timeline-math.js";

test("fractional clip lengths that sum to a whole frame count add no frame", () => {
  // The Podidex launch film: ten 60 fps scenes, 2,124 frames.
  const frames = [192, 301, 139, 113, 239, 268, 217, 286, 100, 269];
  const durationMs = frames.reduce((sum, n) => sum + (n * 1000) / 60, 0);
  expect(durationMs).not.toBe(35400); // the float sum is a hair over
  expect(exportFrames(durationMs, 60)).toBe(2124);
});

test("a partial frame at the end is still rendered", () => {
  expect(exportFrames(1000, 24)).toBe(24);
  expect(exportFrames(1001, 24)).toBe(25);
  expect(exportFrames(1010, 30)).toBe(31);
});
