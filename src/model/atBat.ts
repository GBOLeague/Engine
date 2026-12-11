// 타석·투구 기록 타입 (data-model.md §3)
// 저장 단위: 타석 1건 = 문서 1개(gameEvents), 투구는 문서 안의 배열.
// 투구 기록이 경기 원본이며 안타·홈런·삼진 등의 이벤트는 여기서 파생해 집계한다.
//
// 열거형(enum)은 쓰지 않는다 — 문자열 유니온을 쓰면 Firestore 저장값과 타입이 일치한다.
// 투구 위치 좌표와 타구 분류 임계값은 확정됐다(decisions.md).

import type { BattedBall } from "./battedBall.ts";
import type { AtBatResult, NonPitchEvent } from "./play.ts";
import type { FielderPosition, HalfInning, PlayerId, TeamId } from "./base.ts";

export type { BattedBall } from "./battedBall.ts";
export type { FielderPosition, HalfInning, PlayerId, TeamId } from "./base.ts";
export type { AtBatResult, NonPitchEvent } from "./play.ts";

/** 투구 결과: 볼, 스트라이크(루킹), 헛스윙, 파울, 인플레이, 몸에 맞는 공 */
export type PitchResult = "BALL" | "STRIKE" | "SWING_MISS" | "FOUL" | "IN_PLAY" | "HIT_BY_PITCH";

/** 구종 (확정). 슬라이더는 종(SLIDER)·횡(SWEEPER)으로 구분한다. */
export type PitchType =
  | "FOUR_SEAM"
  | "TWO_SEAM"
  | "SINKER"
  | "CUTTER"
  | "SLIDER" // 종슬라이더
  | "SWEEPER" // 횡슬라이더
  | "CURVE"
  | "CHANGEUP"
  | "FORKBALL"
  | "KNUCKLEBALL";

export const PITCH_TYPES: readonly PitchType[] = [
  "FOUR_SEAM", "TWO_SEAM", "SINKER", "CUTTER", "SLIDER", "SWEEPER",
  "CURVE", "CHANGEUP", "FORKBALL", "KNUCKLEBALL",
];

/**
 * 투구 위치(확정). 홈플레이트 중심 기준 좌표(cm), 포수 시점에서 오른쪽이 +x.
 * x: 포수 시점 좌(-)~우(+), z: 지면에서의 높이.
 */
export interface PitchLocation {
  x: number;
  z: number;
}

export interface Defense {
  /** 타구를 처리한 야수 */
  fielder: FielderPosition;
  spectacular: boolean; // 호수비 표시
  error: boolean; // 실책
}

/** 투구 직전 상황 */
export interface PrePitchSituation {
  inning: number; // 1~
  half: HalfInning;
  outs: 0 | 1 | 2;
  balls: 0 | 1 | 2 | 3;
  strikes: 0 | 1 | 2;
  runners: { first: PlayerId | null; second: PlayerId | null; third: PlayerId | null };
  score: { away: number; home: number };
}

export interface Pitch {
  pitchNo: number; // 경기 내 투구 번호 (1부터, 연속)
  /**
   * 타석 도중 투수 교체가 있었을 때, 교체 이후 투구에 기록한다.
   * 없으면 AtBat.pitcherId(타석 시작 투수)와 같다.
   */
  pitcherId?: PlayerId;
  type: PitchType;
  speedKmh: number;
  location: PitchLocation;
  swung: boolean; // 스윙 여부 (번트 시도 포함)
  /**
   * 번트 자세로 맞이한 투구. 번트를 대든 지켜보든 true이고, 아니면 필드 자체가 없다.
   * 투구 단독 재현에 필요하다(번트 자세에서는 스윙·컨택 확률이 다르다).
   */
  buntStance?: true;
  result: PitchResult;
  situation: PrePitchSituation;
  /** FOUL 또는 IN_PLAY일 때 (번트 파울 포함) */
  battedBall?: BattedBall;
  /** IN_PLAY이거나 포구된 파울(FOUL_OUT)일 때 */
  defense?: Defense;
  /** 문자중계 재생용: 경기 시작 기준 이 투구가 표시되는 시각(ms) */
  offsetMs: number;
  /** 파생 투구 시드 (deriveSeed(gameSeed, "pitch", pitchNo)). 단독 재현·디버깅용. */
  pitchSeed: string;
}

/** gameEvents 컬렉션 문서: 타석 1건 */
export interface AtBat {
  gameId: string;
  atBatNo: number; // 경기 내 타석 번호 (1부터)
  /** 반이닝 번호 (1부터). 풀경기·라이브 확장용 구분 필드. */
  halfInningNo: number;
  // 경기 정보 (조회 편의를 위한 비정규화)
  date: string; // YYYY-MM-DD
  stadiumId: string; // 기록용, 결과에 영향 없음
  homeTeamId: TeamId;
  awayTeamId: TeamId;
  /** 타석 시작 시점의 투수. 도중 교체는 PITCHING_CHANGE 이벤트와 Pitch.pitcherId로 기록한다. */
  pitcherId: PlayerId;
  batterId: PlayerId;
  pitches: Pitch[];
  events: NonPitchEvent[];
  result: AtBatResult;
}

export const PITCH_LIMITS = {
  minSpeedKmh: 60,
  maxSpeedKmh: 175,
  maxExitSpeedKmh: 200,
} as const;
