// Firestore 저장소를 메모리 구현과 같은 시나리오로 시험한다 (에뮬레이터).

import { ENGINE_VERSION } from "../engine/types.ts";
import { SEASON_SEED, storeScenarios } from "../store/storeScenarios.ts";
import { resetEmulator } from "./emulator.ts";
import { ensureSeasonRun, FirestoreGameStore } from "./firestoreStore.ts";

storeScenarios(async (schedules) => {
  const db = await resetEmulator();
  for (const { gameId, ...s } of schedules) {
    await db.collection("games").doc(gameId).set({ id: gameId, seasonId: "s1", week: 1, slot: 1, ...s });
  }
  await ensureSeasonRun(db, "s1", { seasonSeed: SEASON_SEED, engineVersion: ENGINE_VERSION });
  return new FirestoreGameStore(db, "s1");
});
