// 타석 결과, 주자 이동, 투구 외 이벤트의 경우의 수 정의.
//
// 설계: 결과를 한 덩어리 코드로만 두지 않고 "타석 결과 코드 + 주자별 이동(누가·어디서·어디로·왜)"으로 기록한다.
// 병살, 번트안타, 내야안타, 주루사 같은 경우는 이 조합에서 결정된다.
//   - 번트안타 = SINGLE/INFIELD_SINGLE + 마지막 투구 타구의 isBunt=true
//   - 번트 병살 = GROUNDOUT_DOUBLE_PLAY + isBunt=true
//   - 안타 후 주루사 = HIT 결과 + 타자 이동 dest "OUT"(cause "OUT_ADVANCING")
// 아래 코드 목록은 "기록으로 표현 가능한 경우"의 카탈로그다. 엔진이 처음부터 모두 생성할 필요는 없고,
// 3단계 이후 단계적으로 구현한다.

import type { Base, FielderPosition, PlayerId } from "./base.ts";

/** 타석 결과 코드 */
export type AtBatOutcome =
  // ── 투구로 끝나는 타석 ──
  | "STRIKEOUT" // 삼진 (타자 아웃). 루킹/헛스윙은 마지막 투구 결과로 구분
  | "STRIKEOUT_REACHED" // 낫아웃 출루 (폭투·포일 등)
  | "WALK" // 볼넷
  | "INTENTIONAL_WALK" // 고의사구 (투구 없이 선언되는 경우 pitches가 비어 있을 수 있음)
  | "HIT_BY_PITCH" // 몸에 맞는 공
  | "CATCHER_INTERFERENCE" // 포수 타격 방해 출루
  // ── 안타 ──
  | "SINGLE"
  | "INFIELD_SINGLE" // 내야안타
  | "DOUBLE"
  | "GROUND_RULE_DOUBLE" // 인정 2루타
  | "TRIPLE"
  | "HOME_RUN"
  | "INSIDE_THE_PARK_HOME_RUN" // 장내 홈런
  // ── 타구 아웃 ──
  | "GROUNDOUT"
  | "FLYOUT"
  | "LINEOUT"
  | "POPOUT"
  | "INFIELD_FLY_OUT" // 인필드 플라이
  | "FOUL_OUT" // 파울 플라이 아웃 (마지막 투구가 FOUL)
  // ── 병살·삼중살 ──
  | "GROUNDOUT_DOUBLE_PLAY" // 땅볼 병살 (번트 병살 포함)
  | "LINEOUT_DOUBLE_PLAY"
  | "FLYOUT_DOUBLE_PLAY" // 팝업 병살 포함
  | "TRIPLE_PLAY"
  // ── 희생 ──
  | "SAC_FLY"
  | "SAC_BUNT"
  // ── 타자 출루(안타 아님) ──
  | "FIELDERS_CHOICE" // 야수선택
  | "ERROR" // 실책 출루
  | "RUNNER_STRUCK_BY_BATTED_BALL" // 주자가 타구에 맞음 (주자 아웃, 타자 1루)
  // ── 기타 ──
  | "BATTER_INTERFERENCE" // 타자 방해 (타자 아웃)
  | "INCOMPLETE"; // 타석 중 이닝 종료(도루사·견제사 등)로 타석이 끝나지 않음

/** 마지막 투구가 타석을 끝내는 방식 */
export type FinishKind =
  | "STRIKE_COUNT" // 3스트라이크째(번트 파울 포함)
  | "BALL_COUNT" // 4볼째
  | "HIT_BY_PITCH"
  | "IN_PLAY"
  | "FOUL_CAUGHT" // 파울 타구 포구
  | "ANY" // 마지막 투구 결과 제한 없음 (방해 등)
  | "NONE"; // 투구와 무관 (고의사구 선언, 미완료)

export interface OutcomeInfo {
  finish: FinishKind;
  /** 타자가 반드시 아웃으로 기록되어야 함 */
  batterOut?: boolean;
  /** 이 결과에서 추가되는 아웃 수 (정확히) */
  exactOuts?: number;
  /** 홈런류: 모든 주자와 타자가 득점 */
  allScore?: boolean;
  /** 1아웃 이하에서만 가능 (희생플라이·희생번트) */
  needsLessThanTwoOuts?: boolean;
  /** 타구 종류 제한: 마지막 투구에 타구 정보가 있어야 하는지 */
  battedBall: boolean;
}

