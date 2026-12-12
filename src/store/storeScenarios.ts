// 저장소 공통 시나리오 테스트. store.test.ts(메모리)와 firestoreStore.emu.ts(에뮬레이터)가 함께 쓴다.

import test from "node:test";
import assert from "node:assert/strict";
import { generateLeague, rotationStarter } from "../engine/teams.ts";
import { runGame } from "../engine/game.ts";
import { deriveSeed } from "../engine/rng.ts";
import { ENGINE_VERSION } from "../engine/types.ts";
import { runGamesInOrder, runScheduledGame, snapshotInput } from "./runScheduledGame.ts";
import type { GameInput, RunDeps } from "./runScheduledGame.ts";
import type { GameSchedule, GameStore } from "./types.ts";

const league = generateLeague("store-league");
export const SEASON_SEED = "store-season";
const REVEAL = Date.UTC(2027, 2, 3);

/** 6경기짜리 작은 일정: (원정, 홈) 쌍을 순서대로 */
export function makeSchedules(): GameSchedule[] {
  const pairs: Array<[number, number]> = [[0, 1], [2, 3], [4, 5], [1, 2], [3, 4], [5, 0]];
  return pairs.map(([a, h], i) => ({
    gameId: `G${i + 1}`, sequenceNo: i + 1, date: "2027-03-02", homeTeamId: league[h].id, awayTeamId: league[a].id,
    stadiumId: "S1", revealAt: REVEAL + Math.floor(i / 3) * 86_400_000,
  }));
}

/** 빈 저장소를 만든다. 경기 시드는 deriveSeed(SEASON_SEED, "game", gameId), 엔진 버전은 현재 버전이어야 한다 */
export type MakeStore = (schedules: GameSchedule[]) => Promise<GameStore>;

