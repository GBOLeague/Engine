// 경기 확정 저장소 인터페이스와 문서 타입 (docs/data-model.md §7).
// 실제 저장소(Firestore)는 이 인터페이스를 구현한다. 지금은 메모리 구현만 있다.

import type { GameStatus } from "../model/status.ts";
import type { AtBat } from "../model/atBat.ts";
import type { GameResult } from "../engine/game.ts";

/** 공개 일정 문서 (`games/{gameId}`) */
export interface GameSchedule {
  gameId: string;
  /** 시즌 전체 경기를 날짜·경기 순으로 나눈 연속 번호 (1부터). 경기는 이 순서대로만 확정된다. */
  sequenceNo: number;
  date: string;
  homeTeamId: string;
  awayTeamId: string;
  stadiumId: string;
  /** 공개 시각 (epoch ms). 하루 5경기는 같은 값 */
  revealAt: number;
}

export interface RunError {
  stage: string;
  message: string;
  atMs: number;
}

/** 관리자 전용 실행 상태 문서 (`gameRuns/{gameId}`) */
export interface GameRun {
  gameId: string;
  status: GameStatus;
  /** 일정 생성 때 정해진 경기 시드. 재시도해도 바뀌지 않는다 */
  seed: string;
  engineVersion: string;
  /** 현재(또는 마지막) 실행자 식별자. 확정은 이 값이 같을 때만 가능 */
  runId: string | null;
  heartbeatAtMs: number | null;
  attempts: number;
  error: RunError | null;
  /** 경기 시작 때의 로스터·능력치 스냅샷 */
  inputSnapshot: unknown | null;
  startedAtMs: number | null;
  completedAtMs: number | null;
}

/** 공개 시각 이후 읽을 수 있는 결과 문서 (`gameResults/{gameId}`) */
export interface GameResultDoc {
  gameId: string;
  revealAt: number;
  score: GameResult["score"];
  lineScore: GameResult["lineScore"];
  winner: GameResult["winner"];
  totalPitches: number;
  durationMs: number;
  engineVersion: string;
  seed: string;
  homeStarterId: string;
  awayStarterId: string;
  /** 등판한 투수와 투구 수. 다음 경기의 구원 휴식 판단에 쓴다 */
  pitching: Array<{ pitcherId: string; pitches: number }>;
}

/** 타석 문서 (`gameEvents/{gameId}_{atBatNo}`). 보안 규칙이 문서만 보고 판단하도록 revealAt을 복사해 둔다 */
export type AtBatDoc = AtBat & { revealAt: number };

export interface CommitPayload {
  result: GameResultDoc;
  atBats: AtBatDoc[];
}

export type ClaimResult =
  | { ok: true; run: GameRun }
  | { ok: false; reason: "NOT_FOUND" | "ALREADY_COMPLETED" | "IN_PROGRESS" | "OUT_OF_ORDER" };

export type CommitResult = { ok: true } | { ok: false; reason: "NOT_OWNER" | "INVALID_PAYLOAD" };

export interface GameStore {
  getSchedule(gameId: string): Promise<GameSchedule | null>;
  getRun(gameId: string): Promise<GameRun | null>;
  getResult(gameId: string): Promise<GameResultDoc | null>;
  getAtBats(gameId: string): Promise<AtBatDoc[]>;
  /** 다음에 확정할 수 있는 경기 순번 */
  getNextSequence(): Promise<number>;

  /**
   * 잠금(원자적): SCHEDULED/FAILED이고 순번이 맞을 때만 SIMULATING으로 바꾼다.
   * heartbeat가 staleMs보다 오래된 SIMULATING은 FAILED로 돌린 뒤 같은 호출에서 이어서 잠근다.
   */
  claim(gameId: string, runId: string, nowMs: number, staleMs: number): Promise<ClaimResult>;
  /** 내 실행(runId)일 때만 입력 스냅샷을 기록하고 heartbeat를 갱신한다 */
  recordInput(gameId: string, runId: string, snapshot: unknown, nowMs: number): Promise<boolean>;
  heartbeat(gameId: string, runId: string, nowMs: number): Promise<boolean>;
  /** 확정(원자적): 내 실행일 때만 타석·결과·상태·다음 순번을 한 번에 쓴다. COMPLETED는 다시 쓸 수 없다 */
  commit(gameId: string, runId: string, payload: CommitPayload, nowMs: number): Promise<CommitResult>;
  /** 실패 기록: 내 실행(SIMULATING)일 때만 FAILED로 바꾼다 */
  fail(gameId: string, runId: string, error: Omit<RunError, "atMs">, nowMs: number): Promise<boolean>;
}
