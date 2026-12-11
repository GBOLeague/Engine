import test from "node:test";
import assert from "node:assert/strict";
import { generateSchedule, weekday, addDays } from "./schedule.ts";
import { validateSchedule } from "./validateSchedule.ts";

const TEAMS = Array.from({ length: 10 }, (_, i) => `T${i + 1}`);
const START = "2027-03-02"; // 화요일

test("생성된 일정이 모든 검증을 통과한다 (270경기)", () => {
  const games = generateSchedule(TEAMS, START);
  assert.equal(games.length, 270);
  const result = validateSchedule(games, TEAMS);
  assert.deepEqual(result.errors, []);
});

test("날짜는 화~일이고 월요일에는 경기가 없다", () => {
  const games = generateSchedule(TEAMS, START);
  assert.ok(games.every((g) => weekday(g.date) !== 1));
  const week1 = new Set(games.filter((g) => g.week === 1).map((g) => g.date));
  assert.equal(week1.size, 6);
  assert.equal(games.at(-1)!.week, 9);
  assert.equal(games.at(-1)!.date, addDays(START, 8 * 7 + 5)); // 9주차 일요일
});

test("같은 입력이면 같은 일정이 나온다 (결정적)", () => {
  assert.deepEqual(generateSchedule(TEAMS, START), generateSchedule(TEAMS, START));
});

test("화요일이 아닌 시작일, 구단 수 오류는 거부한다", () => {
  assert.throws(() => generateSchedule(TEAMS, "2027-03-01"));
  assert.throws(() => generateSchedule(TEAMS.slice(0, 9), START));
  assert.throws(() => generateSchedule([...TEAMS.slice(0, 9), "T1"], START));
});

test("검증기가 잘못된 일정을 잡아낸다", () => {
  const base = generateSchedule(TEAMS, START);

  const missing = base.slice(1);
  assert.equal(validateSchedule(missing, TEAMS).ok, false);

  const sameTeam = base.map((g, i) => (i === 0 ? { ...g, awayTeamId: g.homeTeamId } : g));
  assert.equal(validateSchedule(sameTeam, TEAMS).ok, false);

  const monday = base.map((g, i) => (i === 0 ? { ...g, date: "2027-03-01" } : g));
  assert.equal(validateSchedule(monday, TEAMS).ok, false);

  // 홈/원정 한 경기만 뒤집으면 홈·원정 수가 어긋난다
  const flipped = base.map((g, i) =>
    i === 0 ? { ...g, homeTeamId: g.awayTeamId, awayTeamId: g.homeTeamId } : g,
  );
  assert.equal(validateSchedule(flipped, TEAMS).ok, false);

  const dup = [...base.slice(0, -1), { ...base[0], gameId: "G270" }];
  assert.equal(validateSchedule(dup, TEAMS).ok, false);
});
