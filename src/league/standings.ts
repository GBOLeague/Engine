// 순위 계산과 동률 처리 (league-rules.md §5, §6)
//
// 해석 가정 (decisions.md 미결정 #2, #3 관련 — 확정 전까지 아래대로 동작):
// - 동률 처리 범위: 동률 그룹이 차지하는 순위 구간이 1~5위와 겹치면 4단계(추가 경기)까지 적용.
//   그 외 구간은 1~3단계까지만 적용하고 남으면 공동 순위로 둔다.
// - 상대 전적: 동률 팀들끼리의 경기만 모아 계산한 승률(무승부 제외).
// - 득실차: 시즌 전체 득실차 (동률 팀 간 경기만이 아님).
// - 한 기준으로 일부만 갈리면, 남은 동률 하위 그룹에 다음 기준을 적용한다(처음부터 재시작하지 않음).

export interface GameResult {
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
}

export interface TeamRecord {
  teamId: string;
  wins: number;
  losses: number;
  draws: number;
  runsFor: number;
  runsAgainst: number;
  winPct: number; // 승/(승+패), 무승부 제외. 경기가 없으면 0
  runDiff: number;
  gamesBehind: number; // 표시용
}

export interface RankedTeam extends TeamRecord {
  rank: number; // 공동 순위는 같은 값
  tieResolvedBy?: "winPct" | "headToHead" | "runDiff";
}

export interface TiebreakerNeeded {
  teamIds: string[]; // 득실차까지 같아 추가 경기가 필요한 팀들
  startRank: number;
  format: "single" | "round-robin"; // 2팀 단판 / 3팀 이상 리그식
}

export interface StandingsResult {
  table: RankedTeam[];
  tiebreakers: TiebreakerNeeded[];
}

const TIEBREAK_MAX_RANK = 5;

function pct(w: number, l: number): number {
  return w + l === 0 ? 0 : w / (w + l);
}

export function computeRecords(teamIds: string[], games: GameResult[]): TeamRecord[] {
  const rec = new Map<string, TeamRecord>(
    teamIds.map((id) => [
      id,
      { teamId: id, wins: 0, losses: 0, draws: 0, runsFor: 0, runsAgainst: 0, winPct: 0, runDiff: 0, gamesBehind: 0 },
    ]),
  );
  for (const g of games) {
    const h = rec.get(g.homeTeamId);
    const a = rec.get(g.awayTeamId);
    if (!h || !a) throw new Error(`알 수 없는 구단: ${g.homeTeamId} / ${g.awayTeamId}`);
    h.runsFor += g.homeScore; h.runsAgainst += g.awayScore;
    a.runsFor += g.awayScore; a.runsAgainst += g.homeScore;
    if (g.homeScore > g.awayScore) { h.wins++; a.losses++; }
    else if (g.homeScore < g.awayScore) { a.wins++; h.losses++; }
    else { h.draws++; a.draws++; }
  }
  const out = [...rec.values()];
  for (const r of out) {
    r.winPct = pct(r.wins, r.losses);
    r.runDiff = r.runsFor - r.runsAgainst;
  }
  return out;
}

/** 같은 키 값끼리 묶되 내림차순 정렬된 그룹 배열을 반환. */
function groupDesc<T>(items: T[], key: (t: T) => number): T[][] {
  const sorted = [...items].sort((x, y) => key(y) - key(x));
  const groups: T[][] = [];
  for (const it of sorted) {
    const last = groups.at(-1);
    if (last && key(last[0]) === key(it)) last.push(it);
    else groups.push([it]);
  }
  return groups;
}

export function computeStandings(teamIds: string[], games: GameResult[]): StandingsResult {
  const records = computeRecords(teamIds, games);
  const byId = new Map(records.map((r) => [r.teamId, r]));
  const table: RankedTeam[] = [];
  const tiebreakers: TiebreakerNeeded[] = [];

  /** 동률 팀들 사이의 상대 전적 승률. */
  const headToHeadPct = (group: TeamRecord[]): Map<string, number> => {
    const ids = new Set(group.map((g) => g.teamId));
    const w = new Map<string, number>(group.map((g) => [g.teamId, 0]));
    const l = new Map<string, number>(group.map((g) => [g.teamId, 0]));
    for (const g of games) {
      if (!ids.has(g.homeTeamId) || !ids.has(g.awayTeamId)) continue;
      if (g.homeScore === g.awayScore) continue;
      const [win, lose] = g.homeScore > g.awayScore
        ? [g.homeTeamId, g.awayTeamId]
        : [g.awayTeamId, g.homeTeamId];
      w.set(win, w.get(win)! + 1);
      l.set(lose, l.get(lose)! + 1);
    }
    return new Map(group.map((g) => [g.teamId, pct(w.get(g.teamId)!, l.get(g.teamId)!)]));
  };

  /**
   * 동률 그룹을 상위부터 순서대로 풀어 table에 추가한다.
   * stage: 0=상대 전적부터, 1=득실차부터, 2=더 이상 기준 없음
   */
  const resolve = (group: TeamRecord[], startRank: number, stage: number, by: RankedTeam["tieResolvedBy"]): void => {
    if (group.length === 1) {
      table.push({ ...group[0], rank: startRank, tieResolvedBy: by });
      return;
    }
    if (stage === 0) {
      const h2h = headToHeadPct(group);
      const parts = groupDesc(group, (t) => h2h.get(t.teamId)!);
      let rank = startRank;
      for (const part of parts) {
        resolve(part, rank, 1, parts.length === 1 ? by : "headToHead");
        rank += part.length;
      }
      return;
    }
    if (stage === 1) {
      const parts = groupDesc(group, (t) => t.runDiff);
      let rank = startRank;
      for (const part of parts) {
        resolve(part, rank, 2, parts.length === 1 ? by : "runDiff");
        rank += part.length;
      }
      return;
    }
    // 모든 기준을 써도 동률: 공동 순위. 1~5위 구간과 겹치면 추가 경기 필요.
    for (const t of group) table.push({ ...t, rank: startRank, tieResolvedBy: by });
    if (startRank <= TIEBREAK_MAX_RANK) {
      tiebreakers.push({
        teamIds: group.map((t) => t.teamId),
        startRank,
        format: group.length === 2 ? "single" : "round-robin",
      });
    }
  };

  const winPctGroups = groupDesc(records, (r) => r.winPct);
  let rank = 1;
  for (const group of winPctGroups) {
    resolve(group, rank, group.length > 1 ? 0 : 2, group.length > 1 ? undefined : "winPct");
    rank += group.length;
  }

  // 게임차 (표시용): ((1위 승-패) - (해당 팀 승-패)) / 2
  const top = table[0];
  for (const t of table) {
    const rec = byId.get(t.teamId)!;
    t.gamesBehind = ((top.wins - top.losses) - (rec.wins - rec.losses)) / 2;
  }

  return { table, tiebreakers };
}
