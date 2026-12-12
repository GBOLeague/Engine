// 구단·선수 문서(Firestore `teams`, `players`, `playerAbilities`)와 엔진 입력(`Team`) 사이의 변환과 검증.
// 이름 등 공개 정보와 능력치(관리자 전용)는 다른 컬렉션에 둔다.

import { sampleHandedness } from "./handedness.ts";
import type { Hand } from "./handedness.ts";
import type { Batter, BatterAbilities, LineupPosition, Pitcher, PitcherAbilities, RepertoireEntry, Team } from "../engine/types.ts";

export interface TeamDoc {
  id: string;
  name: string;
  /** 목록 표시 순서 (1부터) */
  order: number;
  /** 홈 구장 이름. 아직 정하지 않았으면 빈 문자열 */
  stadiumName: string;
}

export const PITCHER_ROLES = ["SP1", "SP2", "SP3", "SP4", "SP5", "RP1", "RP2", "RP3", "RP4", "CL"] as const;
export type PitcherRole = (typeof PITCHER_ROLES)[number];

export const LINEUP_POSITIONS: readonly LineupPosition[] = [2, 3, 4, 5, 6, 7, 8, 9, "DH"];

/** 좌우 투타(`throws`·`bats`)는 나중에 추가한 값이라 예전 문서에는 없을 수 있다 */
export type PlayerDoc =
  { id: string; teamId: string; name: string; throws?: Hand; bats?: Hand } & (
    | { kind: "batter"; lineupOrder: number; position: LineupPosition }
    | { kind: "pitcher"; role: PitcherRole }
  );

export type AbilityDoc =
  | { playerId: string; teamId: string; kind: "batter"; abilities: BatterAbilities }
  | { playerId: string; teamId: string; kind: "pitcher"; abilities: PitcherAbilities; repertoire: RepertoireEntry[] };

export const BATTER_ABILITY_KEYS = ["contact", "power", "eye", "speed", "defense", "arm"] as const;
export const PITCHER_ABILITY_KEYS = ["velocity", "control", "stuff", "breaking", "stamina", "clutch"] as const;

export interface LeagueDocs {
  teams: TeamDoc[];
  players: PlayerDoc[];
  abilities: AbilityDoc[];
}

export function leagueToDocs(league: Team[]): LeagueDocs {
  const out: LeagueDocs = { teams: [], players: [], abilities: [] };
  league.forEach((t, i) => {
    out.teams.push({ id: t.id, name: t.name, order: i + 1, stadiumName: "" });
    t.lineup.forEach((b, n) => {
      out.players.push({
        id: b.id, teamId: t.id, name: b.name, kind: "batter", lineupOrder: n + 1, position: b.position,
        ...sampleHandedness(b.id, { kind: "batter", position: b.position }),
      });
      out.abilities.push({ playerId: b.id, teamId: t.id, kind: "batter", abilities: { ...b.abilities } });
    });
    const staff: Array<[PitcherRole, Pitcher]> = [
      ...t.rotation.map((p, n) => [`SP${n + 1}` as PitcherRole, p] as [PitcherRole, Pitcher]),
      ...t.relievers.map((p, n) => [`RP${n + 1}` as PitcherRole, p] as [PitcherRole, Pitcher]),
      ["CL", t.closer],
    ];
    for (const [role, p] of staff) {
      out.players.push({ id: p.id, teamId: t.id, name: p.name, kind: "pitcher", role, ...sampleHandedness(p.id, { kind: "pitcher" }) });
      out.abilities.push({
        playerId: p.id, teamId: t.id, kind: "pitcher", abilities: { ...p.abilities },
        repertoire: p.repertoire.map((r) => ({ ...r })),
      });
    }
  });
  return out;
}

/**
 * 한 구단의 선수단이 엔진이 요구하는 구성인지 검사한다.
 * 타자 9명(타순 1~9, 수비 위치 8개와 지명타자 한 명씩), 투수는 1~5선발·불펜 1~4·마무리 한 명씩.
 */
