// 엔진 입력 타입: 선수 능력치와 팀 구성.
// 능력치는 0~100 척도이며 50이 리그 평균 수준이다. (simulation-engine.md §3)

import type { PitchType, PlayerId, TeamId } from "../model/atBat.ts";
import type { FielderPosition } from "../model/base.ts";

/** 엔진 버전. 시즌 중에는 동결한다 (CLAUDE.md MUST 5). 경기 결과에 함께 저장한다. */
export const ENGINE_VERSION = "0.4.0";

export interface BatterAbilities {
  contact: number; // 컨택
  power: number; // 파워
  eye: number; // 선구안
  speed: number; // 주루
  defense: number; // 수비
  arm: number; // 송구 (포수일 때 도루 저지에 쓰인다)
}

export interface PitcherAbilities {
  velocity: number; // 구속
  control: number; // 제구
  stuff: number; // 구위
  breaking: number; // 변화구
  stamina: number; // 체력
  clutch: number; // 위기관리 (v0.1 미사용)
}

/** 타순 선수의 수비 위치: 2~9번 야수 또는 지명타자 */
export type LineupPosition = Exclude<FielderPosition, 1> | "DH";

export interface Batter {
  id: PlayerId;
  name: string;
  /** 수비 위치 (2 포수, 3 1루수, 4 2루수, 5 3루수, 6 유격수, 7 좌익수, 8 중견수, 9 우익수) */
  position: LineupPosition;
  abilities: BatterAbilities;
}

export interface RepertoireEntry {
  type: PitchType;
  weight: number;
}

export interface Pitcher {
  id: PlayerId;
  name: string;
  abilities: PitcherAbilities;
  repertoire: RepertoireEntry[];
}

export interface Team {
  id: TeamId;
  name: string;
  /** 타순 9명 (지명타자 포함, 투수는 타석에 서지 않음) */
  lineup: Batter[];
  /** 선발 5인 로테이션. 1선발이 rotation[0] */
  rotation: Pitcher[];
  /** 1선발(= rotation[0]). 로테이션 지정이 없을 때의 기본 선발 */
  starter: Pitcher;
  /** 등판 순서대로 */
  relievers: Pitcher[];
  closer: Pitcher;
}