export const OUTCOME_INFO: Record<AtBatOutcome, OutcomeInfo> = {
  STRIKEOUT: { finish: "STRIKE_COUNT", batterOut: true, battedBall: false },
  STRIKEOUT_REACHED: { finish: "STRIKE_COUNT", battedBall: false },
  WALK: { finish: "BALL_COUNT", battedBall: false },
  INTENTIONAL_WALK: { finish: "NONE", battedBall: false },
  HIT_BY_PITCH: { finish: "HIT_BY_PITCH", battedBall: false },
  CATCHER_INTERFERENCE: { finish: "ANY", battedBall: false },
  SINGLE: { finish: "IN_PLAY", battedBall: true },
  INFIELD_SINGLE: { finish: "IN_PLAY", battedBall: true },
  DOUBLE: { finish: "IN_PLAY", battedBall: true },
  GROUND_RULE_DOUBLE: { finish: "IN_PLAY", battedBall: true },
  TRIPLE: { finish: "IN_PLAY", battedBall: true },
  HOME_RUN: { finish: "IN_PLAY", allScore: true, battedBall: true },
  INSIDE_THE_PARK_HOME_RUN: { finish: "IN_PLAY", allScore: true, battedBall: true },
  GROUNDOUT: { finish: "IN_PLAY", batterOut: true, battedBall: true },
  FLYOUT: { finish: "IN_PLAY", batterOut: true, battedBall: true },
  LINEOUT: { finish: "IN_PLAY", batterOut: true, battedBall: true },
  POPOUT: { finish: "IN_PLAY", batterOut: true, battedBall: true },
  INFIELD_FLY_OUT: { finish: "IN_PLAY", batterOut: true, battedBall: true },
  FOUL_OUT: { finish: "FOUL_CAUGHT", batterOut: true, battedBall: true },
  GROUNDOUT_DOUBLE_PLAY: { finish: "IN_PLAY", batterOut: true, exactOuts: 2, battedBall: true },
  LINEOUT_DOUBLE_PLAY: { finish: "IN_PLAY", batterOut: true, exactOuts: 2, battedBall: true },
  FLYOUT_DOUBLE_PLAY: { finish: "IN_PLAY", batterOut: true, exactOuts: 2, battedBall: true },
  TRIPLE_PLAY: { finish: "IN_PLAY", batterOut: true, exactOuts: 3, battedBall: true },
  SAC_FLY: { finish: "IN_PLAY", batterOut: true, needsLessThanTwoOuts: true, battedBall: true },
  SAC_BUNT: { finish: "IN_PLAY", batterOut: true, needsLessThanTwoOuts: true, battedBall: true },
  FIELDERS_CHOICE: { finish: "IN_PLAY", battedBall: true },
  ERROR: { finish: "IN_PLAY", battedBall: true },
  RUNNER_STRUCK_BY_BATTED_BALL: { finish: "IN_PLAY", battedBall: true },
  BATTER_INTERFERENCE: { finish: "ANY", batterOut: true, battedBall: false },
  INCOMPLETE: { finish: "NONE", battedBall: false },
};

export const ALL_OUTCOMES = Object.keys(OUTCOME_INFO) as AtBatOutcome[];

export type RunnerOrigin = "BATTER" | Base;
export type RunnerDest = Base | "HOME" | "OUT";

