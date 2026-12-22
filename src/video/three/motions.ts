// 선수 동작(자세 키프레임). 기록에 없는 동작이므로 연출이다. 장면은 여기의 동작을 골라 조합한다.

import type { Pose, V } from "./Figure.tsx";

export const STAND: Pose = {
  hip: [0, 0.95, 0], chest: [0, 1.45, 0], head: [0, 1.76, 0], sh: [0.24, 0, 0], hp: [0.13, 0, 0],
  handL: [-0.3, 0.95, -0.15], handR: [0.3, 0.95, -0.15], elbowL: [-0.36, 1.2, 0], elbowR: [0.36, 1.2, 0],
  kneeL: [-0.19, 0.52, -0.02], kneeR: [0.19, 0.52, -0.02], footL: [-0.22, 0.08, 0], footR: [0.22, 0.08, 0],
};
/** 야수의 준비 자세 */
export const READY: Pose = {
  ...STAND, hip: [0, 0.75, 0.08], chest: [0, 1.15, -0.14], head: [0, 1.44, -0.27],
  handL: [-0.22, 0.65, -0.45], handR: [0.22, 0.65, -0.45], elbowL: [-0.36, 0.9, -0.25], elbowR: [0.36, 0.9, -0.25],
  kneeL: [-0.3, 0.46, -0.14], kneeR: [0.3, 0.46, -0.14], footL: [-0.36, 0.08, 0], footR: [0.36, 0.08, 0],
};

// ── 투수 (우완 기준, 좌완은 장면에서 좌우를 뒤집는다) ──
export const SET: Pose = {
  ...STAND, handL: [-0.02, 1.3, -0.26], handR: [0.04, 1.28, -0.22], elbowL: [-0.33, 1.2, -0.08], elbowR: [0.33, 1.2, -0.08],
};
export const LEG_UP: Pose = {
  ...SET, hip: [0.04, 0.98, 0.06], chest: [0.07, 1.48, 0.1], head: [0.05, 1.8, 0.04], sh: [0.05, 0, 0.23], hp: [0.02, 0, 0.13],
  kneeL: [-0.04, 1.08, -0.42], footL: [0, 0.62, -0.3], kneeR: [0.1, 0.52, 0.04], footR: [0.14, 0.08, 0.05],
  handL: [-0.02, 1.48, -0.24], handR: [0.08, 1.46, -0.2], elbowL: [-0.22, 1.3, -0.14], elbowR: [0.2, 1.3, 0.2],
};
export const COCKED: Pose = {
  hip: [0, 0.82, -0.45], chest: [0.02, 1.34, -0.4], head: [0, 1.65, -0.48], sh: [0.06, 0.02, 0.23], hp: [0.09, 0, 0.09],
  handL: [-0.22, 1.38, -1.05], elbowL: [-0.3, 1.38, -0.72], handR: [0.5, 1.86, 0.18], elbowR: [0.48, 1.44, -0.05],
  kneeL: [-0.18, 0.55, -1.08], footL: [-0.16, 0.08, -1.28], kneeR: [0.24, 0.45, -0.15], footR: [0.3, 0.12, 0.1],
};
export const THROWN: Pose = {
  hip: [-0.02, 0.8, -0.8], chest: [-0.08, 1.15, -1.14], head: [-0.14, 1.38, -1.38], sh: [0.17, -0.05, -0.16], hp: [0.13, 0, -0.02],
  handL: [-0.4, 0.95, -0.8], elbowL: [-0.46, 1.15, -0.92], handR: [-0.32, 0.66, -1.48], elbowR: [0.12, 0.95, -1.42],
  kneeL: [-0.2, 0.5, -1.24], footL: [-0.16, 0.08, -1.28], kneeR: [0.3, 0.62, -0.35], footR: [0.35, 0.5, 0.1],
};

