// 선수의 좌우 투타. 스위치 히터·스위치 투수는 두지 않는다(값은 L 또는 R뿐).
// 표시용 정보다: 동결된 엔진(v0.4.0)은 좌우를 모르며 경기 결과에 영향이 없다.

import { createRng, deriveSeed } from "../engine/rng.ts";
import type { LineupPosition } from "../engine/types.ts";

export type Hand = "L" | "R";

export interface Handedness {
  throws: Hand;
  bats: Hand;
}

/** 왼손잡이가 사실상 맡지 않는 수비 위치: 포수, 2루수, 3루수, 유격수 */
const RIGHT_THROW_ONLY: ReadonlySet<LineupPosition> = new Set<LineupPosition>([2, 4, 5, 6]);

/** 샘플 선수의 좌우 투타. 같은 선수 ID면 항상 같다. 비율은 임의로 정한 값이다 */
export function sampleHandedness(playerId: string, role: { kind: "pitcher" } | { kind: "batter"; position: LineupPosition }): Handedness {
  const rng = createRng(deriveSeed("handedness", playerId));
  const leftThrower = !(role.kind === "batter" && RIGHT_THROW_ONLY.has(role.position)) && rng.chance(role.kind === "pitcher" ? 0.28 : 0.2);
  // 왼손으로 던지면 대부분 왼쪽 타석, 오른손으로 던져도 일부는 왼쪽 타석(우투좌타)
  const leftBatter = rng.chance(leftThrower ? 0.85 : 0.25);
  return { throws: leftThrower ? "L" : "R", bats: leftBatter ? "L" : "R" };
}

export const HAND_NAME: Record<Hand, string> = { L: "좌", R: "우" };

/** "우투좌타" 형태. 정보가 없으면 빈 문자열 */
export function handLabel(p: { throws?: Hand; bats?: Hand } | undefined): string {
  return p?.throws && p.bats ? `${HAND_NAME[p.throws]}투${HAND_NAME[p.bats]}타` : "";
}
