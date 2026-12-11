import test from "node:test";
import assert from "node:assert/strict";
import {
  GAME_TRANSITIONS, VIDEO_TRANSITIONS, GAME_STATUS_MEANING, VIDEO_STATUS_MEANING,
  canTransition, assertTransition, isTerminal, canStartSimulation, canRequestVideo,
  isVideoActive, isHeartbeatExpired, needsRegeneration,
} from "./status.ts";
import type { GameStatus, VideoStatus } from "./status.ts";

test("모든 상태에 의미 설명과 전이표 항목이 있고, 전이 대상은 정의된 상태다", () => {
  for (const [table, meaning] of [[GAME_TRANSITIONS, GAME_STATUS_MEANING], [VIDEO_TRANSITIONS, VIDEO_STATUS_MEANING]] as const) {
    const states = Object.keys(meaning);
    assert.deepEqual(Object.keys(table).sort(), [...states].sort());
    for (const rules of Object.values(table) as Array<Array<{ to: string; when: string }>>) {
      for (const r of rules) {
        assert.ok(states.includes(r.to), `정의되지 않은 대상 ${r.to}`);
        assert.ok(r.when.length > 0);
      }
      const tos = rules.map((r) => r.to);
      assert.equal(new Set(tos).size, tos.length, "중복 전이");
    }
  }
});

test("경기: 정상 흐름과 실패 후 재개", () => {
  assert.ok(canTransition(GAME_TRANSITIONS, "SCHEDULED", "SIMULATING"));
  assert.ok(canTransition(GAME_TRANSITIONS, "SIMULATING", "COMPLETED"));
  assert.ok(canTransition(GAME_TRANSITIONS, "SIMULATING", "FAILED"));
  assert.ok(canTransition(GAME_TRANSITIONS, "FAILED", "SIMULATING"));
});

test("경기: 확정(COMPLETED)은 어떤 전이도 불가, 건너뛰기·중복 시작 불가", () => {
  assert.ok(isTerminal(GAME_TRANSITIONS, "COMPLETED"));
  for (const to of ["SCHEDULED", "SIMULATING", "FAILED"] as GameStatus[]) {
    assert.equal(canTransition(GAME_TRANSITIONS, "COMPLETED", to), false);
  }
  assert.equal(canTransition(GAME_TRANSITIONS, "SCHEDULED", "COMPLETED"), false);
  assert.equal(canTransition(GAME_TRANSITIONS, "SIMULATING", "SIMULATING"), false); // 중복 실행 방지
  assert.throws(() => assertTransition(GAME_TRANSITIONS, "COMPLETED", "SIMULATING"), /허용되지 않은/);
});

test("경기: 날짜순 — 앞선 경기가 모두 확정돼야 시작 가능", () => {
  const s: GameStatus[] = ["COMPLETED", "COMPLETED", "SCHEDULED", "SCHEDULED"];
  assert.equal(canStartSimulation(s, 2), true);
  assert.equal(canStartSimulation(s, 3), false); // 2번이 아직 확정 전
  assert.equal(canStartSimulation(s, 1), false); // 이미 확정
  assert.equal(canStartSimulation(["COMPLETED", "FAILED", "SCHEDULED"], 1), true); // 실패 지점 재개
  assert.equal(canStartSimulation(["COMPLETED", "FAILED", "SCHEDULED"], 2), false);
  assert.equal(canStartSimulation(["SIMULATING", "SCHEDULED"], 0), false); // 진행 중 중복 시작 불가
});

test("영상: 정상 흐름", () => {
  const path: VideoStatus[] = ["NOT_REQUESTED", "RENDER_QUEUED", "RENDERING", "TEMP_SAVED", "DOWNLOAD_PENDING", "DOWNLOADED"];
  for (let i = 0; i < path.length - 1; i++) assert.ok(canTransition(VIDEO_TRANSITIONS, path[i], path[i + 1]), `${path[i]} → ${path[i + 1]}`);
});

