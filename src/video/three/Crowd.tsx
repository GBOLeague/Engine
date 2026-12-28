// 관중. 기록에 없는 연출이다. 자리와 옷 색은 번호로 정해 프레임마다 같다.
// 홈런이 담장을 넘으면 팔을 들고 뛴다(원정 팀 홈런에는 일부만).

import { memo, useLayoutEffect, useRef } from "react";
import { random } from "remotion";
import { Color, InstancedMesh, Object3D } from "three";
import { fenceRadius, polar } from "./Stadium.tsx";

const SHIRTS = ["#e5e7eb", "#e5e7eb", "#dc2626", "#b91c1c", "#2563eb", "#1e3a8a", "#f59e0b", "#0f766e", "#374151", "#111827", "#94a3b8"];
const SKINS = ["#e0b08c", "#c68a63", "#a86f4f"];
const HAIRS = ["#1c1917", "#292524", "#44291b", "#111827", "#dc2626", "#1e3a8a"]; // 뒤의 둘은 응원 모자
/** 빈자리 비율 */
const EMPTY = 0.09;

interface Seat {
  position: [number, number, number];
  /** 바라보는 방향(y축 회전) */
  turn: number;
}

/** 외야 관중석. 구장 크기에 따라 자리가 달라진다 */
function outfield(scale: number): Seat[] {
  const seats: Seat[] = [];
  for (let row = 0; row < 8; row++) {
    for (let i = 0; i < 240; i++) {
      if (i % 30 < 2) continue; // 통로
      const n = `of-${row}-${i}`;
      const deg = -63 + (i / 240) * 126 + random(`${n}-a`) * 0.25;
      seats.push({ position: polar(deg, fenceRadius(deg, scale) + 4 + row * 2.2, 3.9 + row * 1.25 + random(`${n}-y`) * 0.12), turn: (-deg * Math.PI) / 180 });
    }
  }
  return seats;
}

/** 홈플레이트 뒤 관중석 */
function backstop(): Seat[] {
  const seats: Seat[] = [];
  for (let row = 0; row < 9; row++) {
    for (let i = 0; i < 130; i++) {
      if (i % 22 < 2) continue;
      const n = `back-${row}-${i}`;
      seats.push({ position: [(i - 65) * 0.68 + random(`${n}-x`) * 0.18, 2.45 + row * 0.82 + random(`${n}-y`) * 0.12, 14.6 + row * 1.15], turn: Math.PI });
    }
  }
  return seats;
}

/** 한 사람의 부품. 위치는 앉은 자리(의자 면) 기준, 크기는 외야에서 크게 쓴다 */
const PARTS = {
  body: { x: [0], y: 0.42, z: 0, lean: 0, color: (n: string) => SHIRTS[Math.floor(random(`${n}-shirt`) * SHIRTS.length)] },
  head: { x: [0], y: 0.92, z: 0, lean: 0, color: (n: string) => SKINS[Math.floor(random(`${n}-skin`) * SKINS.length)] },
  hair: { x: [0], y: 0.99, z: -0.025, lean: 0, color: (n: string) => HAIRS[Math.floor(random(`${n}-hair`) * HAIRS.length)] },
  arms: { x: [-0.27, 0.27], y: 0.95, z: 0, lean: 0.35, color: (n: string) => SHIRTS[Math.floor(random(`${n}-shirt`) * SHIRTS.length)] },
} as const;

