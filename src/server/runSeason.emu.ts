// 관리자 화면이 저장하는 것과 같은 문서(구단·선수·일정)를 넣고, 그 데이터로 경기를 확정해 본다.

import test from "node:test";
import assert from "node:assert/strict";
import { generateLeague, rotationStarter } from "../engine/teams.ts";
import { runGame } from "../engine/game.ts";
import { ENGINE_VERSION } from "../engine/types.ts";
import { leagueToDocs } from "../league/leagueDocs.ts";
import { buildSeason } from "../league/seasonDocs.ts";
import { aggregateSeason } from "./aggregateSeason.ts";
import { resetEmulator } from "./emulator.ts";
import { ensureSeasonRun, FirestoreGameStore } from "./firestoreStore.ts";
import { runNextGames } from "./runSeason.ts";

test("저장된 리그·일정으로 10경기를 확정하고, 이어서 실행해도 중복되지 않는다", async () => {
  const db = await resetEmulator();
  const league = generateLeague("emu-league");
  const docs = leagueToDocs(league);
  const { season, games } = buildSeason(league.map((t) => t.id), { id: "season-1", name: "시즌 1", startDate: "2027-03-02", revealTime: "18:30" });
  const batch = db.batch();
  for (const t of docs.teams) batch.set(db.collection("teams").doc(t.id), t);
  for (const p of docs.players) batch.set(db.collection("players").doc(p.id), p);
  for (const a of docs.abilities) batch.set(db.collection("playerAbilities").doc(a.playerId), a);
  batch.set(db.collection("seasons").doc(season.id), season);
  for (const g of games.slice(0, 20)) batch.set(db.collection("games").doc(g.id), g);
  await batch.commit();
  await ensureSeasonRun(db, season.id, { seasonSeed: "emu-season", engineVersion: ENGINE_VERSION });

  const first = await runNextGames(db, season.id, 5);
  assert.deepEqual(first, { completed: games.slice(0, 5).map((g) => g.id) });
  const second = await runNextGames(db, season.id, 5);
  assert.deepEqual(second, { completed: games.slice(5, 10).map((g) => g.id) });

  const store = new FirestoreGameStore(db, season.id);
  assert.equal(await store.getNextSequence(), 11);
  assert.equal((await db.collection("gameResults").get()).size, 10);

  // 집계: 경기별 기록 10건, 날짜별 누적 2건. 다시 집계해도 같다
  assert.equal((await db.collection("gameRecords").get()).size, 10);
  const snapshot = async () => (await db.collection("seasonStats").orderBy("date").get()).docs.map((d) => d.data());
  const stats = await snapshot();
  assert.deepEqual(stats.map((s) => s.games), [5, 10]);
  await db.collection("gameRecords").doc(games[0].id).delete(); // 집계가 일부만 된 상황
  assert.deepEqual(await aggregateSeason(db, season.id), { games: 10, dates: 2 });
  assert.deepEqual(await snapshot(), stats);

  // 구원 휴식: 앞 경기의 등판 기록이 저장되고, 3일 연속 던진 투수는 넷째 날 나오지 않는다
  await runNextGames(db, season.id, 10);
  const byDay = new Map<string, Set<string>>();
  for (const g of games.slice(0, 20)) {
    const used = byDay.get(g.date) ?? new Set<string>();
    for (const p of (await store.getResult(g.id))!.pitching) used.add(p.pitcherId);
    byDay.set(g.date, used);
  }
  const days = [...byDay.values()];
  assert.equal(days.length, 4);
  const relievers = league.flatMap((t) => [...t.relievers, t.closer].map((p) => p.id));
  assert.deepEqual(relievers.filter((id) => days.every((used) => used.has(id))), []);
  const snap = (await store.getRun(games[19].id))!.inputSnapshot as { bullpen: { home: string[]; away: string[] } };
  assert.ok(snap.bullpen.home.length > 0 && snap.bullpen.away.length > 0);

  // Firestore를 거친 선수단으로 돌린 결과가 메모리의 원본 선수단과 같아야 한다 (두 번째 경기일 = 2선발)
  const g = games[5];
  const team = (id: string) => league.find((t) => t.id === id)!;
  const home = team(g.homeTeamId), away = team(g.awayTeamId);
  const run = (await store.getRun(g.id))!;
  const direct = runGame({
    bullpen: (run.inputSnapshot as { bullpen: { home: string[]; away: string[] } }).bullpen,
    gameId: g.id, seed: run.seed, date: g.date, stadiumId: g.stadiumId, home, away,
    homeStarter: rotationStarter(home, 1), awayStarter: rotationStarter(away, 1),
  });
  const result = (await store.getResult(g.id))!;
  assert.equal(result.homeStarterId, home.rotation[1].id);
  assert.deepEqual(result.score, direct.score);
  assert.equal(result.totalPitches, direct.totalPitches);
  assert.deepEqual(
    await store.getAtBats(g.id),
    direct.atBats.map((ab) => ({ ...ab, revealAt: g.revealAt })),
  );
});
