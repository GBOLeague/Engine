// 타구 모델: 결과가 아니라 과정(번트 여부, 방향, 발사각, 속도)을 저장한다.
// 땅볼·라인드라이브 같은 분류는 저장하지 않고 발사각에서 계산한다(파생).

export interface BattedBall {
  /** 번트 여부. 번트 안타·희생번트·번트 파울 삼진 판정에 사용한다. */
  isBunt: boolean;
  /** 스프레이 각도(도). 0=중앙, 음수=좌측, 양수=우측. 파울 타구는 ±45 바깥도 가능. */
  directionDeg: number;
  /** 발사각(도). 음수=땅 방향, 0=수평, 90=수직. */
  launchAngleDeg: number;
  /** 타구 속도(km/h) */
  exitSpeedKmh: number;
  /** 홈런(HOME_RUN)일 때만 기록. 기록에 없는 값은 만들어내지 않는다. */
  homeRunDistanceM?: number;
}

export type BattedBallKind = "GROUNDBALL" | "LINE_DRIVE" | "FLY_BALL" | "POP_UP";

/**
 * 발사각 기준 파생 분류 (확정 임계값, decisions.md).
 * 저장값이 아니므로 임계값을 바꿔도 기존 기록은 영향이 없다.
 */
export const BATTED_BALL_THRESHOLDS = {
  groundballMax: 10, // 미만: 땅볼
  lineDriveMax: 25, // 미만: 라인드라이브
  flyBallMax: 50, // 미만: 뜬공, 이상: 팝업
} as const;

export function classifyBattedBall(b: Pick<BattedBall, "launchAngleDeg">): BattedBallKind {
  const a = b.launchAngleDeg;
  if (a < BATTED_BALL_THRESHOLDS.groundballMax) return "GROUNDBALL";
  if (a < BATTED_BALL_THRESHOLDS.lineDriveMax) return "LINE_DRIVE";
  if (a < BATTED_BALL_THRESHOLDS.flyBallMax) return "FLY_BALL";
  return "POP_UP";
}

export type FieldZone = "LEFT" | "LEFT_CENTER" | "CENTER" | "RIGHT_CENTER" | "RIGHT" | "FOUL";

/** 방향 각도 → 문자중계 표시용 구역 (파생). 페어 구역은 -45~45도. */
export function fieldZone(directionDeg: number): FieldZone {
  if (directionDeg < -45 || directionDeg > 45) return "FOUL";
  if (directionDeg < -27) return "LEFT";
  if (directionDeg < -9) return "LEFT_CENTER";
  if (directionDeg <= 9) return "CENTER";
  if (directionDeg <= 27) return "RIGHT_CENTER";
  return "RIGHT";
}
