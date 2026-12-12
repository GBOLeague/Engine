// 파생 집계 (data-model.md §7.5): 타석 기록 → 경기별 선수 기록(`gameRecords`) → 날짜까지의 누적(`seasonStats`).
// 더해 나가지 않고 항상 원본에서 다시 계산하므로 몇 번을 실행해도 결과가 같다.

import { deriveBoxScore } from "../engine/stats.ts";
import type { AtBat } from "../model/atBat.ts";
import { computeStandings } from "./standings.ts";
import type { RankedTeam, TiebreakerNeeded } from "./standings.ts";

export interface BattingStats {
  g: number; pa: number; ab: number; h: number; doubles: number; triples: number; hr: number;
  rbi: number; r: number; bb: number; hbp: number; so: number; sf: number; sb: number; cs: number;
}
export interface PitchingStats {
  g: number; gs: number; outs: number; h: number; r: number; bb: number; hbp: number; so: number; hr: number; pitches: number;
}
export type PlayerLine<T> = { playerId: string; teamId: string } & T;

export interface GameRecordDoc {
  gameId: string;
  seasonId: string;
  date: string;
  /** 읽기 허용 시각 = 문자중계가 끝나는 시각 */
  revealAt: number;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
  batting: PlayerLine<BattingStats>[];
  pitching: PlayerLine<PitchingStats>[];
}

export interface SeasonStatsDoc {
  seasonId: string;
  /** 이 날짜의 경기까지 반영 */
  date: string;
  /** 이 날짜 마지막 중계가 끝나는 시각 */
  revealAt: number;
  games: number;
  standings: RankedTeam[];
  tiebreakers: TiebreakerNeeded[];
  batting: PlayerLine<BattingStats>[];
  pitching: PlayerLine<PitchingStats>[];
}

export interface GameInfo {
  gameId: string;
  seasonId: string;
  date: string;
  homeTeamId: string;
  awayTeamId: string;
  score: { away: number; home: number };
  /** 공개 시각과 중계 길이 */
  revealAt: number;
  durationMs: number;
}

export function buildGameRecord(info: GameInfo, atBats: AtBat[]): GameRecordDoc {
  const box = deriveBoxScore({ atBats });
  const steals = new Map<string, { sb: number; cs: number }>();
  for (const ab of atBats) {
    for (const e of ab.events) {
      if (!e.playerId || (e.type !== "STOLEN_BASE" && e.type !== "CAUGHT_STEALING")) continue;
      const s = steals.get(e.playerId) ?? { sb: 0, cs: 0 };
      s[e.type === "STOLEN_BASE" ? "sb" : "cs"]++;
      steals.set(e.playerId, s);
    }
  }
  const sides = ["away", "home"] as const;
  const teamOf = { away: info.awayTeamId, home: info.homeTeamId };
  return {
    gameId: info.gameId, seasonId: info.seasonId, date: info.date, revealAt: info.revealAt + info.durationMs,
    homeTeamId: info.homeTeamId, awayTeamId: info.awayTeamId, homeScore: info.score.home, awayScore: info.score.away,
    batting: sides.flatMap((side) => box.batting[side].map(({ id, ...line }) => ({
      playerId: id, teamId: teamOf[side], g: 1, ...line, ...(steals.get(id) ?? { sb: 0, cs: 0 }),
    }))),
    pitching: sides.flatMap((side) => box.pitching[side].map(({ id, ...line }, i) => ({
      playerId: id, teamId: teamOf[side], g: 1, gs: i === 0 ? 1 : 0, ...line,
    }))),
  };
}

function sum<T extends object>(lines: PlayerLine<T>[]): PlayerLine<T>[] {
  const total = new Map<string, PlayerLine<T>>();
  for (const line of lines) {
    const t = total.get(line.playerId);
    if (!t) {
      total.set(line.playerId, { ...line });
      continue;
    }
    for (const [key, value] of Object.entries(line)) {
      if (typeof value === "number") (t as Record<string, unknown>)[key] = (t as unknown as Record<string, number>)[key] + value;
    }
  }
  return [...total.values()].sort((a, b) => (a.playerId < b.playerId ? -1 : 1));
}

/** 날짜별 누적. 경기가 있는 날짜마다 하나씩 만든다 */
export function buildSeasonStats(records: GameRecordDoc[], teamIds: string[]): SeasonStatsDoc[] {
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date) || a.gameId.localeCompare(b.gameId));
  const dates = [...new Set(sorted.map((r) => r.date))];
  return dates.map((date) => {
    const upTo = sorted.filter((r) => r.date <= date);
    const { table, tiebreakers } = computeStandings(teamIds, upTo);
    return {
      seasonId: upTo[0].seasonId,
      date,
      revealAt: Math.max(...upTo.map((r) => r.revealAt)),
      games: upTo.length,
      // Firestore에 저장할 수 없는 undefined 필드를 없앤다
      standings: table.map(({ tieResolvedBy, ...row }) => (tieResolvedBy ? { ...row, tieResolvedBy } : row)),
      tiebreakers,
      batting: sum<BattingStats>(upTo.flatMap((r) => r.batting)),
      pitching: sum<PitchingStats>(upTo.flatMap((r) => r.pitching)),
    };
  });
}

// ── 비율 기록 ──
const ratio = (n: number, d: number) => (d === 0 ? 0 : n / d);
export const battingAverage = (s: BattingStats) => ratio(s.h, s.ab);
export const onBase = (s: BattingStats) => ratio(s.h + s.bb + s.hbp, s.ab + s.bb + s.hbp + s.sf);
export const slugging = (s: BattingStats) => ratio(s.h + s.doubles + 2 * s.triples + 3 * s.hr, s.ab);
/** 9이닝당 실점. 자책점 구분이 없어 평균자책점(ERA)이 아니다 */
export const runsPer9 = (s: PitchingStats) => ratio(s.r * 27, s.outs);
export const whip = (s: PitchingStats) => ratio((s.h + s.bb) * 3, s.outs);
/** 규정 타석 = 팀 경기 × 3.1, 규정 이닝 = 팀 경기 × 1 */
export const qualifiedBatter = (s: BattingStats, teamGames: number) => s.pa >= Math.floor(teamGames * 3.1);
export const qualifiedPitcher = (s: PitchingStats, teamGames: number) => s.outs >= teamGames * 3;
