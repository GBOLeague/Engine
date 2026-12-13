// 도형으로 만든 로우폴리 선수. 관절 위치를 직접 지정하고 그 사이를 원통으로 잇는다(외부 모델 없음).
// 좌표는 미터. +x가 선수의 오른손 쪽, +y가 위이며 선수는 -z를 본다.

import { memo } from "react";
import { interpolate } from "remotion";
import { Quaternion, Vector3 } from "three";

export type V = [number, number, number];
export interface Pose {
  hip: V; chest: V; head: V;
  /** 몸통 중심에서 오른쪽 어깨·골반까지. 돌리면 몸이 틀어진다 */
  sh: V; hp: V;
  handL: V; handR: V; elbowL: V; elbowR: V;
  kneeL: V; kneeR: V; footL: V; footR: V;
}
export interface Uniform {
  shirt: string;
  pants: string;
  cap: string;
}
export type Gear = "cap" | "helmet" | "catcher";

const UP = new Vector3(0, 1, 0);
const SKIN = "#e8b48c";
const DARK = "#111827";
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const lerp = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** 원통과 양 끝의 구로 그린다. 길이는 늘이기(scale)로 바꿔 도형을 프레임마다 새로 만들지 않는다 */
export function Limb({ from, to, radius, color }: { from: V; to: V; radius: number; color: string }) {
  const a = new Vector3(...from), b = new Vector3(...to);
  const dir = b.clone().sub(a);
  const length = Math.max(dir.length(), 0.001);
  const q = new Quaternion().setFromUnitVectors(UP, dir.normalize());
  return (
    <group>
      <mesh position={a.clone().add(b).multiplyScalar(0.5)} quaternion={q} scale={[1, length, 1]}>
        <cylinderGeometry args={[radius, radius, 1, 10, 1, true]} />
        <meshLambertMaterial color={color} />
      </mesh>
      <Ball position={from} radius={radius} color={color} />
      <Ball position={to} radius={radius} color={color} />
    </group>
  );
}

function Ball({ position, radius, color }: { position: V; radius: number; color: string }) {
  return (
    <mesh position={position}>
      <sphereGeometry args={[radius, 10, 8]} />
      <meshLambertMaterial color={color} />
    </mesh>
  );
}

