// 카메라 구도. 장면과 분리해 둔다. 구도를 늘릴 때는 여기에 함수를 추가하고 scenes.ts에서 고른다.

import { interpolate } from "remotion";
import { Vector3 } from "three";
import { boardPosition } from "./Scoreboard.tsx";
import { ARRIVE, BOARD_CUT, CONTACT_CUT, LANDING, RELEASE, RUN_CUT } from "./scenes.ts";

export interface Shot {
  position: Vector3;
  target: Vector3;
  fov: number;
}

export interface ShotInput {
  frame: number;
  /** 우타 1, 좌타 -1. 포수가 타자를 가리지 않게 카메라는 타자 쪽 뒤에 둔다 */
  batSide: 1 | -1;
  ball: (frame: number) => Vector3;
  /** 타자주자의 바닥 위치 */
  runner: (frame: number) => Vector3;
  /** 담장 크기 비율 */
  fenceScale: number;
}

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = (frame: number, from: number, to: number) => {
  const t = interpolate(frame, [from, to], [0, 1], clamp);
  return t * t * (3 - 2 * t);
};

/** 포수 뒤에서 투수를 본다 */
function pitch({ frame, batSide }: ShotInput): Shot {
  const t = ease(frame, 0, RELEASE);
  return {
    position: new Vector3(-batSide * 2.4, 2.8, 6).lerp(new Vector3(-batSide * 1.9, 2.4, 4.8), t),
    target: new Vector3(0, 1.05, -7),
    fov: 34,
  };
}

/** 파울: 투구 구도에서 타구를 따라 고개를 돌린다 */
function foul(input: ShotInput): Shot {
  const base = pitch(input);
  const t = ease(input.frame, ARRIVE + 4, ARRIVE + 30);
  // 공을 끝까지 올려다보면 하늘만 남으므로, 높이와 거리는 일부만 따라간다
  const ball = input.ball(input.frame);
  const aim = new Vector3(ball.x * 0.6, Math.min(8, ball.y * 0.35), Math.min(2, Math.max(-25, ball.z * 0.6)));
  return {
    position: base.position.lerp(new Vector3(-input.batSide * 1.9, 6, 11), t),
    target: base.target.lerp(aim, t),
    fov: 34 + 18 * t,
  };
}

/** 볼넷: 투구를 본 뒤 1루로 가는 타자 쪽으로 화면을 넓힌다 */
function walk(input: ShotInput): Shot {
  const base = pitch(input);
  const t = ease(input.frame, ARRIVE + 36, ARRIVE + 80);
  return {
    position: base.position.lerp(new Vector3(-4, 4.5, 8), t),
    target: base.target.lerp(new Vector3(8, 0.8, -7), t),
    fov: 34 + 8 * t,
  };
}

/** 근접 컷이 끝나는 프레임. 투수의 동작이 커지기 전에 넘어간다 */
export const INTRO = 38;

/** 타격 순간: 홈플레이트 건너편 앞쪽에서 타자를 가까이 잡고 천천히 돈다 */
function contact({ frame, batSide, ball }: ShotInput): Shot {
  const t = ease(frame, CONTACT_CUT.from, CONTACT_CUT.to);
  const hit = ball(ARRIVE);
  return {
    // 포수가 화면 밖에 놓이게 타자보다 투수 쪽을 겨눈다
    position: new Vector3(batSide * 2.3, 1.1, -2.7).lerp(new Vector3(batSide * 2.9, 1.25, -2), t),
    target: new Vector3(-batSide * 0.6, 0.6 + hit.y * 0.45, -0.75),
    fov: 27 - 2 * t,
  };
}

/** 홈런: 타자 근접 → 투구 → 타격 → 타구 추적 → 담장 너머 → 1루로 뛰는 주자 */
function homeRun(input: ShotInput): Shot {
  const { frame, batSide } = input;
  const ball = input.ball(frame);
  const landing = input.ball(LANDING);
  // 시작은 타자 얼굴 가까이에서 천천히 다가간다
  if (frame < INTRO) {
    const t = ease(frame, 0, INTRO);
    return {
      // 포수가 화면에 걸치지 않게 옆으로 비켜 선다
      position: new Vector3(batSide * 1.15, 1.66, -2.55).lerp(new Vector3(batSide * 0.8, 1.6, -2), t),
      target: new Vector3(-batSide * 0.85, 1.42, -0.1),
      fov: 24,
    };
  }
  if (frame < CONTACT_CUT.from) return pitch(input);
  if (frame < CONTACT_CUT.to) return contact(input);
  if (frame < LANDING - 20) {
    const t = ease(frame, CONTACT_CUT.to, ARRIVE + 44);
    const base = pitch(input);
    return {
      position: base.position.lerp(new Vector3(ball.x * 0.25, 5 + ball.y * 0.45, 9 + ball.z * 0.35), t),
      // 공보다 아래를 겨눠 구장이 함께 보이게 한다. 타구를 놓치지 않게 시선은 먼저 돌린다
      target: base.target.lerp(new Vector3(ball.x, ball.y * 0.65, ball.z), ease(frame, CONTACT_CUT.to - 8, CONTACT_CUT.to + 8)),
      fov: 34 + 6 * t,
    };
  }
  if (frame >= RUN_CUT) {
    // 1루 파울 지역에서 주자와 나란히 간다. 배경에 외야 관중석이 들어오는 쪽이다
    const runner = input.runner(frame);
    return {
      position: runner.clone().add(new Vector3(3.6, 1.5, 3.2)),
      // 위쪽 글자에 가리지 않게 머리 위를 겨눈다
      target: runner.clone().add(new Vector3(0, 1.4, 0)),
      fov: 34,
    };
  }
  if (frame >= BOARD_CUT) {
    const board = new Vector3(...boardPosition(input.fenceScale));
    const t = ease(frame, BOARD_CUT, RUN_CUT);
    return {
      position: board.clone().add(new Vector3(-batSide * 8, -4, 58 - 8 * t)),
      // 위쪽 글자에 가리지 않게 전광판을 화면 아래쪽에 둔다
      target: board.clone().add(new Vector3(0, 3.5, 0)),
      fov: 30,
    };
  }
  const inward = landing.clone().setY(0).normalize();
  return {
    position: landing.clone().addScaledVector(inward, -26).add(new Vector3(batSide * 9, 9, 0)),
    // 위쪽 글자에 가리지 않게 공이 화면 아래쪽에 오도록 겨눈다
    target: ball.clone().add(new Vector3(0, 4, 0)),
    fov: interpolate(frame, [LANDING - 20, LANDING + 40], [40, 30], clamp),
  };
}

export const CAMERAS = { pitch, foul, walk, homeRun };
export type CameraName = keyof typeof CAMERAS;
