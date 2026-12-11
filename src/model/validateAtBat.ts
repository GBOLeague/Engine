// 타석 문서의 구조적 정합성 검증.
// 엔진이 만든 기록이나 저장 직전 데이터에서 "말이 안 되는 기록"을 잡는다.
// 범위: 타석 하나 안의 정합성. 타석 간 연결(아웃카운트·점수 이월)은 경기 단위 검증에서 다룬다.
import { PITCH_LIMITS } from "./atBat.ts";
import type { AtBat, Pitch } from "./atBat.ts";
import { OUTCOME_INFO, RUNNER_EVENT_TYPES } from "./play.ts";
import type { NonPitchEvent, RunnerMove } from "./play.ts";

const SWING_RESULTS: ReadonlyArray<Pitch["result"]> = ["SWING_MISS", "FOUL", "IN_PLAY"];

const outCount = (moves: RunnerMove[]) => moves.filter((m) => m.to === "OUT").length;
const runCount = (moves: RunnerMove[]) => moves.filter((m) => m.to === "HOME").length;

/** 투구 결과 반영 후 카운트. 타석이 끝나면(볼넷·삼진·몸에 맞는 공·인플레이) null. */
export function nextCount(
  balls: number,
  strikes: number,
  result: Pitch["result"],
  isBunt = false,
): { balls: number; strikes: number } | null {
  switch (result) {
    case "BALL":
      return balls + 1 >= 4 ? null : { balls: balls + 1, strikes };
    case "STRIKE":
    case "SWING_MISS":
      return strikes + 1 >= 3 ? null : { balls, strikes: strikes + 1 };
    case "FOUL":
      // 2스트라이크 후 번트 파울은 삼진
      if (isBunt && strikes === 2) return null;
      return { balls, strikes: strikes < 2 ? strikes + 1 : strikes };
    case "HIT_BY_PITCH":
    case "IN_PLAY":
      return null;
  }
}

function nextCountOf(p: Pitch) {
  return nextCount(p.situation.balls, p.situation.strikes, p.result, p.battedBall?.isBunt ?? false);
}

