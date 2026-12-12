// 확정된 경기의 집계를 저장한다. 경기 확정과 별개의 단계이며 실패해도 결과에는 영향이 없다.
// 아직 집계되지 않은 경기를 모두 처리하므로, 이전에 실패했어도 다음 실행에서 채워진다.

import type { Firestore } from "firebase-admin/firestore";
import { buildGameRecord, buildSeasonStats } from "../league/aggregate.ts";
import type { GameRecordDoc } from "../league/aggregate.ts";
import type { TeamDoc } from "../league/leagueDocs.ts";
import type { GameDoc } from "../league/seasonDocs.ts";
import type { AtBatDoc, GameResultDoc } from "../store/types.ts";

export async function aggregateSeason(db: Firestore, seasonId: string): Promise<{ games: number; dates: number }> {
  const [games, existing, teams] = await Promise.all([
    db.collection("games").where("seasonId", "==", seasonId).get(),
    db.collection("gameRecords").where("seasonId", "==", seasonId).get(),
    db.collection("teams").get(),
  ]);
  const records = new Map(existing.docs.map((d) => [d.id, d.data() as GameRecordDoc]));

  for (const doc of games.docs) {
    const game = doc.data() as GameDoc;
    if (records.has(game.id)) continue;
    const result = (await db.collection("gameResults").doc(game.id).get()).data() as GameResultDoc | undefined;
    if (!result) continue; // 아직 실행되지 않은 경기
    const events = await db.collection("gameEvents").where("gameId", "==", game.id).get();
    const atBats = events.docs.map((d) => d.data() as AtBatDoc).sort((a, b) => a.atBatNo - b.atBatNo);
    const record = buildGameRecord({
      gameId: game.id, seasonId, date: game.date, homeTeamId: game.homeTeamId, awayTeamId: game.awayTeamId,
      score: result.score, revealAt: game.revealAt, durationMs: result.durationMs,
    }, atBats);
    await db.collection("gameRecords").doc(game.id).set(record);
    records.set(game.id, record);
  }

  const teamIds = teams.docs.map((d) => d.data() as TeamDoc).sort((a, b) => a.order - b.order).map((t) => t.id);
  const stats = buildSeasonStats([...records.values()], teamIds);
  const batch = db.batch(); // 경기일 54개 이하
  for (const s of stats) batch.set(db.collection("seasonStats").doc(`${seasonId}_${s.date}`), s);
  await batch.commit();
  return { games: records.size, dates: stats.length };
}
