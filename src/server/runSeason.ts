// 저장된 구단·선수·일정을 읽어 다음 경기들을 순서대로 확정한다.
// 경기 n의 선발은 그 구단이 앞서 치른 경기 수로 정한다(5인 로테이션).
// 구원 투수는 앞선 며칠의 확정 결과를 보고 휴식 규칙을 적용한다.

import { randomUUID } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { rotationStarter } from "../engine/teams.ts";
import { ENGINE_VERSION } from "../engine/types.ts";
import type { Team } from "../engine/types.ts";
import { docsToLeague } from "../league/leagueDocs.ts";
import type { AbilityDoc, PlayerDoc, TeamDoc } from "../league/leagueDocs.ts";
import type { GameDoc } from "../league/seasonDocs.ts";
import { availableBullpen, BULLPEN_REST, dayNumber } from "../league/bullpen.ts";
import type { Outing } from "../league/bullpen.ts";
import { runGamesInOrder } from "../store/runScheduledGame.ts";
import type { RunDeps, WeekSummary } from "../store/runScheduledGame.ts";
import { aggregateSeason } from "./aggregateSeason.ts";
import { ensureSeasonRun, FirestoreGameStore } from "./firestoreStore.ts";

async function all<T>(db: Firestore, name: string): Promise<T[]> {
  return (await db.collection(name).get()).docs.map((d) => d.data() as T);
}

/** `aggregationError`가 있으면 경기는 확정됐지만 순위·기록 집계가 실패한 것이다. 다음 실행에서 다시 계산한다 */
export async function runNextGames(db: Firestore, seasonId: string, count: number): Promise<WeekSummary & { aggregationError?: string }> {
  const [teams, players, abilities, gameSnap] = await Promise.all([
    all<TeamDoc>(db, "teams"), all<PlayerDoc>(db, "players"), all<AbilityDoc>(db, "playerAbilities"),
    db.collection("games").where("seasonId", "==", seasonId).get(),
  ]);
  const games = gameSnap.docs.map((d) => d.data() as GameDoc).sort((a, b) => a.sequenceNo - b.sequenceNo);
  if (games.length === 0) throw new Error(`시즌 일정이 없습니다: ${seasonId}`);
  const league = new Map<string, Team>(docsToLeague({ teams, players, abilities }).map((t) => [t.id, t]));

  await ensureSeasonRun(db, seasonId, { seasonSeed: randomUUID(), engineVersion: ENGINE_VERSION });
  const store = new FirestoreGameStore(db, seasonId);
  const next = await store.getNextSequence();
  const ids = games.filter((g) => g.sequenceNo >= next).slice(0, count).map((g) => g.id);

  const deps: RunDeps = {
    now: Date.now,
    newRunId: randomUUID,
    loadInput: async (s) => {
      const team = (id: string) => {
        const t = league.get(id);
        if (!t) throw new Error(`구단이 없습니다: ${id}`);
        return t;
      };
      const played = (id: string) =>
        games.filter((g) => g.sequenceNo < s.sequenceNo && (g.homeTeamId === id || g.awayTeamId === id)).length;
      const home = team(s.homeTeamId), away = team(s.awayTeamId);
      const today = dayNumber(s.date);
      const recent = games.filter((g) =>
        g.sequenceNo < s.sequenceNo && dayNumber(g.date) >= today - BULLPEN_REST.windowDays &&
        [g.homeTeamId, g.awayTeamId].some((id) => id === home.id || id === away.id));
      const outings = new Map<string, Outing[]>();
      for (const g of recent) {
        const result = await store.getResult(g.id);
        if (!result) throw new Error(`앞 경기의 결과가 없습니다: ${g.id}`);
        for (const p of result.pitching) outings.set(p.pitcherId, [...(outings.get(p.pitcherId) ?? []), { day: dayNumber(g.date), pitches: p.pitches }]);
      }
      const of = (id: string) => outings.get(id) ?? [];
      return {
        home, away, homeStarter: rotationStarter(home, played(home.id)), awayStarter: rotationStarter(away, played(away.id)),
        bullpen: { home: availableBullpen(home, today, of), away: availableBullpen(away, today, of) },
      };
    },
  };
  const summary = await runGamesInOrder(store, deps, ids);
  try {
    await aggregateSeason(db, seasonId);
  } catch (e) {
    return { ...summary, aggregationError: e instanceof Error ? e.message : String(e) };
  }
  return summary;
}
