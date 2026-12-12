// 에뮬레이터에 시험용 리그를 넣는다 (`npm run dev:emu`). 지난 주에 개막해 이번 주가 진행 중인 것처럼 만든다.
// 공개 시각이 지난 경기와 아직 안 지난 경기(실행은 됐지만 비공개)가 함께 생긴다.
// 가장 최근 경기일은 20분 전에 공개된 것으로 만들어 문자중계가 진행 중인 상태를 볼 수 있게 한다.

import { generateLeague } from "../engine/teams.ts";
import { leagueToDocs } from "../league/leagueDocs.ts";
import { weekday } from "../league/schedule.ts";
import { buildSeason } from "../league/seasonDocs.ts";
import { resetEmulator } from "./emulator.ts";
import { runNextGames } from "./runSeason.ts";

/** 오늘(KST) 기준 지난 주 화요일 */
function lastWeekTuesday(): string {
  const d = new Date(Date.now() + 9 * 3_600_000);
  const today = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() - ((weekday(today) + 5) % 7) - 7);
  return d.toISOString().slice(0, 10);
}

const db = await resetEmulator();
const league = generateLeague("gbo-league-1");
const docs = leagueToDocs(league);
const { season, games } = buildSeason(league.map((t) => t.id), { id: "season-1", name: "시험 시즌", startDate: lastWeekTuesday(), revealTime: "18:30" });
const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const liveDate = games.filter((g) => g.date <= today).at(-1)!.date;
const liveAt = Date.now() - 20 * 60_000;
for (const g of games) if (g.date === liveDate) g.revealAt = liveAt;
const batch = db.batch();
for (const t of docs.teams) batch.set(db.collection("teams").doc(t.id), t);
for (const p of docs.players) batch.set(db.collection("players").doc(p.id), p);
for (const a of docs.abilities) batch.set(db.collection("playerAbilities").doc(a.playerId), a);
batch.set(db.collection("seasons").doc(season.id), season);
for (const g of games) batch.set(db.collection("games").doc(g.id), g);
await batch.commit();
const out = await runNextGames(db, season.id, 90); // 3주
if (out.aggregationError) throw new Error(`집계 실패: ${out.aggregationError}`);
if (out.stoppedAt) throw new Error(`시험 데이터 생성 실패: ${JSON.stringify(out.stoppedAt)}`);
console.log(`시험 데이터 준비 완료: 개막 ${season.startDate}, ${out.completed.length}경기 확정`);
