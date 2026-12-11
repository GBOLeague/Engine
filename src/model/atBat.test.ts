import test from "node:test";
import assert from "node:assert/strict";
import { validateAtBat, nextCount } from "./validateAtBat.ts";
import { classifyBattedBall, fieldZone } from "./battedBall.ts";
import { ALL_OUTCOMES, OUTCOME_INFO } from "./play.ts";
import { PITCH_TYPES } from "./atBat.ts";
import { deriveSeed } from "../engine/rng.ts";
import type { AtBat, Pitch, PrePitchSituation } from "./atBat.ts";
import type { AtBatResult, NonPitchEvent, RunnerMove } from "./play.ts";
import type { BattedBall } from "./battedBall.ts";

// ── 헬퍼 ──
type Runners = PrePitchSituation["runners"];
const EMPTY: Runners = { first: null, second: null, third: null };

const sit = (
  balls: 0 | 1 | 2 | 3, strikes: 0 | 1 | 2, runners: Runners = EMPTY, outs: 0 | 1 | 2 = 0,
  score = { away: 0, home: 0 },
): PrePitchSituation => ({ inning: 1, half: "TOP", outs, balls, strikes, runners, score });

const bb = (extra: Partial<BattedBall> = {}): BattedBall => ({
  isBunt: false, directionDeg: 10, launchAngleDeg: 15, exitSpeedKmh: 150, ...extra,
});

const pitch = (no: number, result: Pitch["result"], s: PrePitchSituation, extra: Partial<Pitch> = {}): Pitch => ({
  pitchNo: no, type: "FOUR_SEAM", speedKmh: 148, location: { x: 0, z: 80 },
  swung: ["SWING_MISS", "FOUL", "IN_PLAY"].includes(result),
  result, situation: s, offsetMs: no * 12000, pitchSeed: deriveSeed("game-1", "pitch", no),
  ...extra,
});

const inPlay = (no: number, s: PrePitchSituation, ball: Partial<BattedBall> = {}, fielder: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 = 8, error = false): Pitch =>
  pitch(no, "IN_PLAY", s, {
    ...(ball.isBunt ? { buntStance: true as const } : {}),
    battedBall: bb(ball),
    defense: { fielder, spectacular: false, error },
  });

const mv = (runnerId: string, from: RunnerMove["from"], to: RunnerMove["to"], cause: RunnerMove["cause"] = "BATTED_BALL"): RunnerMove => ({ runnerId, from, to, cause });
const res = (outcome: AtBatResult["outcome"], runnerMoves: RunnerMove[], rbi = 0, extra: Partial<AtBatResult> = {}): AtBatResult => ({
  outcome, runnerMoves, outsAdded: runnerMoves.filter((m) => m.to === "OUT").length, rbi, ...extra,
});

const atBat = (pitches: Pitch[], result: AtBatResult, events: NonPitchEvent[] = []): AtBat => ({
  gameId: "game-1", atBatNo: 1, halfInningNo: 1, date: "2027-03-02", stadiumId: "S1",
  homeTeamId: "H", awayTeamId: "A", pitcherId: "P1", batterId: "B1", pitches, events, result,
});

const ok = (ab: AtBat) => assert.deepEqual(validateAtBat(ab), []);
const bad = (ab: AtBat, re: RegExp) => {
  const errs = validateAtBat(ab);
  assert.ok(errs.some((m) => re.test(m)), `검출 실패 ${re}\n실제: ${errs.join("\n")}`);
};

const B = "B1";

// ── 정상 케이스 ──
test("카탈로그: 모든 결과 코드에 규칙이 있고 구종은 확정 10종", () => {
  assert.equal(ALL_OUTCOMES.length, Object.keys(OUTCOME_INFO).length);
  assert.ok(ALL_OUTCOMES.length >= 30);
  assert.equal(PITCH_TYPES.length, 10);
  assert.ok(PITCH_TYPES.includes("SWEEPER") && PITCH_TYPES.includes("KNUCKLEBALL"));
  assert.ok(!(PITCH_TYPES as string[]).includes("SPLITTER"));
});

test("볼-스트라이크-파울-안타", () => {
  ok(atBat(
    [
      pitch(1, "BALL", sit(0, 0)),
      pitch(2, "STRIKE", sit(1, 0)),
      pitch(3, "FOUL", sit(1, 1), { battedBall: bb({ directionDeg: -60 }) }),
      inPlay(4, sit(1, 2)),
    ],
    res("SINGLE", [mv(B, "BATTER", 1, "HIT")]),
  ));
});

