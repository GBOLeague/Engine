// 인플레이 타구의 결과 결정: 타구(방향·발사각·속도)에서 안타/아웃/실책과 주자 이동을 만든다.
// 번트는 resolveBunt가 처리한다. 낫아웃·인정 2루타·장내 홈런·삼중살은 아직 생성하지 않는다.

import type { Rng } from "./rng.ts";
import { classifyBattedBall } from "../model/battedBall.ts";
import type { BattedBall } from "../model/battedBall.ts";
import type { FielderPosition, PlayerId } from "../model/base.ts";
import type { AtBatOutcome, RunnerMove } from "../model/play.ts";
import type { Batter } from "./types.ts";
import { advanceForced, countOuts, countRuns, forcedFlags, hitMoves, mv } from "./runners.ts";
import type { HitKind, Runners } from "./runners.ts";

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export interface InPlayInput {
  bb: BattedBall;
  batter: Batter;
  runners: Runners;
  outs: 0 | 1 | 2;
  /** 수비하는 팀 타순 수비 능력치 평균 */
  defenseAvg: number;
  /** 수비 위치별 수비 능력치. 없으면 defenseAvg를 모든 위치에 쓴다 */
  defenseAt?: (pos: FielderPosition) => number;
  /** 번트 타구일 때 의도: 희생번트 시도(SAC) 또는 안타를 노린 번트(HIT) */
  buntIntent?: "SAC" | "HIT";
}

export interface InPlayResolution {
  outcome: AtBatOutcome;
  fielder: FielderPosition;
  spectacular: boolean;
  error: boolean;
  runnerMoves: RunnerMove[];
  outsAdded: number;
  rbi: number;
  fieldingSequence?: FielderPosition[];
  homeRunDistanceM?: number;
}

/** 타구 비거리 추정(m). 공기 저항을 단순 보정한 포물선. */
export function estimateDistance(bb: BattedBall): number {
  const theta = (bb.launchAngleDeg * Math.PI) / 180;
  if (theta <= 0) return 0;
  const v = bb.exitSpeedKmh / 3.6;
  return (v * v * Math.sin(2 * theta) * 0.72) / 9.81;
}

/** 방향에 따른 펜스 거리(m): 좌우 폴 99m, 중앙 122m */
export const fenceDistance = (directionDeg: number) => 100 + 23 * (1 - Math.min(Math.abs(directionDeg), 45) / 45);

function infieldFielder(dir: number, rng: Rng): FielderPosition {
  if (dir < -28) return 5;
  if (dir < -8) return rng.chance(0.7) ? 6 : 5;
  if (dir <= 8) return rng.weighted<FielderPosition>([{ value: 6, weight: 45 }, { value: 4, weight: 45 }, { value: 1, weight: 10 }]);
  if (dir <= 28) return rng.chance(0.7) ? 4 : 3;
  return 3;
}

const outfielder = (dir: number): FielderPosition => (dir < -14 ? 7 : dir > 14 ? 9 : 8);

interface Built {
  outcome: AtBatOutcome;
  moves: RunnerMove[];
  rbiRaw: number;
  fielder: FielderPosition;
  error?: boolean;
  spectacular?: boolean;
  sequence?: FielderPosition[];
  hrDistance?: number;
}

/** 아웃 처리 순서(대략): 땅볼 아웃은 야수→1루, 병살은 포지션별 전형적인 경로 */
function groundSequence(fielder: FielderPosition): FielderPosition[] {
  return fielder === 3 ? [3] : [fielder, 3];
}
const DP_SEQUENCE: Record<number, FielderPosition[]> = {
  1: [1, 6, 3], 2: [2, 4, 3], 3: [3, 6, 3], 4: [4, 6, 3], 5: [5, 4, 3], 6: [6, 4, 3],
};

/** 3아웃이 되면 그 플레이에서 주자는 진루·득점하지 않는다 (아웃과 타자 이동만 남긴다). */
function finalize(outsBefore: number, b: Built): InPlayResolution {
  let moves = b.moves;
  let rbi = b.rbiRaw;
  if (outsBefore + countOuts(moves) >= 3) {
    moves = moves.filter((m) => m.to === "OUT" || m.from === "BATTER");
    rbi = 0;
  }
  rbi = Math.min(rbi, countRuns(moves));
  return {
    outcome: b.outcome,
    fielder: b.fielder,
    spectacular: b.spectacular ?? false,
    error: b.error ?? false,
    runnerMoves: moves,
    outsAdded: countOuts(moves),
    rbi,
    ...(b.sequence ? { fieldingSequence: b.sequence } : {}),
    ...(b.hrDistance !== undefined ? { homeRunDistanceM: b.hrDistance } : {}),
  };
}