export function validateAtBat(ab: AtBat): string[] {
  const errors: string[] = [];
  const err = (m: string) => errors.push(`[타석 ${ab.atBatNo}] ${m}`);
  const { pitches, events, result } = ab;
  const info = OUTCOME_INFO[result.outcome];
  if (!info) {
    err(`알 수 없는 결과 코드: ${result.outcome}`);
    return errors;
  }

  if (ab.homeTeamId === ab.awayTeamId) err("홈·원정 팀이 같습니다");
  if (pitches.length === 0 && result.outcome !== "INTENTIONAL_WALK" && result.outcome !== "INCOMPLETE")
    err("투구가 없습니다 (고의사구·미완료 타석만 가능)");

  const last = pitches.at(-1);

  // ── 이벤트 ──
  for (const ev of events) validateEvent(ab, ev, err);

  // ── 투구 ──
  let prev: Pitch | undefined;
  pitches.forEach((p, i) => {
    const e = (m: string) => err(`투구 ${p.pitchNo}: ${m}`);
    const s = p.situation;
    const isLast = i === pitches.length - 1;

    if (prev && p.pitchNo !== prev.pitchNo + 1) e(`번호가 연속되지 않음 (이전 ${prev.pitchNo})`);
    if (prev && p.offsetMs < prev.offsetMs) e("offsetMs가 이전 투구보다 앞섬");
    if (p.speedKmh < PITCH_LIMITS.minSpeedKmh || p.speedKmh > PITCH_LIMITS.maxSpeedKmh)
      e(`구속 범위 오류 ${p.speedKmh}`);

    if (p.swung !== SWING_RESULTS.includes(p.result)) e(`swung=${p.swung} 와 result=${p.result} 불일치`);

    // 타구
    const bb = p.battedBall;
    if (p.result === "IN_PLAY" && !bb) e("인플레이인데 타구 정보 없음");
    if (bb && p.result !== "IN_PLAY" && p.result !== "FOUL") e("타구 정보는 파울/인플레이에만 가능");
    if (bb?.isBunt && !p.buntStance) e("번트 타구인데 번트 자세 표시가 없음");
    if (p.buntStance && p.result === "IN_PLAY" && !bb?.isBunt) e("번트 자세의 인플레이 타구가 번트가 아님");
    if (bb) {
      if (bb.exitSpeedKmh < 0 || bb.exitSpeedKmh > PITCH_LIMITS.maxExitSpeedKmh) e(`타구 속도 오류 ${bb.exitSpeedKmh}`);
      if (bb.launchAngleDeg < -90 || bb.launchAngleDeg > 90) e(`발사각 오류 ${bb.launchAngleDeg}`);
      if (bb.directionDeg < -180 || bb.directionDeg > 180) e(`방향 각도 오류 ${bb.directionDeg}`);
      if (bb.homeRunDistanceM !== undefined && !(isLast && result.outcome === "HOME_RUN"))
        e("홈런 비거리는 홈런 타석의 마지막 투구에만 기록");
    }

    // 수비
    const fieldedFoul = isLast && p.result === "FOUL" && result.outcome === "FOUL_OUT";
    if (p.result === "IN_PLAY" && !p.defense) e("인플레이인데 수비 정보 없음");
    if (fieldedFoul && !p.defense) e("파울 플라이 아웃인데 수비 정보 없음");
    if (p.defense && p.result !== "IN_PLAY" && !fieldedFoul) e("수비 정보는 인플레이(또는 파울 아웃)에만 가능");
    if (p.defense?.error && !(result.outcome === "ERROR" || result.runnerMoves.some((m) => m.cause === "ERROR")))
      e("실책 표시가 있으나 결과에 실책 기록이 없음");
    if (isLast && result.outcome === "ERROR" && p.defense && !p.defense.error)
      e("결과가 ERROR인데 수비 정보에 실책 표시가 없음");

    if (p.result === "IN_PLAY" && !isLast) e("인플레이 이후 투구가 이어짐");

    // 투수: 마지막 PITCHING_CHANGE 이벤트 기준
    const changes = events
      .filter((x) => x.type === "PITCHING_CHANGE" && x.afterPitchNo < p.pitchNo)
      .sort((a, b) => b.afterPitchNo - a.afterPitchNo);
    const expectedPitcher = changes[0]?.playerId ?? ab.pitcherId;
    if ((p.pitcherId ?? ab.pitcherId) !== expectedPitcher)
      e(`투수 불일치: 기대 ${expectedPitcher}, 기록 ${p.pitcherId ?? ab.pitcherId}`);

    // 연속성
    if (prev) {
      const ps = prev.situation;
      const evs = events.filter((x) => x.afterPitchNo === prev!.pitchNo);
      const expOuts = ps.outs + evs.reduce((n, x) => n + x.outsAdded, 0);
      const expRuns = evs.reduce((n, x) => n + runCount(x.runnerMoves), 0);
      const side = ps.half === "TOP" ? "away" : "home";
      if (s.inning !== ps.inning || s.half !== ps.half) e("타석 도중 이닝/초말이 바뀜");
      if (expOuts >= 3) e("이닝이 끝났는데 투구가 이어짐");
      if (s.outs !== expOuts) e(`아웃카운트 불일치: 기대 ${expOuts}, 기록 ${s.outs}`);
      if (s.score[side] !== ps.score[side] + expRuns || s.score[side === "away" ? "home" : "away"] !== ps.score[side === "away" ? "home" : "away"])
        e("점수 불일치 (이벤트의 득점 반영 오류)");
      const expected = nextCountOf(prev);
      if (expected === null) e("종료된 타석 이후 투구가 이어짐");
      else if (expected.balls !== s.balls || expected.strikes !== s.strikes)
        e(`볼카운트 불일치: 기대 ${expected.balls}-${expected.strikes}, 기록 ${s.balls}-${s.strikes}`);
    } else if (s.balls !== 0 || s.strikes !== 0) {
      e("타석 첫 투구의 카운트가 0-0이 아님");
    }

    if (s.score.away < 0 || s.score.home < 0) e("점수가 음수");
    if (s.inning < 1) e("이닝 오류");
    prev = p;
  });

  validateResult(ab, last, info, err);
  return errors;
}

