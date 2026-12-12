import test from "node:test";
import assert from "node:assert/strict";
import { generateLeague } from "../engine/teams.ts";
import { availableBullpen, dayNumber, mustRest } from "./bullpen.ts";

const team = generateLeague("bullpen")[0];
const d = dayNumber("2027-03-10");

test("3일 연속 던진 투수는 쉰다", () => {
  const o = (day: number) => ({ day, pitches: 10 });
  assert.equal(mustRest([o(d - 1), o(d - 2)], d), false);
  assert.equal(mustRest([o(d - 1), o(d - 2), o(d - 3)], d), true);
  assert.equal(mustRest([o(d - 2), o(d - 3), o(d - 4)], d), false); // 하루 쉬면 끊긴다
});

test("3연투 투수는 빠지고, 전날 많이 던진 투수는 맨 뒤, 나머지는 적게 던진 순서다", () => {
  const [r1, r2, r3, r4] = team.relievers.map((p) => p.id);
  const log: Record<string, { day: number; pitches: number }[]> = {
    [r1]: [{ day: d - 1, pitches: 40 }],
    [r2]: [{ day: d - 1, pitches: 20 }],
    [r3]: [{ day: d - 3, pitches: 12 }],
    [r4]: [1, 2, 3].map((n) => ({ day: d - n, pitches: 5 })),
  };
  const list = availableBullpen(team, d, (id) => log[id] ?? []);
  assert.deepEqual(list, [team.closer.id, r3, r2, r1]);
});
