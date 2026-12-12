import test from "node:test";
import assert from "node:assert/strict";
import { generateLeague } from "../engine/teams.ts";
import { handLabel, sampleHandedness } from "./handedness.ts";
import { leagueToDocs, validateRoster } from "./leagueDocs.ts";

test("샘플 리그의 모든 선수에게 좌우 투타가 있고 좌·우만 쓴다", () => {
  const docs = leagueToDocs(generateLeague("gbo-league-1"));
  assert.ok(docs.players.every((p) => (p.throws === "L" || p.throws === "R") && (p.bats === "L" || p.bats === "R")));
  assert.ok(docs.players.some((p) => p.throws === "L") && docs.players.some((p) => p.bats === "L"));
  assert.ok(docs.players.every((p) => !(p.kind === "batter" && [2, 4, 5, 6].includes(p.position as number) && p.throws === "L")));
  assert.deepEqual(sampleHandedness("T01-SP", { kind: "pitcher" }), sampleHandedness("T01-SP", { kind: "pitcher" }));
});

test("좌우 값이 없는 예전 문서는 통과하고, 다른 값은 거부한다", () => {
  const docs = leagueToDocs(generateLeague("hands"));
  const players = docs.players.filter((p) => p.teamId === "T01").map(({ throws: _t, bats: _b, ...p }) => p);
  assert.deepEqual(validateRoster(players as typeof docs.players, docs.abilities), []);
  const bad = structuredClone(docs.players.filter((p) => p.teamId === "T01"));
  (bad[0] as { bats: string }).bats = "S";
  assert.match(validateRoster(bad, docs.abilities).join(), /좌 또는 우/);
  assert.equal(handLabel({ throws: "R", bats: "L" }), "우투좌타");
  assert.equal(handLabel({}), "");
});