function validateEvent(ab: AtBat, ev: NonPitchEvent, err: (m: string) => void) {
  const e = (m: string) => err(`이벤트 ${ev.type}: ${m}`);
  if (ev.afterPitchNo !== 0 && !ab.pitches.some((p) => p.pitchNo === ev.afterPitchNo))
    e(`afterPitchNo ${ev.afterPitchNo} 투구가 이 타석에 없음`);
  if (ev.outsAdded !== outCount(ev.runnerMoves)) e("outsAdded가 아웃 이동 수와 다름");

  if (RUNNER_EVENT_TYPES.has(ev.type)) {
    if (ev.runnerMoves.length === 0) e("주자 이동이 없음");
    if (["CAUGHT_STEALING", "PICKOFF", "RUNNER_OUT"].includes(ev.type) && ev.outsAdded < 1) e("아웃이 기록되지 않음");
    if (ev.runnerMoves.some((m) => m.from === "BATTER")) e("타자는 주루 이벤트의 주자가 될 수 없음");
  } else if (ev.runnerMoves.length > 0 || ev.outsAdded !== 0) {
    e("주루와 무관한 이벤트에 주자 이동·아웃이 기록됨");
  }

  switch (ev.type) {
    case "PITCHING_CHANGE":
    case "PINCH_HITTER":
    case "PINCH_RUNNER":
    case "DEFENSIVE_SUB":
      if (!ev.playerId || !ev.replacedPlayerId) e("playerId와 replacedPlayerId가 필요함");
      break;
    case "POSITION_CHANGE":
    case "EJECTION":
    case "INJURY_STOPPAGE":
      if (!ev.playerId) e("playerId가 필요함");
      break;
    default:
  }
}