/** 주자(타자 포함)가 움직인 이유 */
export type RunnerCause =
  | "STRIKEOUT" // 삼진으로 타자가 아웃
  | "BATTED_BALL" // 타구에 따른 일반 진루·득점
  | "HIT" // 안타
  | "FORCED" // 밀어내기(볼넷·몸에 맞는 공·강제 진루)
  | "ERROR" // 실책
  | "FIELDERS_CHOICE"
  | "SACRIFICE"
  | "TAG_UP" // 태그업 진루
  | "STOLEN_BASE"
  | "CAUGHT_STEALING"
  | "PICKOFF"
  | "WILD_PITCH"
  | "PASSED_BALL"
  | "BALK"
  | "DEFENSIVE_INDIFFERENCE"
  | "THROW" // 송구 중 진루(오버스로 포함)
  | "OUT_ADVANCING" // 진루 시도 중 아웃(주루사)
  | "FORCE_OUT" // 포스 아웃
  | "TAG_OUT" // 태그 아웃
  | "DOUBLED_OFF" // 귀루 실패(타구 포구 후 병살)
  | "OVERRUN" // 오버런 후 태그 아웃
  | "INTERFERENCE" // 주자/타자 방해
  | "OBSTRUCTION" // 수비 방해
  | "BATTED_BALL_CONTACT" // 주자가 타구에 맞음
  | "AWARDED"; // 심판 판정에 의한 진루(인정 2루타 등)

export interface RunnerMove {
  runnerId: PlayerId;
  from: RunnerOrigin;
  to: RunnerDest;
  cause: RunnerCause;
}

/** 타석 결과 (gameEvents 타석 문서의 result) */
export interface AtBatResult {
  outcome: AtBatOutcome;
  /** 이동한 주자(타자 포함). 제자리 주자는 생략. 완료된 타석이면 타자 이동이 반드시 포함된다. */
  runnerMoves: RunnerMove[];
  /** 이 결과로 추가된 아웃 수 (runnerMoves 중 to="OUT" 개수와 같다) */
  outsAdded: number;
  rbi: number;
  /** 아웃 처리 순서, 예: 6-4-3 → [6, 4, 3] */
  fieldingSequence?: FielderPosition[];
}

// ── 투구 외 이벤트 ──

export type NonPitchEventType =
  // 주루
  | "STOLEN_BASE"
  | "CAUGHT_STEALING"
  | "PICKOFF" // 견제사
  | "PICKOFF_ERROR" // 견제 실책으로 진루
  | "WILD_PITCH"
  | "PASSED_BALL"
  | "BALK"
  | "DEFENSIVE_INDIFFERENCE"
  | "THROWING_ERROR_ADVANCE" // 도루 저지 송구 실책 등으로 진루
  | "RUNNER_OUT" // 주루사 등 그 외 아웃
  | "RUNNER_INTERFERENCE"
  | "OBSTRUCTION"
  // 선수 교체
  | "PITCHING_CHANGE"
  | "PINCH_HITTER"
  | "PINCH_RUNNER"
  | "DEFENSIVE_SUB"
  | "POSITION_CHANGE"
  | "DH_TERMINATED" // 지명타자 소멸
  // 그 외
  | "MOUND_VISIT"
  | "INJURY_STOPPAGE"
  | "EJECTION"
  | "REPLAY_REVIEW";

export type SubstitutePosition = FielderPosition | "DH" | "PH" | "PR";

export interface NonPitchEvent {
  type: NonPitchEventType;
  /** 이 투구 직후에 발생. 0이면 타석 시작 전 */
  afterPitchNo: number;
  offsetMs: number;
  /** 주체 선수: 교체로 들어온 선수, 도루 주자, 퇴장 선수 등 */
  playerId?: PlayerId;
  /** 교체로 나간 선수 (교체 이벤트) */
  replacedPlayerId?: PlayerId;
  /** 교체·포지션 변경 후 포지션 */
  position?: SubstitutePosition;
  runnerMoves: RunnerMove[];
  outsAdded: number;
  fieldingSequence?: FielderPosition[];
}

/** 이 이벤트들은 아웃·주자 이동을 동반할 수 있다. */
export const RUNNER_EVENT_TYPES: ReadonlySet<NonPitchEventType> = new Set<NonPitchEventType>([
  "STOLEN_BASE", "CAUGHT_STEALING", "PICKOFF", "PICKOFF_ERROR", "WILD_PITCH", "PASSED_BALL",
  "BALK", "DEFENSIVE_INDIFFERENCE", "THROWING_ERROR_ADVANCE", "RUNNER_OUT",
  "RUNNER_INTERFERENCE", "OBSTRUCTION",
]);