test("삼진(헛스윙), 볼넷, 몸에 맞는 공", () => {
  ok(atBat(
    [pitch(1, "STRIKE", sit(0, 0)), pitch(2, "SWING_MISS", sit(0, 1)), pitch(3, "SWING_MISS", sit(0, 2))],
    res("STRIKEOUT", [mv(B, "BATTER", "OUT")]),
  ));
  ok(atBat(
    [pitch(1, "BALL", sit(0, 0)), pitch(2, "BALL", sit(1, 0)), pitch(3, "BALL", sit(2, 0)), pitch(4, "BALL", sit(3, 0))],
    res("WALK", [mv(B, "BATTER", 1, "FORCED")]),
  ));
  ok(atBat([pitch(1, "HIT_BY_PITCH", sit(0, 0))], res("HIT_BY_PITCH", [mv(B, "BATTER", 1, "FORCED")])));
});

test("2스트라이크 번트 파울은 삼진", () => {
  assert.equal(nextCount(0, 2, "FOUL", true), null);
  assert.deepEqual(nextCount(0, 2, "FOUL", false), { balls: 0, strikes: 2 });
  ok(atBat(
    [
      pitch(1, "STRIKE", sit(0, 0)),
      pitch(2, "STRIKE", sit(0, 1)),
      pitch(3, "FOUL", sit(0, 2), { buntStance: true, battedBall: bb({ isBunt: true, launchAngleDeg: 20 }) }),
    ],
    res("STRIKEOUT", [mv(B, "BATTER", "OUT")]),
  ));
});

test("번트안타: 단타 + isBunt, 내야안타는 내야수 처리 필요", () => {
  ok(atBat(
    [inPlay(1, sit(0, 0), { isBunt: true, launchAngleDeg: -5, exitSpeedKmh: 40 }, 5)],
    res("INFIELD_SINGLE", [mv(B, "BATTER", 1, "HIT")]),
  ));
  bad(
    atBat([inPlay(1, sit(0, 0), {}, 8)], res("INFIELD_SINGLE", [mv(B, "BATTER", 1, "HIT")])),
    /내야수/,
  );
});

test("홈런: 만루 홈런은 4타점, 비거리는 홈런에만", () => {
  const full: Runners = { first: "R1", second: "R2", third: "R3" };
  const moves = [mv(B, "BATTER", "HOME", "HIT"), mv("R1", 1, "HOME", "HIT"), mv("R2", 2, "HOME", "HIT"), mv("R3", 3, "HOME", "HIT")];
  ok(atBat([inPlay(1, sit(0, 0, full), { launchAngleDeg: 30, homeRunDistanceM: 125 })], res("HOME_RUN", moves, 4)));
  bad(atBat([inPlay(1, sit(0, 0, full))], res("HOME_RUN", moves, 3)), /타점/);
  bad(atBat([inPlay(1, sit(0, 0, full), { homeRunDistanceM: 100 })], res("SINGLE", [mv(B, "BATTER", 1, "HIT")])), /비거리/);
  ok(atBat([inPlay(1, sit(0, 0, EMPTY), { launchAngleDeg: 18 })], res("INSIDE_THE_PARK_HOME_RUN", [mv(B, "BATTER", "HOME", "HIT")], 1)));
});

test("땅볼 병살, 라인드라이브 병살(귀루 실패), 삼중살", () => {
  const r1: Runners = { first: "R1", second: null, third: null };
  ok(atBat(
    [inPlay(1, sit(0, 0, r1), { launchAngleDeg: 0 }, 6)],
    res("GROUNDOUT_DOUBLE_PLAY", [mv(B, "BATTER", "OUT", "FORCE_OUT"), mv("R1", 1, "OUT", "FORCE_OUT")], 0, { fieldingSequence: [6, 4, 3] }),
  ));
  ok(atBat(
    [inPlay(1, sit(0, 0, r1), { launchAngleDeg: 15 }, 4)],
    res("LINEOUT_DOUBLE_PLAY", [mv(B, "BATTER", "OUT"), mv("R1", 1, "OUT", "DOUBLED_OFF")]),
  ));
  bad(
    atBat([inPlay(1, sit(0, 0, r1), {}, 6)], res("GROUNDOUT_DOUBLE_PLAY", [mv(B, "BATTER", "OUT")])),
    /아웃 2개/,
  );
  const r12: Runners = { first: "R1", second: "R2", third: null };
  ok(atBat(
    [inPlay(1, sit(0, 0, r12), {}, 5)],
    res("TRIPLE_PLAY", [mv(B, "BATTER", "OUT"), mv("R1", 1, "OUT"), mv("R2", 2, "OUT")]),
  ));
});