function validateResult(
  ab: AtBat,
  last: Pitch | undefined,
  info: (typeof OUTCOME_INFO)[keyof typeof OUTCOME_INFO],
  err: (m: string) => void,
) {
  const r = ab.result;
  const e = (m: string) => err(`결과 ${r.outcome}: ${m}`);
  const moves = r.runnerMoves;
  const sit = last?.situation;

  if (r.outsAdded !== outCount(moves)) e("outsAdded가 아웃 이동 수와 다름");
  if (r.rbi < 0 || r.rbi > runCount(moves)) e(`타점 ${r.rbi} (득점 ${runCount(moves)})`);
  if (new Set(moves.map((m) => m.runnerId)).size !== moves.length) e("같은 주자가 두 번 이동함");
  const froms = moves.map((m) => m.from);
  if (new Set(froms).size !== froms.length) e("같은 출발 지점이 중복됨");
  const dests = moves.filter((m) => m.to !== "OUT" && m.to !== "HOME").map((m) => m.to);
  if (new Set(dests).size !== dests.length) e("두 주자가 같은 베이스에 도착함");

  if (r.outcome === "INCOMPLETE") {
    if (moves.length !== 0 || r.outsAdded !== 0 || r.rbi !== 0) e("미완료 타석에 이동·아웃·타점이 있음");
    if (last && nextCountOf(last) === null) e("마지막 투구가 타석을 끝내는데 미완료로 기록됨");
    return;
  }

  // 타자 이동은 완료된 타석에 반드시 포함
  const batterMove = moves.find((m) => m.from === "BATTER");
  if (!batterMove) e("타자 이동이 없음");
  else if (batterMove.runnerId !== ab.batterId) e("타자 이동의 runnerId가 타자와 다름");
  if (info.batterOut && batterMove?.to !== "OUT") e("타자가 아웃이어야 함");

  // 마지막 투구가 타석을 끝내는 방식
  if (last) {
    const ended = nextCountOf(last) === null;
    switch (info.finish) {
      case "STRIKE_COUNT":
        if (!["STRIKE", "SWING_MISS", "FOUL"].includes(last.result) || !ended) e("마지막 투구가 삼진을 만들지 않음");
        break;
      case "BALL_COUNT":
        if (last.result !== "BALL" || !ended) e("마지막 투구가 볼넷을 만들지 않음");
        break;
      case "HIT_BY_PITCH":
        if (last.result !== "HIT_BY_PITCH") e("마지막 투구가 몸에 맞는 공이 아님");
        break;
      case "IN_PLAY":
        if (last.result !== "IN_PLAY") e("마지막 투구가 인플레이가 아님");
        break;
      case "FOUL_CAUGHT":
        if (last.result !== "FOUL") e("마지막 투구가 파울이 아님");
        break;
      default:
    }
    if (info.battedBall && !last.battedBall) e("타구 정보가 필요함");
  }

  // 아웃 수
  if (info.exactOuts !== undefined && r.outsAdded !== info.exactOuts) e(`아웃 ${info.exactOuts}개여야 함 (${r.outsAdded})`);
  if (sit && sit.outs + r.outsAdded > 3) e("누적 아웃이 3을 초과");
  if (sit && info.needsLessThanTwoOuts && sit.outs >= 2) e("2아웃에서는 불가능");

  // 출발 지점이 투구 직전 주자 상황과 일치
  if (sit) {
    const base = { 1: sit.runners.first, 2: sit.runners.second, 3: sit.runners.third } as const;
    for (const m of moves) {
      if (m.from === "BATTER") continue;
      if (base[m.from] !== m.runnerId) e(`${m.from}루 주자가 ${m.runnerId}가 아님 (기록: ${base[m.from] ?? "없음"})`);
    }
  }

  // 홈런류: 모든 주자·타자 득점
  if (info.allScore) {
    const onBase = sit ? [sit.runners.first, sit.runners.second, sit.runners.third].filter(Boolean).length : 0;
    if (moves.some((m) => m.to !== "HOME") || (sit && moves.length !== onBase + 1)) e("모든 주자와 타자가 득점해야 함");
    if (r.rbi !== runCount(moves)) e("홈런 타점은 득점 수와 같아야 함");
  }

  // 개별 규칙
  if (r.outcome === "SAC_FLY" && !(moves.some((m) => m.from !== "BATTER" && m.to === "HOME") && r.rbi >= 1))
    e("희생플라이는 주자 득점과 타점이 필요함");
  if (r.outcome === "SAC_BUNT") {
    if (!last?.battedBall?.isBunt) e("희생번트는 번트 타구여야 함");
    if (!moves.some((m) => m.from !== "BATTER" && m.to !== "OUT" && m.to !== m.from)) e("진루한 주자가 없음");
  }
  if (r.outcome === "INFIELD_FLY_OUT" && sit && !(sit.runners.first && sit.runners.second && sit.outs < 2))
    e("인필드플라이는 1·2루(또는 만루), 2아웃 미만에서만 선언됨");
  if (r.outcome === "INFIELD_SINGLE" && last?.defense && last.defense.fielder > 6) e("내야안타는 내야수가 처리해야 함");
  if (r.outcome === "STRIKEOUT_REACHED" && batterMove?.to === "OUT") e("낫아웃 출루인데 타자가 아웃임");
  if (["WALK", "INTENTIONAL_WALK", "HIT_BY_PITCH"].includes(r.outcome) && batterMove && batterMove.to !== 1 && batterMove.to !== 2 && batterMove.to !== 3 && batterMove.to !== "HOME")
    e("볼넷·사구는 타자가 출루해야 함");
}
