// 경기 진행 루프: 한 경기를 투구 단위로 끝까지 시뮬레이션해 타석 기록(AtBat[])을 만든다.
//
// - 투구마다 deriveSeed(경기 시드, "pitch", 투구 번호)로 rng를 만들어 그 투구의 모든 선택에 사용한다.
//   같은 경기 시드·엔진 버전·입력이면 같은 경기가 나온다 (재현성).
// - 정규 9이닝, 연장은 11회말까지, 이후 동점이면 무승부. 연장 승부치기 없음.
// - v0.1 단순화: 끝내기 상황에서도 그 타석의 모든 득점을 인정한다(타석 도중 폭투·보크 끝내기는 즉시 종료).
// - 투구 외 이벤트: 도루·도루 실패·폭투·포일·보크. 번트는 타석 시작 때 의도(희생/안타)를 정한다. 파울 플라이 아웃·낫아웃·견제 포함.

import { createRng, deriveSeed } from "./rng.ts";
import { simulatePitch } from "./pitching.ts";
import { canSacrifice, estimateDistance, resolveInPlay } from "./inPlay.ts";
import type { BattedBall } from "../model/battedBall.ts";
import type { FielderPosition } from "../model/base.ts";
import { advanceForced, applyMoves, countRuns, mv, walkMoves, EMPTY_RUNNERS } from "./runners.ts";
import type { Runners } from "./runners.ts";
import { ENGINE_VERSION } from "./types.ts";
import type { Batter, Pitcher, Team } from "./types.ts";
import { nextCount } from "../model/validateAtBat.ts";
import type { AtBat, Pitch } from "../model/atBat.ts";
import type { AtBatResult, NonPitchEvent, RunnerMove } from "../model/play.ts";

export interface GameConfig {
  gameId: string;
  seed: string;
  date: string; // YYYY-MM-DD
  stadiumId: string;
  home: Team;
  away: Team;
  maxInning?: number; // 기본 11
  /** 선발 투수 지정(없으면 팀의 1선발). 로테이션은 `rotationStarter`로 고른다. 팀 로스터에 속한 투수여야 한다. */
  awayStarter?: Pitcher;
  homeStarter?: Pitcher;
  /**
   * 오늘 등판할 수 있는 구원·마무리 ID (앞에 있을수록 먼저 올린다). 휴식 규칙은 호출자가 정한다(league/bullpen.ts).
   * 없으면 구원은 로스터 순서, 마무리는 항상 가능하다.
   */
  bullpen?: { away?: string[]; home?: string[] };
}

export interface GameResult {
  gameId: string;
  seed: string;
  engineVersion: string;
  date: string;
  stadiumId: string;
  homeTeamId: string;
  awayTeamId: string;
  /** 팀별 타순 선수 ID (타자 순환 검증용) */
  lineups: { away: string[]; home: string[] };
  atBats: AtBat[];
  score: { away: number; home: number };
  /** 이닝별 득점. 진행하지 않은 말 공격은 null */
  lineScore: { away: Array<number | null>; home: Array<number | null> };
  winner: "HOME" | "AWAY" | "DRAW";
  totalPitches: number;
  /** 문자중계 전체 재생 시간(ms) */
  durationMs: number;
}

type Side = "away" | "home";

interface PitcherTracker {
  team: Team;
  starterId: string;
  current: Pitcher;
  used: Set<string>;
  counts: Map<string, number>;
  /** 오늘 등판 가능한 구원·마무리 (우선순위 순) */
  available: string[];
}

/** 선발은 체력에 따라 85~110구, 구원은 30~60구 안팎에서 교체 대상이 된다. */
function pitchLimit(p: Pitcher, isStarter: boolean): number {
  const s = p.abilities.stamina;
  return isStarter ? Math.max(60, Math.min(115, 88 + (s - 50) * 0.8)) : Math.max(15, Math.min(60, 32 + (s - 40) * 0.6));
}

