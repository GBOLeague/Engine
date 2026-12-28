// 구장. 크기와 모양은 기록에 없으므로 일반적인 야구장으로 그린다.
// 좌표: 홈플레이트가 원점, 중견수 방향이 -z, 포수 시점 오른쪽이 +x (단위 미터).

import { createContext, memo, useContext, useLayoutEffect, useMemo } from "react";
import { CircleGeometry, Color, CylinderGeometry, PlaneGeometry } from "three";
import type { BufferGeometry } from "three";
import { MEAN, TILE_M, tileUv } from "./ground.ts";
import type { Ground, Surface } from "./ground.ts";

export const BASE_M = 27.43;
export const MOUND_M = 18.44;

/** 방향(도)별 담장까지의 거리. `scale`로 기록된 홈런이 담장을 넘도록 줄인다 */
export const fenceRadius = (deg: number, scale: number) => (121 - 22 * (Math.min(45, Math.abs(deg)) / 45) ** 2) * scale;
export const polar = (deg: number, r: number, y = 0): [number, number, number] =>
  [Math.sin((deg * Math.PI) / 180) * r, y, -Math.cos((deg * Math.PI) / 180) * r];

const SEGMENTS = Array.from({ length: 36 }, (_, i) => -63 + i * 3.6);
const ROWS = 8;

const BACK_ROWS = 9;

/** 홈플레이트 뒤 담장과 관중석 단. 타자를 앞에서 잡는 컷의 배경이 된다 */
function Backstop() {
  return (
    <group>
      {/* 낮은 담장과 광고판(글자 없는 색 판) */}
      <mesh position={[0, 1.1, 13.6]}>
        <boxGeometry args={[92, 2.4, 0.4]} />
        <meshLambertMaterial color="#123524" />
      </mesh>
      {Array.from({ length: 23 }, (_, i) => (
        <mesh key={i} position={[(i - 11) * 3.7, 1.25, 13.37]}>
          <boxGeometry args={[3.3, 0.95, 0.04]} />
          <meshLambertMaterial color={["#1e3a8a", "#e5e7eb", "#b91c1c", "#0f766e"][i % 4]} />
        </mesh>
      ))}
      {Array.from({ length: BACK_ROWS }, (_, row) => (
        <mesh key={row} position={[0, 2 + row * 0.82, 15 + row * 1.15]}>
          <boxGeometry args={[92, 0.9, 1.15]} />
          <meshLambertMaterial color={row % 2 ? "#27313f" : "#323e50"} />
        </mesh>
      ))}
    </group>
  );
}

/** 조명탑의 [방향(도), 거리(m)] */
const TOWERS: Array<[number, number]> = [[-44, 132], [-18, 148], [18, 148], [44, 132], [-132, 52], [132, 52]];
const LAMPS = Array.from({ length: 18 }, (_, i) => [(i % 6 - 2.5) * 1.5, (Math.floor(i / 6) - 1) * 1.3]);

/** 낮 경기라 등은 켜진 것처럼 밝게만 그린다. 그라운드를 향해 선다 */
function LightTower({ position: [x, , z] }: { position: [number, number, number] }) {
  return (
    <group position={[x, 0, z]} rotation={[0, Math.atan2(-x, -z), 0]}>
      <mesh position={[0, 20, -0.6]}>
        <cylinderGeometry args={[0.35, 0.7, 40, 8]} />
        <meshLambertMaterial color="#8b97a8" />
      </mesh>
      <mesh position={[0, 41, 0]}>
        <boxGeometry args={[10, 4.4, 0.6]} />
        <meshLambertMaterial color="#475569" />
      </mesh>
      {LAMPS.map(([u, v]) => (
        <mesh key={`${u},${v}`} position={[u, 41 + v, 0.35]}>
          <circleGeometry args={[0.52, 10]} />
          <meshBasicMaterial color="#fffbe6" />
        </mesh>
      ))}
    </group>
  );
}

const GroundContext = createContext<Ground | undefined>(undefined);

/** 바닥 재질. 텍스처가 없거나 선처럼 결이 필요 없는 면은 단색이다 */
function GroundMaterial({ color, surface }: { color: string; surface?: Surface }) {
  const map = useContext(GroundContext)?.[surface ?? "grass"];
  if (!surface || !map) return <meshLambertMaterial key="plain" color={color} />;
  return <meshLambertMaterial key="textured" color={new Color(color).multiplyScalar(1 / MEAN)} map={map} />;
}

function useTiled<T extends BufferGeometry>(make: () => T, width: number, height: number, surface?: Surface): T {
  // 크기는 구장마다 고정이라 값이 같으면 다시 만들지 않는다
  const geometry = useMemo(() => {
    const made = make();
    if (surface) tileUv(made, width, height, TILE_M[surface]);
    return made;
  }, [width, height, surface]);
  useLayoutEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}

function Flat({ position, rotation = 0, size, color, surface }: { position: [number, number, number]; rotation?: number; size: [number, number]; color: string; surface?: Surface }) {
  const geometry = useTiled(() => new PlaneGeometry(...size), size[0], size[1], surface);
  return (
    <mesh geometry={geometry} position={position} rotation={[-Math.PI / 2, 0, rotation]} receiveShadow>
      <GroundMaterial color={color} surface={surface} />
    </mesh>
  );
}

function Disc({ position, radius, color, surface }: { position: [number, number, number]; radius: number; color: string; surface?: Surface }) {
  const geometry = useTiled(() => new CircleGeometry(radius, 48), radius * 2, radius * 2, surface);
  return (
    <mesh geometry={geometry} position={position} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <GroundMaterial color={color} surface={surface} />
    </mesh>
  );
}

function Mound() {
  const geometry = useTiled(() => new CylinderGeometry(1, 2.7, 0.22, 32), 4, 4, "dirt");
  return (
    <mesh geometry={geometry} position={[0, 0.08, -MOUND_M]}>
      <GroundMaterial color="#c68a4c" surface="dirt" />
    </mesh>
  );
}

/** 구장은 프레임마다 바뀌지 않으므로 다시 계산하지 않는다. ground가 없으면 바닥은 단색이다 */
export const Stadium = memo(function Stadium({ scale, ground }: { scale: number; ground?: Ground }) {
  const half = BASE_M / Math.SQRT2;
  const pole = fenceRadius(45, scale);
  return (
    <GroundContext.Provider value={ground}><group>
      {/* 겹치는 바닥은 높이를 조금씩 달리해 깜빡임을 막는다 */}
      <Flat position={[0, -0.12, -40]} size={[420, 420]} color="#2f7d32" surface="grass" />
      {Array.from({ length: 14 }, (_, i) => <Flat key={i} position={[0, -0.08, -12 - i * 11]} size={[240, 5.5]} color="#36893a" surface="grass" />)}
      <Disc position={[0, -0.04, -MOUND_M]} radius={29} color="#b5793f" surface="dirt" />
      <Flat position={[0, -0.01, -half]} rotation={Math.PI / 4} size={[BASE_M - 3, BASE_M - 3]} color="#36893a" surface="grass" />
      <Disc position={[0, 0, 0]} radius={4} color="#b5793f" surface="dirt" />
      {/* 마운드와 투수판 */}
      <Mound />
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
      <Backstop />
      {TOWERS.map(([x, z]) => <LightTower key={`${x},${z}`} position={polar(x, z)} />)}
    </group></GroundContext.Provider>
  );
});
