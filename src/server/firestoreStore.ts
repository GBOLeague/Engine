// GameStore의 Firestore(Admin SDK) 구현. 서버에서만 쓴다(브라우저 코드에서 import 금지).
// 동작 규칙의 기준은 src/store/memoryStore.ts이며 같은 시나리오 테스트를 통과해야 한다.
// 문서 구조는 docs/data-model.md §7.2.

import type { DocumentReference, Firestore, Transaction } from "firebase-admin/firestore";
import { deriveSeed } from "../engine/rng.ts";
import { assertTransition, GAME_TRANSITIONS } from "../model/status.ts";
import type { GameDoc } from "../league/seasonDocs.ts";
import type {
  AtBatDoc, ClaimResult, CommitPayload, CommitResult, GameResultDoc, GameRun, GameSchedule, GameStore, RunError,
} from "../store/types.ts";

/** 서버 전용 시즌 진행 문서 (`seasonRuns/{seasonId}`). 공개 문서에 두면 진행 상황이 새어 나간다 */
export interface SeasonRunDoc {
  seasonId: string;
  /** 경기 시드의 원본. 처음 만들 때 정하고 바꾸지 않는다 */
  seasonSeed: string;
  /** 시즌 동안 동결하는 엔진 버전 */
  engineVersion: string;
  nextSequence: number;
}

/** 시즌 진행 문서를 만든다. 이미 있으면 바꾸지 않고 기존 값을 돌려준다. */
export async function ensureSeasonRun(
  db: Firestore, seasonId: string, init: { seasonSeed: string; engineVersion: string },
): Promise<SeasonRunDoc> {
  const ref = db.collection("seasonRuns").doc(seasonId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) return snap.data() as SeasonRunDoc;
    const doc: SeasonRunDoc = { seasonId, ...init, nextSequence: 1 };
    tx.create(ref, doc);
    return doc;
  });
}

const toSchedule = (g: GameDoc): GameSchedule => ({
  gameId: g.id, sequenceNo: g.sequenceNo, date: g.date, homeTeamId: g.homeTeamId, awayTeamId: g.awayTeamId,
  stadiumId: g.stadiumId, revealAt: g.revealAt,
});

export class FirestoreGameStore implements GameStore {
  private db: Firestore;
  private seasonId: string;

  constructor(db: Firestore, seasonId: string) {
    this.db = db;
    this.seasonId = seasonId;
  }

  private ref(collection: string, id: string): DocumentReference {
    return this.db.collection(collection).doc(id);
  }

  private async read<T>(collection: string, id: string, tx?: Transaction): Promise<T | null> {
    const ref = this.ref(collection, id);
    const snap = await (tx ? tx.get(ref) : ref.get());
    return snap.exists ? (snap.data() as T) : null;
  }

  private async season(tx?: Transaction): Promise<SeasonRunDoc> {
    const s = await this.read<SeasonRunDoc>("seasonRuns", this.seasonId, tx);
    if (!s) throw new Error(`시즌 진행 문서가 없습니다: ${this.seasonId} (ensureSeasonRun을 먼저 호출)`);
    return s;
  }

  async getSchedule(gameId: string) {
    const g = await this.read<GameDoc>("games", gameId);
    return g && g.seasonId === this.seasonId ? toSchedule(g) : null;
  }

  /** 실행 문서는 처음 잠글 때 만든다. 그 전에는 SCHEDULED 상태를 만들어 돌려준다 */
  private initialRun(gameId: string, season: SeasonRunDoc): GameRun {
    return {
      gameId, status: "SCHEDULED", seed: deriveSeed(season.seasonSeed, "game", gameId),
      engineVersion: season.engineVersion, runId: null, heartbeatAtMs: null, attempts: 0, error: null,
      inputSnapshot: null, startedAtMs: null, completedAtMs: null,
    };
  }

  async getRun(gameId: string) {
    const run = await this.read<GameRun>("gameRuns", gameId);
    if (run) return run;
    return (await this.getSchedule(gameId)) ? this.initialRun(gameId, await this.season()) : null;
  }

  async getResult(gameId: string) {
    return this.read<GameResultDoc>("gameResults", gameId);
  }

  async getAtBats(gameId: string) {
    const snap = await this.db.collection("gameEvents").where("gameId", "==", gameId).get();
    return snap.docs.map((d) => d.data() as AtBatDoc).sort((a, b) => a.atBatNo - b.atBatNo);
  }

  async getNextSequence() {
    return (await this.season()).nextSequence;
  }