/**
 * 문자중계 타임라인 간격(ms). 경기당 목표 중계 시간 60분(decisions.md 확정)에 맞춘 값으로,
 * 평균 약 59분이 나온다. 설정값으로 옮길 수 있게 이 상수만 바꾸면 된다.
 */
export const TIMING = {
  betweenPitches: 8800,
  afterInPlay: 17000,
  afterAtBatEnd: 12000,
  halfInning: 20000,
  pitchingChange: 30000,
  runningEvent: 7000,
  jitter: 2000,
} as const;

/** 투구 외 이벤트(도루·폭투 등) 확률. 임시값이며 KBO 평균에 맞춰 보정한다. */
export const RUNNING = {
  stealBase: 0.042, // 1루 주자가 투구마다 도루를 시도할 기본 확률 (주력으로 가감)
  steal3rdFactor: 0.2, // 3루 도루는 2루 도루 시도율의 이 비율
  wildPitch: 0.015, // 볼·헛스윙 투구에서 주자가 있을 때 폭투·포일 확률
  balk: 0.0006,
  droppedThirdStrike: 0.012, // 헛스윙 삼진이 낫아웃이 될 기본 확률 (변화구는 2배, 직구계열은 1/3)
  pickoff: 0.0009, // 주자가 있을 때 투구 사이 견제사 확률 (주자 주력에 따라 가감)
  pickoffError: 0.0003, // 견제 실책으로 진루
  sacBunt: 0.2, // 희생번트 시도 상황에서 약한 타자의 시도 확률 기준값
} as const;

/** 타석 시작 때 번트 의도를 정한다: 희생번트(SAC), 안타를 노린 번트(HIT), 없음(null) */
function chooseBuntIntent(
  batter: Batter, runners: Runners, outs: number, inning: number, scoreDiff: number, rng: ReturnType<typeof createRng>,
): "SAC" | "HIT" | null {
  const a = batter.abilities;
  if (canSacrifice(runners, outs)) {
    const weak = Math.max(0, Math.min(1, (58 - (a.contact * 0.5 + a.power * 0.5)) / 22));
    let p = RUNNING.sacBunt * weak;
    if (inning >= 7 && Math.abs(scoreDiff) <= 1) p *= 1.8;
    if (scoreDiff > 3 || scoreDiff < -3) p *= 0.2;
    if (rng.chance(p)) return "SAC";
  }
  // 안타를 노린 번트: 주자가 없고 발이 빠르며 장타력이 낮은 타자
  if (runners.first === null && runners.second === null && runners.third === null && a.speed >= 62 && a.power < 52) {
    if (rng.chance((a.speed - 60) * 0.0012)) return "HIT";
  }
  return null;
}

const defaultBullpen = (t: Team) => [...t.relievers, t.closer].map((p) => p.id);

