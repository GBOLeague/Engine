// 박스스코어: 타석 기록에서 파생해 집계한다 (기록은 원본, 통계는 파생).
// v0.1 단순화: 투수 실점은 자책 구분 없이 "해당 타석의 투수"에게 기록한다(승계 주자 책임 구분은 추후).

import type { GameResult } from "./game.ts";
import type { AtBat } from "../model/atBat.ts";
import type { AtBatOutcome } from "../model/play.ts";

export interface BattingLine {
  id: string;
  pa: number;
  ab: number;
  h: number;
  doubles: number;
  triples: number;
  hr: number;
  bb: number;
  hbp: number;
  so: number;
  rbi: number;
  r: number;
  sf: number;
}

export interface PitchingLine {
  id: string;
  outs: number; // 기록한 아웃 수 (이닝 = outs/3)
  h: number;
  r: number;
  bb: number;
  hbp: number;
  so: number;
  hr: number;
  pitches: number;
}

export interface BoxScore {
  batting: { away: BattingLine[]; home: BattingLine[] };
  pitching: { away: PitchingLine[]; home: PitchingLine[] };
}

const HITS: ReadonlySet<AtBatOutcome> = new Set<AtBatOutcome>([
  "SINGLE", "INFIELD_SINGLE", "DOUBLE", "GROUND_RULE_DOUBLE", "TRIPLE", "HOME_RUN", "INSIDE_THE_PARK_HOME_RUN",
]);
const NOT_AT_BAT: ReadonlySet<AtBatOutcome> = new Set<AtBatOutcome>([
  "WALK", "INTENTIONAL_WALK", "HIT_BY_PITCH", "SAC_FLY", "SAC_BUNT", "CATCHER_INTERFERENCE", "INCOMPLETE",
]);

export const isHit = (o: AtBatOutcome) => HITS.has(o);
export const isAtBat = (o: AtBatOutcome) => !NOT_AT_BAT.has(o);

export function deriveBoxScore(g: GameResult): BoxScore {
  const batters = new Map<string, BattingLine>();
  const pitchers = new Map<string, PitchingLine>();
  const order: Record<"away" | "home", { bat: string[]; pit: string[] }> = {
    away: { bat: [], pit: [] },
    home: { bat: [], pit: [] },
  };

  const bat = (id: string, side: "away" | "home"): BattingLine => {
    let l = batters.get(id);
    if (!l) {
      l = { id, pa: 0, ab: 0, h: 0, doubles: 0, triples: 0, hr: 0, bb: 0, hbp: 0, so: 0, rbi: 0, r: 0, sf: 0 };
      batters.set(id, l);
      order[side].bat.push(id);
    }
    return l;
  };
  const pit = (id: string, side: "away" | "home"): PitchingLine => {
    let l = pitchers.get(id);
    if (!l) {
      l = { id, outs: 0, h: 0, r: 0, bb: 0, hbp: 0, so: 0, hr: 0, pitches: 0 };
      pitchers.set(id, l);
      order[side].pit.push(id);
    }
    return l;
  };

  for (const ab of g.atBats as AtBat[]) {
    const batSide = ab.halfInningNo % 2 === 1 ? "away" : "home";
    const fieldSide = batSide === "away" ? "home" : "away";
    const o = ab.result.outcome;
    const b = bat(ab.batterId, batSide);
    const lastPitcherId = ab.pitches.at(-1)?.pitcherId ?? ab.pitcherId;
    const p = pit(lastPitcherId, fieldSide);

    for (const pitch of ab.pitches) pit(pitch.pitcherId ?? ab.pitcherId, fieldSide).pitches++;

    if (o !== "INCOMPLETE") b.pa++;
    if (isAtBat(o)) b.ab++;
    if (isHit(o)) {
      b.h++;
      p.h++;
      if (o === "DOUBLE" || o === "GROUND_RULE_DOUBLE") b.doubles++;
      if (o === "TRIPLE") b.triples++;
      if (o === "HOME_RUN" || o === "INSIDE_THE_PARK_HOME_RUN") {
        b.hr++;
        p.hr++;
      }
    }
    if (o === "WALK" || o === "INTENTIONAL_WALK") {
      b.bb++;
      p.bb++;
    }
    if (o === "HIT_BY_PITCH") {
      b.hbp++;
      p.hbp++;
    }
    if (o === "STRIKEOUT" || o === "STRIKEOUT_REACHED") {
      b.so++;
      p.so++;
    }
    if (o === "SAC_FLY") b.sf++;
    b.rbi += ab.result.rbi;

    const moves = [...ab.events.flatMap((e) => e.runnerMoves), ...ab.result.runnerMoves];
    for (const m of moves) {
      if (m.to === "HOME") {
        bat(m.runnerId, batSide).r++;
        p.r++;
      }
    }
    p.outs += ab.events.reduce((n, e) => n + e.outsAdded, 0) + ab.result.outsAdded;
  }

  const pick = <T>(m: Map<string, T>, ids: string[]) => ids.map((id) => m.get(id)!);
  return {
    batting: { away: pick(batters, order.away.bat), home: pick(batters, order.home.bat) },
    pitching: { away: pick(pitchers, order.away.pit), home: pick(pitchers, order.home.pit) },
  };
}
