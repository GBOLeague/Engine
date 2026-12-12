// 시즌과 경기 일정 문서(`seasons`, `games`)를 만든다. 결과·상태·시드는 여기에 넣지 않는다(data-model.md §7.2).

import { generateSchedule, weekday } from "./schedule.ts";
import { validateSchedule } from "./validateSchedule.ts";

export interface SeasonDoc {
  id: string;
  name: string;
  /** 첫 경기일 (화요일), YYYY-MM-DD */
  startDate: string;
  /** 하루 경기의 공개 시각 (KST, HH:MM) */
  revealTime: string;
  totalGames: number;
}

export interface GameDoc {
  id: string;
  seasonId: string;
  /** 시즌 전체 순번 (1부터). 경기는 이 순서대로 확정한다 */
  sequenceNo: number;
  date: string;
  week: number;
  /** 그날의 경기 번호 1~5 */
  slot: number;
  homeTeamId: string;
  awayTeamId: string;
  stadiumId: string;
  /** 공개 시각 (epoch ms) */
  revealAt: number;
}

export function buildSeason(
  teamIds: string[],
  input: { id: string; name: string; startDate: string; revealTime: string },
): { season: SeasonDoc; games: GameDoc[] } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate) || Number.isNaN(Date.parse(input.startDate))) {
    throw new Error("시작일을 선택하세요");
  }
  if (weekday(input.startDate) !== 2) throw new Error("시작일은 화요일이어야 합니다");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.revealTime)) throw new Error("공개 시각을 입력하세요 (HH:MM)");

  const scheduled = generateSchedule(teamIds, input.startDate);
  const check = validateSchedule(scheduled, teamIds);
  if (!check.ok) throw new Error(`일정 검증 실패: ${check.errors.slice(0, 3).join(" | ")}`);

  const games: GameDoc[] = scheduled.map((g, i) => ({
    id: `${input.id}-${g.gameId}`,
    seasonId: input.id,
    sequenceNo: i + 1,
    date: g.date,
    week: g.week,
    slot: g.slot,
    homeTeamId: g.homeTeamId,
    awayTeamId: g.awayTeamId,
    stadiumId: `${g.homeTeamId}-home`,
    revealAt: Date.parse(`${g.date}T${input.revealTime}:00+09:00`),
  }));
  return { season: { ...input, totalGames: games.length }, games };
}
