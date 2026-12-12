// 샘플 리그 생성기. 테스트·시뮬레이션 시험용 가상 구단과 선수를 만든다.
// 구단명은 확정된 10개 구단이다. 선수 이름과 능력치는 임시 샘플이며, 실제 선수단은 따로 정한다.
// 같은 시드면 항상 같은 리그가 나온다.
// 선수 이름은 능력치와 별개의 난수 스트림에서 뽑는다. 이름을 바꿔도 능력치와 경기 결과는 변하지 않는다.

import { createRng, deriveSeed } from "./rng.ts";
import type { Rng } from "./rng.ts";
import type { PitchType } from "../model/atBat.ts";
import type { Batter, LineupPosition, Pitcher, RepertoireEntry, Team } from "./types.ts";

/** 확정된 10개 구단 (색상 + 과일) */
export const TEAM_NAMES = [
  "핑크 피치스", "블루 블루베리", "레드 체리스", "옐로 바나나즈", "그린 키위즈",
  "퍼플 그레이프스", "오렌지 오렌즈", "블랙 베리즈", "골드 파인애플즈", "화이트 코코넛즈",
] as const;

/** 구단당 선수 수: 타자 9 + 선발 1 + 불펜 4 + 마무리 1 */
export const PLAYERS_PER_TEAM = 15;
/** 선발 로테이션 인원. 1선발은 기본 15명 안에 있고, 2~5선발이 추가로 생성된다 (기존 선수의 이름·능력치는 그대로) */
export const ROTATION_SIZE = 5;
const EXTRA_STARTERS = ROTATION_SIZE - 1;

const SURNAMES: ReadonlyArray<readonly [string, number]> = [
  ["김", 21], ["이", 14], ["박", 8], ["최", 5], ["정", 5], ["강", 3], ["조", 3], ["윤", 3], ["장", 3], ["임", 2],
  ["한", 2], ["오", 2], ["서", 2], ["신", 2], ["권", 2], ["황", 2], ["안", 2], ["송", 2], ["류", 1], ["전", 1],
  ["홍", 1], ["고", 1], ["문", 1], ["양", 1], ["손", 1], ["배", 1], ["백", 1], ["허", 1], ["유", 1], ["남", 1],
  ["심", 1], ["노", 1], ["하", 1], ["곽", 1], ["성", 1], ["차", 1], ["주", 1], ["우", 1], ["구", 1], ["민", 1],
];

const GIVEN_NAMES = [
  "민준", "서준", "도윤", "예준", "시우", "하준", "주원", "지호", "지후", "준서", "준우", "현우", "건우", "우진",
  "선우", "서진", "민재", "현준", "연우", "유준", "정우", "승우", "승현", "시윤", "준혁", "은우", "지훈", "승민",
  "지환", "유찬", "윤우", "재윤", "시현", "수호", "재원", "태민", "민성", "준영", "동현", "상현", "성민", "재현",
  "영호", "정민", "태현", "기현", "진우", "성호", "규민", "다온", "태윤", "주호", "석진", "병헌", "원준", "세훈",
  "범수", "도훈", "한결", "이안", "시온", "륜", "찬영", "동하", "하람", "로운", "해성", "강민", "형준", "경태",
  "상우", "대호", "철민", "용준", "우빈", "종현", "광수", "명진", "인서", "채훈", "민혁", "재훈", "성준", "윤호",
].filter((n) => n.length === 2);

/** 실존 유명 선수와 겹치기 쉬운 이름은 건너뛴다. (완전한 확인은 아니므로 확정 전 직접 검토가 필요하다.) */
const BLOCKED_NAMES = new Set([
  "김도영", "이정후", "김하성", "강백호", "문동주", "안우진", "노시환", "박건우", "양현종", "류현진", "김광현",
  "이대호", "이승엽", "박병호", "구자욱", "김재환", "박민우", "정우영", "이재원", "이재현", "김성현", "김민성",
  "박해민", "이민호", "김태훈", "김지찬", "정우람", "최형우", "추신수", "오승환", "손아섭", "양의지", "나성범",
  "박찬호", "김현수", "이용규", "강민호", "한유섬", "김재윤", "이영하", "김윤식", "박세웅", "원태인", "곽빈",
]);

