// 외부 GLB 타자의 스윙(시험). 좌표는 Batter.tsx와 같다: 미터, +x가 오른손 쪽, 몸 정면은 -z.
// 타격 순간 배트가 기록된 투구 위치의 공에 맞도록 서는 자리·상체·팔을 보정한다(glbModel.ts).

import { useEffect, useMemo } from "react";
import { Matrix4, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import type { Material } from "three";
import { Bat } from "./Batter.tsx";
import type { Uniform, V } from "./Figure.tsx";
import { MODEL_SCALE, SwingRig } from "./glbModel.ts";
import type { GlbModel } from "./glbModel.ts";
import { Helmet } from "./Head.tsx";
import { clothMaterial, SHEEN } from "./look.tsx";

/** 타석에서 본 홈플레이트 가운데의 z */
export const PLATE_Z = -0.85;

/** 헬멧 자리. 원본 자세 좌표에서는 얼굴이 -x를 본다 */
const HELMET = new Matrix4().compose(
  new Vector3(0.018, 1.545, 0),
  new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2),
  new Vector3(1.06, 1.12, 1.06),
);

function materials(uniform: Uniform): Record<string, Material> {
  return {
    skin: new MeshPhysicalMaterial({ color: "#c68a63", roughness: 0.56, ...SHEEN }),
    eyes: new MeshStandardMaterial({ color: "#14181f", roughness: 0.3 }),
    hair: new MeshStandardMaterial({ color: "#1c1613", roughness: 0.85 }),
    shirt: clothMaterial(uniform.shirt),
    pants: clothMaterial(uniform.pants),
    shoes: new MeshStandardMaterial({ color: "#14181f", roughness: 0.45 }),
  };
}

export function GlbBatter({ model, frame, arrive, ball, uniform }: {
  model: GlbModel; frame: number;
  /** 공이 도착하는 프레임 */
  arrive: number;
  /** 배트에 맞는 순간의 공 위치. z는 타자에서 홈플레이트 쪽으로 -다 */
  ball: V;
  uniform: Uniform;
}) {
  const rig = useMemo(() => new SwingRig(model), [model]);
  useEffect(() => () => rig.dispose(), [rig]);

  const made = useMemo(() => materials(uniform), [uniform]);
  useEffect(() => () => Object.values(made).forEach((m) => m.dispose()), [made]);
  useMemo(() => {
    for (const mesh of rig.meshes) {
      const name = (mesh.material as Material).name || (mesh.userData.part as string);
      mesh.userData.part = name;
      if (name === "cap") mesh.visible = false; // 타석에서는 모자 대신 헬멧을 쓴다
      else mesh.material = made[name];
    }
  }, [rig, made]);

  const [x, y, z] = ball;
  const aim = useMemo(() => rig.aimAt(
    new Vector3(x, y, z).divideScalar(MODEL_SCALE), new Vector3(x, y, PLATE_Z).divideScalar(MODEL_SCALE),
  ), [rig, x, y, z]);
  const { knob, tip, head } = rig.pose(frame, arrive, aim);
  const position = new Vector3(), quaternion = new Quaternion(), scale = new Vector3();
  head.multiply(HELMET).decompose(position, quaternion, scale);

  return (
    <group position={aim.stand.clone().multiplyScalar(MODEL_SCALE)} scale={MODEL_SCALE}>
      <primitive object={rig.root} />
      <group position={position} quaternion={quaternion} scale={scale}><Helmet color={uniform.cap} /></group>
      <Bat knob={knob} tip={tip} />
    </group>
  );
}
