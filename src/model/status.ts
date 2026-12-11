// 경기 상태와 영상 상태의 의미·전이 규칙 (data-model.md §4)
// 경기 상태와 영상 상태는 완전히 별도로 관리한다. 영상 상태 변화는 경기 상태에 영향을 주지 않는다.
//
// 영상 상태 중 RENDER_QUEUED, TEMP_SAVED, DOWNLOAD_PENDING의 전이 조건은
// decisions.md의 확정 결정 "영상 상태 전이"를 구현한다.

export type GameStatus = "SCHEDULED" | "SIMULATING" | "COMPLETED" | "FAILED";

export type VideoStatus =
  | "NOT_REQUESTED"
  | "RENDER_QUEUED"
  | "RENDERING"
  | "TEMP_SAVED"
  | "DOWNLOAD_PENDING"
  | "DOWNLOADED"
  | "FAILED";

export interface TransitionRule<S extends string> {
  to: S;
  /** 전이가 일어나는 조건 */
  when: string;
}

export type TransitionTable<S extends string> = Record<S, TransitionRule<S>[]>;

export const GAME_STATUS_MEANING: Record<GameStatus, string> = {
  SCHEDULED: "일정만 있고 아직 시뮬레이션하지 않음",
  SIMULATING: "시뮬레이션 진행 중 (중복 실행 방지용 잠금 역할)",
  COMPLETED: "결과 확정. 이후 일반적인 방법으로 변경·재실행하지 않는다",
  FAILED: "시뮬레이션 실패. 원인을 기록하고 같은 지점에서 재개 가능",
};

export const GAME_TRANSITIONS: TransitionTable<GameStatus> = {
  SCHEDULED: [
    { to: "SIMULATING", when: "주간 일괄 실행이 이 경기를 시작함 (앞선 경기가 모두 COMPLETED일 때만)" },
  ],
  SIMULATING: [
    { to: "COMPLETED", when: "시뮬레이션과 정합성 검증이 끝나고 기록이 한 번에 확정됨" },
    { to: "FAILED", when: "오류가 발생하거나 일정 시간 갱신이 없어 중단된 것으로 판정됨" },
  ],
  COMPLETED: [], // 종단 상태
  FAILED: [
    { to: "SIMULATING", when: "실패 지점부터 재개 (부분 기록이 있으면 정리한 뒤 중복 없이 다시 시작)" },
  ],
};

export const VIDEO_STATUS_MEANING: Record<VideoStatus, string> = {
  NOT_REQUESTED: "영상 제작을 요청하지 않음 (초기 상태)",
  RENDER_QUEUED: "관리자가 제작을 요청했고 렌더링 시작을 기다림",
  RENDERING: "관리자 브라우저에서 렌더링 중. heartbeat를 주기적으로 갱신한다",
  TEMP_SAVED: "렌더링 완료본이 렌더한 브라우저의 IndexedDB에 임시 보관됨. 아직 다운로드 확인 전",
  DOWNLOAD_PENDING: "다운로드를 시작했고 관리자의 저장 확인을 기다림 (브라우저는 저장 성공을 알 수 없음)",
  DOWNLOADED: "관리자가 파일을 직접 확인함. 임시 파일은 정리 대상",
  FAILED: "렌더링·임시 저장·다운로드 중 실패. 경기 결과와 무관",
};