export function runGame(cfg: GameConfig): GameResult {
  const maxInning = cfg.maxInning ?? 11;
  const teams: Record<Side, Team> = { away: cfg.away, home: cfg.home };
  const awayStarter = cfg.awayStarter ?? cfg.away.starter;
  const homeStarter = cfg.homeStarter ?? cfg.home.starter;
  for (const [t, sp] of [[cfg.away, awayStarter], [cfg.home, homeStarter]] as const) {
    if (!t.rotation.some((p) => p.id === sp.id)) throw new Error(`${t.name}의 선발 로테이션에 없는 투수: ${sp.id}`);
  }
  const trackers: Record<Side, PitcherTracker> = {
    away: { team: cfg.away, starterId: awayStarter.id, current: awayStarter, used: new Set([awayStarter.id]), counts: new Map(), available: cfg.bullpen?.away ?? defaultBullpen(cfg.away) },
    home: { team: cfg.home, starterId: homeStarter.id, current: homeStarter, used: new Set([homeStarter.id]), counts: new Map(), available: cfg.bullpen?.home ?? defaultBullpen(cfg.home) },
  };
  const batterById = new Map<string, Batter>(
    [...cfg.away.lineup, ...cfg.home.lineup].map((b) => [b.id, b]),
  );
  // 수비 위치별 능력치: 지명타자는 수비하지 않는다. 투수(1)와 위치 정보가 없는 경우는 야수 평균을 쓴다.
  const fielders = (t: Team) => t.lineup.filter((b) => b.position !== "DH");
  const defenseAvg: Record<Side, number> = {
    away: avg(fielders(cfg.away).map((b) => b.abilities.defense)),
    home: avg(fielders(cfg.home).map((b) => b.abilities.defense)),
  };
  const defenseAt = (t: Team, fallback: number) => (pos: FielderPosition) =>
    t.lineup.find((b) => b.position === pos)?.abilities.defense ?? fallback;
  const defenseFn: Record<Side, (pos: FielderPosition) => number> = {
    away: defenseAt(cfg.away, defenseAvg.away),
    home: defenseAt(cfg.home, defenseAvg.home),
  };
  const catcherArm = (t: Team) => t.lineup.find((b) => b.position === 2)?.abilities.arm ?? 50;
  const armBehind: Record<Side, number> = { away: catcherArm(cfg.away), home: catcherArm(cfg.home) };

  const score = { away: 0, home: 0 };
  const lineScore: GameResult["lineScore"] = { away: [], home: [] };
  const lineupIdx: Record<Side, number> = { away: 0, home: 0 };
  const atBats: AtBat[] = [];
  let pitchNo = 0;
  let atBatNo = 0;
  let halfInningNo = 0;
  let clock = 0;
  let over = false;

  const gap = (rng: ReturnType<typeof createRng>, ms: number, jitter: number) =>
    Math.max(3000, Math.round(ms + rng.normal(0, jitter)));

  /** 타석 시작 전 투수 교체 여부를 판단한다. */
  function pitchingChange(side: Side, inning: number, atHalfStart: boolean, lead: number): NonPitchEvent | null {
    const t = trackers[side];
    const pc = t.counts.get(t.current.id) ?? 0;
    const isStarter = t.current.id === t.starterId;
    let next: Pitcher | undefined;

    const closer = t.team.closer;
    const fresh = t.available.filter((id) => !t.used.has(id));
    const byId = (id: string | undefined) => [...t.team.relievers, closer].find((p) => p.id === id);
    const saveSituation = inning >= 9 && lead >= 1 && lead <= 3 && atHalfStart;
    const limit = pitchLimit(t.current, isStarter);
    if (saveSituation && fresh.includes(closer.id)) next = closer;
    else if (pc >= limit) next = byId(fresh.find((id) => id !== closer.id) ?? fresh[0]);
    if (!next || next.id === t.current.id) return null;

    const ev: NonPitchEvent = {
      type: "PITCHING_CHANGE",
      afterPitchNo: 0,
      offsetMs: clock,
      playerId: next.id,
      replacedPlayerId: t.current.id,
      position: 1,
      runnerMoves: [],
      outsAdded: 0,
    };
    t.current = next;
    t.used.add(next.id);
    clock += TIMING.pitchingChange;
    return ev;
  }

  for (let inning = 1; inning <= maxInning && !over; inning++) {
    for (const half of ["TOP", "BOTTOM"] as const) {
      const batSide: Side = half === "TOP" ? "away" : "home";
      const fieldSide: Side = half === "TOP" ? "home" : "away";

      // 9회 이후 말 공격 전에 홈팀이 이기고 있으면 말 공격 없이 종료
      if (half === "BOTTOM" && inning >= 9 && score.home > score.away) {
        lineScore.home.push(null);
        over = true;
        break;
      }

      halfInningNo++;
      let outs = 0;
      let runners: Runners = { ...EMPTY_RUNNERS };
      let runsThisHalf = 0;
      let firstAtBatOfHalf = true;
      clock += TIMING.halfInning; // 이닝 교대

      while (outs < 3) {
        const batter: Batter = teams[batSide].lineup[lineupIdx[batSide]];
        lineupIdx[batSide] = (lineupIdx[batSide] + 1) % 9;
        atBatNo++;

        const events: NonPitchEvent[] = [];
        const change = pitchingChange(fieldSide, inning, firstAtBatOfHalf, score[fieldSide] - score[batSide]);
        if (change) events.push(change);
        firstAtBatOfHalf = false;

        const tracker = trackers[fieldSide];
        const pitcher = tracker.current;
        const startingPitcherId = pitcher.id;

        const buntIntent = chooseBuntIntent(
          batter, runners, outs, inning, score[batSide] - score[fieldSide],
          createRng(deriveSeed(cfg.seed, "bunt", atBatNo)),
        );

        const pitches: Pitch[] = [];
        let balls = 0;
        let strikes = 0;
        let result: AtBatResult | null = null;

        while (!result) {
          pitchNo++;
          const pitchSeed = deriveSeed(cfg.seed, "pitch", pitchNo);
          const rng = createRng(pitchSeed);
          const pc = tracker.counts.get(pitcher.id) ?? 0;
          const situation = {
            inning, half, outs: outs as 0 | 1 | 2, balls: balls as 0 | 1 | 2 | 3, strikes: strikes as 0 | 1 | 2,
            runners: { ...runners }, score: { ...score },
          };

          // 번트 의도는 아직 유효할 때만 자세를 잡는다 (주자 상황이 바뀌면 희생번트는 취소)
          const bunt =
            buntIntent === "SAC" ? canSacrifice(runners, outs)
            : buntIntent === "HIT" ? runners.first === null && runners.second === null && runners.third === null
            : false;
          const sim = simulatePitch(
            { pitcher, batter, balls, strikes, pitchCount: pc, bunt, runnersOn: [runners.first, runners.second, runners.third].filter(Boolean).length },
            rng,
          );
          tracker.counts.set(pitcher.id, pc + 1);

          let battedBall = sim.battedBall;
          let defense: Pitch["defense"];
          let atBatEnd: AtBatResult | null = null;

          if (sim.result === "IN_PLAY") {
            const res = resolveInPlay(
              {
                bb: sim.battedBall!, batter, runners, outs: outs as 0 | 1 | 2, defenseAvg: defenseAvg[fieldSide], defenseAt: defenseFn[fieldSide],
                ...(buntIntent ? { buntIntent } : {}),
              },
              rng,
            );
            if (res.homeRunDistanceM !== undefined) battedBall = { ...sim.battedBall!, homeRunDistanceM: res.homeRunDistanceM };
            defense = { fielder: res.fielder, spectacular: res.spectacular, error: res.error };
            atBatEnd = {
              outcome: res.outcome,
              runnerMoves: res.runnerMoves,
              outsAdded: res.outsAdded,
              rbi: res.rbi,
              ...(res.fieldingSequence ? { fieldingSequence: res.fieldingSequence } : {}),
            };
          } else if (sim.result === "HIT_BY_PITCH") {
            const w = walkMoves(runners, batter.id, rng);
            atBatEnd = { outcome: "HIT_BY_PITCH", runnerMoves: w.moves, outsAdded: 0, rbi: w.rbi };
          } else if (sim.result === "FOUL" && sim.battedBall && caughtFoul(createRng(deriveSeed(pitchSeed, "foul")), sim.battedBall)) {
            // 파울 플라이 아웃: 파울 지역에서 포구되면 타석 종료 (삼진 카운트와 무관하게 타자 아웃)
            const frng = createRng(deriveSeed(pitchSeed, "foul-fielder"));
            defense = { fielder: foulFielder(frng, sim.battedBall), spectacular: false, error: false };
            atBatEnd = { outcome: "FOUL_OUT", runnerMoves: [mv(batter.id, "BATTER", "OUT", "BATTED_BALL")], outsAdded: 1, rbi: 0 };
          } else {
            const next = nextCount(balls, strikes, sim.result, sim.battedBall?.isBunt === true);
            if (next === null) {
              if (sim.result === "BALL") {
                const w = walkMoves(runners, batter.id, rng);
                atBatEnd = { outcome: "WALK", runnerMoves: w.moves, outsAdded: 0, rbi: w.rbi };
              } else if (
                sim.result === "SWING_MISS" && (runners.first === null || outs === 2) &&
                droppedThird(createRng(deriveSeed(pitchSeed, "dropped")), sim.type)
              ) {
                // 낫아웃: 1루가 비었거나 2아웃이면 타자가 1루로 달릴 수 있다. 주자는 강제 진루만 한다.
                const cause = createRng(deriveSeed(pitchSeed, "dropped-cause")).chance(0.7) ? "WILD_PITCH" : "PASSED_BALL";
                const moves = advanceForced(runners, cause, { third: 0, second: 0 }, rng);
                moves.push(mv(batter.id, "BATTER", 1, cause));
                atBatEnd = { outcome: "STRIKEOUT_REACHED", runnerMoves: moves, outsAdded: 0, rbi: 0 };
              } else {
                atBatEnd = {
                  outcome: "STRIKEOUT",
                  runnerMoves: [mv(batter.id, "BATTER", "OUT", "STRIKEOUT")],
                  outsAdded: 1,
                  rbi: 0,
                };
              }
            } else {
              balls = next.balls;
              strikes = next.strikes;
            }
          }

          // 문자중계 타임라인: 투구 시각과 다음 투구까지의 간격
          const offsetMs = clock;
          clock += atBatEnd
            ? gap(rng, sim.result === "IN_PLAY" ? TIMING.afterInPlay : TIMING.afterAtBatEnd, TIMING.jitter)
            : gap(rng, TIMING.betweenPitches, TIMING.jitter);

          const pitch: Pitch = {
            pitchNo,
            ...(pitcher.id !== startingPitcherId ? { pitcherId: pitcher.id } : {}),
            type: sim.type,
            speedKmh: sim.speedKmh,
            location: sim.location,
            swung: sim.swung,
            ...(sim.buntStance ? { buntStance: sim.buntStance } : {}),
            result: sim.result,
            situation,
            ...(battedBall ? { battedBall } : {}),
            ...(defense ? { defense } : {}),
            offsetMs,
            pitchSeed,
          };
          pitches.push(pitch);
          if (atBatEnd) {
            result = atBatEnd;
            break;
          }

          // 타석이 이어지는 투구 뒤의 주루 이벤트 (도루·폭투·포일·보크)
          const ev = runningEvent(
            createRng(deriveSeed(pitchSeed, "running")), sim, runners, outs, batterById, armBehind[fieldSide], pitchNo, clock,
          );
          if (ev) {
            events.push(ev);
            clock += TIMING.runningEvent;
            runners = applyMoves(runners, ev.runnerMoves).runners;
            outs += ev.outsAdded;
            const evRuns = countRuns(ev.runnerMoves);
            score[batSide] += evRuns;
            runsThisHalf += evRuns;
            // 이닝이 끝났거나 끝내기: 타석은 미완료로 끝난다
            if (outs >= 3 || (half === "BOTTOM" && inning >= 9 && score.home > score.away)) {
              result = { outcome: "INCOMPLETE", runnerMoves: [], outsAdded: 0, rbi: 0 };
            }
          }
        }

        atBats.push({
          gameId: cfg.gameId,
          atBatNo,
          halfInningNo,
          date: cfg.date,
          stadiumId: cfg.stadiumId,
          homeTeamId: cfg.home.id,
          awayTeamId: cfg.away.id,
          pitcherId: startingPitcherId,
          batterId: batter.id,
          pitches,
          events,
          result,
        });

        // 결과 반영 (타석 도중 이벤트의 아웃·득점은 이미 반영됨)
        const applied = applyMoves(runners, result.runnerMoves);
        runners = applied.runners;
        outs += result.outsAdded;
        const runs = countRuns(result.runnerMoves);
        score[batSide] += runs;
        runsThisHalf += runs;
        // 타석 도중 이닝이 끝나면 그 타자가 다음 공격의 선두 타자가 된다
        if (result.outcome === "INCOMPLETE") lineupIdx[batSide] = (lineupIdx[batSide] + 8) % 9;

        if (half === "BOTTOM" && inning >= 9 && score.home > score.away) {
          over = true; // 끝내기
          break;
        }
      }

      lineScore[batSide].push(runsThisHalf);
      if (over) break;
    }

    // 9회 이후 이닝이 끝났을 때 승부가 갈렸으면 종료
    if (!over && inning >= 9 && score.away !== score.home) over = true;
  }

  // 말 공격이 진행되지 않은 이닝은 lineScore.home을 null로 맞춘다 (자리 맞춤)
  while (lineScore.home.length < lineScore.away.length) lineScore.home.push(null);

  const totalPitches = atBats.reduce((n, ab) => n + ab.pitches.length, 0);
  return {
    gameId: cfg.gameId,
    seed: cfg.seed,
    engineVersion: ENGINE_VERSION,
    date: cfg.date,
    stadiumId: cfg.stadiumId,
    homeTeamId: cfg.home.id,
    awayTeamId: cfg.away.id,
    lineups: { away: cfg.away.lineup.map((b) => b.id), home: cfg.home.lineup.map((b) => b.id) },
    atBats,
    score,
    lineScore,
    winner: score.home > score.away ? "HOME" : score.away > score.home ? "AWAY" : "DRAW",
    totalPitches,
    durationMs: clock,
  };
}

