// 공개 화면이 읽는 데이터. 공개 시각 전의 결과는 보안 규칙이 막으며, 여기서는 요청 자체를 보내지 않는다.

import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from "firebase/firestore";
import type { QueryConstraint } from "firebase/firestore";
import { firebaseDb } from "./client.ts";
import { loadTeams } from "./leagueData.ts";
import type { AtBat } from "../../model/atBat.ts";
import type { PlayerDoc } from "../../league/leagueDocs.ts";
import type { SeasonStatsDoc } from "../../league/aggregate.ts";
import type { GameDoc } from "../../league/seasonDocs.ts";
import type { GameResultDoc } from "../../store/types.ts";

export const isRevealed = (g: GameDoc) => g.revealAt <= Date.now();

async function games(...constraints: QueryConstraint[]): Promise<GameDoc[]> {
  const snap = await getDocs(query(collection(firebaseDb(), "games"), ...constraints));
  return snap.docs.map((d) => d.data() as GameDoc);
}

/** 공개 시각이 지난 경기의 결과. 아직 실행되지 않은 경기는 null */
async function loadResult(g: GameDoc): Promise<GameResultDoc | null> {
  if (!isRevealed(g)) return null;
  try {
    const snap = await getDoc(doc(firebaseDb(), "gameResults", g.id));
    return snap.exists() ? (snap.data() as GameResultDoc) : null;
  } catch (e) {
    // 문서가 없으면 규칙이 revealAt을 확인할 수 없어 거부한다
    if ((e as { code?: string }).code === "permission-denied") return null;
    throw e;
  }
}

/** 날짜를 지정하지 않았을 때: 가장 최근에 공개된 경기일, 없으면 첫 경기일 */
async function defaultDate(): Promise<string | null> {
  const [latest] = await games(where("revealAt", "<=", Date.now()), orderBy("revealAt", "desc"), limit(1));
  if (latest) return latest.date;
  const [first] = await games(orderBy("revealAt"), limit(1));
  return first?.date ?? null;
}

export async function loadDay(requested: string | null) {
  const date = requested ?? (await defaultDate());
  const teams = await loadTeams();
  if (!date) return { teams, date: null, prev: null, next: null, games: [] };
  const [today, before, after] = await Promise.all([
    games(where("date", "==", date)),
    games(where("date", "<", date), orderBy("date", "desc"), limit(1)),
    games(where("date", ">", date), orderBy("date"), limit(1)),
  ]);
  const list = await Promise.all(
    today.sort((a, b) => a.slot - b.slot).map(async (game) => ({ game, result: await loadResult(game) })),
  );
  return { teams, date, prev: before[0]?.date ?? null, next: after[0]?.date ?? null, games: list };
}

/** 중계가 끝난 가장 최근 날짜까지의 순위·누적 기록. 아직 없으면 null */
async function loadSeasonStats(): Promise<SeasonStatsDoc | null> {
  // 규칙은 서버 시각으로 판단하므로, 방문자 PC 시계가 조금 빨라도 거부되지 않게 1분 여유를 둔다
  const snap = await getDocs(query(
    collection(firebaseDb(), "seasonStats"),
    where("revealAt", "<=", Date.now() - 60_000), orderBy("revealAt", "desc"), limit(1),
  ));
  return (snap.docs[0]?.data() as SeasonStatsDoc | undefined) ?? null;
}

export async function loadStandings() {
  const [teams, stats] = await Promise.all([loadTeams(), loadSeasonStats()]);
  return { teams, stats };
}

export async function loadRecords() {
  const [teams, stats, players] = await Promise.all([
    loadTeams(), loadSeasonStats(), getDocs(collection(firebaseDb(), "players")),
  ]);
  return { teams, stats, players: players.docs.map((d) => d.data() as PlayerDoc) };
}

/** 구단 페이지: 소속 선수와 누적 기록 */
export async function loadTeam(teamId: string) {
  const [teams, stats, players] = await Promise.all([
    loadTeams(), loadSeasonStats(),
    getDocs(query(collection(firebaseDb(), "players"), where("teamId", "==", teamId))),
  ]);
  const team = teams.find((t) => t.id === teamId);
  return team ? { team, stats, players: players.docs.map((d) => d.data() as PlayerDoc) } : null;
}

export async function loadPlayer(playerId: string) {
  const [snap, teams, stats] = await Promise.all([
    getDoc(doc(firebaseDb(), "players", playerId)), loadTeams(), loadSeasonStats(),
  ]);
  if (!snap.exists()) return null;
  const player = snap.data() as PlayerDoc;
  return { player, team: teams.find((t) => t.id === player.teamId), stats };
}

/** 영상 제작용: 최근에 공개된 경기 가운데 결과가 있는 것 */
export async function loadRecentGames() {
  const recent = await games(where("revealAt", "<=", Date.now()), orderBy("revealAt", "desc"), limit(15));
  const [teams, results] = await Promise.all([loadTeams(), Promise.all(recent.map(loadResult))]);
  const name = new Map(teams.map((t) => [t.id, t.name]));
  return recent.flatMap((g, i) => {
    const result = results[i];
    return result ? [{
      id: g.id, date: g.date,
      label: `${name.get(g.awayTeamId)} ${result.score.away} : ${result.score.home} ${name.get(g.homeTeamId)}`,
    }] : [];
  });
}

export async function loadGame(gameId: string) {
  const db = firebaseDb();
  const snap = await getDoc(doc(db, "games", gameId));
  if (!snap.exists()) return null;
  const game = snap.data() as GameDoc;
  const teams = await loadTeams();
  const result = await loadResult(game);
  if (!result) return { game, teams, result: null, atBats: [] as AtBat[], players: [] as PlayerDoc[] };

  const [events, players] = await Promise.all([
    // revealAt 조건이 있어야 규칙이 목록 조회를 허용한다
    getDocs(query(collection(db, "gameEvents"), where("gameId", "==", gameId), where("revealAt", "==", game.revealAt))),
    getDocs(query(collection(db, "players"), where("teamId", "in", [game.homeTeamId, game.awayTeamId]))),
  ]);
  return {
    game, teams, result,
    atBats: events.docs.map((d) => d.data() as AtBat).sort((a, b) => a.atBatNo - b.atBatNo),
    players: players.docs.map((d) => d.data() as PlayerDoc),
  };
}
