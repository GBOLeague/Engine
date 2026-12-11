// 주자 상태와 진루 계산. 결과는 항상 RunnerMove 목록(누가, 어디서, 어디로, 왜)으로 만든다.

import type { Rng } from "./rng.ts";
import type { PlayerId } from "../model/base.ts";
import type { RunnerCause, RunnerMove } from "../model/play.ts";

export interface Runners {
  first: PlayerId | null;
  second: PlayerId | null;
  third: PlayerId | null;
}

export const EMPTY_RUNNERS: Runners = { first: null, second: null, third: null };

export type BaseNo = 1 | 2 | 3;

export const occupant = (r: Runners, b: BaseNo): PlayerId | null =>
  b === 1 ? r.first : b === 2 ? r.second : r.third;

export const mv = (
  runnerId: PlayerId,
  from: RunnerMove["from"],
  to: RunnerMove["to"],
  cause: RunnerCause,
): RunnerMove => ({ runnerId, from, to, cause });

/** 타자가 1루를 채우므로 연쇄적으로 밀려나는 강제 진루 여부 */
export function forcedFlags(r: Runners) {
  const first = r.first !== null;
  const second = first && r.second !== null;
  const third = second && r.third !== null;
  return { first, second, third };
}

/** 이동을 반영한 새 주자 상태와 득점한 주자 목록 */
export function applyMoves(r: Runners, moves: RunnerMove[]): { runners: Runners; scored: PlayerId[] } {
  const next: Runners = { ...r };
  const scored: PlayerId[] = [];
  for (const m of moves) {
    if (m.from === 1) next.first = null;
    else if (m.from === 2) next.second = null;
    else if (m.from === 3) next.third = null;
  }
  for (const m of moves) {
    if (m.to === "HOME") scored.push(m.runnerId);
    else if (m.to === 1) next.first = m.runnerId;
    else if (m.to === 2) next.second = m.runnerId;
    else if (m.to === 3) next.third = m.runnerId;
  }
  return { runners: next, scored };
}

export const countRuns = (moves: RunnerMove[]) => moves.filter((m) => m.to === "HOME").length;
export const countOuts = (moves: RunnerMove[]) => moves.filter((m) => m.to === "OUT").length;

/**
 * 타자 이외 주자의 진루. 강제 진루는 반드시 하고, 강제가 아닌 3루·2루 주자는 확률로 한 베이스 더 간다.
 * 볼넷·사구는 확률 0으로 강제 진루만 일어난다.
 */
export function advanceForced(
  r: Runners,
  cause: RunnerCause,
  p: { third: number; second: number },
  rng: Rng,
): RunnerMove[] {
  const f = forcedFlags(r);
  const moves: RunnerMove[] = [];
  let thirdFree = true;
  if (r.third) {
    if (f.third || rng.chance(p.third)) moves.push(mv(r.third, 3, "HOME", cause));
    else thirdFree = false;
  }
  if (r.second) {
    if (f.second || (thirdFree && rng.chance(p.second))) moves.push(mv(r.second, 2, 3, cause));
  }
  if (r.first) moves.push(mv(r.first, 1, 2, cause)); // 타자가 1루를 채우므로 항상 강제
  return moves;
}

/** 볼넷·몸에 맞는 공: 타자 1루, 강제 진루. 만루면 밀어내기 1타점. */
export function walkMoves(r: Runners, batterId: PlayerId, rng: Rng): { moves: RunnerMove[]; rbi: number } {
  const moves = advanceForced(r, "FORCED", { third: 0, second: 0 }, rng);
  moves.push(mv(batterId, "BATTER", 1, "FORCED"));
  return { moves, rbi: forcedFlags(r).third ? 1 : 0 };
}

export type HitKind = "SINGLE" | "INFIELD_SINGLE" | "DOUBLE" | "TRIPLE" | "HOME_RUN";

const MIN_ADVANCE: Record<HitKind, number> = { SINGLE: 1, INFIELD_SINGLE: 1, DOUBLE: 2, TRIPLE: 3, HOME_RUN: 4 };

function extraAdvanceProb(kind: HitKind, from: BaseNo, outs: number): number {
  const two = outs === 2;
  if (kind === "SINGLE") {
    if (from === 2) return two ? 0.88 : 0.62;
    if (from === 1) return two ? 0.45 : 0.33;
  } else if (kind === "INFIELD_SINGLE") {
    if (from === 2) return two ? 0.5 : 0.12;
    if (from === 1) return 0.05;
  } else if (kind === "DOUBLE" && from === 1) {
    return two ? 0.6 : 0.4;
  }
  return 0;
}

/** 안타류의 진루. 앞선 주자부터 처리해 같은 베이스에 겹치지 않게 한다. */
export function hitMoves(kind: HitKind, batterId: PlayerId, r: Runners, outs: number, rng: Rng): RunnerMove[] {
  const n = MIN_ADVANCE[kind];
  const moves: RunnerMove[] = [];
  const taken = new Set<number>();
  for (const pos of [3, 2, 1] as const) {
    const id = occupant(r, pos);
    if (!id) continue;
    let target = pos + n;
    if (target < 4 && rng.chance(extraAdvanceProb(kind, pos, outs))) target += 1;
    target = Math.min(target, 4);
    while (target < 4 && taken.has(target)) target--;
    if (target <= pos) {
      taken.add(pos); // 제자리 (겹침 방지용 방어 코드)
      continue;
    }
    moves.push(mv(id, pos, target >= 4 ? "HOME" : (target as BaseNo), "HIT"));
    taken.add(target);
  }
  moves.push(mv(batterId, "BATTER", kind === "HOME_RUN" ? "HOME" : (n as BaseNo), "HIT"));
  return moves;
}
