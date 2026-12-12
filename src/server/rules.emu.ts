// firestore.rules 시험 (에뮬레이터). 비로그인 / 일반 로그인 / 관리자 각각의 읽기·쓰기.

import test, { after, before } from "node:test";
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import type { RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, setDoc, updateDoc, where } from "firebase/firestore";
import { emulatorHost } from "./emulator.ts";

let env: RulesTestEnvironment;
const PAST = Date.now() - 60_000;
const FUTURE = Date.now() + 86_400_000;

before(async () => {
  const [host, port] = emulatorHost().split(":");
  // 저장소 시험과 겹치지 않게 다른 demo 프로젝트를 쓴다
  env = await initializeTestEnvironment({
    projectId: "demo-gbo-rules",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host, port: Number(port) },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "admins/boss"), { role: "admin" });
    await setDoc(doc(db, "games/g1"), { revealAt: FUTURE });
    for (const [id, revealAt] of [["past", PAST], ["future", FUTURE]] as const) {
      await setDoc(doc(db, "gameResults", id), { revealAt });
      await setDoc(doc(db, "gameEvents", `${id}_1`), { revealAt });
      await setDoc(doc(db, "gameRuns", id), { status: "COMPLETED" });
      await setDoc(doc(db, "seasonStats", id), { revealAt });
      await setDoc(doc(db, "gameRecords", id), { revealAt });
    }
    await setDoc(doc(db, "seasonRuns/s1"), { nextSequence: 3 });
    await setDoc(doc(db, "playerAbilities/p1"), { x: 1 });
  });
});
after(() => env.cleanup());

const anon = () => env.unauthenticatedContext().firestore();
const user = () => env.authenticatedContext("someone").firestore();
const admin = () => env.authenticatedContext("boss").firestore();

test("공개 시각 전 결과·타석 기록은 관리자만 읽는다", async () => {
  for (const db of [anon(), user()]) {
    await assertSucceeds(getDoc(doc(db, "games/g1")));
    await assertSucceeds(getDoc(doc(db, "gameResults/past")));
    await assertSucceeds(getDoc(doc(db, "gameEvents/past_1")));
    await assertFails(getDoc(doc(db, "gameResults/future")));
    await assertFails(getDoc(doc(db, "gameEvents/future_1")));
    await assertFails(getDocs(collection(db, "gameResults")));
    await assertFails(getDocs(collection(db, "gameEvents")));
  }
  await assertSucceeds(getDoc(doc(admin(), "gameResults/future")));
});

test("순위·기록 집계는 중계 종료 뒤에만 읽고, 최신 집계 조회는 규칙을 통과한다", async () => {
  await assertSucceeds(getDoc(doc(anon(), "seasonStats/past")));
  await assertFails(getDoc(doc(anon(), "seasonStats/future")));
  await assertFails(getDoc(doc(anon(), "gameRecords/future")));
  await assertFails(getDocs(collection(anon(), "seasonStats")));
  await assertSucceeds(getDocs(query(collection(anon(), "seasonStats"), where("revealAt", "<=", Date.now() - 1000), orderBy("revealAt", "desc"), limit(1))));
  await assertFails(setDoc(doc(admin(), "seasonStats/new"), { revealAt: PAST }));
});

test("실행 상태·시즌 진행·능력치·관리자 목록은 관리자가 아니면 읽지 못한다", async () => {
  for (const path of ["gameRuns/past", "seasonRuns/s1", "playerAbilities/p1", "admins/boss"]) {
    await assertFails(getDoc(doc(anon(), path)));
    await assertFails(getDoc(doc(user(), path)));
  }
  await assertSucceeds(getDoc(doc(admin(), "gameRuns/past")));
  await assertSucceeds(getDoc(doc(admin(), "seasonRuns/s1")));
});

test("구단·선수·일정은 관리자만 쓰고, 경기 결과는 관리자도 클라이언트에서 쓰지 못한다", async () => {
  for (const name of ["teams", "players", "playerAbilities", "seasons", "games"]) {
    await assertFails(setDoc(doc(anon(), name, "x"), { a: 1 }));
    await assertFails(setDoc(doc(user(), name, "x"), { a: 1 }));
    await assertSucceeds(setDoc(doc(admin(), name, "x"), { a: 1 }));
  }
  for (const path of ["gameResults/past", "gameEvents/past_1", "gameRuns/past", "seasonRuns/s1"]) {
    await assertFails(updateDoc(doc(admin(), path), { changed: true }));
    await assertFails(deleteDoc(doc(admin(), path)));
  }
  await assertFails(setDoc(doc(admin(), "gameResults/new"), { revealAt: PAST }));
  await assertFails(setDoc(doc(user(), "admins/someone"), { role: "admin" }));
  await assertFails(setDoc(doc(admin(), "admins/other"), { role: "admin" }));
});
