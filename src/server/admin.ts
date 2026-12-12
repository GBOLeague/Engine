// 서버용 Firestore 연결. 에뮬레이터는 FIRESTORE_EMULATOR_HOST가 있으면 자동으로 사용한다.

import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import type { Firestore } from "firebase-admin/firestore";

let db: Firestore | null = null;

export function adminDb(projectId?: string): Firestore {
  if (db) return db;
  const app = getApps()[0] ?? initializeApp(projectId ? { projectId } : undefined);
  db = getFirestore(app);
  // 선택 필드(undefined)는 저장하지 않는다
  db.settings({ ignoreUndefinedProperties: true });
  return db;
}