export function validateRoster(players: PlayerDoc[], abilities: AbilityDoc[]): string[] {
  const errors: string[] = [];
  const batters = players.filter((p) => p.kind === "batter");
  const pitchers = players.filter((p) => p.kind === "pitcher");
  const label = (p: PlayerDoc) => p.name.trim() || p.id;

  if (batters.length !== 9) errors.push(`타자는 9명이어야 합니다 (현재 ${batters.length}명)`);
  const orders = batters.map((b) => b.lineupOrder).sort((a, b) => a - b);
  if (orders.join() !== "1,2,3,4,5,6,7,8,9") errors.push("타순은 1~9가 한 번씩이어야 합니다");
  for (const pos of LINEUP_POSITIONS) {
    const n = batters.filter((b) => b.position === pos).length;
    if (n !== 1) errors.push(`수비 위치 ${POSITION_NAME[pos]}는 한 명이어야 합니다 (현재 ${n}명)`);
  }
  for (const role of PITCHER_ROLES) {
    const n = pitchers.filter((p) => p.role === role).length;
    if (n !== 1) errors.push(`투수 역할 ${ROLE_NAME[role]}은 한 명이어야 합니다 (현재 ${n}명)`);
  }

  const names = new Set<string>();
  for (const p of players) {
    const name = p.name.trim();
    if (!name) errors.push(`이름이 비어 있습니다: ${p.id}`);
    else if (names.has(name)) errors.push(`팀 안에서 이름이 겹칩니다: ${name}`);
    names.add(name);
    if ([p.throws, p.bats].some((h) => h !== undefined && h !== "L" && h !== "R")) errors.push(`${label(p)}: 투타는 좌 또는 우여야 합니다`);

    const a = abilities.find((x) => x.playerId === p.id);
    if (!a || a.kind !== p.kind) {
      errors.push(`${label(p)}의 능력치가 없습니다`);
      continue;
    }
    const values = a.abilities as unknown as Record<string, number>;
    for (const key of p.kind === "batter" ? BATTER_ABILITY_KEYS : PITCHER_ABILITY_KEYS) {
      const v = values[key];
      if (!Number.isInteger(v) || v < 0 || v > 100) errors.push(`${label(p)}: ${ABILITY_NAME[key]}는 0~100 정수여야 합니다`);
    }
    if (a.kind === "pitcher" && a.repertoire.length === 0) errors.push(`${label(p)}의 구종이 없습니다`);
  }
  return errors;
}

/** 저장된 문서에서 엔진 입력을 만든다. 구성이 맞지 않으면 오류를 던진다. */
export function docsToLeague(docs: LeagueDocs): Team[] {
  return [...docs.teams]
    .sort((a, b) => a.order - b.order)
    .map((team) => {
      const players = docs.players.filter((p) => p.teamId === team.id);
      const errors = validateRoster(players, docs.abilities);
      if (errors.length > 0) throw new Error(`${team.name} 선수단 구성 오류: ${errors.join(", ")}`);
      const ability = new Map(docs.abilities.map((a) => [a.playerId, a]));

      const lineup: Batter[] = players
        .filter((p) => p.kind === "batter")
        .sort((a, b) => a.lineupOrder - b.lineupOrder)
        .map((p) => ({
          id: p.id, name: p.name, position: p.position,
          abilities: { ...(ability.get(p.id)!.abilities as BatterAbilities) },
        }));
      const pitcher = (role: PitcherRole): Pitcher => {
        const p = players.find((x) => x.kind === "pitcher" && x.role === role)!;
        const a = ability.get(p.id) as Extract<AbilityDoc, { kind: "pitcher" }>;
        return { id: p.id, name: p.name, abilities: { ...a.abilities }, repertoire: a.repertoire.map((r) => ({ ...r })) };
      };
      const rotation = (["SP1", "SP2", "SP3", "SP4", "SP5"] as const).map(pitcher);
      return {
        id: team.id, name: team.name, lineup, rotation, starter: rotation[0],
        relievers: (["RP1", "RP2", "RP3", "RP4"] as const).map(pitcher), closer: pitcher("CL"),
      };
    });
}

export const POSITION_NAME: Record<LineupPosition, string> = {
  2: "포수", 3: "1루수", 4: "2루수", 5: "3루수", 6: "유격수", 7: "좌익수", 8: "중견수", 9: "우익수", DH: "지명타자",
};
export const ROLE_NAME: Record<PitcherRole, string> = {
  SP1: "1선발", SP2: "2선발", SP3: "3선발", SP4: "4선발", SP5: "5선발",
  RP1: "불펜1", RP2: "불펜2", RP3: "불펜3", RP4: "불펜4", CL: "마무리",
};
export const ABILITY_NAME: Record<string, string> = {
  contact: "컨택", power: "파워", eye: "선구안", speed: "주루", defense: "수비", arm: "송구",
  velocity: "구속", control: "제구", stuff: "구위", breaking: "변화구", stamina: "체력", clutch: "위기관리",
};
