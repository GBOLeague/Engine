import test from "node:test";
import assert from "node:assert/strict";
import { runGame } from "../engine/game.ts";
import { generateLeague } from "../engine/teams.ts";
import { battingAverage, buildGameRecord, buildSeasonStats, qualifiedPitcher, runsPer9 } from "./aggregate.ts";
import { generateSchedule } from "./schedule.ts";

const league = generateLeague("agg");
const ids = league.map((t) => t.id);
const games = generateSchedule(ids, "2027-03-02").slice(0, 15).map((s, i) => {
  const home = league.find((t) => t.id === s.homeTeamId)!, away = league.find((t) => t.id === s.awayTeamId)!;
  const g = runGame({ gameId: s.gameId, seed: `agg-${i}`, date: s.date, stadiumId: "S", home, away });
  const record = buildGameRecord({
    gameId: s.gameId, seasonId: "s", date: s.date, homeTeamId: home.id, awayTeamId: away.id, score: g.score,
    revealAt: Date.parse(`${s.date}T09:30:00Z`), durationMs: g.durationMs,
  }, g.atBats);
  return { g, record };
});
const records = games.map((x) => x.record);

test("날짜별 누적: 경기 점수·기록 합계와 순위가 일치한다", () => {
  const stats = buildSeasonStats(records, ids);
  assert.deepEqual(stats.map((s) => s.games), [5, 10, 15]);
  const last = stats.at(-1)!;
  const runs = games.reduce((n, x) => n + x.g.score.home + x.g.score.away, 0);
  assert.equal(last.batting.reduce((n, l) => n + l.r, 0), runs);
  assert.equal(last.pitching.reduce((n, l) => n + l.r, 0), runs);
  assert.equal(last.pitching.reduce((n, l) => n + l.gs, 0), 30);
  const steals = games.flatMap((x) => x.g.atBats.flatMap((ab) => ab.events)).filter((e) => e.type === "STOLEN_BASE").length;
  assert.equal(last.batting.reduce((n, l) => n + l.sb, 0), steals);
  assert.equal(last.standings.length, 10);
  assert.ok(last.standings.every((t) => t.wins + t.losses + t.draws === 3));
});

test("같은 원본이면 순서를 바꿔도 결과가 같고, 읽기 허용 시각은 마지막 중계 종료 시각이다", () => {
  const a = buildSeasonStats(records, ids);
  assert.deepEqual(buildSeasonStats([...records].reverse(), ids), a);
  assert.equal(a[0].revealAt, Math.max(...records.slice(0, 5).map((r) => r.revealAt)));
  assert.equal(records[0].revealAt, Date.parse("2027-03-02T09:30:00Z") + games[0].g.durationMs);
});

test("비율 기록", () => {
  const zero = { g: 0, pa: 0, ab: 0, h: 0, doubles: 0, triples: 0, hr: 0, rbi: 0, r: 0, bb: 0, hbp: 0, so: 0, sf: 0, sb: 0, cs: 0 };
  assert.equal(battingAverage(zero), 0);
  assert.equal(battingAverage({ ...zero, ab: 4, h: 1 }), 0.25);
  const p = { g: 1, gs: 1, outs: 18, h: 0, r: 2, bb: 0, hbp: 0, so: 0, hr: 0, pitches: 0 };
  assert.equal(runsPer9(p), 3);
  assert.ok(qualifiedPitcher(p, 6) && !qualifiedPitcher(p, 7));
});
