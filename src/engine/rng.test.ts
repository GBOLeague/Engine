import test from "node:test";
import assert from "node:assert/strict";
import { createRng, deriveSeed } from "./rng.ts";

test("같은 시드는 같은 수열, 다른 시드는 다른 수열", () => {
  const a = createRng("game-1");
  const b = createRng("game-1");
  const c = createRng("game-2");
  const sa = Array.from({ length: 100 }, () => a.next());
  const sb = Array.from({ length: 100 }, () => b.next());
  const sc = Array.from({ length: 100 }, () => c.next());
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, sc);
});

test("알고리즘 고정 확인: 기준 시드의 출력값이 바뀌면 재현성이 깨진 것", () => {
  const r = createRng("gbo-fixture");
  // 이 값이 바뀌면 rng.ts 알고리즘이 변경된 것이다. 시즌 중에는 절대 바꾸지 않는다.
  assert.deepEqual(
    [r.nextUint32(), r.nextUint32(), r.nextUint32()],
    EXPECTED_FIXTURE,
  );
});
const EXPECTED_FIXTURE: number[] = [615713236, 3595842044, 4042853030];

test("next()는 [0,1) 범위", () => {
  const r = createRng("range");
  for (let i = 0; i < 10000; i++) {
    const x = r.next();
    assert.ok(x >= 0 && x < 1);
  }
});

test("int()는 양끝을 포함하고 범위를 벗어나지 않으며 거의 균등하다", () => {
  const r = createRng("int");
  const counts = new Array(6).fill(0);
  const n = 60000;
  for (let i = 0; i < n; i++) counts[r.int(1, 6) - 1]++;
  for (const c of counts) assert.ok(Math.abs(c - n / 6) < n / 6 * 0.05, `편향: ${counts}`);
  assert.equal(r.int(5, 5), 5);
  assert.throws(() => r.int(3, 2));
  assert.throws(() => r.int(1.5, 3));
});

test("chance()와 weighted()가 확률대로 동작한다", () => {
  const r = createRng("prob");
  let hit = 0;
  const n = 100000;
  for (let i = 0; i < n; i++) if (r.chance(0.3)) hit++;
  assert.ok(Math.abs(hit / n - 0.3) < 0.01);
  assert.equal(r.chance(0), false);
  assert.equal(r.chance(1), true);
  assert.throws(() => r.chance(1.1));

  const cnt = { a: 0, b: 0, c: 0 };
  for (let i = 0; i < n; i++) {
    cnt[r.weighted([{ value: "a" as const, weight: 1 }, { value: "b" as const, weight: 3 }, { value: "c" as const, weight: 0 }])]++;
  }
  assert.equal(cnt.c, 0);
  assert.ok(Math.abs(cnt.b / n - 0.75) < 0.01);
  assert.throws(() => r.weighted([{ value: 1, weight: 0 }]));
});

test("normal()은 평균·표준편차가 맞는다", () => {
  const r = createRng("normal");
  const n = 50000;
  const xs = Array.from({ length: n }, () => r.normal(145, 5));
  const mean = xs.reduce((s, x) => s + x, 0) / n;
  const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / n);
  assert.ok(Math.abs(mean - 145) < 0.1);
  assert.ok(Math.abs(sd - 5) < 0.1);
});

test("deriveSeed: 결정적이고, 입력이 다르면 달라지며, 구분자 충돌이 없다", () => {
  assert.equal(deriveSeed("g", "pitch", 1), deriveSeed("g", "pitch", 1));
  assert.notEqual(deriveSeed("g", "pitch", 1), deriveSeed("g", "pitch", 2));
  assert.notEqual(deriveSeed("g1", "pitch", 1), deriveSeed("g2", "pitch", 1));
  assert.notEqual(deriveSeed("g", "a|b"), deriveSeed("g", "a", "b"));
  assert.notEqual(deriveSeed("g", 1, 23), deriveSeed("g", 12, 3));
});

test("파생 시드로 투구 단독 재현: 순서와 무관하게 같은 결과", () => {
  const gameSeed = "game-42";
  const pitch = (n: number) => createRng(deriveSeed(gameSeed, "pitch", n)).int(120, 160);
  const forward = [1, 2, 3, 4, 5].map(pitch);
  const backward = [5, 4, 3, 2, 1].map(pitch).reverse();
  assert.deepEqual(forward, backward);
});

test("Math.random을 쓰지 않는다 (호출되면 실패)", () => {
  const orig = Math.random;
  Math.random = () => { throw new Error("Math.random 호출 금지"); };
  try {
    const r = createRng("no-math-random");
    r.next(); r.int(1, 10); r.normal(); r.chance(0.5); r.pick([1, 2, 3]);
  } finally {
    Math.random = orig;
  }
});