test("번트 병살: 땅볼 병살 + isBunt", () => {
  const r1: Runners = { first: "R1", second: null, third: null };
  ok(atBat(
    [inPlay(1, sit(0, 0, r1), { isBunt: true, launchAngleDeg: 40 }, 2)],
    res("GROUNDOUT_DOUBLE_PLAY", [mv(B, "BATTER", "OUT"), mv("R1", 1, "OUT")]),
  ));
});

test("희생플라이·희생번트·인필드플라이 조건", () => {
  const r3: Runners = { first: null, second: null, third: "R3" };
  ok(atBat([inPlay(1, sit(0, 0, r3, 1), { launchAngleDeg: 35 })],
    res("SAC_FLY", [mv(B, "BATTER", "OUT"), mv("R3", 3, "HOME", "TAG_UP")], 1)));
  bad(atBat([inPlay(1, sit(0, 0, r3, 2), { launchAngleDeg: 35 })],
    res("SAC_FLY", [mv(B, "BATTER", "OUT"), mv("R3", 3, "HOME", "TAG_UP")], 1)), /2아웃/);
  bad(atBat([inPlay(1, sit(0, 0, r3, 0), { launchAngleDeg: 35 })],
    res("SAC_FLY", [mv(B, "BATTER", "OUT")], 0)), /득점/);

  const r1: Runners = { first: "R1", second: null, third: null };
  ok(atBat([inPlay(1, sit(0, 0, r1), { isBunt: true, launchAngleDeg: -5 }, 2)],
    res("SAC_BUNT", [mv(B, "BATTER", "OUT", "SACRIFICE"), mv("R1", 1, 2, "SACRIFICE")])));
  bad(atBat([inPlay(1, sit(0, 0, r1), { isBunt: false }, 2)],
    res("SAC_BUNT", [mv(B, "BATTER", "OUT"), mv("R1", 1, 2)])), /번트/);

  const r12: Runners = { first: "R1", second: "R2", third: null };
  ok(atBat([inPlay(1, sit(0, 0, r12, 0), { launchAngleDeg: 70 }, 6)], res("INFIELD_FLY_OUT", [mv(B, "BATTER", "OUT")])));
  bad(atBat([inPlay(1, sit(0, 0, r1, 0), { launchAngleDeg: 70 }, 6)], res("INFIELD_FLY_OUT", [mv(B, "BATTER", "OUT")])), /인필드플라이/);
});

test("실책 출루, 안타 후 주루사, 낫아웃 출루, 파울 플라이 아웃", () => {
  ok(atBat([inPlay(1, sit(0, 0), {}, 6, true)], res("ERROR", [mv(B, "BATTER", 1, "ERROR")])));
  bad(atBat([inPlay(1, sit(0, 0), {}, 6, true)], res("GROUNDOUT", [mv(B, "BATTER", "OUT")])), /실책/);
  bad(atBat([inPlay(1, sit(0, 0), {}, 6, false)], res("ERROR", [mv(B, "BATTER", 1, "ERROR")])), /실책 표시/);

  // 안타를 치고 2루에서 아웃 (주루사): 안타는 안타, 타자는 OUT
  ok(atBat([inPlay(1, sit(0, 0))], res("SINGLE", [mv(B, "BATTER", "OUT", "OUT_ADVANCING")])));

  ok(atBat(
    [pitch(1, "STRIKE", sit(0, 0)), pitch(2, "STRIKE", sit(0, 1)), pitch(3, "SWING_MISS", sit(0, 2))],
    res("STRIKEOUT_REACHED", [mv(B, "BATTER", 1, "WILD_PITCH")]),
  ));

  ok(atBat(
    [pitch(1, "FOUL", sit(0, 0), { battedBall: bb({ launchAngleDeg: 60, directionDeg: -70 }), defense: { fielder: 2, spectacular: true, error: false } })],
    res("FOUL_OUT", [mv(B, "BATTER", "OUT")]),
  ));
});

