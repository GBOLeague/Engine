// 브라우저용 Firebase 초기화. 값은 .env의 NEXT_PUBLIC_FIREBASE_* 에서 읽는다(빌드 때 코드에 들어간다).
// Next.js는 process.env.NEXT_PUBLIC_X 형태의 직접 참조만 치환하므로 키를 하나씩 적어야 한다.
// 이 값들은 비밀이 아니다. 데이터 보호는 Firestore 보안 규칙(firestore.rules)이 한다.

import { getApp, getApps, initializeApp } from "firebase/app";
import type { FirebaseApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";

/** 값이 있으면(`npm run dev:emu`) 실제 프로젝트 대신 로컬 Firestore 에뮬레이터를 읽는다. 로그인은 되지 않는다 */
const EMULATOR = process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR;

function app(): FirebaseApp {
  if (getApps().length > 0) return getApp();
  if (EMULATOR) return initializeApp({ apiKey: "demo", projectId: "demo-gbo" });
  const config = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
  };
  const missing = Object.entries(config).filter(([k, v]) => !v && k !== "measurementId").map(([k]) => k);
  if (missing.length > 0) throw new Error(`Firebase 설정이 비어 있습니다(.env 확인): ${missing.join(", ")}`);
  return initializeApp(config);
}

export const firebaseAuth = () => getAuth(app());
let db: Firestore | null = null;
export function firebaseDb(): Firestore {
  if (db) return db;
  db = getFirestore(app());
  if (EMULATOR) {
    const [host, port] = EMULATOR.split(":");
    connectFirestoreEmulator(db, host, Number(port));
  }
  return db;
}
