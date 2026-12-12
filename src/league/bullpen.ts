// 구원 투수 휴식 규칙 (league-rules.md §3): 최근 등판을 보고 오늘 던질 수 있는 투수와 순서를 정한다.
// 날짜는 달력 기준이라 월요일 휴식일이 끼면 연투가 끊긴다.

import type { Team } from "../engine/types.ts";

export interface Outing {
  /** 달력 날짜 번호 (dayNumber) */
  day: number;
  pitches: number;
}

export const BULLPEN_REST = {
  /** 이 일수만큼 연속으로 던졌으면 다음 날은 쉰다 */
  maxConsecutiveDays: 3,
  /** 전날 이 투구 수 이상 던졌으면 맨 뒤 순번으로 미룬다 */
  heavyOuting: 30,
  /** 등판 순서를 정할 때 보는 최근 일수 */
  windowDays: 6,
} as const;

export const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);

/** 연투 한도를 채워 오늘은 던질 수 없다 */
export function mustRest(outings: Outing[], today: number): boolean {
  let streak = 0;
  while (outings.some((o) => o.day === today - 1 - streak)) streak++;
  return streak >= BULLPEN_REST.maxConsecutiveDays;
}

const threwHeavily = (outings: Outing[], today: number) =>
  outings.some((o) => o.day === today - 1 && o.pitches >= BULLPEN_REST.heavyOuting);

/**
 * 오늘 등판할 수 있는 구원·마무리의 ID를 우선순위대로 돌려준다.
 * 전날 많이 던진 투수는 맨 뒤이고, 나머지는 최근에 적게 던진 투수가 먼저다. 같으면 로스터 순서다.
 */
export function availableBullpen(team: Team, today: number, outingsOf: (pitcherId: string) => Outing[]): string[] {
  const load = (id: string) =>
    outingsOf(id).filter((o) => o.day < today && o.day >= today - BULLPEN_REST.windowDays)
      // 가까운 날의 투구일수록 무겁게 본다
      .reduce((sum, o) => sum + o.pitches / (today - o.day), 0);
  return [...team.relievers, team.closer]
    .filter((p) => !mustRest(outingsOf(p.id), today))
    .map((p, i) => ({ id: p.id, i, tired: Number(threwHeavily(outingsOf(p.id), today)), load: load(p.id) }))
    .sort((a, b) => a.tired - b.tired || a.load - b.load || a.i - b.i)
    .map((p) => p.id);
}