  async claim(gameId: string, runId: string, nowMs: number, staleMs: number): Promise<ClaimResult> {
    return this.db.runTransaction(async (tx): Promise<ClaimResult> => {
      const game = await this.read<GameDoc>("games", gameId, tx);
      if (!game || game.seasonId !== this.seasonId) return { ok: false, reason: "NOT_FOUND" };
      const season = await this.season(tx);
      const run = (await this.read<GameRun>("gameRuns", gameId, tx)) ?? this.initialRun(gameId, season);
      if (run.status === "COMPLETED") return { ok: false, reason: "ALREADY_COMPLETED" };

      if (run.status === "SIMULATING") {
        const stale = run.heartbeatAtMs === null || nowMs - run.heartbeatAtMs > staleMs;
        if (!stale) return { ok: false, reason: "IN_PROGRESS" };
        assertTransition(GAME_TRANSITIONS, "SIMULATING", "FAILED");
        run.status = "FAILED";
        run.error = { stage: "STALE", message: "heartbeat 만료로 중단된 것으로 판정됨", atMs: nowMs };
      }
      if (game.sequenceNo !== season.nextSequence) {
        if (run.error?.stage === "STALE") tx.set(this.ref("gameRuns", gameId), run);
        return { ok: false, reason: "OUT_OF_ORDER" };
      }

      assertTransition(GAME_TRANSITIONS, run.status, "SIMULATING");
      const claimed: GameRun = { ...run, status: "SIMULATING", runId, heartbeatAtMs: nowMs, startedAtMs: nowMs, attempts: run.attempts + 1 };
      tx.set(this.ref("gameRuns", gameId), claimed);
      return { ok: true, run: claimed };
    });
  }

  /** 내 실행(SIMULATING + 같은 runId)일 때만 patch를 쓴다 */
  private updateOwned(gameId: string, runId: string, patch: Partial<GameRun>): Promise<boolean> {
    return this.db.runTransaction(async (tx) => {
      const run = await this.read<GameRun>("gameRuns", gameId, tx);
      if (!run || run.status !== "SIMULATING" || run.runId !== runId) return false;
      tx.set(this.ref("gameRuns", gameId), { ...run, ...patch });
      return true;
    });
  }

  recordInput(gameId: string, runId: string, snapshot: unknown, nowMs: number) {
    return this.updateOwned(gameId, runId, { inputSnapshot: snapshot, heartbeatAtMs: nowMs });
  }

  heartbeat(gameId: string, runId: string, nowMs: number) {
    return this.updateOwned(gameId, runId, { heartbeatAtMs: nowMs });
  }

  async fail(gameId: string, runId: string, error: Omit<RunError, "atMs">, nowMs: number) {
    assertTransition(GAME_TRANSITIONS, "SIMULATING", "FAILED");
    return this.updateOwned(gameId, runId, { status: "FAILED", error: { ...error, atMs: nowMs } });
  }

  async commit(gameId: string, runId: string, payload: CommitPayload, nowMs: number): Promise<CommitResult> {
    return this.db.runTransaction(async (tx): Promise<CommitResult> => {
      const run = await this.read<GameRun>("gameRuns", gameId, tx);
      if (!run || run.status !== "SIMULATING" || run.runId !== runId) return { ok: false, reason: "NOT_OWNER" };
      const game = (await this.read<GameDoc>("games", gameId, tx))!;
      const season = await this.season(tx);
      const bad =
        game.sequenceNo !== season.nextSequence ||
        payload.result.gameId !== gameId ||
        payload.result.revealAt !== game.revealAt ||
        payload.atBats.length === 0 ||
        payload.atBats.some((ab, i) => ab.gameId !== gameId || ab.atBatNo !== i + 1 || ab.revealAt !== game.revealAt) ||
        payload.result.seed !== run.seed ||
        payload.result.engineVersion !== run.engineVersion;
      if (bad) return { ok: false, reason: "INVALID_PAYLOAD" };

      assertTransition(GAME_TRANSITIONS, "SIMULATING", "COMPLETED");
      // create는 문서가 이미 있으면 트랜잭션 전체를 실패시킨다: 확정 결과를 덮어쓰지 않는다
      for (const ab of payload.atBats) tx.create(this.ref("gameEvents", `${gameId}_${ab.atBatNo}`), ab);
      tx.create(this.ref("gameResults", gameId), payload.result);
      tx.set(this.ref("gameRuns", gameId), { ...run, status: "COMPLETED", completedAtMs: nowMs, heartbeatAtMs: nowMs, error: null });
      tx.update(this.ref("seasonRuns", this.seasonId), { nextSequence: season.nextSequence + 1 });
      return { ok: true };
    });
  }
}
