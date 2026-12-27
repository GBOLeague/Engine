// 외부 GLB 투수. 좌표는 Figure와 같다: 미터, +x가 오른손 쪽, 홈플레이트는 -z.
// 우완 기준이며 좌완은 장면에서 좌우를 뒤집는다.

import { useMemo } from "react";
import { Quaternion, Vector3 } from "three";
import type { Uniform } from "./Figure.tsx";
import { Blob, useBody } from "./GlbBody.tsx";
import { MODEL_SCALE, PitchRig } from "./glbModel.ts";
import type { GlbModel } from "./glbModel.ts";

/** 축발이 투수판 바로 앞에 오게 하는 자리 */
const STAND_Z = -0.235;
const TURN = -Math.PI / 2;
const GLOVE = "#8a4b1f";

/** 공을 놓을 때까지 프레임별 손안의 공 위치(이 그룹 좌표). 화면에 그리는 rig와 섞이지 않게 따로 계산한다 */
export function ballInHand(model: GlbModel, release: number): Vector3[] {
  const rig = new PitchRig(model);
  const path = Array.from({ length: release + 1 }, (_, frame) => rig.pose(frame, release).ball
    .multiplyScalar(MODEL_SCALE).applyAxisAngle(new Vector3(0, 1, 0), TURN).add(new Vector3(0, 0, STAND_Z)));
  rig.dispose();
  return path;
}

export function GlbPitcher({ model, frame, release, uniform }: { model: GlbModel; frame: number; release: number; uniform: Uniform }) {
  const rig = useMemo(() => new PitchRig(model), [model]);
  useBody(rig, uniform, true);
  const { glove } = rig.pose(frame, release);
  const position = new Vector3(), quaternion = new Quaternion();
  glove.decompose(position, quaternion, new Vector3());

  return (
    <group position={[0, 0, STAND_Z]} rotation={[0, TURN, 0]} scale={MODEL_SCALE}>
      <primitive object={rig.root} />
      <Blob x={-0.2} />
      <group position={position} quaternion={quaternion}>
        <mesh position={[0, 0.045, 0]} scale={[0.105, 0.135, 0.055]}>
          <sphereGeometry args={[1, 16, 12]} />
          <meshStandardMaterial color={GLOVE} roughness={0.7} />
        </mesh>
        {/* 엄지 */}
        <mesh position={[0.095, 0.02, 0]} rotation={[0, 0, -0.45]} scale={[0.035, 0.09, 0.042]}>
          <sphereGeometry args={[1, 12, 10]} />
          <meshStandardMaterial color={GLOVE} roughness={0.7} />
        </mesh>
      </group>
    </group>
  );
}