/**
 * 타석이 이어지는 투구 직후의 주루 이벤트를 결정한다. 한 투구에 하나만 일어난다.
 * 도루: 주력이 빠른 1루 주자(2루가 비었을 때)가 주로 시도, 3루 도루는 드물다.
 * 폭투·포일: 볼·헛스윙에서 모든 주자가 한 베이스 진루. 보크: 모든 주자 진루.
 */
function runningEvent(
  rng: ReturnType<typeof createRng>,
  sim: { type: string; result: string },
  r: Runners,
  outs: number,
  byId: Map<string, Batter>,
  catcherArm: number,
  afterPitchNo: number,
  offsetMs: number,
): NonPitchEvent | null {
  if (!r.first && !r.second && !r.third) return null;
  const base = { afterPitchNo, offsetMs };

  // 도루 (헛스윙·스트라이크·볼 투구 중)
  if (["BALL", "STRIKE", "SWING_MISS"].includes(sim.result)) {
    const tryOne = (from: 1 | 2, id: string, factor: number): NonPitchEvent | null => {
      const speed = byId.get(id)?.abilities.speed ?? 50;
      const pTry = Math.max(0.001, Math.min(0.1, (RUNNING.stealBase + (speed - 50) * 0.0014) * factor));
      if (!rng.chance(pTry)) return null;
      const pSafe = Math.max(0.5, Math.min(0.92, 0.72 + (speed - 50) * 0.004 - (catcherArm - 50) * 0.003));
      const to = (from + 1) as 2 | 3;
      if (rng.chance(pSafe)) {
        return { type: "STOLEN_BASE", ...base, playerId: id, runnerMoves: [mv(id, from, to, "STOLEN_BASE")], outsAdded: 0 };
      }
      return {
        type: "CAUGHT_STEALING", ...base, playerId: id,
        runnerMoves: [mv(id, from, "OUT", "CAUGHT_STEALING")], outsAdded: 1,
        fieldingSequence: to === 2 ? [2, 6] : [2, 5],
      };
    };
    // 주자가 2루→3루로 가면 3루가 비어 있어야 한다. 3루 주자의 단독 홈스틸은 생성하지 않는다.
    if (r.first && !r.second) {
      const e = tryOne(1, r.first, 1);
      if (e) return e;
    } else if (r.second && !r.third && outs < 2) {
      const e = tryOne(2, r.second, RUNNING.steal3rdFactor);
      if (e) return e;
    }
  }

  // 견제 (투구 사이): 견제사 또는 견제 실책. 1루 주자 위주, 2루 주자는 드물다.
  const pickId = r.first ?? r.second;
  if (pickId) {
    const from = r.first ? 1 : 2;
    const speed = byId.get(pickId)?.abilities.speed ?? 50;
    const pOut = Math.max(0.0002, RUNNING.pickoff * (from === 1 ? 1 : 0.4) * (1 - (speed - 50) * 0.01));
    if (rng.chance(pOut)) {
      return {
        type: "PICKOFF", ...base, playerId: pickId,
        runnerMoves: [mv(pickId, from, "OUT", "PICKOFF")], outsAdded: 1,
        fieldingSequence: from === 1 ? [1, 3] : [1, 6],
      };
    }
    if (from === 1 && !r.second && rng.chance(RUNNING.pickoffError)) {
      return { type: "PICKOFF_ERROR", ...base, playerId: pickId, runnerMoves: [mv(pickId, 1, 2, "ERROR")], outsAdded: 0 };
    }
  }

  // 폭투·포일 (볼 또는 헛스윙)
  if (sim.result === "BALL" || sim.result === "SWING_MISS") {
    const breaking = ["CURVE", "SWEEPER", "FORKBALL", "SLIDER", "KNUCKLEBALL"].includes(sim.type);
    const p = RUNNING.wildPitch * (breaking ? 1.5 : 0.7) * (sim.type === "KNUCKLEBALL" ? 3 : 1);
    if (rng.chance(p)) {
      const type = rng.chance(0.7) ? "WILD_PITCH" : "PASSED_BALL";
      return { type, ...base, runnerMoves: advanceAll(r, type), outsAdded: 0 };
    }
  }
  if (rng.chance(RUNNING.balk)) {
    return { type: "BALK", ...base, runnerMoves: advanceAll(r, "BALK"), outsAdded: 0 };
  }
  return null;
}