test("고의사구는 투구 없이 가능, 투구 없는 일반 타석은 오류", () => {
  ok(atBat([], res("INTENTIONAL_WALK", [mv(B, "BATTER", 1, "FORCED")])));
  bad(atBat([], res("WALK", [mv(B, "BATTER", 1, "FORCED")])), /투구가 없습니다/);
});

// ── 투구 외 이벤트 ──
const ev = (type: NonPitchEvent["type"], afterPitchNo: number, extra: Partial<NonPitchEvent> = {}): NonPitchEvent => ({
  type, afterPitchNo, offsetMs: afterPitchNo * 12000 + 1000, runnerMoves: [], outsAdded: 0, ...extra,
});

test("타석 도중 도루 → 이후 투구의 상황(점수·아웃)에 반영", () => {
  const r1: Runners = { first: "R1", second: null, third: null };
  const steal = ev("STOLEN_BASE", 1, { playerId: "R1", runnerMoves: [mv("R1", 1, 2, "STOLEN_BASE")] });
  const p1 = pitch(1, "BALL", sit(0, 0, r1));
  const p2 = pitch(2, "STRIKE", sit(1, 0, { first: null, second: "R1", third: null }));
  ok(atBat([p1, p2, pitch(3, "SWING_MISS", sit(1, 1, { first: null, second: "R1", third: null })), pitch(4, "SWING_MISS", sit(1, 2, { first: null, second: "R1", third: null }))],
    res("STRIKEOUT", [mv(B, "BATTER", "OUT")]), [steal]));
});

test("타석 도중 도루사로 이닝 종료 → INCOMPLETE", () => {
  const r1: Runners = { first: "R1", second: null, third: null };
  const cs = ev("CAUGHT_STEALING", 1, { playerId: "R1", runnerMoves: [mv("R1", 1, "OUT", "CAUGHT_STEALING")], outsAdded: 1, fieldingSequence: [2, 6] });
  ok(atBat([pitch(1, "BALL", sit(0, 0, r1, 2))], res("INCOMPLETE", []), [cs]));
  // 이닝이 끝났는데 투구가 이어지면 오류
  bad(atBat([pitch(1, "BALL", sit(0, 0, r1, 2)), pitch(2, "STRIKE", sit(1, 0, r1, 2))], res("INCOMPLETE", []), [cs]), /이닝이 끝났는데|아웃카운트 불일치/);
  bad(atBat([pitch(1, "BALL", sit(0, 0, r1, 2))], res("INCOMPLETE", []), [ev("CAUGHT_STEALING", 1, { runnerMoves: [mv("R1", 1, 2)] })]), /아웃이 기록되지 않음|outsAdded/);
});

test("폭투로 3루 주자 득점 → 점수 반영", () => {
  const r3: Runners = { first: null, second: null, third: "R3" };
  const wp = ev("WILD_PITCH", 1, { runnerMoves: [mv("R3", 3, "HOME", "WILD_PITCH")] });
  ok(atBat(
    [pitch(1, "BALL", sit(0, 0, r3)), pitch(2, "STRIKE", sit(1, 0, EMPTY, 0, { away: 1, home: 0 })), pitch(3, "SWING_MISS", sit(1, 1, EMPTY, 0, { away: 1, home: 0 })), pitch(4, "SWING_MISS", sit(1, 2, EMPTY, 0, { away: 1, home: 0 }))],
    res("STRIKEOUT", [mv(B, "BATTER", "OUT")]), [wp],
  ));
  bad(
    atBat([pitch(1, "BALL", sit(0, 0, r3)), pitch(2, "STRIKE", sit(1, 0, EMPTY, 0, { away: 0, home: 0 }))], res("WALK", [mv(B, "BATTER", 1)]), [wp]),
    /점수 불일치/,
  );
});

