// 구장. 크기와 모양은 기록에 없으므로 일반적인 야구장으로 그린다.
// 좌표: 홈플레이트가 원점, 중견수 방향이 -z, 포수 시점 오른쪽이 +x (단위 미터).

import { memo, useLayoutEffect, useRef } from "react";
import { random } from "remotion";
import { Color, DoubleSide, InstancedMesh, Object3D } from "three";

export const BASE_M = 27.43;
export const MOUND_M = 18.44;

/** 방향(도)별 담장까지의 거리. `scale`로 기록된 홈런이 담장을 넘도록 줄인다 */
export const fenceRadius = (deg: number, scale: number) => (121 - 22 * (Math.min(45, Math.abs(deg)) / 45) ** 2) * scale;
export const polar = (deg: number, r: number, y = 0): [number, number, number] =>
  [Math.sin((deg * Math.PI) / 180) * r, y, -Math.cos((deg * Math.PI) / 180) * r];

const SEGMENTS = Array.from({ length: 36 }, (_, i) => -63 + i * 3.6);
const ROWS = 8;
const SEATS = 240;
const CROWD_COLORS = ["#e5e7eb", "#f87171", "#60a5fa", "#fbbf24", "#34d399", "#c084fc", "#475569"];

function Crowd({ scale }: { scale: number }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current!;
    const dummy = new Object3D();
    const color = new Color();
    for (let row = 0; row < ROWS; row++) {
      for (let i = 0; i < SEATS; i++) {
        const n = row * SEATS + i;
        const deg = -63 + (i / SEATS) * 126 + random(`seat-${n}`) * 0.3;
        dummy.position.set(...polar(deg, fenceRadius(deg, scale) + 4 + row * 2.2, 4.3 + row * 1.25));
        dummy.updateMatrix();
        mesh.setMatrixAt(n, dummy.matrix);
        mesh.setColorAt(n, color.set(CROWD_COLORS[Math.floor(random(`shirt-${n}`) * CROWD_COLORS.length)]));
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [scale]);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, ROWS * SEATS]} frustumCulled={false}>
      <boxGeometry args={[0.55, 0.8, 0.55]} />
      <meshLambertMaterial />
    </instancedMesh>
  );
}

function Flat({ position, rotation = 0, size, color }: { position: [number, number, number]; rotation?: number; size: [number, number]; color: string }) {
  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, rotation]}>
      <planeGeometry args={size} />
      <meshLambertMaterial color={color} />
    </mesh>
  );
}

function Disc({ position, radius, color }: { position: [number, number, number]; radius: number; color: string }) {
  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, 0]}>
      <circleGeometry args={[radius, 48]} />
      <meshLambertMaterial color={color} />
    </mesh>
  );
}

/** 구장은 프레임마다 바뀌지 않으므로 다시 계산하지 않는다 */
export const Stadium = memo(function Stadium({ scale }: { scale: number }) {
  const half = BASE_M / Math.SQRT2;
  const pole = fenceRadius(45, scale);
  return (
    <group>
      {/* 겹치는 바닥은 높이를 조금씩 달리해 깜빡임을 막는다 */}
      <Flat position={[0, -0.12, -40]} size={[420, 420]} color="#2f7d32" />
      {Array.from({ length: 14 }, (_, i) => <Flat key={i} position={[0, -0.08, -12 - i * 11]} size={[240, 5.5]} color="#36893a" />)}
      <Disc position={[0, -0.04, -MOUND_M]} radius={29} color="#b5793f" />
      <Flat position={[0, -0.01, -half]} rotation={Math.PI / 4} size={[BASE_M - 3, BASE_M - 3]} color="#36893a" />
      <Disc position={[0, 0, 0]} radius={4} color="#b5793f" />
      {/* 마운드와 투수판 */}
      <mesh position={[0, 0.08, -MOUND_M]}>
        <cylinderGeometry args={[1, 2.7, 0.22, 32]} />
        <meshLambertMaterial color="#c68a4c" />
      </mesh>
      <mesh position={[0, 0.2, -MOUND_M - 0.1]}>
        <boxGeometry args={[0.61, 0.04, 0.15]} />
        <meshLambertMaterial color="#ffffff" />
      </mesh>
      {/* 베이스, 홈플레이트, 타석, 파울선, 파울 폴 */}
      {([[half, -half], [0, -half * 2], [-half, -half]] as const).map(([x, z]) => (
        <mesh key={`${x},${z}`} position={[x, 0.06, z]} rotation={[0, Math.PI / 4, 0]}>
          <boxGeometry args={[0.6, 0.1, 0.6]} />
          <meshLambertMaterial color="#ffffff" />
        </mesh>
      ))}
      <Flat position={[0, 0.02, 0]} size={[0.43, 0.3]} color="#ffffff" />
      {[-1, 1].map((s) => (
        <group key={s}>
          {[-0.9, 0.9].map((z) => <Flat key={z} position={[s * 1.05, 0.02, z]} size={[1.2, 0.06]} color="#ffffff" />)}
          {[0.45, 1.65].map((x) => <Flat key={x} position={[s * x, 0.02, 0]} size={[0.06, 1.8]} color="#ffffff" />)}
          <Flat position={polar(s * 45, pole / 2 + 2, 0.02)} rotation={-s * (Math.PI / 4)} size={[0.14, pole - 4]} color="#ffffff" />
          <mesh position={polar(s * 45, pole, 8)}>
            <cylinderGeometry args={[0.15, 0.15, 16, 8]} />
            <meshLambertMaterial color="#facc15" />
          </mesh>
        </group>
      ))}
      {/* 담장, 관중석, 전광판 */}
      {SEGMENTS.map((deg) => {
        const r = fenceRadius(deg, scale);
        const width = (r * 3.6 * Math.PI) / 180 + 0.6;
        const rad = (-deg * Math.PI) / 180;
        return (
          <group key={deg}>
            <mesh position={polar(deg, r, 1.6)} rotation={[0, rad, 0]}>
              <boxGeometry args={[width, 3.2, 0.6]} />
              <meshLambertMaterial color="#14532d" />
            </mesh>
            <mesh position={polar(deg, r, 3.3)} rotation={[0, rad, 0]}>
              <boxGeometry args={[width, 0.25, 0.7]} />
              <meshLambertMaterial color="#facc15" />
            </mesh>
            {Array.from({ length: ROWS }, (_, row) => (
              <mesh key={row} position={polar(deg, r + 4 + row * 2.2, 3.4 + row * 1.25)} rotation={[0, rad, 0]}>
                <boxGeometry args={[width + 1, 1, 2.3]} />
                <meshLambertMaterial color={row % 2 ? "#334155" : "#3f4d63"} />
              </mesh>
            ))}
          </group>
        );
      })}
      <Crowd scale={scale} />
      <mesh position={[0, 24, -fenceRadius(0, scale) - 26]}>
        <boxGeometry args={[34, 13, 1]} />
        <meshLambertMaterial color="#0f172a" side={DoubleSide} />
      </mesh>
    </group>
  );
});
