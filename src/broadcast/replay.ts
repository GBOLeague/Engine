// 문자중계 재생: 저장된 타석 기록을 시간 순서의 장면(Frame)으로 바꾼다.
// 장면의 상태(카운트·아웃·주자·점수)는 기록에서만 만들며, 화면은 경과 시간까지의 장면만 보여 준다.

import { eventText, movesText, pitchText, resultText } from "../engine/format.ts";
import { applyMoves, countRuns, EMPTY_RUNNERS } from "../engine/runners.ts";
import type { Runners } from "../engine/runners.ts";
import type { AtBat, Pitch } from "../model/atBat.ts";
import type { HalfInning, PlayerId } from "../model/base.ts";
import { nextCount } from "../model/validateAtBat.ts";

/** 타자 소개는 첫 투구보다 이만큼 먼저, 타석 결과는 마지막 투구보다 이만큼 뒤에 보여 준다 (투구 간격은 3초 이상) */
const INTRO_LEAD_MS = 2500;
const RESULT_DELAY_MS = 2000;

export interface LiveState {
  inning: number;
  half: HalfInning;
  balls: number;
  strikes: number;
  outs: number;
  runners: Runners;
  score: { away: number; home: number };
  /** 지금까지의 이닝별 득점 */
  line: { away: number[]; home: number[] };
  batterId: PlayerId | null;
  pitcherId: PlayerId | null;
  /** 현재 타석의 투구 (위치 표시용) */
  atBatPitches: Pitch[];
  /** 현재 투수의 투구 수 */
  pitcherPitches: number;
}

export type EntryKind = "half" | "batter" | "pitch" | "event" | "result" | "end";

export interface Frame {
  t: number;
  inning: number;
  half: HalfInning;
  atBatNo: number;
  kind: EntryKind;
  text: string;
  /** 주자 이동 등 덧붙이는 설명 */
  detail?: string;
  state: LiveState;
}

export const halfLabel = (inning: number, half: HalfInning) => `${inning}회${half === "TOP" ? "초" : "말"}`;

export function buildFrames(atBats: AtBat[], names: Map<string, string>, durationMs: number): Frame[] {
  const nm = (id: string) => names.get(id) ?? id;
  const frames: Frame[] = [];
  const pitchCounts = new Map<string, number>();
  const s: LiveState = {
    inning: 1, half: "TOP", balls: 0, strikes: 0, outs: 0, runners: { ...EMPTY_RUNNERS },
    score: { away: 0, home: 0 }, line: { away: [], home: [] }, batterId: null, pitcherId: null,
    atBatPitches: [], pitcherPitches: 0,
  };
  let halfNo = 0;
  let clock = 0;
  let atBatNo = 0;

  const push = (t: number, kind: EntryKind, text: string, detail?: string) => {
    clock = Math.max(clock, t); // 시간은 뒤로 가지 않는다
    frames.push({
      t: clock, inning: s.inning, half: s.half, atBatNo, kind, text, ...(detail ? { detail } : {}),
      state: {
        ...s, runners: { ...s.runners }, score: { ...s.score },
        line: { away: [...s.line.away], home: [...s.line.home] }, atBatPitches: [...s.atBatPitches],
      },
    });
  };
  const apply = (moves: AtBat["result"]["runnerMoves"], outsAdded: number) => {
    s.runners = applyMoves(s.runners, moves).runners;
    s.outs += outsAdded;
    const runs = countRuns(moves);
    const side = s.half === "TOP" ? "away" : "home";
    s.score[side] += runs;
    s.line[side][s.inning - 1] += runs;
  };
  const usePitcher = (id: string) => {
    s.pitcherId = id;
    s.pitcherPitches = pitchCounts.get(id) ?? 0;
  };

  for (const ab of atBats) {
    atBatNo = ab.atBatNo;
    const first = ab.pitches[0];
    const introAt = (first?.offsetMs ?? clock) - INTRO_LEAD_MS;
    const changes = ab.events.filter((e) => e.type === "PITCHING_CHANGE" && e.afterPitchNo === 0);

    if (ab.halfInningNo !== halfNo) {
      halfNo = ab.halfInningNo;
      s.inning = Math.ceil(halfNo / 2);
      s.half = halfNo % 2 === 1 ? "TOP" : "BOTTOM";
      Object.assign(s, { balls: 0, strikes: 0, outs: 0, runners: { ...EMPTY_RUNNERS }, atBatPitches: [], batterId: null });
      s.line[s.half === "TOP" ? "away" : "home"][s.inning - 1] = 0;
      push(changes[0]?.offsetMs ?? introAt, "half", `${halfLabel(s.inning, s.half)} 시작`);
    }
    for (const c of changes) {
      usePitcher(c.playerId!);
      push(c.offsetMs, "event", `투수 교체: ${nm(c.replacedPlayerId!)} → ${nm(c.playerId!)}`);
    }

    s.batterId = ab.batterId;
    usePitcher(ab.pitcherId);
    Object.assign(s, { balls: 0, strikes: 0, atBatPitches: [] });
    push(introAt, "batter", `타자 ${nm(ab.batterId)}`);

    ab.pitches.forEach((p, i) => {
      const pitcher = p.pitcherId ?? ab.pitcherId;
      pitchCounts.set(pitcher, (pitchCounts.get(pitcher) ?? 0) + 1);
      usePitcher(pitcher);
      s.atBatPitches = [...s.atBatPitches, p];
      const next = nextCount(p.situation.balls, p.situation.strikes, p.result, p.battedBall?.isBunt ?? false);
      // 타석이 끝나는 투구는 카운트를 올리지 않는다 (결과 장면에서 보여 준다)
      const last = i === ab.pitches.length - 1 && ab.result.outcome !== "INCOMPLETE";
      if (next && !last) Object.assign(s, next);
      push(p.offsetMs, "pitch", pitchText(p, i + 1));

      if (last) {
        apply(ab.result.runnerMoves, ab.result.outsAdded);
        push(p.offsetMs + RESULT_DELAY_MS, "result", `${nm(ab.batterId)}: ${resultText(ab)}`, movesText(ab, names));
      }
      for (const e of ab.events) {
        if (e.type === "PITCHING_CHANGE" || e.afterPitchNo !== p.pitchNo) continue;
        apply(e.runnerMoves, e.outsAdded);
        push(e.offsetMs, "event", eventText(e, names));
      }
    });
  }

  s.atBatPitches = [];
  s.batterId = null;
  push(durationMs, "end", "경기 종료");
  return frames;
}

/** 경과 시간까지 보여 줄 장면 수 */
export function visibleCount(frames: Frame[], elapsedMs: number): number {
  let lo = 0, hi = frames.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= elapsedMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