/** 리그 전체에서 겹치지 않는 한국식 이름 count개. 능력치용 난수와 분리된 스트림을 쓴다. */
export function generateNames(leagueSeed: string, count: number): string[] {
  const rng = createRng(deriveSeed(leagueSeed, "names"));
  const out: string[] = [];
  const used = new Set<string>();
  while (out.length < count) {
    const name = rng.weighted(SURNAMES.map(([value, weight]) => ({ value, weight }))) + rng.pick(GIVEN_NAMES);
    if (used.has(name) || BLOCKED_NAMES.has(name)) continue;
    used.add(name);
    out.push(name);
  }
  return out;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const ability = (rng: Rng, mean: number, sd: number) => clamp(Math.round(rng.normal(mean, sd)), 20, 90);

const OFFSPEED: PitchType[] = ["SLIDER", "SWEEPER", "CURVE", "CHANGEUP", "FORKBALL", "CUTTER"];

function makeRepertoire(rng: Rng): RepertoireEntry[] {
  const fastball = rng.weighted<PitchType>([
    { value: "FOUR_SEAM", weight: 6 },
    { value: "TWO_SEAM", weight: 2 },
    { value: "SINKER", weight: 2 },
  ]);
  const entries: RepertoireEntry[] = [{ type: fastball, weight: 48 }];
  if (rng.chance(0.35)) {
    const second = fastball === "FOUR_SEAM" ? "TWO_SEAM" : "FOUR_SEAM";
    entries.push({ type: second, weight: 14 });
  }
  const pool = [...OFFSPEED];
  const n = rng.int(2, 3);
  for (let i = 0; i < n; i++) {
    const t = pool.splice(rng.int(0, pool.length - 1), 1)[0];
    entries.push({ type: t, weight: rng.int(16, 30) });
  }
  return entries;
}

function makePitcher(rng: Rng, id: string, name: string, offset: number, kind: "SP" | "RP" | "CL"): Pitcher {
  const mean = kind === "SP" ? 54 : kind === "CL" ? 57 : 50;
  const stamina = kind === "SP" ? 62 : kind === "CL" ? 36 : 40;
  return {
    id,
    name,
    abilities: {
      velocity: ability(rng, mean + offset, 9),
      control: ability(rng, mean + offset, 9),
      stuff: ability(rng, mean + offset, 9),
      breaking: ability(rng, mean + offset, 9),
      stamina: ability(rng, stamina, 8),
      clutch: ability(rng, 50, 10),
    },
    repertoire: makeRepertoire(rng),
  };
}

function makeBatter(rng: Rng, id: string, name: string, offset: number): Batter {
  return {
    id,
    name,
    position: "DH", // 로스터 구성 때 실제 포지션을 배정한다 (assignPositions)
    abilities: {
      contact: ability(rng, 50 + offset, 9),
      power: ability(rng, 50 + offset, 10),
      eye: ability(rng, 50 + offset, 9),
      speed: ability(rng, 50, 11),
      defense: ability(rng, 50, 9),
      arm: ability(rng, 50, 9),
    },
  };
}

/** 수비 부담이 큰 포지션부터: 유격수, 중견수, 포수, 2루수, 3루수, 우익수, 좌익수, 1루수 */
const POSITION_PRIORITY: LineupPosition[] = [6, 8, 2, 4, 5, 9, 7, 3];

/**
 * 수비 능력치가 높은 선수부터 수비 부담이 큰 포지션을 맡기고, 가장 낮은 선수가 지명타자가 된다.
 * 타순(배열 순서)은 바꾸지 않는다.
 */
function assignPositions(lineup: Batter[]) {
  const byDefense = [...lineup].sort((a, b) => b.abilities.defense - a.abilities.defense || (a.id < b.id ? -1 : 1));
  byDefense.forEach((b, i) => {
    b.position = POSITION_PRIORITY[i] ?? "DH";
  });
}

export function generateTeam(leagueSeed: string, index: number, teamCount: number = TEAM_NAMES.length): Team {
  const rng = createRng(deriveSeed(leagueSeed, "team", index));
  const tag = `T${String(index + 1).padStart(2, "0")}`;
  const name = TEAM_NAMES[index % TEAM_NAMES.length];
  const strength = rng.normal(0, 2.5); // 구단 전력 편차
  const teams = Math.max(teamCount, index + 1);
  const allNames = generateNames(leagueSeed, teams * (PLAYERS_PER_TEAM + EXTRA_STARTERS));
  const names = allNames.slice(index * PLAYERS_PER_TEAM, (index + 1) * PLAYERS_PER_TEAM);
  // 2~5선발의 이름은 기본 선수 이름 뒤쪽에서 구단별로 이어 받는다 (기존 선수 이름이 바뀌지 않도록)
  const extraNames = allNames.slice(teams * PLAYERS_PER_TEAM + index * EXTRA_STARTERS, teams * PLAYERS_PER_TEAM + (index + 1) * EXTRA_STARTERS);

  const batters = Array.from({ length: 9 }, (_, i) =>
    makeBatter(rng, `${tag}-B${i + 1}`, names[i], strength),
  );
  // 출루·장타 능력이 좋은 타자를 앞쪽에 배치
  batters.sort(
    (a, b) =>
      b.abilities.contact + b.abilities.eye + b.abilities.power * 0.5 -
      (a.abilities.contact + a.abilities.eye + a.abilities.power * 0.5),
  );

  assignPositions(batters);
  const starter = makePitcher(rng, `${tag}-SP`, names[9], strength, "SP");
  const relievers = Array.from({ length: 4 }, (_, i) =>
    makePitcher(rng, `${tag}-RP${i + 1}`, names[10 + i], strength, "RP"),
  );
  const closer = makePitcher(rng, `${tag}-CL`, names[14], strength, "CL");
  // 2~5선발은 마지막에 뽑아 기존 선수의 능력치 추출 순서를 바꾸지 않는다
  const rest = Array.from({ length: EXTRA_STARTERS }, (_, i) =>
    makePitcher(rng, `${tag}-SP${i + 2}`, extraNames[i], strength, "SP"),
  );

  return { id: tag, name, lineup: batters, rotation: [starter, ...rest], starter, relievers, closer };
}

/** 구단의 n번째 경기(0부터)에 등판할 선발. 5경기마다 로테이션이 한 바퀴 돈다. */
export function rotationStarter(team: Team, teamGameIndex: number): Pitcher {
  return team.rotation[((teamGameIndex % team.rotation.length) + team.rotation.length) % team.rotation.length];
}

export function generateLeague(leagueSeed: string, count = 10): Team[] {
  return Array.from({ length: count }, (_, i) => generateTeam(leagueSeed, i, count));
}