/** 저장소 구현이 지켜야 하는 동작. 메모리와 Firestore 구현이 같은 시나리오를 통과해야 한다 */
export function storeScenarios(makeStore: MakeStore) {
async function setup(opt: Partial<RunDeps> = {}) {
  const schedules = makeSchedules();
  const store = await makeStore(schedules);
  const team = (id: string) => league.find((t) => t.id === id)!;
  const loadInput = (s: GameSchedule): GameInput => {
    // 구단의 n번째 경기에 해당하는 선발: 앞선 일정 중 그 구단이 나온 횟수
    const before = schedules.filter((x) => x.sequenceNo < s.sequenceNo);
    const played = (id: string) => before.filter((x) => x.homeTeamId === id || x.awayTeamId === id).length;
    const home = team(s.homeTeamId), away = team(s.awayTeamId);
    return { home, away, homeStarter: rotationStarter(home, played(home.id)), awayStarter: rotationStarter(away, played(away.id)) };
  };
  let clock = 1_000_000;
  let n = 0;
  const deps: RunDeps = { loadInput, now: () => clock, newRunId: () => `run-${++n}`, staleMs: 60_000, ...opt };
  return { store, deps, schedules, advance: (ms: number) => { clock += ms; }, loadInput };
}

test("순서대로 실행하면 경기가 확정되고 결과·타석·상태가 한 번에 저장된다", async () => {
  const { store, deps, schedules } = await setup();
  const out = await runGamesInOrder(store, deps, schedules.slice(0, 3).map((s) => s.gameId));
  assert.deepEqual(out.completed, ["G1", "G2", "G3"]);
  assert.equal(out.stoppedAt, undefined);
  assert.equal(await store.getNextSequence(), 4);

  const run = (await store.getRun("G1"))!;
  assert.equal(run.status, "COMPLETED");
  assert.equal(run.seed, deriveSeed(SEASON_SEED, "game", "G1"));
  assert.equal(run.engineVersion, ENGINE_VERSION);
  assert.equal(run.attempts, 1);
  assert.ok(run.inputSnapshot, "입력 스냅샷이 저장됨");

  const result = (await store.getResult("G1"))!;
  const atBats = await store.getAtBats("G1");
  assert.ok(atBats.length > 40);
  assert.ok(atBats.every((ab, i) => ab.atBatNo === i + 1 && ab.revealAt === REVEAL && ab.gameId === "G1"));
  assert.equal(result.revealAt, REVEAL);
  assert.equal(result.totalPitches, atBats.reduce((n, ab) => n + ab.pitches.length, 0));
  // 확정되지 않은 경기에는 아무 문서도 없다
  assert.equal(await store.getResult("G4"), null);
  assert.deepEqual(await store.getAtBats("G4"), []);
});

test("저장된 시드와 입력 스냅샷으로 같은 경기를 다시 만들 수 있다", async () => {
  const { store, deps } = await setup();
  await runScheduledGame(store, deps, "G1");
  const run = (await store.getRun("G1"))!;
  const snap = run.inputSnapshot as ReturnType<typeof snapshotInput>;
  const again = runGame({
    gameId: "G1", seed: run.seed, date: "2027-03-02", stadiumId: "S1",
    home: { ...snap.home, starter: snap.home.rotation[0] }, away: { ...snap.away, starter: snap.away.rotation[0] },
    homeStarter: snap.home.rotation.find((p) => p.id === snap.homeStarterId)!,
    awayStarter: snap.away.rotation.find((p) => p.id === snap.awayStarterId)!,
  });
  const stored = await store.getAtBats("G1");
  assert.deepEqual(again.atBats.map((ab) => ({ ...ab, revealAt: REVEAL })), stored);
  assert.deepEqual(again.score, (await store.getResult("G1"))!.score);
});

test("동시에 잠그면 한 실행자만 성공한다", async () => {
  const { store } = await setup();
  const claims = await Promise.all(["A", "B", "C"].map((id) => store.claim("G1", id, 1_000_000, 60_000)));
  assert.equal(claims.filter((c) => c.ok).length, 1);
  assert.equal((await store.getRun("G1"))!.attempts, 1);
});

test("순서를 건너뛰면 거부되고 아무것도 바뀌지 않는다", async () => {
  const { store, deps } = await setup();
  const out = await runScheduledGame(store, deps, "G2");
  assert.deepEqual(out, { status: "SKIPPED", gameId: "G2", reason: "OUT_OF_ORDER" });
  const run = (await store.getRun("G2"))!;
  assert.equal(run.status, "SCHEDULED");
  assert.equal(run.attempts, 0);
  assert.equal(await store.getNextSequence(), 1);
  assert.equal((await runScheduledGame(store, deps, "NOPE")).status, "SKIPPED");
});

test("중복 실행 방지: 진행 중이거나 확정된 경기는 다시 실행되지 않는다", async () => {
  const { store, deps } = await setup();
  // 동시에 두 번 잠그기: 먼저 잠근 쪽만 성공
  const a = await store.claim("G1", "A", 1_000_000, 60_000);
  const b = await store.claim("G1", "B", 1_000_001, 60_000);
  assert.equal(a.ok, true);
  assert.deepEqual(b, { ok: false, reason: "IN_PROGRESS" });
  assert.equal((await store.getRun("G1"))!.attempts, 1);
  assert.equal((await runScheduledGame(store, deps, "G1")).status, "SKIPPED"); // A가 진행 중

  const s2 = await setup();
  await runScheduledGame(s2.store, s2.deps, "G1");
  const before = await s2.store.getAtBats("G1");
  const again = await runScheduledGame(s2.store, s2.deps, "G1");
  assert.deepEqual(again, { status: "SKIPPED", gameId: "G1", reason: "ALREADY_COMPLETED" });
  assert.deepEqual(await s2.store.getAtBats("G1"), before);
  assert.equal((await s2.store.getRun("G1"))!.attempts, 1);
});

test("실패하면 FAILED와 오류가 기록되고 결과 문서는 생기지 않으며, 재개하면 직접 실행과 같은 결과가 나온다", async () => {
  let fail = true;
  const { store, deps } = await setup({
    engine: (cfg) => {
      if (fail) throw new Error("의도한 실패");
      return runGame(cfg);
    },
  });
  const out = await runScheduledGame(store, deps, "G1");
  assert.equal(out.status, "FAILED");
  assert.equal(out.status === "FAILED" && out.stage, "SIMULATE");
  const run = (await store.getRun("G1"))!;
  assert.equal(run.status, "FAILED");
  assert.equal(run.error?.stage, "SIMULATE");
  assert.match(run.error!.message, /의도한 실패/);
  assert.equal(await store.getResult("G1"), null);
  assert.deepEqual(await store.getAtBats("G1"), []);
  assert.equal(await store.getNextSequence(), 1);

  fail = false;
  assert.equal((await runScheduledGame(store, deps, "G1")).status, "COMPLETED");
  const after = (await store.getRun("G1"))!;
  assert.equal(after.attempts, 2);
  assert.equal(after.error, null);

  // 시드가 같으므로 처음부터 한 번에 돌린 결과와 같다
  const resumed = { atBats: await store.getAtBats("G1"), result: await store.getResult("G1") };
  const clean = await setup();
  await runScheduledGame(clean.store, clean.deps, "G1");
  assert.deepEqual(resumed.atBats, await clean.store.getAtBats("G1"));
  assert.deepEqual(resumed.result, await clean.store.getResult("G1"));
});

test("정합성 검증에 실패한 경기는 확정되지 않는다", async () => {
  const { store, deps } = await setup({ validate: () => ["가짜 오류"] });
  const out = await runScheduledGame(store, deps, "G1");
  assert.equal(out.status === "FAILED" && out.stage, "VALIDATE");
  assert.equal((await store.getRun("G1"))!.status, "FAILED");
  assert.equal(await store.getResult("G1"), null);
});

test("중단된 실행이 늦게 돌아와도 확정할 수 없다 (runId 불일치)", async () => {
  const { store, deps, advance } = await setup();
  const a = await store.claim("G1", "late-runner", 1_000_000, 60_000);
  assert.equal(a.ok, true);
  advance(120_000); // A의 heartbeat가 만료됨
  const out = await runScheduledGame(store, deps, "G1"); // 새 실행자가 인계받아 확정
  assert.equal(out.status, "COMPLETED");
  const committed = await store.getAtBats("G1");

  // 늦게 돌아온 A: 확정·실패 기록·heartbeat 모두 거부
  assert.deepEqual(await store.commit("G1", "late-runner", { result: (await store.getResult("G1"))!, atBats: committed }, 1), { ok: false, reason: "NOT_OWNER" });
  assert.equal(await store.fail("G1", "late-runner", { stage: "X", message: "x" }, 1), false);
  assert.equal(await store.heartbeat("G1", "late-runner", 1), false);
  assert.deepEqual(await store.getAtBats("G1"), committed);
  assert.equal((await store.getRun("G1"))!.attempts, 2); // 인계 1회 포함
});

test("확정된 경기는 어떤 경로로도 바뀌지 않는다 (COMPLETED는 종단)", async () => {
  const { store, deps } = await setup();
  await runScheduledGame(store, deps, "G1");
  const result = (await store.getResult("G1"))!;
  const atBats = await store.getAtBats("G1");
  assert.deepEqual(await store.claim("G1", "x", 9_999_999, 1), { ok: false, reason: "ALREADY_COMPLETED" });
  assert.deepEqual(await store.commit("G1", "run-1", { result, atBats }, 5), { ok: false, reason: "NOT_OWNER" });
  assert.equal(await store.fail("G1", "run-1", { stage: "X", message: "x" }, 5), false);
  assert.equal((await store.getRun("G1"))!.status, "COMPLETED");
  assert.equal(await store.getNextSequence(), 2);
});

test("잘못된 확정 내용은 거부되고 경기는 SIMULATING으로 남아 실패 처리할 수 있다", async () => {
  // 비교용 경기를 먼저 만들어 둔다 (저장소를 새로 만들면 이전 저장소의 데이터가 지워질 수 있다)
  const sim = await setup();
  await runScheduledGame(sim.store, sim.deps, "G1");
  const good = { result: (await sim.store.getResult("G1"))!, atBats: await sim.store.getAtBats("G1") };
  const { store } = await setup();

  const claim = await store.claim("G1", "r", 1_000_000, 60_000);
  assert.equal(claim.ok, true);
  const wrongReveal = { ...good, result: { ...good.result, revealAt: 1 } };
  assert.deepEqual(await store.commit("G1", "r", wrongReveal, 1_000_001), { ok: false, reason: "INVALID_PAYLOAD" });
  const wrongNo = { ...good, atBats: good.atBats.slice(1) };
  assert.deepEqual(await store.commit("G1", "r", wrongNo, 1_000_001), { ok: false, reason: "INVALID_PAYLOAD" });
  assert.deepEqual(await store.commit("G1", "r", { ...good, atBats: [] }, 1_000_001), { ok: false, reason: "INVALID_PAYLOAD" });
  assert.equal((await store.getRun("G1"))!.status, "SIMULATING");
  assert.equal(await store.getResult("G1"), null);
  assert.equal(await store.fail("G1", "r", { stage: "COMMIT", message: "거부" }, 1_000_002), true);
  assert.equal((await store.getRun("G1"))!.status, "FAILED");
});

test("일괄 실행은 실패한 경기에서 멈추고, 재개하면 실패 지점부터 이어서 중복 없이 끝난다", async () => {
  let failGame: string | null = "G3";
  const { store, deps, schedules } = await setup({
    engine: (cfg) => {
      if (cfg.gameId === failGame) throw new Error("G3 실패");
      return runGame(cfg);
    },
  });
  const ids = schedules.map((s) => s.gameId);
  const first = await runGamesInOrder(store, deps, ids);
  assert.deepEqual(first.completed, ["G1", "G2"]);
  assert.equal(first.stoppedAt?.status, "FAILED");
  assert.equal((await store.getRun("G4"))!.status, "SCHEDULED"); // 뒤 경기는 시작도 안 함
  const g1 = await store.getAtBats("G1");

  failGame = null;
  const second = await runGamesInOrder(store, deps, ids);
  assert.deepEqual(second.completed, ["G3", "G4", "G5", "G6"]); // 이미 확정된 G1·G2는 건너뜀
  assert.equal(second.stoppedAt, undefined);
  assert.deepEqual(await store.getAtBats("G1"), g1);
  assert.equal(await store.getNextSequence(), 7);
  for (const id of ids) assert.equal((await store.getRun(id))!.status, "COMPLETED");
  assert.equal((await store.getRun("G1"))!.attempts, 1);
  assert.equal((await store.getRun("G3"))!.attempts, 2);
  // 같은 날 5경기 공개 규칙: 같은 revealAt를 쓰는 경기끼리 값이 같다
  assert.equal((await store.getResult("G1"))!.revealAt, (await store.getResult("G3"))!.revealAt);
  assert.notEqual((await store.getResult("G1"))!.revealAt, (await store.getResult("G4"))!.revealAt);
});

test("저장소는 외부에서 받은 객체를 복사해 보관한다 (나중에 바꿔도 저장본이 안 바뀐다)", async () => {
  const { store, deps } = await setup();
  await runScheduledGame(store, deps, "G1");
  const a = await store.getAtBats("G1");
  a[0].result.outcome = "HOME_RUN";
  a.pop();
  const b = await store.getAtBats("G1");
  assert.notEqual(b[0].result.outcome, "HOME_RUN");
  assert.ok(b.length > a.length);
});
}
