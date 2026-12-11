// 일정 자동 검증 (league-rules.md §2, §7)
import { LEAGUE, weekday } from "./schedule.ts";
import type { ScheduledGame } from "./schedule.ts";

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

export function validateSchedule(
  games: ScheduledGame[],
  teamIds: string[],
): ValidationResult {
  const errors: string[] = [];
  const expectedTotal =
    (LEAGUE.weeks * LEAGUE.daysPerWeek * LEAGUE.gamesPerDay); // 270
  const perTeam = LEAGUE.weeks * LEAGUE.daysPerWeek; // 54
  const teamSet = new Set(teamIds);

  if (games.length !== expectedTotal) {
    errors.push(`전체 경기 수 ${games.length} (기대 ${expectedTotal})`);
  }

  const total = new Map<string, number>();
  const home = new Map<string, number>();
  const away = new Map<string, number>();
  const pair = new Map<string, number>();
  const byDate = new Map<string, Set<string>>();
  const perDayCount = new Map<string, number>();
  const seenGameIds = new Set<string>();
  const seenMatchups = new Set<string>(); // 같은 날 같은 대진 중복 검사

  const inc = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

  for (const g of games) {
    if (seenGameIds.has(g.gameId)) errors.push(`gameId 중복: ${g.gameId}`);
    seenGameIds.add(g.gameId);

    if (!teamSet.has(g.homeTeamId) || !teamSet.has(g.awayTeamId)) {
      errors.push(`알 수 없는 구단: ${g.gameId}`);
      continue;
    }
    if (g.homeTeamId === g.awayTeamId) {
      errors.push(`자기 자신과의 경기: ${g.gameId}`);
      continue;
    }
    if (weekday(g.date) === 1) errors.push(`월요일 경기: ${g.gameId} ${g.date}`);

    inc(total, g.homeTeamId);
    inc(total, g.awayTeamId);
    inc(home, g.homeTeamId);
    inc(away, g.awayTeamId);
    inc(pair, [g.homeTeamId, g.awayTeamId].sort().join("|"));
    inc(perDayCount, g.date);

    const key = `${g.date}|${g.homeTeamId}|${g.awayTeamId}`;
    if (seenMatchups.has(key)) errors.push(`같은 날 중복 경기: ${key}`);
    seenMatchups.add(key);

    const played = byDate.get(g.date) ?? new Set<string>();
    for (const t of [g.homeTeamId, g.awayTeamId]) {
      if (played.has(t)) errors.push(`${g.date} ${t} 하루 2경기 이상`);
      played.add(t);
    }
    byDate.set(g.date, played);
  }

  for (const t of teamIds) {
    if ((total.get(t) ?? 0) !== perTeam)
      errors.push(`${t} 총 경기 수 ${total.get(t) ?? 0} (기대 ${perTeam})`);
    if ((home.get(t) ?? 0) !== perTeam / 2)
      errors.push(`${t} 홈 경기 수 ${home.get(t) ?? 0} (기대 ${perTeam / 2})`);
    if ((away.get(t) ?? 0) !== perTeam / 2)
      errors.push(`${t} 원정 경기 수 ${away.get(t) ?? 0} (기대 ${perTeam / 2})`);
  }

  for (let i = 0; i < teamIds.length; i++) {
    for (let j = i + 1; j < teamIds.length; j++) {
      const k = [teamIds[i], teamIds[j]].sort().join("|");
      if ((pair.get(k) ?? 0) !== LEAGUE.cycles)
        errors.push(`${k} 대결 ${pair.get(k) ?? 0}회 (기대 ${LEAGUE.cycles})`);
    }
  }

  // 매 경기일 10개 구단 모두 출전 + 하루 5경기
  for (const [date, count] of perDayCount) {
    if (count !== LEAGUE.gamesPerDay)
      errors.push(`${date} 경기 수 ${count} (기대 ${LEAGUE.gamesPerDay})`);
    if ((byDate.get(date)?.size ?? 0) !== LEAGUE.teams)
      errors.push(`${date} 출전 구단 ${byDate.get(date)?.size ?? 0}개 (기대 ${LEAGUE.teams})`);
  }

  return { ok: errors.length === 0, errors };
}
