// 관리자 화면이 쓰는 구단·선수·일정 읽기/쓰기. 권한 확인은 보안 규칙이 한다.

import { collection, doc, getCountFromServer, getDocs, limit, orderBy, query, where, writeBatch } from "firebase/firestore";
import { firebaseDb } from "./client.ts";
import { leagueToDocs } from "../../league/leagueDocs.ts";
import type { AbilityDoc, LeagueDocs, PlayerDoc, TeamDoc } from "../../league/leagueDocs.ts";
import type { GameDoc, SeasonDoc } from "../../league/seasonDocs.ts";
import { generateLeague } from "../../engine/teams.ts";
import { sampleHandedness } from "../../league/handedness.ts";

async function all<T>(name: string): Promise<T[]> {
  const snap = await getDocs(collection(firebaseDb(), name));
  return snap.docs.map((d) => d.data() as T);
}

async function isEmpty(name: string): Promise<boolean> {
  return (await getDocs(query(collection(firebaseDb(), name), limit(1)))).empty;
}

export async function loadTeams(): Promise<TeamDoc[]> {
  return (await all<TeamDoc>("teams")).sort((a, b) => a.order - b.order);
}

export async function loadLeagueDocs(): Promise<LeagueDocs> {
  const [teams, players, abilities] = await Promise.all([
    loadTeams(), all<PlayerDoc>("players"), all<AbilityDoc>("playerAbilities"),
  ]);
  return { teams, players, abilities };
}

/** 샘플 리그(10개 구단, 선수 190명)를 만든다. 이미 구단이나 선수가 있으면 덮어쓰지 않는다. */
export async function seedSampleLeague(leagueSeed: string): Promise<void> {
  if (!(await isEmpty("teams")) || !(await isEmpty("players"))) throw new Error("이미 구단 또는 선수 데이터가 있습니다");
  const docs = leagueToDocs(generateLeague(leagueSeed));
  const db = firebaseDb();
  const batch = writeBatch(db); // 390건 (한 번에 최대 500건)
  for (const t of docs.teams) batch.set(doc(db, "teams", t.id), t);
  for (const p of docs.players) batch.set(doc(db, "players", p.id), p);
  for (const a of docs.abilities) batch.set(doc(db, "playerAbilities", a.playerId), a);
  await batch.commit();
}

const missingHands = (p: PlayerDoc) => !p.throws || !p.bats;

/** 좌우 투타가 없는 선수 수 */
export async function countMissingHands(): Promise<number> {
  return (await all<PlayerDoc>("players")).filter(missingHands).length;
}

/** 좌우 투타가 없는 선수에게만 샘플 값을 채운다. 이미 있는 값은 바꾸지 않는다. */
export async function fillHandedness(): Promise<void> {
  const db = firebaseDb();
  const batch = writeBatch(db);
  for (const p of (await all<PlayerDoc>("players")).filter(missingHands)) {
    const sample = sampleHandedness(p.id, p.kind === "batter" ? { kind: "batter", position: p.position } : { kind: "pitcher" });
    batch.set(doc(db, "players", p.id), { ...p, throws: p.throws ?? sample.throws, bats: p.bats ?? sample.bats });
  }
  await batch.commit();
}

export async function saveTeam(team: TeamDoc, players: PlayerDoc[], abilities: AbilityDoc[]): Promise<void> {
  const db = firebaseDb();
  const batch = writeBatch(db);
  batch.set(doc(db, "teams", team.id), team);
  for (const p of players) batch.set(doc(db, "players", p.id), p);
  for (const a of abilities) batch.set(doc(db, "playerAbilities", a.playerId), a);
  await batch.commit();
}

export async function loadSeason(): Promise<{ season: SeasonDoc; games: GameDoc[] } | null> {
  const [season] = await all<SeasonDoc>("seasons");
  if (!season) return null;
  const snap = await getDocs(query(collection(firebaseDb(), "games"), where("seasonId", "==", season.id)));
  const games = snap.docs.map((d) => d.data() as GameDoc).sort((a, b) => a.sequenceNo - b.sequenceNo);
  return { season, games };
}

/** 시즌과 270경기를 한 번에 저장한다. 이미 시즌이나 경기가 있으면 거부한다. */
export async function createSeason(season: SeasonDoc, games: GameDoc[]): Promise<void> {
  if (!(await isEmpty("seasons")) || !(await isEmpty("games"))) throw new Error("이미 시즌 또는 경기 데이터가 있습니다");
  const db = firebaseDb();
  const batch = writeBatch(db); // 271건
  batch.set(doc(db, "seasons", season.id), season);
  for (const g of games) batch.set(doc(db, "games", g.id), g);
  await batch.commit();
}

/** 사이드바용 요약. 선수·경기는 문서를 읽지 않고 개수만 센다. */
export async function loadLeagueStatus() {
  const db = firebaseDb();
  const [teams, seasons, players, games, next] = await Promise.all([
    loadTeams(),
    all<SeasonDoc>("seasons"),
    getCountFromServer(collection(db, "players")),
    getCountFromServer(collection(db, "games")),
    getDocs(query(collection(db, "games"), where("revealAt", ">", Date.now()), orderBy("revealAt"), limit(5))),
  ]);
  return {
    teams,
    season: seasons[0] ?? null,
    playerCount: players.data().count,
    gameCount: games.data().count,
    upcoming: next.docs.map((d) => d.data() as GameDoc).sort((a, b) => a.sequenceNo - b.sequenceNo),
  };
}
