// 에뮬레이터 테스트 도우미. 실수로 실제 프로젝트를 건드리지 않도록 에뮬레이터가 아니면 멈춘다.

import { adminDb } from "./admin.ts";

export const EMU_PROJECT = "demo-gbo";

export function emulatorHost(): string {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error("FIRESTORE_EMULATOR_HOST가 없습니다. npm run test:emu 로 실행하세요");
  return host;
}

export async function resetEmulator() {
  const res = await fetch(`http://${emulatorHost()}/emulator/v1/projects/${EMU_PROJECT}/databases/(default)/documents`, { method: "DELETE" });
  if (!res.ok) throw new Error(`에뮬레이터 초기화 실패: ${res.status}`);
  return adminDb(EMU_PROJECT);
}