export function resolveInPlay(a: InPlayInput, rng: Rng): InPlayResolution {
  const { bb, batter, runners, outs } = a;
  const bid: PlayerId = batter.id;
  const kind = classifyBattedBall(bb);
  const dist = estimateDistance(bb);
  const fence = fenceDistance(bb.directionDeg);
  const defOf = (pos: FielderPosition) => a.defenseAt?.(pos) ?? a.defenseAvg;
  // 타구를 처리할 야수가 정해지면 그 야수의 수비 능력치로 아래 두 값을 정한다
  let defAdj = 0;
  let errorChance = 0.02;
  const setResponsible = (pos: FielderPosition) => {
    defAdj = (defOf(pos) - 50) * 0.002;
    errorChance = clamp(0.02 - (defOf(pos) - 50) * 0.0002, 0.003, 0.05);
    return pos;
  };
  const speedAdj = (batter.abilities.speed - 50) * 0.001;
  const dir = bb.directionDeg;

  const hit = (k: HitKind, fielder: FielderPosition, extra: Partial<Built> = {}): InPlayResolution => {
    const moves = hitMoves(k, bid, runners, outs, rng);
    const outcome: AtBatOutcome = k;
    return finalize(outs, { outcome, moves, rbiRaw: countRuns(moves), fielder, ...extra });
  };

  const errorPlay = (fielder: FielderPosition): InPlayResolution => {
    const moves = advanceForced(runners, "ERROR", { third: 0.6, second: 0.4 }, rng);
    moves.push(mv(bid, "BATTER", 1, "ERROR"));
    return finalize(outs, { outcome: "ERROR", moves, rbiRaw: 0, fielder, error: true });
  };
  // 펜스 바로 앞까지 날아간 장타: 가끔 펜스를 직접 넘는 인정 2루타(모든 주자 2베이스 안전 진루)가 된다.
  const deepHit = (fielder: FielderPosition): InPlayResolution => {
    if (dist >= fence - 12 && rng.chance(0.15)) {
      const moves: RunnerMove[] = [];
      for (const pos of [3, 2, 1] as const) {
        const id = pos === 1 ? runners.first : pos === 2 ? runners.second : runners.third;
        if (id) moves.push(mv(id, pos, pos + 2 >= 4 ? "HOME" : ((pos + 2) as 2 | 3), "AWARDED"));
      }
      moves.push(mv(bid, "BATTER", 2, "AWARDED"));
      return finalize(outs, { outcome: "GROUND_RULE_DOUBLE", moves, rbiRaw: countRuns(moves), fielder });
    }
    return hit("DOUBLE", fielder);
  };
  // 빠른 타자의 깊은 장타: 아주 드물게 장내 홈런
  const deepTriple = (fielder: FielderPosition): InPlayResolution => {
    if (rng.chance(clamp(0.03 + speedAdj * 3, 0.005, 0.1))) {
      const moves = hitMoves("HOME_RUN", bid, runners, outs, rng);
      return finalize(outs, { outcome: "INSIDE_THE_PARK_HOME_RUN", moves, rbiRaw: countRuns(moves), fielder });
    }
    return hit("TRIPLE", fielder);
  };

  if (bb.isBunt) return resolveBunt(a, rng);

  // ── 홈런 ──
  if ((kind === "LINE_DRIVE" || kind === "FLY_BALL") && bb.launchAngleDeg >= 15 && dist >= fence) {
    return hit("HOME_RUN", outfielder(dir), { hrDistance: Math.round(dist) });
  }

  // ── 땅볼 ──
  if (kind === "GROUNDBALL") {
    const resp = setResponsible(infieldFielder(dir, rng));
    const pHit = clamp(0.2 + (bb.exitSpeedKmh - 125) * 0.0016 + speedAdj - defAdj, 0.04, 0.6);
    if (rng.chance(pHit)) {
      if (Math.abs(dir) > 38 && bb.exitSpeedKmh > 115 && rng.chance(0.12)) return hit("DOUBLE", outfielder(dir));
      if (rng.chance(0.28)) return hit("INFIELD_SINGLE", resp);
      return hit("SINGLE", outfielder(dir));
    }
    const fielder = resp;
    if (rng.chance(errorChance)) return errorPlay(fielder);
    const f = forcedFlags(runners);
    const roll = rng.next();

    // 삼중살: 무사 1·2루(또는 만루)의 땅볼을 3루→2루→1루로 연결
    if (outs === 0 && runners.first && runners.second && rng.chance(0.0025)) {
      const moves: RunnerMove[] = [
        mv(bid, "BATTER", "OUT", "FORCE_OUT"), mv(runners.first, 1, "OUT", "FORCE_OUT"), mv(runners.second, 2, "OUT", "FORCE_OUT"),
      ];
      return finalize(outs, { outcome: "TRIPLE_PLAY", moves, rbiRaw: 0, fielder: 5, sequence: [5, 4, 3] });
    }

    // 병살: 1루 주자가 있고 2아웃 미만
    if (runners.first && outs < 2 && roll < 0.36) {
      const moves: RunnerMove[] = [mv(bid, "BATTER", "OUT", "FORCE_OUT"), mv(runners.first, 1, "OUT", "FORCE_OUT")];
      if (runners.second) moves.push(mv(runners.second, 2, 3, "BATTED_BALL"));
      if (runners.third && f.third) moves.push(mv(runners.third, 3, "HOME", "BATTED_BALL"));
      return finalize(outs, {
        outcome: "GROUNDOUT_DOUBLE_PLAY", moves, rbiRaw: 0, fielder,
        sequence: DP_SEQUENCE[fielder] ?? [fielder, 4, 3],
      });
    }

    // 야수선택: 선행 강제 주자를 아웃시키고 타자는 출루
    if (runners.first && roll < 0.62) {
      const lead = f.third ? 3 : f.second ? 2 : 1;
      const leadId = lead === 3 ? runners.third! : lead === 2 ? runners.second! : runners.first;
      const moves: RunnerMove[] = [mv(leadId, lead, "OUT", "FORCE_OUT")];
      // 선행 주자 뒤의 강제 주자는 한 베이스씩 진루
      if (lead === 3 && runners.second) moves.push(mv(runners.second, 2, 3, "FIELDERS_CHOICE"));
      if (lead >= 2 && runners.first) moves.push(mv(runners.first, 1, 2, "FIELDERS_CHOICE"));
      if (lead === 1 && runners.third && outs < 2 && rng.chance(0.55)) moves.push(mv(runners.third, 3, "HOME", "FIELDERS_CHOICE"));
      moves.push(mv(bid, "BATTER", 1, "FIELDERS_CHOICE"));
      return finalize(outs, {
        outcome: "FIELDERS_CHOICE", moves, rbiRaw: countRuns(moves), fielder,
        sequence: lead === 3 ? [fielder, 2] : lead === 2 ? [fielder, 5] : [fielder, fielder === 4 ? 6 : 4],
      });
    }

    // 일반 땅볼 아웃
    const moves = advanceForced(runners, "BATTED_BALL", outs < 2 ? { third: 0.5, second: 0.3 } : { third: 0, second: 0 }, rng);
    moves.push(mv(bid, "BATTER", "OUT", "FORCE_OUT"));
    return finalize(outs, {
      outcome: "GROUNDOUT", moves, rbiRaw: countRuns(moves), fielder, sequence: groundSequence(fielder),
      spectacular: pHit >= 0.3 && rng.chance(0.2), // 안타가 될 만한 어려운 타구를 잡았을 때만
    });
  }

  // ── 라인드라이브 ──
  if (kind === "LINE_DRIVE") {
    const resp = setResponsible(dist < 50 ? infieldFielder(dir, rng) : outfielder(dir));
    const pHit = clamp(0.565 + (bb.exitSpeedKmh - 135) * 0.004 - defAdj, 0.3, 0.88);
    if (rng.chance(pHit)) {
      if (dist >= fence - 10) {
        const triple = clamp(0.28 + speedAdj * 3, 0.03, 0.4);
        const r = rng.next();
        if (r < 0.7) return deepHit(outfielder(dir));
        if (r < 0.7 + triple) return deepTriple(outfielder(dir));
        return hit("SINGLE", outfielder(dir));
      }
      if (dist >= 62 && rng.chance(0.45)) return hit("DOUBLE", outfielder(dir));
      return hit("SINGLE", outfielder(dir));
    }
    const fielder = resp;
    if (rng.chance(errorChance / 2)) return errorPlay(fielder);
    if (outs === 0 && runners.first && runners.second && dist < 50 && rng.chance(0.004)) {
      const moves = [
        mv(bid, "BATTER", "OUT", "BATTED_BALL"), mv(runners.first, 1, "OUT", "DOUBLED_OFF"), mv(runners.second, 2, "OUT", "DOUBLED_OFF"),
      ];
      return finalize(outs, { outcome: "TRIPLE_PLAY", moves, rbiRaw: 0, fielder, sequence: [fielder, 6, 3] });
    }
    if (runners.first && outs < 2 && rng.chance(0.1)) {
      const moves = [mv(bid, "BATTER", "OUT", "BATTED_BALL"), mv(runners.first, 1, "OUT", "DOUBLED_OFF")];
      return finalize(outs, { outcome: "LINEOUT_DOUBLE_PLAY", moves, rbiRaw: 0, fielder, sequence: [fielder, 3] });
    }
    return finalize(outs, {
      outcome: "LINEOUT", moves: [mv(bid, "BATTER", "OUT", "BATTED_BALL")], rbiRaw: 0, fielder,
      spectacular: pHit >= 0.6 && rng.chance(0.2),
    });
  }

  // ── 뜬공 ──
  if (kind === "FLY_BALL") {
    const resp = setResponsible(dist < 45 ? infieldFielder(dir, rng) : outfielder(dir));
    const pHit = clamp(
      (dist < 50 ? 0.03 : dist < 85 ? 0.26 + (bb.exitSpeedKmh - 130) * 0.001 : dist < fence - 5 ? 0.45 : 0.85) - defAdj,
      0.01, 0.95,
    );
    if (rng.chance(pHit)) {
      if (dist < 75) return hit("SINGLE", outfielder(dir));
      if (dist < fence - 10) return hit(rng.chance(0.4) ? "SINGLE" : "DOUBLE", outfielder(dir));
      const triple = clamp(0.3 + speedAdj * 3, 0.03, 0.4);
      const r = rng.next();
      if (r < 0.7) return deepHit(outfielder(dir));
      if (r < 0.7 + triple) return deepTriple(outfielder(dir));
      return hit("SINGLE", outfielder(dir));
    }
    const fielder = resp;
    if (rng.chance(errorChance / 2)) return errorPlay(fielder);
    // 희생플라이
    if (runners.third && outs < 2 && dist >= 55 && rng.chance(0.9)) {
      const moves = [mv(bid, "BATTER", "OUT", "SACRIFICE"), mv(runners.third, 3, "HOME", "TAG_UP")];
      if (runners.second && dist > 75 && rng.chance(0.3)) moves.push(mv(runners.second, 2, 3, "TAG_UP"));
      return finalize(outs, { outcome: "SAC_FLY", moves, rbiRaw: 1, fielder });
    }
    const moves = [mv(bid, "BATTER", "OUT", "BATTED_BALL")];
    if (outs < 2 && runners.second && !runners.third && dist > 80 && rng.chance(0.25)) {
      moves.push(mv(runners.second, 2, 3, "TAG_UP"));
    }
    return finalize(outs, {
      outcome: "FLYOUT", moves, rbiRaw: 0, fielder, spectacular: pHit >= 0.4 && rng.chance(0.2),
    });
  }

  // ── 팝업 ──
  const fielder: FielderPosition = setResponsible(rng.chance(0.2) ? 2 : infieldFielder(dir, rng));
  if (rng.chance(errorChance)) return errorPlay(fielder);
  const infieldFly = outs < 2 && runners.first !== null && runners.second !== null;
  return finalize(outs, {
    outcome: infieldFly ? "INFIELD_FLY_OUT" : "POPOUT",
    moves: [mv(bid, "BATTER", "OUT", "BATTED_BALL")], rbiRaw: 0, fielder,
  });
}

