// 장면 = 선수 동작 + 공 경로 + 카메라. 기록(Clip)에서 장면 구성을 만든다.
// 카메라는 이름만 고르며 실제 구도는 cameras.ts에 있다. 구도를 늘릴 때는 거기에 추가하고 여기서 고른다.

import { interpolate, useCurrentFrame } from "remotion";
import { Vector3 } from "three";
import type { CameraName } from "./cameras.ts";
import type { Clip, ClipKind } from "./clip.ts";
import type { Pose, V } from "./Figure.tsx";
import {
  catchPose, COCKED, DEJECTED, FOLLOW, hitPose, LEG_UP, LOAD, SET, STANCE, STAND, THROWN,
} from "./motions.ts";
import type { BatterPose } from "./motions.ts";
import { BASE_M, fenceRadius, MOUND_M, polar } from "./Stadium.tsx";
import { makeTimeline } from "./timing.ts";
import type { Slow } from "./timing.ts";

export const RELEASE = 60;
/** 공이 홈플레이트에 닿는 프레임. 실제(약 0.45초)보다 조금 느리게 보여 준다 */
export const ARRIVE = 78;
export const LANDING = 210;
/** 홈런이 담장을 넘은 뒤 전광판을 보여 주고, 이어서 주자를 보여 준다 */
export const BOARD_CUT = LANDING + 26;
export const RUN_CUT = LANDING + 62;

export const DURATION: Record<ClipKind, number> = {
  BALL: 150, CALLED_STRIKE: 150, SWING_MISS: 150, FOUL: 180, STRIKEOUT: 210, WALK: 210, HOME_RUN: 360,
};

/** 타격 컷(옆에서 잡는 느린 화면)의 시작과 끝 */
export const CONTACT_CUT = { from: ARRIVE - 8, to: ARRIVE + 12 };

/** 슬로모션: 홈런의 타격 순간과 담장을 넘는 순간 */
const SLOW: Partial<Record<ClipKind, Slow[]>> = {
  HOME_RUN: [
    { from: CONTACT_CUT.from, full: ARRIVE - 3, until: ARRIVE + 5, to: CONTACT_CUT.to, speed: 0.22 },
    { from: LANDING - 14, full: LANDING - 8, until: LANDING + 4, to: LANDING + 12, speed: 0.5 },
  ],
};

const timelines = new Map<ClipKind, number[]>();
function timeline(kind: ClipKind): number[] {
  let made = timelines.get(kind);
  if (!made) timelines.set(kind, made = makeTimeline(DURATION[kind], SLOW[kind]));
  return made;
}

/** 영상 길이(프레임). 슬로모션만큼 DURATION보다 길다 */
export const videoFrames = (kind: ClipKind) => timeline(kind).length;

/** 지금 영상 프레임의 장면 시각. 장면 안에서는 useCurrentFrame 대신 이것을 쓴다 */
export function useActionFrame(kind: ClipKind): number {
  const line = timeline(kind);
  return line[Math.min(line.length - 1, Math.max(0, useCurrentFrame()))];
}

const CAMERA: Record<ClipKind, CameraName> = {
  BALL: "pitch", CALLED_STRIKE: "pitch", SWING_MISS: "pitch", STRIKEOUT: "pitch", FOUL: "foul", WALK: "walk", HOME_RUN: "homeRun",
};

export const CATCHER_Z = 1.2;
/** 미트가 공을 받는 위치의 z (홈플레이트 뒤) */
const MITT_Z = 0.62;

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

export interface SceneSpec {
  frames: number;
  camera: CameraName;
  pitcher: Array<[number, Pose]>;
  batter: Array<[number, BatterPose]>;
  catcher: Array<[number, Pose]>;
  /** 공이 미트에 들어오는 곳(포수 기준 좌표) */
  mitt: V;
  /** 타자가 1루로 뛰기 시작하는 프레임 */
  runFrom?: number;
  /** 타자주자의 바닥 위치. 1루로 곧장 간다 */
  runner: (frame: number) => Vector3;
  ball: (frame: number) => Vector3;
  /** 홈런일 때 담장 크기를 맞추는 비율 */
  fenceScale: number;
}

/** 외부 모델을 쓸 때 동작에 맞추는 값. 없으면 도형 선수의 기본값이다 */
export interface MotionFit {
  /** 공을 놓기 전까지 프레임별 손안의 공 위치. 마지막 위치에서 놓는다 */
  inHand?: Vector3[];
  /** 발이 미끄러지지 않는 주루 속도(m/초) */
  runSpeed?: number;
}

