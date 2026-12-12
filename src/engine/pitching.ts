// 투구 하나의 시뮬레이션.
// 모든 무작위는 전달받은 rng(해당 투구의 파생 시드)에서만 뽑는다.
// 투구 직전 상황(카운트)과 선수 능력치, 투수 피로도가 같으면 같은 투구가 재현된다.

import type { Rng } from "./rng.ts";
import type { BattedBall } from "../model/battedBall.ts";
import type { PitchLocation, PitchResult, PitchType } from "../model/atBat.ts";
import type { Batter, Pitcher } from "./types.ts";

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** 직구 계열은 구속·구위, 나머지는 변화구 능력치가 영향을 준다. */
const FASTBALL_FAMILY: ReadonlySet<PitchType> = new Set<PitchType>(["FOUR_SEAM", "TWO_SEAM", "SINKER", "CUTTER"]);

/** 직구(포심) 대비 구속 차이(km/h) */
const SPEED_OFFSET: Record<PitchType, number> = {
  FOUR_SEAM: 0, TWO_SEAM: -2, SINKER: -3, CUTTER: -6,
  SLIDER: -11, SWEEPER: -15, CURVE: -23, CHANGEUP: -13, FORKBALL: -10, KNUCKLEBALL: -48,
};

export const PLATE_HALF_WIDTH_CM = 21.5;
export const ZONE_BOTTOM_CM = 45;
export const ZONE_TOP_CM = 105;

export const isInZone = (loc: PitchLocation) =>
  Math.abs(loc.x) <= PLATE_HALF_WIDTH_CM && loc.z >= ZONE_BOTTOM_CM && loc.z <= ZONE_TOP_CM;

/** 투구 수가 많을수록 능력이 떨어지는 비율 (0~0.15) */
export function fatigueFactor(pitcher: Pitcher, pitchCount: number): number {
  const threshold = 55 + (pitcher.abilities.stamina - 50) * 0.5;
  return clamp((pitchCount - threshold) / 250, 0, 0.15);
}

/**
 * 능력치 1점(50 기준)이 결과에 주는 영향. 4단계 검증(npm run verify -- --sensitivity)으로 맞춘 값이다.
 * whiff는 컨택 확률 감소, exit는 타구 속도(km/h), launch는 발사각(도).
 */
export const EFFECT = {
  batterPowerExit: 0.34,
  batterPowerLaunch: 0.04,
  batterContactExit: 0.12,
  stuffWhiffFast: 0.0022,
  velocityWhiffFast: 0.0022,
  breakingWhiff: 0.0034,
  stuffWhiffOff: 0.0008,
  stuffExit: 0.09,
  velocityExitFast: 0.09,
  breakingExitOff: 0.095,
} as const;

/** 타구 속도 평균(km/h)과 존 안·밖 기본 컨택 확률 */
const BASE = { exitKmh: 131.8, contactInZone: 0.888, contactOutZone: 0.6 } as const;

export interface PitchInput {
  pitcher: Pitcher;
  batter: Batter;
  balls: number;
  strikes: number;
  /** 이 투수가 이 경기에서 지금까지 던진 투구 수 */
  pitchCount: number;
  /** 투구 직전 루상 주자 수. 2명 이상이면 제구가 흔들린다(위기관리 능력치가 높을수록 덜 흔들림) */
  runnersOn?: number;
  /** 타자가 번트 자세인지 (2스트라이크 이후에는 번트를 대지 않는다) */
  bunt?: boolean;
}

export interface SimulatedPitch {
  type: PitchType;
  speedKmh: number;
  location: PitchLocation;
  swung: boolean;
  result: PitchResult;
  /** 파울·인플레이일 때 */
  battedBall?: BattedBall;
  /** 번트 자세로 맞이한 투구 */
  buntStance?: true;
}

function pickLocation(inZone: boolean, rng: Rng): PitchLocation {
  if (inZone) {
    return {
      x: Math.round(rng.float(-PLATE_HALF_WIDTH_CM, PLATE_HALF_WIDTH_CM)),
      z: Math.round(rng.float(ZONE_BOTTOM_CM, ZONE_TOP_CM)),
    };
  }
  if (rng.chance(0.5)) {
    const side = rng.chance(0.5) ? -1 : 1;
    return { x: side * Math.round(rng.float(23, 50)), z: Math.round(rng.float(35, 115)) };
  }
  const high = rng.chance(0.45);
  return {
    x: Math.round(rng.float(-30, 30)),
    z: high ? Math.round(rng.float(107, 135)) : Math.round(rng.float(12, 43)),
  };
}