/** 머리. 얼굴 방향은 몸통이 향하는 쪽을 따른다 */
function Head({ position, yaw, uniform, gear }: { position: V; yaw: number; uniform: Uniform; gear: Gear }) {
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      <Ball position={[0, 0, 0]} radius={0.15} color={SKIN} />
      {[-0.055, 0.055].map((x) => <Ball key={x} position={[x, 0.01, -0.14]} radius={0.018} color={DARK} />)}
      <mesh position={[0, 0.045, 0]}>
        <sphereGeometry args={[gear === "cap" ? 0.163 : 0.18, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshLambertMaterial color={uniform.cap} />
      </mesh>
      <mesh position={[0, 0.06, -0.19]}>
        <boxGeometry args={[0.17, 0.022, 0.13]} />
        <meshLambertMaterial color={uniform.cap} />
      </mesh>
      {gear === "helmet" && [-0.15, 0.15].map((x) => <Ball key={x} position={[x, -0.01, 0.01]} radius={0.065} color={uniform.cap} />)}
      {gear === "catcher" && [-0.06, 0.02, -0.1].map((y) => (
        <Limb key={y} from={[-0.12, y, -0.17]} to={[0.12, y, -0.17]} radius={0.012} color="#9ca3af" />
      ))}
    </group>
  );
}

/** 자세가 그대로인 선수(대기 중인 야수)는 다시 계산하지 않는다 */
export const Figure = memo(function Figure({ pose, uniform, glove, gear = "cap" }: { pose: Pose; uniform: Uniform; glove?: "L" | "R" | "mitt"; gear?: Gear }) {
  const shoulderL = sub(pose.chest, pose.sh), shoulderR = add(pose.chest, pose.sh);
  const hipL = sub(pose.hip, pose.hp), hipR = add(pose.hip, pose.hp);
  const waist = lerp(pose.hip, pose.chest, 0.3);
  // 몸 정면(-z)이 오른쪽 어깨 방향을 따라 도는 각도
  const yaw = Math.atan2(-pose.sh[2], pose.sh[0]);
  const gloveSide = glove === "mitt" ? "L" : glove;
  const arms = [["L", shoulderL, pose.elbowL, pose.handL], ["R", shoulderR, pose.elbowR, pose.handR]] as const;
  const legs = [["L", hipL, pose.kneeL, pose.footL], ["R", hipR, pose.kneeR, pose.footR]] as const;
  return (
    <group>
      {/* 몸통: 허리보다 가슴이 넓다 */}
      <Limb from={pose.hip} to={waist} radius={0.16} color={uniform.shirt} />
      <Limb from={waist} to={pose.chest} radius={0.19} color={uniform.shirt} />
      <Limb from={lerp(shoulderL, pose.chest, 0.15)} to={lerp(shoulderR, pose.chest, 0.15)} radius={0.11} color={uniform.shirt} />
      <Limb from={lerp(pose.hip, waist, 0.5)} to={waist} radius={0.166} color={DARK} />
      <Limb from={hipL} to={hipR} radius={0.13} color={uniform.pants} />
      <Limb from={pose.chest} to={pose.head} radius={0.06} color={SKIN} />
      {gear === "catcher" && <Limb from={add(waist, [0, 0, -0.14])} to={add(pose.chest, [0, -0.02, -0.16])} radius={0.12} color={DARK} />}
      {arms.map(([side, shoulder, elbow, hand]) => (
        <group key={side}>
          <Limb from={shoulder} to={lerp(shoulder, elbow, 0.65)} radius={0.085} color={uniform.shirt} />
          <Limb from={shoulder} to={elbow} radius={0.058} color={SKIN} />
          <Limb from={elbow} to={hand} radius={0.05} color={SKIN} />
          {gloveSide === side
            ? <Ball position={hand} radius={glove === "mitt" ? 0.17 : 0.125} color="#8a4b1f" />
            : <Ball position={hand} radius={0.062} color={SKIN} />}
        </group>
      ))}
      {legs.map(([side, hip, knee, foot]) => (
        <group key={side}>
          <Limb from={hip} to={knee} radius={0.105} color={uniform.pants} />
          <Limb from={knee} to={lerp(knee, foot, 0.45)} radius={0.08} color={uniform.pants} />
          <Limb from={lerp(knee, foot, 0.45)} to={foot} radius={0.066} color={uniform.cap} />
          {gear === "catcher" && <Limb from={add(knee, [0, 0, -0.07])} to={add(foot, [0, 0.05, -0.07])} radius={0.065} color={DARK} />}
          <mesh position={add(foot, [0, -0.015, -0.07])} rotation={[0, yaw, 0]}>
            <boxGeometry args={[0.13, 0.1, 0.29]} />
            <meshLambertMaterial color={DARK} />
          </mesh>
        </group>
      ))}
      <Head position={pose.head} yaw={yaw} uniform={uniform} gear={gear} />
      {/* 바닥 그림자 */}
      <mesh position={[pose.hip[0], 0.03, pose.hip[2]]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.45, 24]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.25} />
      </mesh>
    </group>
  );
});

/** 프레임별 자세 사이를 부드럽게 잇는다. keys는 프레임 순서여야 한다 */
export function poseAt<T extends Pose>(frame: number, keys: Array<[number, T]>): T {
  let i = 0;
  while (i < keys.length - 2 && frame >= keys[i + 1][0]) i++;
  const [f0, a] = keys[i], [f1, b] = keys[i + 1];
  const linear = interpolate(frame, [f0, f1], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const t = linear * linear * (3 - 2 * linear); // 시작과 끝을 느리게
  return Object.fromEntries(
    Object.entries(a).map(([k, v]) => [k, lerp(v as V, (b as unknown as Record<string, V>)[k], t)]),
  ) as unknown as T;
}
