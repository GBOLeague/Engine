// 외부 GLB 포수. 좌표는 Figure와 같다: 미터, +x가 오른손 쪽, 투수는 -z 쪽.
// 앉은 동작은 원본 그대로이고, 미트를 낀 왼팔만 기록된 투구 위치에 맞춘다(glbModel.ts).

import { useMemo } from "react";
import { interpolate } from "remotion";
import { Vector3 } from "three";
import type { Uniform, V } from "./Figure.tsx";
import { Attached, Blob, OnHead, useBody } from "./GlbBody.tsx";
import { CatchRig, MODEL_SCALE } from "./glbModel.ts";
import type { GlbModel } from "./glbModel.ts";

/** 미트를 편하게 뻗도록 앉는 자리 */
const STAND_Z = -0.16;
const TURN = -Math.PI / 2;
/** 투구가 가운데에서 벗어난 만큼을 앉는 자리로 맞추는 몫. 나머지는 팔과 상체로 맞춘다 */
const STAND_SHARE = 0.55;
/** 몸 가운데에서 미트까지. 왼손이라 왼쪽(-x)에 둔다 */
const MITT_SIDE = -0.09;
const MITT = "#8a4b1f";
const GEAR = "#1f2937";
const STEEL = "#9ca3af";
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const Gear = ({ color = GEAR }: { color?: string }) => <meshStandardMaterial color={color} roughness={0.55} />;

function Mitt() {
  return (
    <group position={[0, 0.055, 0]}>
      <mesh scale={[0.118, 0.128, 0.042]}>
        <sphereGeometry args={[1, 24, 16]} />
        <meshStandardMaterial color={MITT} roughness={0.7} />
      </mesh>
      {/* 두툼한 테두리. 가운데가 공이 들어가는 주머니다 */}
      <mesh position={[0, 0, -0.02]} scale={[0.96, 1.05, 1]}>
        <torusGeometry args={[0.096, 0.034, 12, 32]} />
        <meshStandardMaterial color={MITT} roughness={0.7} />
      </mesh>
    </group>
  );
}

/** 얼굴 가리개가 달린 헬멧 */
function Mask({ color }: { color: string }) {
  return (
    <group>
      <mesh position={[0, 0.045, 0.006]} scale={[0.95, 0.88, 1.08]}>
        <sphereGeometry args={[0.106, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
        <meshStandardMaterial color={color} roughness={0.35} side={2} />
      </mesh>
      {[-0.088, -0.058, -0.026, 0.052].map((y) => (
        <mesh key={y} position={[0, y, 0]} rotation={[-Math.PI / 2, 0, Math.PI * 0.14]} scale={[0.85, 1.12, 1]}>
          <torusGeometry args={[0.118, 0.0045, 8, 24, Math.PI * 0.72]} />
          <Gear color={STEEL} />
        </mesh>
      ))}
      {[-0.045, 0, 0.045].map((x) => (
        <mesh key={x} position={[x, x === 0 ? -0.057 : -0.018, -0.129 + Math.abs(x) * 0.25]}>
          <cylinderGeometry args={[0.0045, 0.0045, x === 0 ? 0.062 : 0.14, 8]} />
          <Gear color={STEEL} />
        </mesh>
      ))}
    </group>
  );
}

export function GlbCatcher({ model, frame, mitt, release, arrive, caught, uniform }: {
  model: GlbModel; frame: number;
  /** 공이 미트에 들어오는 곳(이 그룹 좌표) */
  mitt: V;
  /** 공을 놓는 프레임과 도착하는 프레임. 그 사이에 미트를 옮긴다 */
  release: number; arrive: number;
  /** 공을 받았으면 미트를 그대로 두고, 타자가 쳤으면 거둔다 */
  caught: boolean;
  uniform: Uniform;
}) {
  const rig = useMemo(() => new CatchRig(model), [model]);
  useBody(rig, uniform, false);
  const side = mitt[0] * STAND_SHARE - MITT_SIDE;
  const move = interpolate(frame, [release, arrive], [0, 1], clamp);
  const held = new Vector3(side + MITT_SIDE, 0.72, mitt[2] + 0.05).lerp(new Vector3(...mitt), move * move * (3 - 2 * move));
  // 이 그룹 좌표를 모델 좌표(-x가 투수 쪽)로 바꾼다
  const target = new Vector3(held.z - STAND_Z, held.y, side - held.x).divideScalar(MODEL_SCALE);
  const pose = rig.pose(frame, target, caught ? 1 : interpolate(frame, [arrive + 6, arrive + 32], [1, 0], clamp));

  return (
    <group position={[side, 0, STAND_Z]} rotation={[0, TURN, 0]} scale={MODEL_SCALE}>
      <primitive object={rig.root} />
      <Blob x={0.05} />
      <Attached at={pose.mitt}><Mitt /></Attached>
      <OnHead head={pose.head}><Mask color={uniform.cap} /></OnHead>
      {/* 보호대의 좌표는 원본 자세(서서 -x를 본다)에서의 자리다 */}
      <Attached at={pose.chest}>
        <mesh position={[-0.055, 1.285, 0]} scale={[0.07, 0.115, 0.16]}>
          <sphereGeometry args={[1, 24, 18]} />
          <Gear />
        </mesh>
      </Attached>
      <Attached at={pose.belly}>
        <mesh position={[-0.06, 1.13, 0]} scale={[0.06, 0.13, 0.145]}>
          <sphereGeometry args={[1, 24, 18]} />
          <Gear />
        </mesh>
      </Attached>
      {pose.shins.map((shin, i) => {
        const z = i === 0 ? 0.125 : -0.125;
        return (
          <Attached key={i} at={shin}>
            <mesh position={[-0.02, 0.28, z]} scale={[1, 1, 1.15]}>
              <capsuleGeometry args={[0.062, 0.22, 6, 16]} />
              <Gear />
            </mesh>
            <mesh position={[-0.03, 0.43, z]}>
              <sphereGeometry args={[0.075, 18, 14]} />
              <Gear />
            </mesh>
          </Attached>
        );
      })}
    </group>
  );
}
