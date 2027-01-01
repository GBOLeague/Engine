// 외부 GLB 선수들이 함께 쓰는 재질과 헬멧.

import { useEffect, useMemo } from "react";
import { Matrix4, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, Vector3 } from "three";
import type { Material } from "three";
import type { ReactNode } from "react";
import type { Uniform } from "./Figure.tsx";
import type { BodyRig } from "./glbModel.ts";
import { Helmet } from "./Head.tsx";
import { clothMaterial, SHEEN } from "./look.tsx";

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
    cap: clothMaterial(uniform.cap),
    shoes: new MeshStandardMaterial({ color: "#14181f", roughness: 0.45 }),
  };
}

/** 팀 색 재질을 입히고, 화면에서 사라지면 자원을 놓는다. 헬멧을 쓰면 `cap`을 끈다 */
export function useBody(rig: BodyRig, uniform: Uniform, cap: boolean) {
  useEffect(() => () => rig.dispose(), [rig]);
  const made = useMemo(() => materials(uniform), [uniform]);
  useEffect(() => () => Object.values(made).forEach((m) => m.dispose()), [made]);
  useMemo(() => {
    for (const mesh of rig.meshes) {
      const name = (mesh.userData.part as string | undefined) ?? (mesh.material as Material).name;
      mesh.userData.part = name;
      mesh.visible = name !== "cap" || cap;
      mesh.material = made[name];
    }
  }, [rig, made, cap]);
}

/** 행렬이 가리키는 자리에 물건을 붙인다 */
export function Attached({ at, children }: { at: Matrix4; children: ReactNode }) {
  const position = new Vector3(), quaternion = new Quaternion(), scale = new Vector3();
  at.decompose(position, quaternion, scale);
  return <group position={position} quaternion={quaternion} scale={scale}>{children}</group>;
}

/** 머리에 쓰는 것. head는 원본 자세 좌표를 지금 머리로 옮기는 행렬이다. 안에서는 얼굴이 -z를 본다 */
export function OnHead({ head, children }: { head: Matrix4; children: ReactNode }) {
  return <Attached at={head.clone().multiply(HELMET)}>{children}</Attached>;
}

export function HeadHelmet({ head, color }: { head: Matrix4; color: string }) {
  return <OnHead head={head}><Helmet color={color} /></OnHead>;
}

/** 주광 그림자가 닿지 않는 곳의 바닥 그림자 */
export function Blob({ x = 0 }: { x?: number }) {
  return (
    <mesh position={[x, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <circleGeometry args={[0.45, 24]} />
      <meshBasicMaterial color="#000000" transparent opacity={0.25} />
    </mesh>
  );
}
