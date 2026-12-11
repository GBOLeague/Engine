import test from "node:test";
import assert from "node:assert/strict";
import { computeStandings } from "./standings.ts";
import type { GameResult } from "./standings.ts";

const g = (h: string, a: string, hs: number, as: number): GameResult => ({
  homeTeamId: h, awayTeamId: a, homeScore: hs, awayScore: as,
});
const ids = (n: number) => Array.from({ length: n }, (_, i) => `T${i + 1}`);
const order = (r: ReturnType<typeof computeStandings>) => r.table.map((t) => t.teamId);

test("승률로 순위를 매기고 무승부는 승률 계산에서 제외한다", () => {
  const teams = ["A", "B", "C"];
  const games = [
    g("A", "B", 3, 3), // 무승부
    g("A", "C", 5, 1), // A 승
    g("B", "C", 2, 1), // B 승
    g("B", "C", 1, 4), // C 승
  ];
  const r = computeStandings(teams, games);
  // A 1승0패 → 1.0, B 1승1패 → .5, C 1승2패 → .333
  assert.deepEqual(order(r), ["A", "B", "C"]);
  assert.equal(r.table[0].winPct, 1);
  assert.equal(r.table[0].draws, 1);
});

test("게임차 계산: ((1위 승-패) - (팀 승-패)) / 2", () => {
  const r = computeStandings(["A", "B"], [g("A", "B", 1, 0), g("A", "B", 1, 0), g("B", "A", 1, 0)]);
  // A 2승1패(+1), B 1승2패(-1) → GB = (1 - -1)/2 = 1
  assert.equal(r.table[0].gamesBehind, 0);
  assert.equal(r.table[1].gamesBehind, 1);
});

test("2팀 승률 동률: 맞대결 승자가 위 (득실차가 불리해도 상대 전적 우선)", () => {
  const teams = ["A", "B", "C", "D"];
  const games = [
    g("A", "B", 1, 0), // A > B
    g("C", "A", 1, 0), // C > A  → A 1승1패
    g("B", "D", 10, 0), // B > D (큰 점수차) → B 1승1패, 득실차는 B가 훨씬 위
    g("C", "D", 1, 0), // C > D
  ];
  const r = computeStandings(teams, games);
  assert.deepEqual(order(r), ["C", "A", "B", "D"]);
  assert.equal(r.table[1].tieResolvedBy, "headToHead");
  assert.equal(r.tiebreakers.length, 0);
});

test("3팀 순환 상대 전적(모두 같음) → 득실차로 결정", () => {
  const teams = ["A", "B", "C", "D"];
  const games = [
    g("A", "B", 3, 0), // A > B (+3)
    g("B", "C", 3, 0), // B > C (+3)
    g("C", "A", 1, 0), // C > A (+1)
    // D는 모두에게 패배 → 최하위
    g("A", "D", 1, 0),
    g("B", "D", 1, 0),
    g("C", "D", 1, 0),
  ];
  const r = computeStandings(teams, games);
    assert.equal(r.table[3].teamId, "D");
  const top3 = r.table.slice(0, 3);
  assert.ok(top3.every((t) => t.winPct === 2 / 3));
  // 상대 전적은 순환이라 모두 .5 → 득실차: A +3, B +1, C -1
  assert.deepEqual(order(r).slice(0, 3), ["A", "B", "C"]);
  assert.equal(r.tiebreakers.length, 0);
});

test("득실차까지 같으면 1~5위 구간은 추가 경기 필요 (2팀 단판)", () => {
  const teams = ["A", "B"];
  const r = computeStandings(teams, [g("A", "B", 2, 1), g("B", "A", 2, 1)]);
  assert.equal(r.table[0].rank, 1);
  assert.equal(r.table[1].rank, 1);
  assert.deepEqual(r.tiebreakers, [{ teamIds: ["A", "B"], startRank: 1, format: "single" }]);
});

test("3팀 이상 완전 동률은 리그식 추가 경기", () => {
  const teams = ["A", "B", "C"];
  const r = computeStandings(teams, [g("A", "B", 1, 0), g("B", "C", 1, 0), g("C", "A", 1, 0)]);
  assert.equal(r.tiebreakers.length, 1);
  assert.equal(r.tiebreakers[0].format, "round-robin");
  assert.deepEqual(r.table.map((t) => t.rank), [1, 1, 1]);
});

test("6위 이하 완전 동률은 추가 경기 없이 공동 순위", () => {
  const teams = ids(8);
  // T1~T5는 T6~T8과 겹치지 않게 뚜렷한 승률 차를 둔다 (T1~T5가 T6~T8을 이김)
  const games: GameResult[] = [];
  for (const top of teams.slice(0, 5)) for (const low of teams.slice(5)) games.push(g(top, low, 2, 1));
  // T6~T8 서로 순환 1승1패, 득실차 동일
  games.push(g("T6", "T7", 1, 0), g("T7", "T8", 1, 0), g("T8", "T6", 1, 0));
  const r = computeStandings(teams, games);
  const low = r.table.filter((t) => ["T6", "T7", "T8"].includes(t.teamId));
  assert.ok(low.every((t) => t.rank === 6));
  assert.ok(r.tiebreakers.every((t) => t.startRank <= 5));
  assert.ok(!r.tiebreakers.some((t) => t.teamIds.includes("T6")));
});

test("경기가 없어도 오류 없이 전원 동률(승률 0)", () => {
  const r = computeStandings(["A", "B"], []);
  assert.equal(r.table.length, 2);
  assert.equal(r.tiebreakers.length, 1);
});