export function buildScene(clip: Clip, { inHand, runSpeed }: MotionFit = {}): SceneSpec {
  const mirror = clip.pitcher.hand === "R" ? 1 : -1;
  const release = inHand?.[RELEASE] ?? new Vector3(-0.4 * mirror, 1.75, -MOUND_M + 1.5);
  const at = new Vector3(clip.pitch.x / 100, clip.pitch.z / 100, -0.2); // 기록된 투구 위치
  const hit = clip.kind === "FOUL" || clip.kind === "HOME_RUN";
  // 맞지 않은 공은 그대로 뒤로 흘러 미트에 들어간다
  const mitt = new Vector3(at.x, Math.max(0.12, at.y - 0.04), MITT_Z);

  const batHeight = Math.min(1.35, Math.max(0.55, at.y));
  const batter: Array<[number, BatterPose]> = clip.swung
    ? [[0, STANCE], [44, STANCE], [64, LOAD], [70, LOAD], [ARRIVE, hitPose(hit ? batHeight : batHeight + 0.24)], [ARRIVE + 12, FOLLOW], [ARRIVE + 40, FOLLOW]]
    : [[0, STANCE], [46, STANCE], [66, LOAD], [ARRIVE + 4, LOAD], [ARRIVE + 30, STANCE]];
  if (clip.kind === "STRIKEOUT") batter.push([ARRIVE + 70, DEJECTED]);

  const pitcher: Array<[number, Pose]> = [
    [0, SET], [18, SET], [40, LEG_UP], [52, COCKED], [RELEASE + 2, THROWN], [RELEASE + 24, THROWN], [130, STAND],
  ];
  // 미트를 공이 올 자리에 가져간다 (포수 기준 좌표)
  const local: V = [mitt.x, mitt.y, mitt.z - CATCHER_Z];
  const catcher: Array<[number, Pose]> = [[0, catchPose([-0.02, 0.72, -0.5])], [RELEASE, catchPose([-0.02, 0.72, -0.5])], [ARRIVE, catchPose(local)], [ARRIVE + 30, catchPose(local)]];

  let fenceScale = 1;
  let flight: (frame: number) => Vector3;

  if (clip.ball && clip.kind === "HOME_RUN") {
    const distance = clip.ball.distanceM!;
    fenceScale = Math.min(1, (distance - 3) / fenceRadius(clip.ball.directionDeg, 1));
    const landing = new Vector3(...polar(clip.ball.directionDeg, distance));
    landing.y = 5.6;
    const apex = Math.min(45, (distance * Math.tan((clip.ball.launchAngleDeg * Math.PI) / 180)) / 4);
    flight = (frame) => {
      const t = interpolate(frame, [ARRIVE, LANDING], [0, 1], clamp);
      const s = 1 - (1 - t) ** 1.35; // 처음이 빠르고 갈수록 느려지게
      const ball = new Vector3().lerpVectors(at, landing, s);
      ball.y += 4 * apex * s * (1 - s);
      return ball;
    };
  } else if (clip.ball) {
    // 파울: 비거리는 기록이 없어 화면에 쓰지 않고, 기록된 방향·발사각·속도로 날아가게만 한다
    const speed = clip.ball.exitSpeedKmh / 3.6;
    const angle = (clip.ball.launchAngleDeg * Math.PI) / 180;
    const flat = new Vector3(...polar(clip.ball.directionDeg, speed * Math.cos(angle)));
    flight = (frame) => {
      const t = Math.max(0, frame - ARRIVE) / 40; // 느린 화면
      return new Vector3(at.x + flat.x * t, Math.max(0.1, at.y + speed * Math.sin(angle) * t - 4.9 * t * t), at.z + flat.z * t);
    };
  } else {
    flight = (frame) => new Vector3().lerpVectors(at, mitt, interpolate(frame, [ARRIVE, ARRIVE + 2], [0, 1], clamp));
  }

  const frames = DURATION[clip.kind];
  const runFrom = clip.kind === "HOME_RUN" ? ARRIVE + 42 : clip.kind === "WALK" ? ARRIVE + 40 : undefined;
  const box = new Vector3(clip.batter.hand === "R" ? -0.8 : 0.8, 0, 0);
  const first = new Vector3(BASE_M / Math.SQRT2, 0, -BASE_M / Math.SQRT2);
  const runner = (frame: number) => {
    if (runFrom === undefined) return box.clone();
    const run = runSpeed
      ? Math.min(1, (Math.max(0, frame - runFrom) / 30) * runSpeed / box.distanceTo(first))
      : interpolate(frame, [runFrom, frames], [0, clip.kind === "WALK" ? 0.55 : 0.95], clamp);
    return box.clone().lerp(first, run);
  };

  return {
    frames,
    camera: CAMERA[clip.kind],
    pitcher, batter, catcher,
    mitt: local,
    runFrom, runner,
    fenceScale,
    ball: (frame) => {
      if (frame < RELEASE) return (inHand?.[Math.max(0, Math.floor(frame))] ?? release).clone();
      if (frame < ARRIVE) return new Vector3().lerpVectors(release, at, (frame - RELEASE) / (ARRIVE - RELEASE));
      return flight(frame);
    },
  };
}