// ── 타자 (우타 기준: 홈플레이트를 바라보고 왼쪽 어깨(-x)가 투수 쪽) ──
export type BatterPose = Pose & { knob: V; tip: V };
const FEET = {
  kneeL: [-0.3, 0.5, -0.08] as V, kneeR: [0.3, 0.5, -0.08] as V, footL: [-0.42, 0.08, 0] as V, footR: [0.42, 0.08, 0] as V,
};
export const STANCE: BatterPose = {
  ...FEET, hip: [0.05, 0.86, 0], chest: [0.08, 1.34, -0.06], head: [0, 1.66, -0.09], sh: [0.23, 0, 0.04], hp: [0.13, 0, 0],
  handL: [0.36, 1.38, -0.2], handR: [0.4, 1.47, -0.18], elbowL: [0.02, 1.18, -0.3], elbowR: [0.52, 1.2, 0],
  knob: [0.34, 1.33, -0.21], tip: [0.62, 2.05, 0.05],
};
export const LOAD: BatterPose = {
  ...STANCE, hip: [0.14, 0.86, 0.02], chest: [0.19, 1.34, -0.03], sh: [0.21, 0, 0.11],
  handL: [0.5, 1.4, -0.08], handR: [0.54, 1.48, -0.06], knob: [0.48, 1.35, -0.09], tip: [0.72, 2.08, 0.2],
  footL: [-0.46, 0.18, 0], kneeL: [-0.34, 0.6, -0.1],
};
const HIT: BatterPose = {
  ...FEET, hip: [-0.08, 0.84, -0.04], chest: [-0.04, 1.3, -0.12], head: [-0.06, 1.6, -0.18], sh: [0.12, 0, -0.2], hp: [0.06, 0, -0.11],
  handL: [-0.12, 0.98, -0.55], handR: [-0.02, 0.98, -0.56], elbowL: [-0.3, 1.12, -0.32], elbowR: [0.14, 1.08, -0.4],
  knob: [0.02, 0.98, -0.55], tip: [-0.55, 0.92, -1.12], footR: [0.36, 0.14, -0.05], kneeR: [0.18, 0.48, -0.16],
};
/** 방망이가 지나는 높이를 옮긴 타격 순간 */
export function hitPose(batHeight: number): BatterPose {
  const dy = batHeight - 0.95;
  const up = (v: V, k = 1): V => [v[0], v[1] + dy * k, v[2]];
  return {
    ...HIT, handL: up(HIT.handL), handR: up(HIT.handR), knob: up(HIT.knob), tip: up(HIT.tip),
    elbowL: up(HIT.elbowL, 0.5), elbowR: up(HIT.elbowR, 0.5),
  };
}
export const FOLLOW: BatterPose = {
  ...HIT, chest: [-0.06, 1.34, -0.04], head: [-0.1, 1.64, -0.09], sh: [-0.04, 0, -0.24], hp: [0.02, 0, -0.13],
  handL: [-0.4, 1.52, 0.05], handR: [-0.32, 1.54, 0.1], elbowL: [-0.5, 1.28, -0.1], elbowR: [-0.06, 1.3, -0.34],
  knob: [-0.34, 1.52, 0.08], tip: [0.3, 1.66, 0.62],
};
/** 삼진 뒤 고개를 떨군다 */
export const DEJECTED: BatterPose = {
  ...STANCE, hip: [0.04, 0.92, 0], chest: [0.02, 1.38, -0.12], head: [-0.01, 1.6, -0.3], sh: [0.24, 0, 0],
  handL: [-0.1, 0.9, -0.3], handR: [0.34, 0.9, -0.15], elbowL: [-0.26, 1.12, -0.14], elbowR: [0.38, 1.15, -0.02],
  knob: [-0.08, 0.9, -0.32], tip: [-0.6, 0.12, -0.6], footL: [-0.28, 0.08, 0], footR: [0.28, 0.08, 0],
  kneeL: [-0.24, 0.52, -0.05], kneeR: [0.24, 0.52, -0.05],
};

// ── 포수 (-z의 투수를 바라보고 앉는다) ──
const CROUCH: Pose = {
  ...STAND, hip: [0, 0.48, 0.15], chest: [0, 0.9, 0.02], head: [0, 1.2, -0.06],
  handL: [-0.05, 0.75, -0.5], handR: [0.3, 0.45, -0.05], elbowL: [-0.32, 0.72, -0.24], elbowR: [0.38, 0.68, 0.02],
  kneeL: [-0.34, 0.5, -0.28], kneeR: [0.34, 0.5, -0.28], footL: [-0.3, 0.08, -0.05], footR: [0.3, 0.08, -0.05],
};
/** 미트를 `mitt` 위치(포수 기준 좌표)에 둔 자세 */
export function catchPose(mitt: V): Pose {
  return { ...CROUCH, handL: mitt, elbowL: [(mitt[0] - 0.3) / 2 - 0.1, (mitt[1] + 0.9) / 2 - 0.15, mitt[2] / 2 + 0.02] };
}

/** 제자리 기준 달리기. 위치 이동은 장면이 정한다 */
export function jogPose(frame: number): Pose {
  // 한 걸음 주기를 정확히 20프레임으로 해, 같은 자세의 몸 곡면을 다시 쓴다
  const step = Math.sin(((frame % 20) * Math.PI) / 10) * 0.35;
  return {
    ...STAND, chest: [0, 1.43, -0.08], head: [0, 1.74, -0.12],
    handL: [-0.32, 1.15, -step], handR: [0.32, 1.15, step],
    kneeL: [-0.16, 0.55, step], kneeR: [0.16, 0.55, -step],
    footL: [-0.16, 0.08 + Math.max(0, step) * 0.5, step * 1.6], footR: [0.16, 0.08 + Math.max(0, -step) * 0.5, -step * 1.6],
  };
}