test("영상: 실패 경로와 복구", () => {
  assert.ok(canTransition(VIDEO_TRANSITIONS, "RENDERING", "FAILED"));
  assert.ok(canTransition(VIDEO_TRANSITIONS, "TEMP_SAVED", "FAILED"));
  assert.ok(canTransition(VIDEO_TRANSITIONS, "DOWNLOAD_PENDING", "FAILED"));
  assert.ok(canTransition(VIDEO_TRANSITIONS, "DOWNLOAD_PENDING", "TEMP_SAVED")); // 다운로드 재시도
  assert.ok(canTransition(VIDEO_TRANSITIONS, "FAILED", "RENDER_QUEUED"));
  assert.ok(canTransition(VIDEO_TRANSITIONS, "DOWNLOADED", "RENDER_QUEUED")); // 명시적 재생성
});

test("영상: 허용되지 않는 전이", () => {
  assert.equal(canTransition(VIDEO_TRANSITIONS, "NOT_REQUESTED", "RENDERING"), false); // 큐를 건너뜀
  assert.equal(canTransition(VIDEO_TRANSITIONS, "RENDERING", "DOWNLOADED"), false);
  assert.equal(canTransition(VIDEO_TRANSITIONS, "TEMP_SAVED", "DOWNLOADED"), false); // 사람 확인 단계 생략
  assert.equal(canTransition(VIDEO_TRANSITIONS, "RENDER_QUEUED", "RENDER_QUEUED"), false);
  assert.equal(canTransition(VIDEO_TRANSITIONS, "RENDERING", "RENDER_QUEUED"), false);
  assert.throws(() => assertTransition(VIDEO_TRANSITIONS, "RENDERING", "DOWNLOADED"));
});

test("영상: 렌더링 시작은 RENDER_QUEUED에서만, 이후 FAILED가 아닌 한 중단 불가", () => {
  const into = (to: VideoStatus) => (Object.keys(VIDEO_TRANSITIONS) as VideoStatus[]).filter((f) => canTransition(VIDEO_TRANSITIONS, f, to));
  assert.deepEqual(into("RENDERING"), ["RENDER_QUEUED"]);
  assert.deepEqual(into("DOWNLOADED"), ["DOWNLOAD_PENDING"]);
});

test("영상 요청: COMPLETED 경기만, 진행 중이면 중복 요청 불가", () => {
  assert.equal(canRequestVideo("COMPLETED", "NOT_REQUESTED"), true);
  assert.equal(canRequestVideo("COMPLETED", "FAILED"), true);
  assert.equal(canRequestVideo("COMPLETED", "DOWNLOADED"), true); // 재생성
  assert.equal(canRequestVideo("COMPLETED", "RENDERING"), false);
  assert.equal(canRequestVideo("COMPLETED", "RENDER_QUEUED"), false);
  assert.equal(canRequestVideo("SIMULATING", "NOT_REQUESTED"), false);
  assert.equal(canRequestVideo("FAILED", "NOT_REQUESTED"), false);
  assert.ok(isVideoActive("RENDERING") && !isVideoActive("TEMP_SAVED"));
});

test("heartbeat 만료 판정", () => {
  assert.equal(isHeartbeatExpired(0, 90_000), false);
  assert.equal(isHeartbeatExpired(0, 90_001), true);
  assert.equal(isHeartbeatExpired(1000, 5000, 3000), true);
});

test("임시 파일은 렌더한 브라우저에서만 유효: 다른 기기는 재생성 필요", () => {
  assert.equal(needsRegeneration({ status: "TEMP_SAVED", renderBrowserId: "A" }, "A"), false);
  assert.equal(needsRegeneration({ status: "TEMP_SAVED", renderBrowserId: "A" }, "B"), true);
  assert.equal(needsRegeneration({ status: "DOWNLOAD_PENDING", renderBrowserId: "A" }, "B"), true);
  assert.equal(needsRegeneration({ status: "DOWNLOADED", renderBrowserId: "A" }, "B"), false);
  assert.equal(needsRegeneration({ status: "RENDERING" }, "B"), false);
});