/** 파울 타구가 포구되는지: 높이 뜬 타구일수록 잡힌다. 낮고 빠른 파울은 잡히지 않는다. */
function caughtFoul(rng: ReturnType<typeof createRng>, bb: BattedBall): boolean {
  const a = bb.launchAngleDeg;
  const p = a >= 55 ? 0.032 : a >= 35 ? 0.016 : a >= 25 ? 0.005 : 0;
  return rng.chance(p * (bb.isBunt ? 0.7 : 1));
}

/** 포구 야수: 높이 솟은 타구는 포수·내야수, 낮고 먼 타구는 외야수 */
function foulFielder(rng: ReturnType<typeof createRng>, bb: BattedBall): FielderPosition {
  const reach = estimateDistance(bb);
  if (bb.launchAngleDeg >= 60 || reach < 45) {
    return rng.weighted<FielderPosition>([
      { value: 2, weight: 40 }, { value: 5, weight: 25 }, { value: 3, weight: 25 }, { value: 1, weight: 5 }, { value: 4, weight: 5 },
    ]);
  }
  if (reach < 70) return bb.directionDeg < 0 ? 5 : 3;
  return bb.directionDeg < 0 ? 7 : 9;
}

/** 낫아웃 가능 여부: 변화구일수록 포구하지 못하는 일이 잦다 */
function droppedThird(rng: ReturnType<typeof createRng>, type: string): boolean {
  const breaking = ["CURVE", "SWEEPER", "FORKBALL", "SLIDER", "KNUCKLEBALL"].includes(type);
  const p = RUNNING.droppedThirdStrike * (type === "KNUCKLEBALL" ? 4 : breaking ? 2 : 1 / 3);
  return rng.chance(p);
}

/** 모든 주자가 한 베이스씩 진루 */
function advanceAll(r: Runners, cause: "WILD_PITCH" | "PASSED_BALL" | "BALK"): RunnerMove[] {
  const moves: RunnerMove[] = [];
  if (r.third) moves.push(mv(r.third, 3, "HOME", cause));
  if (r.second) moves.push(mv(r.second, 2, 3, cause));
  if (r.first) moves.push(mv(r.first, 1, 2, cause));
  return moves;
}

function avg(xs: number[]): number {
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}
