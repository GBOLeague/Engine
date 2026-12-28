import assert from "node:assert/strict";
import { test } from "node:test";
import { makeTimeline, speedAt } from "./timing.ts";

const slow = { from: 20, full: 25, until: 35, to: 40, speed: 0.25 };

test("슬로모션이 없으면 영상 프레임이 곧 장면 시각이다", () => {
  assert.deepEqual(makeTimeline(5), [0, 1, 2, 3, 4]);
});

test("느린 구간만 느려지고 장면 시각은 되돌아가지 않는다", () => {
  assert.equal(speedAt(10, [slow]), 1);
  assert.equal(speedAt(30, [slow]), 0.25);
  assert.equal(speedAt(50, [slow]), 1);
  const line = makeTimeline(60, [slow]);
  assert.ok(line.length > 60);
  assert.ok(line.every((t, i) => i === 0 || (t > line[i - 1] && t - line[i - 1] <= 1)));
  assert.ok(line[line.length - 1] < 60);
});
