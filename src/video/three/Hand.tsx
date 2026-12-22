// 타격 장갑을 낀 손. 손등에서 나온 네 손가락과 엄지가 손잡이를 감싼다.
// 손 좌표: +y가 방망이 축, +x가 손목 쪽.

import { BufferAttribute, BufferGeometry, Color, Matrix4, Quaternion, Vector3 } from "three";
import { Cloth } from "./look.tsx";
import { buildSurface } from "./surface.ts";
import type { Bone, P } from "./surface.ts";

const GLOVE = "#eef1f5";
const PALM = "#2b2f36";
/** 손가락 중심이 지나는 반지름 = 손잡이 + 손가락 굵기 */
const WRAP = 0.0245;

function bones(accent: string): Bone[][] {
  const bone = (from: P, to: P, r0: number, r1: number, color: string, joined = false): Bone => ({ from, to, r0, r1, joined, color: () => color });
  const around = (angle: number, y: number, radius = WRAP): P => [Math.cos(angle) * radius, y, Math.sin(angle) * radius];
  const rows = [-0.03, -0.01, 0.01, 0.03];

  // 손목에서 손가락 뿌리까지
  const palm: Bone[] = [
    bone([0.062, 0, 0], [0.043, 0, 0.008], 0.02, 0.022, GLOVE),
    bone([0.07, 0, 0], [0.058, 0, 0.002], 0.0215, 0.022, accent),
    ...rows.map((y) => bone([0.05, y * 0.55, 0.004], around(0.75, y, WRAP + 0.002), 0.0125, 0.0108, GLOVE)),
  ];
  const fingers = rows.map((y, i) => {
    const short = i === 0 ? 0.55 : 0; // 새끼손가락은 조금 짧다
    const angles = [0.75, 1.75, 2.75, 3.7, 4.6 - short];
    return angles.slice(1).map((angle, k) => bone(
      around(angles[k], y), around(angle, y), 0.0103 - k * 0.0006, 0.0097 - k * 0.0006,
      k === 0 ? accent : k === 2 ? PALM : GLOVE, k > 0,
    ));
  });
  const thumb = [
    bone([0.05, 0.022, -0.012], [0.022, 0.04, -0.027], 0.014, 0.0115, GLOVE),
    bone([0.022, 0.04, -0.027], [-0.008, 0.043, -0.022], 0.0112, 0.0095, GLOVE, true),
  ];
  return [palm, ...fingers, thumb];
}

const hands = new Map<string, BufferGeometry>();

function geometry(accent: string): BufferGeometry {
  let g = hands.get(accent);
  if (g) return g;
  const surface = buildSurface(bones(accent), 0.0032, 0.006);
  g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(surface.positions), 3));
  const colors = new Float32Array(surface.colors.length * 3);
  const paint = new Color();
  surface.colors.forEach((c, i) => {
    paint.set(c);
    colors.set([paint.r, paint.g, paint.b], i * 3);
  });
  g.setAttribute("color", new BufferAttribute(colors, 3));
  g.setIndex(surface.indices);
  g.computeVertexNormals();
  hands.set(accent, g);
  return g;
}

/** position은 쥐는 중심, axis는 방망이 방향, wrist는 손에서 팔꿈치로 가는 방향 */
export function Hand({ position, axis, wrist, side, accent }: {
  position: Vector3; axis?: Vector3; wrist: Vector3; side: 1 | -1; accent: string;
}) {
  const y = (axis ?? new Vector3(0, 1, 0)).clone().normalize();
  const x = wrist.clone().addScaledVector(y, -wrist.dot(y));
  if (x.lengthSq() < 1e-4) x.set(1, 0, 0).addScaledVector(y, -y.x);
  x.normalize();
  const z = x.clone().cross(y);
  const q = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
  return (
    <group position={position} quaternion={q}>
      {/* 왼손은 좌우를 뒤집는다 */}
      <mesh geometry={geometry(accent)} scale={[1, 1, side]} dispose={null}>
        <Cloth roughness={0.55} />
      </mesh>
    </group>
  );
}
