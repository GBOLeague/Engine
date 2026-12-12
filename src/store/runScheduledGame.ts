// 경기 하나를 잠금 → 입력 기록 → 실행 → 검증 → 확정까지 진행한다 (docs/data-model.md §7.3).
// 어느 단계에서든 실패하면 FAILED로 기록하고, 이미 확정된 경기는 건드리지 않는다.

import { runGame } from "../engine/game.ts";
import type { GameConfig, GameResult } from "../engine/game.ts";
import { validateGame } from "../engine/validateGame.ts";
import { deriveBoxScore } from "../engine/stats.ts";
import type { Pitcher, Team } from "../engine/types.ts";
import type { AtBatDoc, GameResultDoc, GameSchedule, GameStore } from "./types.ts";

/** 경기에 쓸 두 팀과 선발. 로스터·능력치는 호출 시점의 값이며 확정 전에 스냅샷으로 저장된다. */
export interface GameInput {
  home: Team;
  away: Team;
  homeStarter: Pitcher;
  awayStarter: Pitcher;
  /** 오늘 등판 가능한 구원·마무리 (우선순위 순) */
  bullpen?: GameConfig["bullpen"];
}

export interface RunDeps {
  /** 경기에 쓸 팀과 선발을 읽어 온다 (Firestore에서 읽는 단계에 해당) */
  loadInput: (schedule: GameSchedule) => Promise<GameInput> | GameInput;
  now: () => number;
  newRunId: () => string;
  /** SIMULATING이 이 시간 넘게 갱신이 없으면 중단된 것으로 본다 */
  staleMs?: number;
  /** 테스트에서 실패를 주입할 수 있다 */
  engine?: (cfg: GameConfig) => GameResult;
  validate?: (g: GameResult) => string[];
}

/** 중단 판정 기본값(임시, 8단계에서 실측 후 확정). data-model.md §7.4 */
export const DEFAULT_STALE_MS = 5 * 60_000;

export type RunOutcome =
  | { status: "COMPLETED"; gameId: string }
  | { status: "SKIPPED"; gameId: string; reason: "NOT_FOUND" | "ALREADY_COMPLETED" | "IN_PROGRESS" | "OUT_OF_ORDER" }
  | { status: "FAILED"; gameId: string; stage: string; message: string };

export function snapshotInput(input: GameInput) {
  const team = (t: Team) => ({ id: t.id, name: t.name, lineup: t.lineup, rotation: t.rotation, relievers: t.relievers, closer: t.closer });
  return { home: team(input.home), away: team(input.away), homeStarterId: input.homeStarter.id, awayStarterId: input.awayStarter.id, bullpen: input.bullpen ?? null };
}

function pitchingUsage(g: GameResult): GameResultDoc["pitching"] {
  const box = deriveBoxScore(g);
  return [...box.pitching.away, ...box.pitching.home].map((l) => ({ pitcherId: l.id, pitches: l.pitches }));
}

export async function runScheduledGame(store: GameStore, deps: RunDeps, gameId: string): Promise<RunOutcome> {
  const sched = await store.getSchedule(gameId);
  if (!sched) return { status: "SKIPPED", gameId, reason: "NOT_FOUND" };

  const runId = deps.newRunId();
  const claim = await store.claim(gameId, runId, deps.now(), deps.staleMs ?? DEFAULT_STALE_MS);
  if (!claim.ok) return { status: "SKIPPED", gameId, reason: claim.reason };
  const { seed, engineVersion } = claim.run;

  let stage = "INPUT";
  try {
    const input = await deps.loadInput(sched);
    if (!(await store.recordInput(gameId, runId, snapshotInput(input), deps.now()))) throw new Error("실행 권한을 잃음(입력 기록)");

    stage = "SIMULATE";
    const g = (deps.engine ?? runGame)({
      gameId, seed, date: sched.date, stadiumId: sched.stadiumId, home: input.home, away: input.away,
      homeStarter: input.homeStarter, awayStarter: input.awayStarter, bullpen: input.bullpen,
    });

    stage = "VALIDATE";
    const errors = (deps.validate ?? validateGame)(g);
    if (errors.length > 0) throw new Error(`정합성 검증 실패 ${errors.length}건: ${errors.slice(0, 3).join(" | ")}`);
    if (g.engineVersion !== engineVersion) throw new Error(`엔진 버전 불일치: 저장 ${engineVersion}, 실행 ${g.engineVersion}`);

    stage = "COMMIT";
    const result: GameResultDoc = {
      gameId, revealAt: sched.revealAt, score: g.score, lineScore: g.lineScore, winner: g.winner,
      totalPitches: g.totalPitches, durationMs: g.durationMs, engineVersion, seed,
      homeStarterId: input.homeStarter.id, awayStarterId: input.awayStarter.id,
      pitching: pitchingUsage(g),
    };
    const atBats: AtBatDoc[] = g.atBats.map((ab) => ({ ...ab, revealAt: sched.revealAt }));
    const c = await store.commit(gameId, runId, { result, atBats }, deps.now());
    if (!c.ok) throw new Error(`확정 거부: ${c.reason}`);
    return { status: "COMPLETED", gameId };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await store.fail(gameId, runId, { stage, message }, deps.now()); // 내 실행이 아니면 무시된다
    return { status: "FAILED", gameId, stage, message };
  }
}

export interface WeekSummary {
  completed: string[];
  stoppedAt?: RunOutcome;
}

/** 경기 순서대로 실행하다가 처음 실패하거나 건너뛴 경기에서 멈춘다. 이미 확정된 경기는 건너뛴다. */
export async function runGamesInOrder(store: GameStore, deps: RunDeps, gameIds: string[]): Promise<WeekSummary> {
  const completed: string[] = [];
  for (const id of gameIds) {
    const run = await store.getRun(id);
    if (run?.status === "COMPLETED") continue;
    const out = await runScheduledGame(store, deps, id);
    if (out.status === "COMPLETED") completed.push(id);
    else return { completed, stoppedAt: out };
  }
  return { completed };
}
