// 샘플 리그의 구단별 로스터를 md 문서로 내보낸다.
//   npm run rosters                       docs/rosters.md 로 저장
//   npm run rosters -- --league <시드> --out <경로>

import { parseArgs } from "node:util";
import { writeFileSync } from "node:fs";
import { generateLeague } from "../engine/teams.ts";
import { PITCH_NAME } from "../engine/format.ts";
import { ENGINE_VERSION } from "../engine/types.ts";
import type { Pitcher, Team } from "../engine/types.ts";

const POS_NAME: Record<string, string> = { DH: "지명타자", 2: "포수", 3: "1루수", 4: "2루수", 5: "3루수", 6: "유격수", 7: "좌익수", 8: "중견수", 9: "우익수" };

const { values } = parseArgs({
  options: {
    league: { type: "string", default: "gbo-league-1" },
    out: { type: "string", default: "docs/rosters.md" },
  },
});

const league = generateLeague(values.league!);
const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const f1 = (x: number) => x.toFixed(1);

function repertoire(p: Pitcher): string {
  const total = p.repertoire.reduce((s, e) => s + e.weight, 0);
  return [...p.repertoire]
    .sort((a, b) => b.weight - a.weight)
    .map((e) => `${PITCH_NAME[e.type]} ${Math.round((e.weight / total) * 100)}%`)
    .join(", ");
}

function pitcherRow(role: string, p: Pitcher): string {
  const a = p.abilities;
  return `| ${role} | ${p.name} | ${a.velocity} | ${a.control} | ${a.stuff} | ${a.breaking} | ${a.stamina} | ${a.clutch} | ${repertoire(p)} |`;
}

function teamSection(t: Team, n: number): string {
  const lines: string[] = [];
  lines.push(`## ${n}. ${t.name} (${t.id})`, "");
  lines.push("### 타선 (타순 순서, 지명타자 포함 9명)", "");
  lines.push("| 타순 | 이름 | 컨택 | 파워 | 선구안 | 주루 | 수비 | 송구 |", "|---|---|---|---|---|---|---|---|---|");
  t.lineup.forEach((b, i) => {
    const a = b.abilities;
    lines.push(`| ${i + 1} | ${POS_NAME[b.position]} | ${b.name} | ${a.contact} | ${a.power} | ${a.eye} | ${a.speed} | ${a.defense} | ${a.arm} |`);
  });
  lines.push("", "### 투수진", "");
  lines.push("| 역할 | 이름 | 구속 | 제구 | 구위 | 변화구 | 체력 | 위기관리 | 구종 비중 |", "|---|---|---|---|---|---|---|---|---|");
  t.rotation.forEach((p, i) => lines.push(pitcherRow(`${i + 1}선발`, p)));
  t.relievers.forEach((r, i) => lines.push(pitcherRow(`불펜${i + 1}`, r)));
  lines.push(pitcherRow("마무리", t.closer));
  lines.push("");
  return lines.join("\n");
}

const out: string[] = [];
out.push("# 구단 로스터 (샘플)", "");
out.push(
  "> 자동 생성 문서입니다. 직접 고치지 말고 선수단을 새로 확정하면 이 문서를 교체합니다.",
  `> 생성: \`npm run rosters\` · 리그 시드 \`${values.league}\` · 엔진 v${ENGINE_VERSION}`,
  "",
);
out.push("## 안내", "");
out.push(
  "- 구단명 10개는 확정된 이름입니다.",
  "- 선수 이름과 능력치는 **시험용 샘플**입니다. 실제 선수단은 따로 정해 교체합니다.",
  "- 이름은 한국식 성과 이름을 무작위로 조합한 것이라 **실존 인물과 우연히 같을 수 있습니다**. 널리 알려진 이름은 제외했지만 완전한 확인은 아니므로 확정 전에 직접 검토해 주세요.",
  "- 능력치는 0~100 척도이고 50이 평균 수준입니다. 송구와 위기관리는 엔진 v0.1에서 아직 쓰이지 않습니다.",
  "- 엔진이 쓰는 **최소 구성(구단당 19명)** 입니다. 타자 9명(지명타자 포함), 선발 5명(5선발 로테이션), 불펜 4명, 마무리 1명이며 타자는 수비 위치(또는 지명타자)가 배정돼 있으며 벤치와 대타·교체는 아직 반영되지 않았습니다.",
  "- 타순은 출루·장타 능력이 좋은 순서로 자동 정렬했습니다.",
  "",
);

out.push("## 구단 요약", "");
out.push("| # | 구단 | ID | 타선 컨택 | 타선 파워 | 타선 선구안 | 선발진 구속 | 선발진 제구 | 선발진 체력 |", "|---|---|---|---|---|---|---|---|---|");
league.forEach((t, i) => {
  const sp = (k: "velocity" | "control" | "stamina") => f1(avg(t.rotation.map((p) => p.abilities[k])));
  out.push(
    `| ${i + 1} | ${t.name} | ${t.id} | ${f1(avg(t.lineup.map((b) => b.abilities.contact)))} | ${f1(avg(t.lineup.map((b) => b.abilities.power)))} | ${f1(avg(t.lineup.map((b) => b.abilities.eye)))} | ${sp("velocity")} | ${sp("control")} | ${sp("stamina")} |`,
  );
});
out.push("");
league.forEach((t, i) => out.push(teamSection(t, i + 1)));

writeFileSync(values.out!, out.join("\n"), "utf-8");
console.log(`저장: ${values.out} (${league.length}개 구단, 선수 ${league.length * 15}명)`);