export function simulatePitch(input: PitchInput, rng: Rng): SimulatedPitch {
  const { pitcher, batter, balls, strikes } = input;
  const fat = fatigueFactor(pitcher, input.pitchCount);
  const pa = pitcher.abilities;
  const ba = batter.abilities;
  const velocity = pa.velocity * (1 - fat);
  // 제구는 구속·구위보다 피로에 더 민감하고, 주자가 쌓이면 추가로 흔들린다 (decisions: 임시 보정값)
  const on = input.runnersOn ?? 0;
  const wobble = on >= 2 ? (on === 3 ? 10 : 6) * clamp(1 - (pa.clutch - 50) * 0.015, 0.4, 1.6) : 0;
  const control = Math.max(10, pa.control * (1 - fat * 1.6) - wobble);
  const stuff = pa.stuff * (1 - fat);
  const breaking = pa.breaking * (1 - fat);

  // 구종과 구속
  const type = rng.weighted(pitcher.repertoire.map((e) => ({ value: e.type, weight: e.weight })));
  // 구속은 KBO 감각에 맞춘다: 평균 투수 포심 약 144km/h (150 이상 약 7%), 150 이상은 빠른 편, 155 이상은 극소수, 160은 사실상 없음.
  // 피로는 구속에 절반만 반영한다 (후반에도 구속이 급격히 떨어지지는 않는다).
  const fastball = 142.3 + (pa.velocity * (1 - fat * 0.5) - 50) * 0.40;
  const speedKmh = Math.round(clamp(fastball + SPEED_OFFSET[type] + rng.normal(0, 1.7), 60, 159));

  // 존 안/밖 결정 (카운트에 따라 스트라이크를 던지려는 정도가 달라진다)
  let pZone = 0.463 + (control - 50) * 0.003;
  if (balls === 3) pZone += 0.14;
  else if (balls >= 2 && strikes < 2) pZone += 0.05;
  if (strikes === 2 && balls < 2) pZone -= 0.07;
  const inZone = rng.chance(clamp(pZone, 0.25, 0.75));
  const location = pickLocation(inZone, rng);
  const bunting = input.bunt === true && strikes < 2;
  const stance = bunting ? { buntStance: true as const } : {};

  // 스윙 결정 (번트 자세에서는 존 안 공에 번트를 대고 존 밖 공은 대개 지켜본다)
  let pSwing = inZone
    ? 0.66 + (ba.contact - 50) * 0.001
    : 0.27 - (ba.eye - 50) * 0.004;
  if (strikes === 2) pSwing += inZone ? 0.17 : 0.1;
  if (balls === 3 && strikes < 2) pSwing -= inZone ? 0.12 : 0.1;
  const swung = rng.chance(bunting ? (inZone ? 0.9 : 0.1) : clamp(pSwing, 0.03, 0.97));

  if (!swung) {
    if (inZone) return { type, speedKmh, location, swung, ...stance, result: "STRIKE" };
    // 존 밖 공이 몸에 맞는 경우
    if (rng.chance(0.011)) return { type, speedKmh, location, swung, ...stance, result: "HIT_BY_PITCH" };
    return { type, speedKmh, location, swung, ...stance, result: "BALL" };
  }

  // 컨택 여부
  const isFast = FASTBALL_FAMILY.has(type);
  const stuffEdge = isFast
    ? (stuff - 50) * EFFECT.stuffWhiffFast + (velocity - 50) * EFFECT.velocityWhiffFast
    : (breaking - 50) * EFFECT.breakingWhiff + (stuff - 50) * EFFECT.stuffWhiffOff;
  const pContact = bunting
    ? clamp((inZone ? 0.9 : 0.55) + (ba.contact - 50) * 0.003 - stuffEdge * 0.5, 0.3, 0.97)
    : clamp((inZone ? BASE.contactInZone : BASE.contactOutZone) + (ba.contact - 50) * 0.0035 - stuffEdge, 0.3, 0.97);
  if (!rng.chance(pContact)) return { type, speedKmh, location, swung, ...stance, result: "SWING_MISS" };

  // 파울 / 인플레이
  if (rng.chance(bunting ? 0.28 : 0.5)) {
    const side = rng.chance(0.5) ? -1 : 1;
    if (bunting) {
      return {
        type, speedKmh, location, swung, ...stance, result: "FOUL",
        battedBall: {
          isBunt: true,
          directionDeg: side * Math.round(rng.float(46, 100)),
          launchAngleDeg: Math.round(clamp(rng.normal(8, 22), -30, 75)),
          exitSpeedKmh: Math.round(clamp(rng.normal(40, 10), 15, 80)),
        },
      };
    }
    return {
      type, speedKmh, location, swung, ...stance, result: "FOUL",
      battedBall: {
        isBunt: false,
        directionDeg: side * Math.round(rng.float(46, 150)),
        launchAngleDeg: Math.round(clamp(rng.normal(35, 25), -20, 85)),
        exitSpeedKmh: Math.round(clamp(rng.normal(110, 25), 40, 180)),
      },
    };
  }

  if (bunting) {
    return {
      type, speedKmh, location, swung, ...stance, result: "IN_PLAY",
      battedBall: {
        isBunt: true,
        directionDeg: Math.round(clamp(rng.normal(0, 26), -44, 44)),
        launchAngleDeg: Math.round(clamp(rng.normal(-6, 16), -40, 70)),
        exitSpeedKmh: Math.round(clamp(rng.normal(45, 11), 15, 90)),
      },
    };
  }

  // 강한 직구와 예리한 변화구는 정타가 되기 어렵다
  const suppress = (stuff - 50) * EFFECT.stuffExit +
    (isFast ? (velocity - 50) * EFFECT.velocityExitFast : (breaking - 50) * EFFECT.breakingExitOff);
  const exit = clamp(
    rng.normal(BASE.exitKmh + (ba.power - 50) * EFFECT.batterPowerExit + (ba.contact - 50) * EFFECT.batterContactExit - suppress, 15),
    40, 185,
  );
  const launch = clamp(rng.normal(12 + (ba.power - 50) * EFFECT.batterPowerLaunch, 21), -50, 85);
  const direction = clamp(rng.normal(0, 20), -44, 44);
  return {
    type, speedKmh, location, swung, ...stance, result: "IN_PLAY",
    battedBall: {
      isBunt: false,
      directionDeg: Math.round(direction),
      launchAngleDeg: Math.round(launch),
      exitSpeedKmh: Math.round(exit),
    },
  };
}
