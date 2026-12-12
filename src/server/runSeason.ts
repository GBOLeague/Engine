// 저장된 구단·선수·일정을 읽어 다음 경기들을 순서대로 확정한다.
// 경기 n의 선발은 그 구단이 앞서 치른 경기 수로 정한다(5인 로테이션).

import { randomUUID } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { rotationStarter } from "../engine/teams.ts";
import { ENGINE_VERSION } from "../engine/types.ts";
import type { Team } from "../engine/types.ts";
import { docsToLeague } from "../league/leagueDocs.ts";
import type { AbilityDoc, PlayerDoc, TeamDoc } from "../league/leagueDocs.ts";
import type { GameDoc } from "../league/seasonDocs.ts";
import { runGamesInOrder } from "../store/runScheduledGame.ts";
import type { RunDeps, WeekSummary } from "../store/runScheduledGame.ts";
import { ensureSeasonRun, FirestoreGameStore } from "./firestoreStore.ts";

async function all<T>(db: Firestore, name: string): Promise<T[]> {
  return (await db.collection(name).get()).docs.map((d) => d.data() as T);
}

export async function runNextGames(db: Firestore, seasonId: string, count: number): Promise<WeekSummary> {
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
    loadInput: (s) => {
      const team = (id: string) => {
        const t = league.get(id);
        if (!t) throw new Error(`구단이 없습니다: ${id}`);
        return t;
      };
      const played = (id: string) =>
        games.filter((g) => g.sequenceNo < s.sequenceNo && (g.homeTeamId === id || g.awayTeamId === id)).length;
      const home = team(s.homeTeamId), away = team(s.awayTeamId);
      return { home, away, homeStarter: rotationStarter(home, played(home.id)), awayStarter: rotationStarter(away, played(away.id)) };
    },
  };
  return runGamesInOrder(store, deps, ids);
}
