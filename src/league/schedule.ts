// 일정 생성기 (league-rules.md §1, §2)
// 10개 구단, 9주, 화~일 하루 5경기, 팀당 54경기, 상대별 6회, 홈/원정 각 27.
// 원형 방식(circle method)으로 9라운드 라운드로빈을 만들고 6사이클 반복한다.
// 사이클마다 홈/원정을 뒤집어 상대별 홈 3 / 원정 3을 보장한다.

export interface ScheduledGame {
  gameId: string; // 생성 순번 기반 임시 ID (G001~G270). 시즌 연결은 저장 단계에서 부여
  date: string; // YYYY-MM-DD (KST 달력 기준)
  week: number; // 1~9
  dayIndex: number; // 0~53
  slot: number; // 그날의 경기 번호 1~5
  homeTeamId: string;
  awayTeamId: string;
}

export const LEAGUE = {
  teams: 10,
  weeks: 9,
  daysPerWeek: 6, // 화~일
  gamesPerDay: 5,
  cycles: 6, // 상대별 대결 횟수
} as const;

/** UTC 기준 날짜 연산 (타임존 영향 방지). */
function parseDate(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function formatDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}
export function addDays(date: string, days: number): string {
  const dt = parseDate(date);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatDate(dt);
}
/** 0=일, 1=월, 2=화 ... */
export function weekday(date: string): number {
  return parseDate(date).getUTCDay();
}

/** 하루치 라운드: 10팀이 모두 한 번씩 출전하는 5경기 [home, away][] 목록. */
function roundRobinRounds(teamIds: string[]): Array<Array<[string, string]>> {
  const n = teamIds.length;
  const fixed = teamIds[0];
  let rotating = teamIds.slice(1);
  const rounds: Array<Array<[string, string]>> = [];
  for (let r = 0; r < n - 1; r++) {
    const lineup = [fixed, ...rotating];
    const games: Array<[string, string]> = [];
    for (let i = 0; i < n / 2; i++) {
      const a = lineup[i];
      const b = lineup[n - 1 - i];
      // 홈/원정 교대로 한 라운드 안에서 편중을 줄인다.
      games.push((i + r) % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(games);
    rotating = [rotating[rotating.length - 1], ...rotating.slice(0, -1)];
  }
  return rounds;
}

/**
 * 시즌 일정을 생성한다.
 * @param teamIds 구단 ID 10개
 * @param startDate 첫 경기일(화요일이어야 한다), YYYY-MM-DD
 */
export function generateSchedule(
  teamIds: string[],
  startDate: string,
): ScheduledGame[] {
  if (teamIds.length !== LEAGUE.teams) {
    throw new Error(`구단은 ${LEAGUE.teams}개여야 합니다 (현재 ${teamIds.length})`);
  }
  if (new Set(teamIds).size !== teamIds.length) {
    throw new Error("구단 ID가 중복되었습니다");
  }
  if (weekday(startDate) !== 2) {
    throw new Error(`시작일은 화요일이어야 합니다: ${startDate}`);
  }

  const rounds = roundRobinRounds(teamIds);
  const games: ScheduledGame[] = [];
  let dayIndex = 0;

  for (let cycle = 0; cycle < LEAGUE.cycles; cycle++) {
    const flip = cycle % 2 === 1; // 홀수 사이클은 홈/원정 반전
    for (const round of rounds) {
      const week = Math.floor(dayIndex / LEAGUE.daysPerWeek) + 1;
      // 주 안에서의 위치(0~5) → 화~일, 주가 바뀌면 다음 화요일로 7일 단위 이동
      const date = addDays(
        startDate,
        (week - 1) * 7 + (dayIndex % LEAGUE.daysPerWeek),
      );
      round.forEach(([h, a], i) => {
        const [home, away] = flip ? [a, h] : [h, a];
        games.push({
          gameId: `G${String(games.length + 1).padStart(3, "0")}`,
          date,
          week,
          dayIndex,
          slot: i + 1,
          homeTeamId: home,
          awayTeamId: away,
        });
      });
      dayIndex++;
    }
  }
  return games;
}