export const VIDEO_TRANSITIONS: TransitionTable<VideoStatus> = {
  NOT_REQUESTED: [
    { to: "RENDER_QUEUED", when: "관리자가 제작을 요청함 (경기가 COMPLETED이고 진행 중인 요청이 없을 때)" },
  ],
  RENDER_QUEUED: [
    { to: "RENDERING", when: "렌더링 시작 (heartbeat 시작)" },
    { to: "NOT_REQUESTED", when: "시작 전에 관리자가 요청을 취소함" },
  ],
  RENDERING: [
    { to: "TEMP_SAVED", when: "렌더링이 끝나고 IndexedDB 저장까지 성공함 (렌더 브라우저 ID 기록)" },
    { to: "FAILED", when: "렌더링·저장 실패, 탭 종료·새로고침, 또는 heartbeat 갱신 중단" },
  ],
  TEMP_SAVED: [
    { to: "DOWNLOAD_PENDING", when: "관리자가 다운로드를 시작함 (렌더한 브라우저에서만 가능)" },
    { to: "RENDER_QUEUED", when: "다른 기기이거나 임시 파일이 필요 없어져 관리자가 재생성을 요청함" },
    { to: "FAILED", when: "임시 파일이 사라지거나 만료·손상이 감지됨" },
  ],
  DOWNLOAD_PENDING: [
    { to: "DOWNLOADED", when: "관리자가 파일을 재생해 보고 '다운로드 완료'를 확인함" },
    { to: "TEMP_SAVED", when: "다운로드 실패 또는 저장되지 않아 관리자가 재시도를 선택함" },
    { to: "FAILED", when: "임시 파일이 사라져 재시도할 수 없음" },
  ],
  DOWNLOADED: [
    { to: "RENDER_QUEUED", when: "관리자가 명시적으로 재생성을 요청함 (이전 다운로드 기록은 이력으로 남김)" },
  ],
  FAILED: [
    { to: "RENDER_QUEUED", when: "관리자가 재시도 또는 재생성을 요청함" },
    { to: "NOT_REQUESTED", when: "관리자가 요청을 초기화함" },
  ],
};

export function canTransition<S extends string>(table: TransitionTable<S>, from: S, to: S): boolean {
  return table[from].some((r) => r.to === to);
}

/** 허용되지 않은 전이면 예외를 던진다. */
export function assertTransition<S extends string>(table: TransitionTable<S>, from: S, to: S): void {
  if (!canTransition(table, from, to)) {
    const allowed = table[from].map((r) => r.to).join(", ") || "(없음)";
    throw new Error(`허용되지 않은 상태 전이: ${from} → ${to} (가능: ${allowed})`);
  }
}

export const isTerminal = <S extends string>(table: TransitionTable<S>, s: S) => table[s].length === 0;

// ── 경기 ──

/**
 * 경기를 시작할 수 있는지. 투수 피로도가 경기 순서에 의존하므로 날짜순으로 앞선 경기가
 * 모두 COMPLETED여야 한다. statusesInOrder는 날짜·경기 번호순 상태 배열이다.
 */
export function canStartSimulation(statusesInOrder: GameStatus[], index: number): boolean {
  const s = statusesInOrder[index];
  if (s !== "SCHEDULED" && s !== "FAILED") return false;
  return statusesInOrder.slice(0, index).every((x) => x === "COMPLETED");
}

// ── 영상 ──

/** 같은 경기에서 동시에 두 번 렌더링하지 않도록 진행 중인 상태인지 판단한다. */
export const VIDEO_ACTIVE_STATUSES: readonly VideoStatus[] = ["RENDER_QUEUED", "RENDERING"];
export const isVideoActive = (s: VideoStatus) => VIDEO_ACTIVE_STATUSES.includes(s);

/** 새 요청을 받을 수 있는지: 진행 중이 아니어야 한다. */
export function canRequestVideo(gameStatus: GameStatus, videoStatus: VideoStatus): boolean {
  if (gameStatus !== "COMPLETED") return false;
  return canTransition(VIDEO_TRANSITIONS, videoStatus, "RENDER_QUEUED");
}

/**
 * heartbeat가 끊겼는지. timeout은 DRAFT 값(기본 90초) — 실제 관리자 PC 측정(6단계) 후 조정한다.
 * RENDERING 또는 SIMULATING의 중단 감지에 쓴다.
 */
export const DEFAULT_HEARTBEAT_TIMEOUT_MS = 90_000;
export function isHeartbeatExpired(lastBeatMs: number, nowMs: number, timeoutMs = DEFAULT_HEARTBEAT_TIMEOUT_MS): boolean {
  return nowMs - lastBeatMs > timeoutMs;
}

export interface VideoLocation {
  status: VideoStatus;
  /** 렌더한 브라우저 ID (TEMP_SAVED 이후 기록) */
  renderBrowserId?: string;
}

/** 임시 파일은 렌더한 브라우저에 종속된다. 다른 기기에서는 "재생성 필요"로 표시한다. */
export function needsRegeneration(v: VideoLocation, currentBrowserId: string): boolean {
  if (v.status !== "TEMP_SAVED" && v.status !== "DOWNLOAD_PENDING") return false;
  return v.renderBrowserId !== currentBrowserId;
}
