// GameStore의 메모리 구현. 동작 규칙의 기준 구현이며 Firestore 구현은 같은 테스트를 통과해야 한다.
// 모든 연산은 한 번에 끝나는 동기 코드라 트랜잭션처럼 원자적이다. 저장·조회 시 복사해 외부 변경이 새어들지 않게 한다.

import { deriveSeed } from "../engine/rng.ts";
import { assertTransition, GAME_TRANSITIONS } from "../model/status.ts";
import type {
  AtBatDoc, ClaimResult, CommitPayload, CommitResult, GameResultDoc, GameRun, GameSchedule, GameStore, RunError,
} from "./types.ts";

const copy = <T>(x: T): T => structuredClone(x);

export interface MemoryStoreOptions {
  /** 시즌 시드. 경기 시드는 deriveSeed(시즌 시드, "game", gameId) */
  seasonSeed: string;
  engineVersion: string;
}

export class MemoryGameStore implements GameStore {
  private schedules = new Map<string, GameSchedule>();
  private runs = new Map<string, GameRun>();
  private results = new Map<string, GameResultDoc>();
  private atBats = new Map<string, AtBatDoc[]>();
  private nextSequence = 1;

  constructor(schedules: GameSchedule[], opt: MemoryStoreOptions) {
    const seqs = schedules.map((s) => s.sequenceNo).sort((a, b) => a - b);
    if (seqs.some((n, i) => n !== i + 1)) throw new Error("sequenceNo는 1부터 빠짐없이 이어져야 합니다");
    if (new Set(schedules.map((s) => s.gameId)).size !== schedules.length) throw new Error("gameId가 중복됩니다");
    for (const s of schedules) {
      this.schedules.set(s.gameId, copy(s));
      this.runs.set(s.gameId, {
        gameId: s.gameId, status: "SCHEDULED", seed: deriveSeed(opt.seasonSeed, "game", s.gameId),
        engineVersion: opt.engineVersion, runId: null, heartbeatAtMs: null, attempts: 0, error: null,
        inputSnapshot: null, startedAtMs: null, completedAtMs: null,
      });
    }
  }

  async getSchedule(gameId: string) { return copy(this.schedules.get(gameId) ?? null); }
  async getRun(gameId: string) { return copy(this.runs.get(gameId) ?? null); }
  async getResult(gameId: string) { return copy(this.results.get(gameId) ?? null); }
  async getAtBats(gameId: string) { return copy(this.atBats.get(gameId) ?? []); }
  async getNextSequence() { return this.nextSequence; }

  async claim(gameId: string, runId: string, nowMs: number, staleMs: number): Promise<ClaimResult> {
    const run = this.runs.get(gameId);
    const sched = this.schedules.get(gameId);
    if (!run || !sched) return { ok: false, reason: "NOT_FOUND" };
    if (run.status === "COMPLETED") return { ok: false, reason: "ALREADY_COMPLETED" };

    if (run.status === "SIMULATING") {
      const stale = run.heartbeatAtMs === null || nowMs - run.heartbeatAtMs > staleMs;
      if (!stale) return { ok: false, reason: "IN_PROGRESS" };
      // 중단된 실행: 실패로 돌려놓고 이어서 잠근다
      assertTransition(GAME_TRANSITIONS, "SIMULATING", "FAILED");
      run.status = "FAILED";
      run.error = { stage: "STALE", message: "heartbeat 만료로 중단된 것으로 판정됨", atMs: nowMs };
    }
    if (sched.sequenceNo !== this.nextSequence) return { ok: false, reason: "OUT_OF_ORDER" };

    assertTransition(GAME_TRANSITIONS, run.status, "SIMULATING");
    run.status = "SIMULATING";
    run.runId = runId;
    run.heartbeatAtMs = nowMs;
    run.startedAtMs = nowMs;
    run.attempts += 1;
    return { ok: true, run: copy(run) };
  }

  private owned(gameId: string, runId: string): GameRun | null {
    const run = this.runs.get(gameId);
    return run && run.status === "SIMULATING" && run.runId === runId ? run : null;
  }

  async recordInput(gameId: string, runId: string, snapshot: unknown, nowMs: number) {
    const run = this.owned(gameId, runId);
    if (!run) return false;
    run.inputSnapshot = copy(snapshot);
    run.heartbeatAtMs = nowMs;
    return true;
  }

  async heartbeat(gameId: string, runId: string, nowMs: number) {
    const run = this.owned(gameId, runId);
    if (!run) return false;
    run.heartbeatAtMs = nowMs;
    return true;
  }

  async commit(gameId: string, runId: string, payload: CommitPayload, nowMs: number): Promise<CommitResult> {
    const run = this.owned(gameId, runId);
    if (!run) return { ok: false, reason: "NOT_OWNER" };
    const sched = this.schedules.get(gameId)!;
    const bad =
      payload.result.gameId !== gameId ||
      payload.result.revealAt !== sched.revealAt ||
      payload.atBats.length === 0 ||
      payload.atBats.some((ab, i) => ab.gameId !== gameId || ab.atBatNo !== i + 1 || ab.revealAt !== sched.revealAt) ||
      payload.result.seed !== run.seed ||
      payload.result.engineVersion !== run.engineVersion;
    if (bad) return { ok: false, reason: "INVALID_PAYLOAD" };

    assertTransition(GAME_TRANSITIONS, "SIMULATING", "COMPLETED");
    // 여기서부터는 중간에 실패할 수 있는 코드가 없다 (원자적 확정)
    this.atBats.set(gameId, copy(payload.atBats));
    this.results.set(gameId, copy(payload.result));
    run.status = "COMPLETED";
    run.completedAtMs = nowMs;
    run.heartbeatAtMs = nowMs;
    run.error = null;
    this.nextSequence += 1;
    return { ok: true };
  }

  async fail(gameId: string, runId: string, error: Omit<RunError, "atMs">, nowMs: number) {
    const run = this.owned(gameId, runId);
    if (!run) return false;
    assertTransition(GAME_TRANSITIONS, "SIMULATING", "FAILED");
    run.status = "FAILED";
    run.error = { ...error, atMs: nowMs };
    return true;
  }
}
