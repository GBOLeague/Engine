import test from "node:test";
import assert from "node:assert/strict";
import { ENGINE_VERSION } from "../engine/types.ts";
import { MemoryGameStore } from "./memoryStore.ts";
import { makeSchedules, SEASON_SEED, storeScenarios } from "./storeScenarios.ts";

storeScenarios(async (schedules) => new MemoryGameStore(schedules, { seasonSeed: SEASON_SEED, engineVersion: ENGINE_VERSION }));

test("일정 순번이 비어 있거나 gameId가 겹치면 저장소를 만들 수 없다", () => {
  const s = makeSchedules();
  assert.throws(() => new MemoryGameStore([s[0], s[2]], { seasonSeed: "x", engineVersion: "v" }), /sequenceNo/);
  assert.throws(() => new MemoryGameStore([s[0], { ...s[1], gameId: "G1" }], { seasonSeed: "x", engineVersion: "v" }), /중복/);
});
