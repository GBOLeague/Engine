// Firestore 에뮬레이터를 띄운 채 테스트(기본) 또는 시험 데이터가 든 개발 서버(`dev`)를 실행한다.
// 에뮬레이터는 Java 21 이상이 필요하다.
// 프로젝트 ID는 demo- 접두사라 실제 Firebase 프로젝트에 접속하지 않는다(로그인·비용 없음).

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { delimiter, join } from "node:path";

function javaMajor(bin) {
  try {
    const r = spawnSync(bin, ["-version"], { encoding: "utf8" });
    return Number(/version "(\d+)/.exec(r.stderr ?? "")?.[1] ?? 0);
  } catch {
    return 0;
  }
}

function findJavaDir() {
  const candidates = [];
  if (process.env.JAVA_HOME) candidates.push(join(process.env.JAVA_HOME, "bin"));
  for (const root of ["C:/Program Files/Java", "C:/Program Files/Eclipse Adoptium"]) {
    if (existsSync(root)) candidates.push(...readdirSync(root).map((d) => join(root, d, "bin")));
  }
  const found = candidates.find((dir) => javaMajor(join(dir, "java")) >= 21);
  if (found) return found;
  if (javaMajor("java") >= 21) return null;
  console.error("Java 21 이상이 필요합니다. 설치한 뒤 JAVA_HOME을 지정하세요.");
  process.exit(1);
}

const javaDir = findJavaDir();
const env = { ...process.env };
if (javaDir) {
  const key = Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "PATH";
  env[key] = javaDir + delimiter + env[key];
}
let script = "node --experimental-strip-types --no-warnings --test --test-concurrency=1 \"src/**/*.emu.ts\"";
if (process.argv[2] === "dev") {
  env.NEXT_PUBLIC_FIRESTORE_EMULATOR = "127.0.0.1:8085"; // firebase.json의 포트
  script = "node --experimental-strip-types --no-warnings src/server/seedDemo.ts && npx next dev";
}
execFileSync(
  process.execPath,
  ["node_modules/firebase-tools/lib/bin/firebase.js", "emulators:exec", "--only", "firestore", "--project", "demo-gbo", script],
  { stdio: "inherit", env },
);