test("타석 도중 투수 교체: 이후 투구에 pitcherId 기록", () => {
  const change = ev("PITCHING_CHANGE", 1, { playerId: "P2", replacedPlayerId: "P1" });
  const p1 = pitch(1, "BALL", sit(0, 0));
  const p2 = pitch(2, "STRIKE", sit(1, 0), { pitcherId: "P2" });
  const p3 = pitch(3, "SWING_MISS", sit(1, 1), { pitcherId: "P2" });
  const p4 = pitch(4, "SWING_MISS", sit(1, 2), { pitcherId: "P2" });
  const k = res("STRIKEOUT", [mv(B, "BATTER", "OUT")]);
  ok(atBat([p1, p2, p3, p4], k, [change]));
  // 교체 이벤트가 있는데 이전 투수로 계속 기록
  bad(atBat([p1, { ...p2, pitcherId: undefined }, p3, p4], k, [change]), /투수 불일치/);
  // 교체 이벤트 없이 투수가 바뀜
  bad(atBat([p1, p2, p3, p4], k, []), /투수 불일치/);
  bad(atBat([p1, p2, p3, p4], k, [ev("PITCHING_CHANGE", 1, { playerId: "P2" })]), /replacedPlayerId/);
});

test("교체·기타 이벤트 규칙", () => {
  const base = atBat([pitch(1, "HIT_BY_PITCH", sit(0, 0))], res("HIT_BY_PITCH", [mv(B, "BATTER", 1, "FORCED")]));
  ok({ ...base, events: [ev("MOUND_VISIT", 0), ev("REPLAY_REVIEW", 0), ev("PINCH_HITTER", 0, { playerId: "B1", replacedPlayerId: "B0", position: "PH" })] });
  bad({ ...base, events: [ev("MOUND_VISIT", 0, { outsAdded: 1, runnerMoves: [mv("R1", 1, "OUT")] })] }, /주루와 무관/);
  bad({ ...base, events: [ev("BALK", 0)] }, /주자 이동이 없음/);
  bad({ ...base, events: [ev("EJECTION", 9)] }, /afterPitchNo|playerId/);
});

// ── 일반 오류 검출 ──
test("잘못된 기록을 잡아낸다", () => {
  const single = res("SINGLE", [mv(B, "BATTER", 1, "HIT")]);
  const lone = (p: Pitch, r = single) => atBat([p], r);

  bad(lone(pitch(1, "BALL", sit(0, 1))), /0-0/);
  bad(atBat([pitch(1, "BALL", sit(0, 0)), pitch(3, "BALL", sit(1, 0))], single), /연속/);
  bad(atBat([pitch(1, "BALL", sit(0, 0)), pitch(2, "BALL", sit(0, 0))], single), /볼카운트 불일치/);
  bad(lone(pitch(1, "BALL", sit(0, 0), { swung: true })), /불일치/);
  bad(lone(pitch(1, "IN_PLAY", sit(0, 0), { swung: true })), /타구 정보 없음/);
  bad(lone(pitch(1, "BALL", sit(0, 0), { speedKmh: 300 })), /구속/);
  bad(atBat([pitch(1, "BALL", sit(0, 0)), pitch(2, "BALL", sit(1, 0), { offsetMs: 0 })], single), /offsetMs/);
  bad(lone(inPlay(1, sit(0, 0), { exitSpeedKmh: 400 })), /타구 속도/);
  bad(lone(inPlay(1, sit(0, 0), { launchAngleDeg: 120 })), /발사각/);
  bad(atBat([inPlay(1, sit(0, 0)), pitch(2, "BALL", sit(0, 0))], single), /인플레이 이후|종료된 타석/);
});

test("번트 자세 표시 규칙", () => {
  const single = res("INFIELD_SINGLE", [mv(B, "BATTER", 1, "HIT")]);
  // 번트 타구인데 번트 자세 표시가 없으면 오류
  const noStance = inPlay(1, sit(0, 0), { isBunt: true, launchAngleDeg: -5 }, 5);
  bad(atBat([{ ...noStance, buntStance: undefined }], single), /번트 자세 표시/);
  // 번트 자세로 지켜본 공(타구 없음)은 정상
  ok(atBat(
    [pitch(1, "STRIKE", sit(0, 0), { buntStance: true }), inPlay(2, sit(0, 1), { isBunt: true, launchAngleDeg: -5 }, 5)],
    single,
  ));
  // 번트 자세인데 인플레이 타구가 번트가 아니면 오류
  bad(atBat([pitch(1, "IN_PLAY", sit(0, 0), { buntStance: true, swung: true, battedBall: bb(), defense: { fielder: 5, spectacular: false, error: false } })], single), /번트가 아님/);
});