function Part({ seats, name, size, dim, visible = true }: {
  seats: Array<Seat & { key: string }>; name: keyof typeof PARTS; size: number; dim: number; visible?: boolean;
}) {
  const ref = useRef<InstancedMesh>(null);
  const part = PARTS[name];
  const count = seats.length * part.x.length;
  useLayoutEffect(() => {
    const mesh = ref.current!;
    const dummy = new Object3D();
    const color = new Color();
    let n = 0;
    for (const seat of seats) {
      // 같은 사람의 부품은 같은 흔들림을 쓴다
      const turn = seat.turn + (random(`${seat.key}-turn`) - 0.5) * 0.7;
      const scale = size * (0.9 + random(`${seat.key}-size`) * 0.2);
      for (const x of part.x) {
        dummy.rotation.set(0, turn, 0);
        dummy.position.set(...seat.position);
        dummy.translateX(x * scale);
        dummy.translateY(part.y * scale);
        dummy.translateZ(part.z * scale);
        dummy.rotateZ(-Math.sign(x) * part.lean);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(n, dummy.matrix);
        mesh.setColorAt(n, color.set(part.color(seat.key)).multiplyScalar(dim));
        n++;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [seats, part, size, dim]);
  return (
    <instancedMesh key={count} ref={ref} args={[undefined, undefined, count]} frustumCulled={false} visible={visible}>
      {name === "body" && <capsuleGeometry args={[0.23, 0.32, 3, 8]} />}
      {name === "head" && <sphereGeometry args={[0.15, 8, 6]} />}
      {name === "hair" && <sphereGeometry args={[0.155, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.5]} />}
      {name === "arms" && <capsuleGeometry args={[0.07, 0.45, 2, 6]} />}
      <meshLambertMaterial />
    </instancedMesh>
  );
}

/** 함께 뛰는 한 무리. 자리와 색은 한 번만 계산하고, 뛰는 높이만 바깥에서 바꾼다 */
const Block = memo(function Block({ seats, size, dim, up }: { seats: Array<Seat & { key: string }>; size: number; dim: number; up: boolean }) {
  return (
    <>
      <Part seats={seats} name="body" size={size} dim={dim} />
      <Part seats={seats} name="head" size={size} dim={dim} />
      <Part seats={seats} name="hair" size={size} dim={dim} />
      <Part seats={seats} name="arms" size={size} dim={dim} visible={up} />
    </>
  );
});

const cache = new Map<string, Array<Array<Seat & { key: string }>>>();

/** [서 있는 사람, 뛰는 무리 1, 뛰는 무리 2]로 나눈다 */
function split(key: string, make: () => Seat[], fans: number) {
  let groups = cache.get(key);
  if (!groups) {
    groups = [[], [], []];
    for (const [i, seat] of make().entries()) {
      const id = `${key}-${i}`;
      if (random(`${id}-empty`) < EMPTY) continue;
      const cheers = random(`${id}-fan`) < fans;
      groups[cheers ? 1 + Math.floor(random(`${id}-phase`) * 2) : 0].push({ ...seat, key: id });
    }
    cache.set(key, groups);
  }
  return groups;
}

export function Crowd({ scale, frame, cheerFrom, home }: {
  /** 담장 크기 비율 */
  scale: number;
  /** 장면 시각 */
  frame: number;
  /** 환호를 시작하는 장면 시각. 없으면 환호하지 않는다 */
  cheerFrom?: number;
  /** 홈 팀의 공격인지 */
  home: boolean;
}) {
  const cheering = cheerFrom !== undefined && frame >= cheerFrom;
  const fans = home ? 0.85 : 0.25;
  const stands = [
    { groups: split(`outfield-${scale}-${fans}`, () => outfield(scale), fans), size: 1.25, dim: 0.95 },
    { groups: split(`backstop-${fans}`, backstop, fans), size: 1, dim: 0.75 },
  ];
  const jump = (phase: number) => (cheering ? Math.abs(Math.sin((frame - cheerFrom!) / 5 + phase)) * 0.3 : 0);
  return (
    <>
      {stands.map(({ groups, size, dim }, i) => groups.map((seats, g) => (
        <group key={`${i}-${g}`} position={[0, g ? jump(g * 1.7 + i) : 0, 0]}>
          <Block seats={seats} size={size} dim={dim} up={g > 0 && cheering} />
        </group>
      )))}
    </>
  );
}
