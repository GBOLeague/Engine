import test from "node:test";
import assert from "node:assert/strict";
import { generateLeague } from "../engine/teams.ts";
import { runGame } from "../engine/game.ts";
import { docsToLeague, leagueToDocs, validateRoster } from "./leagueDocs.ts";
import type { PlayerDoc } from "./leagueDocs.ts";
import { buildSeason } from "./seasonDocs.ts";

const league = generateLeague("docs-league");

test("구단 → 문서 → 구단 변환이 그대로 되돌아오고 같은 경기를 만든다", () => {
  const docs = leagueToDocs(league);
  assert.equal(docs.teams.length, 10);
  assert.equal(docs.players.length, 190);
  assert.equal(docs.abilities.length, 190);
  // 저장·조회 순서가 섞여도 결과가 같아야 한다
  const back = docsToLeague({ teams: [...docs.teams].reverse(), players: [...docs.players].reverse(), abilities: [...docs.abilities].reverse() });
  assert.deepEqual(back, league);
  const cfg = { gameId: "G", seed: "s", date: "2027-03-02", stadiumId: "S" };
  assert.deepEqual(
    runGame({ ...cfg, away: back[0], home: back[1] }),
    runGame({ ...cfg, away: league[0], home: league[1] }),
  );
});

test("공개 문서(players)에는 능력치가 없다", () => {
  for (const p of leagueToDocs(league).players) assert.ok(!("abilities" in p) && !("repertoire" in p));
});

test("선수단 검증: 타순·위치·역할 중복, 빈 이름, 범위를 벗어난 능력치를 거부한다", () => {
  const docs = leagueToDocs(league);
  const players = docs.players.filter((p) => p.teamId === "T01");
  assert.deepEqual(validateRoster(players, docs.abilities), []);

  const edit = (fn: (ps: PlayerDoc[]) => void) => {
    const copy = structuredClone(players);
    fn(copy);
    return validateRoster(copy, docs.abilities).join("\n");
  };
  assert.match(edit((ps) => { (ps[0] as { lineupOrder: number }).lineupOrder = 2; }), /타순/);
  assert.match(edit((ps) => { (ps[0] as { position: string }).position = "DH"; }), /수비 위치/);
  assert.match(edit((ps) => { (ps.find((p) => p.kind === "pitcher") as { role: string }).role = "CL"; }), /마무리|선발/);
  assert.match(edit((ps) => { ps[0].name = "  "; }), /비어/);
  assert.match(edit((ps) => { ps[0].name = ps[1].name; }), /겹칩니다/);

  const bad = structuredClone(docs.abilities);
  (bad[0].abilities as { contact: number }).contact = 101;
  assert.match(validateRoster(players, bad).join(), /0~100/);
  (bad[0].abilities as { contact: number }).contact = NaN;
  assert.match(validateRoster(players, bad).join(), /0~100/);
  assert.throws(() => docsToLeague({ ...docs, abilities: bad }), /선수단 구성 오류/);
});

test("시즌 일정 문서: 270경기, 순번, 공개 시각(KST), 결과 필드 없음", () => {
  const ids = league.map((t) => t.id);
  const { season, games } = buildSeason(ids, { id: "s1", name: "시즌 1", startDate: "2027-03-02", revealTime: "18:30" });
  assert.equal(season.totalGames, 270);
  assert.ok(games.every((g, i) => g.sequenceNo === i + 1));
  assert.equal(new Set(games.map((g) => g.id)).size, 270);
  assert.equal(games[0].revealAt, Date.UTC(2027, 2, 2, 9, 30)); // 18:30 KST = 09:30 UTC
  assert.ok(games.slice(0, 5).every((g) => g.revealAt === games[0].revealAt));
  assert.deepEqual(Object.keys(games[0]).sort(), ["awayTeamId", "date", "homeTeamId", "id", "revealAt", "seasonId", "slot", "sequenceNo", "stadiumId", "week"].sort());
  assert.throws(() => buildSeason(ids, { id: "s1", name: "x", startDate: "2027-03-01", revealTime: "18:30" }), /화요일/);
  assert.throws(() => buildSeason(ids, { id: "s1", name: "x", startDate: "", revealTime: "18:30" }), /시작일/);
  assert.throws(() => buildSeason(ids, { id: "s1", name: "x", startDate: "2027-03-02", revealTime: "25:00" }), /공개 시각/);
});