test("결과 정합성: 주자 위치·중복·아웃 수·타자 이동", () => {
  const r1: Runners = { first: "R1", second: null, third: null };
  const p = (s: PrePitchSituation) => [inPlay(1, s)];

  bad(atBat(p(sit(0, 0, r1)), res("SINGLE", [mv(B, "BATTER", 1, "HIT"), mv("R9", 1, 2, "HIT")])), /주자가 R9가 아님/);
  bad(atBat(p(sit(0, 0, r1)), res("SINGLE", [mv(B, "BATTER", 1, "HIT"), mv("R1", 1, 1, "HIT")])), /같은 베이스/);
  bad(atBat(p(sit(0, 0)), res("SINGLE", [])), /타자 이동이 없음/);
  bad(atBat(p(sit(0, 0)), { ...res("SINGLE", [mv(B, "BATTER", 1, "HIT")]), outsAdded: 1 }), /outsAdded/);
  bad(atBat(p(sit(0, 0)), res("SINGLE", [mv(B, "BATTER", 1, "HIT")], 1)), /타점/);
  bad(atBat(p(sit(0, 0, EMPTY, 2)), res("GROUNDOUT_DOUBLE_PLAY", [mv(B, "BATTER", "OUT"), mv("R1", 1, "OUT")])), /주자가|누적 아웃/);
  bad(atBat(p(sit(0, 0)), res("GROUNDOUT", [mv(B, "BATTER", 1)])), /타자가 아웃/);
  bad(atBat([pitch(1, "BALL", sit(0, 0))], res("WALK", [mv(B, "BATTER", 1)])), /볼넷을 만들지 않음/);
  bad(atBat([pitch(1, "BALL", sit(0, 0))], res("INCOMPLETE", [mv(B, "BATTER", 1)])), /미완료/);
  bad(atBat([inPlay(1, sit(0, 0))], res("INCOMPLETE", [])), /미완료로 기록/);
  bad(atBat([pitch(1, "STRIKE", sit(0, 0))], res("STRIKEOUT", [mv(B, "BATTER", "OUT")])), /삼진을 만들지 않음/);
  bad(atBat([pitch(1, "HIT_BY_PITCH", sit(0, 0))], res("WALK", [mv(B, "BATTER", 1)])), /볼넷을 만들지 않음/);
  bad(atBat([inPlay(1, sit(0, 0))], res("STRIKEOUT_REACHED", [mv(B, "BATTER", 1)])), /삼진을 만들지 않음/);
  bad(atBat(p(sit(0, 0)), { ...res("SINGLE", [mv("X", "BATTER", 1, "HIT")]) }), /runnerId/);
});

// ── 파생 분류 / 헬퍼 ──
test("타구 파생 분류와 구역", () => {
  assert.equal(classifyBattedBall({ launchAngleDeg: -10 }), "GROUNDBALL");
  assert.equal(classifyBattedBall({ launchAngleDeg: 9.9 }), "GROUNDBALL");
  assert.equal(classifyBattedBall({ launchAngleDeg: 10 }), "LINE_DRIVE");
  assert.equal(classifyBattedBall({ launchAngleDeg: 30 }), "FLY_BALL");
  assert.equal(classifyBattedBall({ launchAngleDeg: 60 }), "POP_UP");
  assert.equal(fieldZone(0), "CENTER");
  assert.equal(fieldZone(-40), "LEFT");
  assert.equal(fieldZone(20), "RIGHT_CENTER");
  assert.equal(fieldZone(44), "RIGHT");
  assert.equal(fieldZone(-50), "FOUL");
});

test("투구 시드는 deriveSeed로 단독 재현 가능한 형태로 저장된다", () => {
  assert.equal(pitch(7, "BALL", sit(0, 0)).pitchSeed, deriveSeed("game-1", "pitch", 7));
});

test("Firestore 저장 가능성: JSON 직렬화 왕복 후 동일 (undefined 필드 없음)", () => {
  const ab = atBat([pitch(1, "BALL", sit(0, 0)), inPlay(2, sit(1, 0))], res("SINGLE", [mv(B, "BATTER", 1, "HIT")]));
  assert.deepEqual(JSON.parse(JSON.stringify(ab)), ab);
});