/** 희생번트로 진루가 가능한 주자 배치: 1루 주자가 밀려갈 수 있거나, 3루가 비어 있는 2루 주자가 있을 때 */
export function canSacrifice(r: Runners, outs: number): boolean {
  if (outs >= 2) return false;
  return (r.first !== null && !(r.second && r.third)) || (r.second !== null && r.third === null);
}

const BUNT_FIELDERS = [
  { value: 1 as FielderPosition, weight: 25 }, { value: 2 as FielderPosition, weight: 12 },
  { value: 3 as FielderPosition, weight: 18 }, { value: 5 as FielderPosition, weight: 30 },
  { value: 4 as FielderPosition, weight: 10 }, { value: 6 as FielderPosition, weight: 5 },
];

/**
 * 번트 타구의 결과: 희생번트, 번트안타(내야안타), 번트 야수선택, 번트 실책, 번트 땅볼 아웃, 번트 팝업.
 * 번트 타구는 인플레이 타구가 느리기 때문에 타구 속도·발사각보다 의도와 타자의 주력·팀 수비로 결과를 가른다.
 */
function resolveBunt(a: InPlayInput, rng: Rng): InPlayResolution {
  const { bb, batter, runners, outs } = a;
  const bid = batter.id;
  const intent = a.buntIntent ?? "HIT";
  const fielder = rng.weighted(BUNT_FIELDERS);
  const fieldDef = a.defenseAt?.(fielder) ?? a.defenseAvg;
  const defAdj = (fieldDef - 50) * 0.002;

  // 번트 팝업: 포구되면 타자 아웃
  if (classifyBattedBall(bb) === "POP_UP") {
    return finalize(outs, {
      outcome: "POPOUT", moves: [mv(bid, "BATTER", "OUT", "BATTED_BALL")], rbiRaw: 0,
      fielder: fielder === 3 ? 1 : fielder,
    });
  }

  const speedFactor = (batter.abilities.speed - 50) * 0.006;
  const pHit = clamp((intent === "HIT" ? 0.3 : 0.1) + speedFactor - defAdj, 0.03, 0.6);
  if (rng.chance(pHit)) {
    const moves = hitMoves("INFIELD_SINGLE", bid, runners, outs, rng);
    return finalize(outs, { outcome: "INFIELD_SINGLE", moves, rbiRaw: countRuns(moves), fielder: fielder === 2 ? 1 : fielder });
  }
  if (rng.chance(clamp(0.05 - (fieldDef - 50) * 0.0004, 0.01, 0.1))) {
    const moves = advanceForced(runners, "ERROR", { third: 0.6, second: 0.4 }, rng);
    moves.push(mv(bid, "BATTER", 1, "ERROR"));
    return finalize(outs, { outcome: "ERROR", moves, rbiRaw: 0, fielder, error: true });
  }

  // 희생번트 상황: 대개 성공하지만 가끔 선행 주자가 포스 아웃된다 (번트 야수선택)
  if (intent === "SAC" && canSacrifice(runners, outs)) {
    if (runners.first && rng.chance(0.1)) {
      // 포스 아웃이 가능한 것은 1루 주자가 있을 때뿐이다
      const f = forcedFlags(runners);
      const lead = f.second ? 2 : 1; // 번트 상황에서 3루는 강제 주자가 아니다
      const leadId = lead === 2 ? runners.second! : runners.first;
      const moves: RunnerMove[] = [mv(leadId, lead, "OUT", "FORCE_OUT")];
      if (lead === 2) moves.push(mv(runners.first, 1, 2, "FIELDERS_CHOICE"));
      moves.push(mv(bid, "BATTER", 1, "FIELDERS_CHOICE"));
      return finalize(outs, {
        outcome: "FIELDERS_CHOICE", moves, rbiRaw: 0, fielder,
        sequence: lead === 2 ? [fielder, 5] : [fielder, 4],
      });
    }
    const moves: RunnerMove[] = [];
    let secondFree = runners.second === null;
    if (runners.second && runners.third === null) {
      moves.push(mv(runners.second, 2, 3, "SACRIFICE"));
      secondFree = true;
    }
    if (runners.first && secondFree) moves.push(mv(runners.first, 1, 2, "SACRIFICE"));
    moves.push(mv(bid, "BATTER", "OUT", "SACRIFICE"));
    return finalize(outs, { outcome: "SAC_BUNT", moves, rbiRaw: 0, fielder, sequence: groundSequence(fielder) });
  }

  // 그 밖의 번트 땅볼 아웃: 주자는 진루하지 못한다
  return finalize(outs, {
    outcome: "GROUNDOUT", moves: [mv(bid, "BATTER", "OUT", "BATTED_BALL")], rbiRaw: 0, fielder,
    sequence: groundSequence(fielder),
  });
}
