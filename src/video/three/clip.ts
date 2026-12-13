// 3D 장면에 쓸 값을 경기 기록에서 고른다. 화면의 글자와 공의 방향·비거리는 모두 기록값이다.
// 여기서는 "무슨 일이 있었는가"만 정하고, 어떻게 보여 줄지는 scenes.ts·cameras.ts가 정한다.

import { PITCH_NAME } from "../../engine/format.ts";
import type { Hand } from "../../league/handedness.ts";
import type { AtBat, Pitch } from "../../model/atBat.ts";

export const CLIP_KINDS = ["BALL", "CALLED_STRIKE", "SWING_MISS", "FOUL", "STRIKEOUT", "WALK", "HOME_RUN"] as const;
export type ClipKind = (typeof CLIP_KINDS)[number];

export const CLIP_NAME: Record<ClipKind, string> = {
  BALL: "볼", CALLED_STRIKE: "스트라이크", SWING_MISS: "헛스윙", FOUL: "파울", STRIKEOUT: "삼진", WALK: "볼넷", HOME_RUN: "홈런",
};

export interface Count {
  balls: number;
  strikes: number;
  outs: number;
}

export interface Clip {
  kind: ClipKind;
  inning: string;
  batter: { name: string; hand: Hand };
  pitcher: { name: string; hand: Hand };
  battingSide: "away" | "home";
  /** 포수 시점 좌표(cm) */
  pitch: { x: number; z: number; speedKmh: number; name: string };
  /** 배트를 휘둘렀는지 (볼·스트라이크·삼진을 구분해 동작을 고른다) */
  swung: boolean;
  before: Count;
  after: Count;
  /** 배트에 맞은 공(파울·홈런). 비거리는 홈런에만 있다 */
  ball?: { directionDeg: number; launchAngleDeg: number; exitSpeedKmh: number; distanceM?: number };
  runs: number;
  score: { before: { away: number; home: number }; after: { away: number; home: number } };
}

export interface ClipPlayer {
  id: string;
  name: string;
  bats?: Hand;
  throws?: Hand;
}

interface Found {
  ab: AtBat;
  pitch: Pitch;
}

const runsOf = (ab: AtBat) => ab.result.runnerMoves.filter((m) => m.to === "HOME").length;
const isLast = ({ ab, pitch }: Found) => ab.pitches.at(-1) === pitch;

const MATCH: Record<ClipKind, (f: Found) => boolean> = {
  BALL: (f) => f.pitch.result === "BALL" && !(isLast(f) && f.ab.result.outcome === "WALK"),
  CALLED_STRIKE: (f) => f.pitch.result === "STRIKE" && !(isLast(f) && f.ab.result.outcome === "STRIKEOUT"),
  SWING_MISS: (f) => f.pitch.result === "SWING_MISS" && !(isLast(f) && f.ab.result.outcome === "STRIKEOUT"),
  FOUL: (f) => f.pitch.result === "FOUL" && !!f.pitch.battedBall,
  STRIKEOUT: (f) => isLast(f) && f.ab.result.outcome === "STRIKEOUT",
  WALK: (f) => isLast(f) && f.ab.result.outcome === "WALK",
  HOME_RUN: (f) => isLast(f) && f.ab.result.outcome === "HOME_RUN" && !!f.pitch.battedBall?.homeRunDistanceM,
};

/** 번트 자세는 동작이 달라 아직 다루지 않는다. 홈런은 득점이 많은 것, 나머지는 뒤에 나온 것을 고른다 */
function find(atBats: AtBat[], kind: ClipKind): Found | null {
  const all = atBats.flatMap((ab) => ab.pitches.map((pitch) => ({ ab, pitch })))
    .filter((f) => !f.pitch.buntStance && MATCH[kind](f));
  if (all.length === 0) return null;
  return all.reduce((best, cur) => (kind !== "HOME_RUN" || runsOf(cur.ab) >= runsOf(best.ab) ? cur : best));
}

function afterCount(kind: ClipKind, c: Count): Count {
  switch (kind) {
    case "BALL": return { ...c, balls: c.balls + 1 };
    case "WALK": return { ...c, balls: 4 };
    case "CALLED_STRIKE":
    case "SWING_MISS": return { ...c, strikes: c.strikes + 1 };
    case "FOUL": return { ...c, strikes: Math.min(2, c.strikes + 1) };
    case "STRIKEOUT": return { ...c, strikes: 3, outs: c.outs + 1 };
    case "HOME_RUN": return c;
  }
}

export function buildClip(kind: ClipKind, atBats: AtBat[], players: ClipPlayer[]): Clip | null {
  const found = find(atBats, kind);
  if (!found) return null;
  const { ab, pitch } = found;
  const s = pitch.situation;
  const side = s.half === "TOP" ? "away" : "home";
  const player = (id: string) => players.find((p) => p.id === id);
  const pitcherId = pitch.pitcherId ?? ab.pitcherId;
  const before: Count = { balls: s.balls, strikes: s.strikes, outs: s.outs };
  const runs = kind === "HOME_RUN" || kind === "WALK" ? runsOf(ab) : 0;
  const bb = kind === "FOUL" || kind === "HOME_RUN" ? pitch.battedBall : undefined;
  return {
    kind,
    inning: `${s.inning}회${s.half === "TOP" ? "초" : "말"}`,
    batter: { name: player(ab.batterId)?.name ?? ab.batterId, hand: player(ab.batterId)?.bats ?? "R" },
    pitcher: { name: player(pitcherId)?.name ?? pitcherId, hand: player(pitcherId)?.throws ?? "R" },
    battingSide: side,
    pitch: { x: pitch.location.x, z: pitch.location.z, speedKmh: pitch.speedKmh, name: PITCH_NAME[pitch.type] },
    swung: pitch.swung,
    before,
    after: afterCount(kind, before),
    ...(bb && {
      ball: {
        directionDeg: bb.directionDeg, launchAngleDeg: bb.launchAngleDeg, exitSpeedKmh: bb.exitSpeedKmh,
        distanceM: bb.homeRunDistanceM,
      },
    }),
    runs,
    score: { before: { ...s.score }, after: { ...s.score, [side]: s.score[side] + runs } },
  };
}

/** 이 경기에서 만들 수 있는 장면 */
export function buildClips(atBats: AtBat[], players: ClipPlayer[]): Clip[] {
  return CLIP_KINDS.flatMap((kind) => buildClip(kind, atBats, players) ?? []);
}
