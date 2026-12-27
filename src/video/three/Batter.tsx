// 타자·주자의 몸. 관절 자세(Pose)를 따라 단면을 이어 붙여, 관절이 끊기지 않는 형태를 만든다(외부 모델 없음).
// 좌표는 Figure.tsx와 같다: 미터, +x가 오른손 쪽, +y가 위, 몸 정면은 -z.

import { useEffect, useMemo } from "react";
import {
  BufferAttribute, BufferGeometry, Color, LatheGeometry, Quaternion, Vector2, Vector3,
} from "three";
import type { Pose, Uniform, V } from "./Figure.tsx";
import { Hand } from "./Hand.tsx";
import { Head } from "./Head.tsx";
import { Cloth, Skin } from "./look.tsx";
import type { Mood } from "./Head.tsx";
import { buildSurface } from "./surface.ts";
import type { Bone, P } from "./surface.ts";

const SKIN = "#c68a63";
const DARK = "#14181f";
const SEGMENTS = 20;
/** 팔 굵기. 카메라가 멀어 실제 비율보다 조금 굵어야 선수답게 보인다 */
const BULK = 1.1;
const UP = new Vector3(0, 1, 0);
const FRONT = new Vector3(0, 0, -1);

const v3 = (p: V) => new Vector3(...p);

/** 단면 하나: 중심 c, 옆 축 u, 앞 축 v, 반지름 a(옆)·b(앞). color는 둘레 각도(0=+u, π/2=+v)별로 정할 수 있다 */
interface Ring {
  c: Vector3; u: Vector3; v: Vector3; a: number; b: number;
  color: string | ((segment: number) => string);
}

/** 단면들을 이어 만든 곡면. 단면 수가 같으면 도형을 다시 만들지 않고 꼭짓점만 옮긴다 */
function Loft({ rings, roughness = 0.82, skin }: { rings: Ring[]; roughness?: number; skin?: boolean }) {
  const geometry = useMemo(() => {
    const g = new BufferGeometry();
    const count = rings.length * SEGMENTS;
    g.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(count * 3), 3));
    const index: number[] = [];
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < SEGMENTS; j++) {
        const a = i * SEGMENTS + j, b = i * SEGMENTS + ((j + 1) % SEGMENTS);
        index.push(a, b, a + SEGMENTS, b, b + SEGMENTS, a + SEGMENTS);
      }
    }
    g.setIndex(index);
    return g;
  }, [rings.length]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const position = geometry.getAttribute("position") as BufferAttribute;
  const colors = geometry.getAttribute("color") as BufferAttribute;
  const paint = new Color();
  const p = new Vector3();
  rings.forEach((ring, i) => {
    for (let j = 0; j < SEGMENTS; j++) {
      const angle = (j / SEGMENTS) * Math.PI * 2;
      p.copy(ring.c).addScaledVector(ring.u, Math.cos(angle) * ring.a).addScaledVector(ring.v, Math.sin(angle) * ring.b);
      position.setXYZ(i * SEGMENTS + j, p.x, p.y, p.z);
      paint.set(typeof ring.color === "string" ? ring.color : ring.color(j));
      colors.setXYZ(i * SEGMENTS + j, paint.r, paint.g, paint.b);
    }
  });
  position.needsUpdate = true;
  colors.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  return (
    <mesh geometry={geometry}>
      {skin ? <Skin vertexColors /> : <meshStandardMaterial vertexColors roughness={roughness} />}
    </mesh>
  );
}

/** [위치 0~1, 값] 표를 부드럽게 읽는다 */
function profile(table: Array<[number, number]>, s: number): number {
  let i = 0;
  while (i < table.length - 2 && s > table[i + 1][0]) i++;
  const [s0, a] = table[i], [s1, b] = table[i + 1];
  const t = Math.min(1, Math.max(0, (s - s0) / (s1 - s0)));
  return a + (b - a) * t * t * (3 - 2 * t);
}

/** 두 마디 관절 풀이. pole 쪽으로 굽고, 닿지 않으면 곧게 늘인다 */
function solveJoint(root: Vector3, end: Vector3, pole: Vector3, upper: number, lower: number): Vector3 {
  const dir = end.clone().sub(root);
  const distance = dir.length();
  if (distance >= (upper + lower) * 0.999) return root.clone().addScaledVector(dir, upper / (upper + lower));
  dir.normalize();
  const along = (upper * upper - lower * lower + distance * distance) / (2 * distance);
  const out = Math.sqrt(Math.max(0, upper * upper - along * along));
  const side = pole.clone().sub(root);
  side.addScaledVector(dir, -side.dot(dir)).normalize();
  return root.clone().addScaledVector(dir, along).addScaledVector(side, out);
}

/** 팔·다리: 세 관절을 지나는 길을 따라 굵기(radius)를 바꿔 가며 단면을 놓는다. 0.5가 팔꿈치·무릎 */
function limbRings(a: Vector3, b: Vector3, c: Vector3, radius: Array<[number, number]>, color: (s: number, segment: number) => string, outward: Vector3): Ring[] {
  const l1 = a.distanceTo(b) || 0.001, l2 = b.distanceTo(c) || 0.001;
  const corner = Math.min(0.08, l1 * 0.4, l2 * 0.4);
  const at = (d: number): Vector3 => {
    if (d <= l1 - corner) return a.clone().lerp(b, Math.max(0, d) / l1);
    if (d >= l1 + corner) return b.clone().lerp(c, Math.min(l2, d - l1) / l2);
    const t = (d - (l1 - corner)) / (2 * corner);
    const from = a.clone().lerp(b, (l1 - corner) / l1), to = b.clone().lerp(c, corner / l2);
    return from.lerp(b, t).lerp(b.clone().lerp(to, t), t);
  };
  const distance = (s: number) => (s <= 0.5 ? s * 2 * l1 : l1 + (s - 0.5) * 2 * l2);
  const u = outward.clone();
  const stops = Array.from({ length: 25 }, (_, i) => i / 24);
  const rings = stops.map((s) => {
    const d = distance(s);
    const tangent = at(d + 0.01).sub(at(d - 0.01)).normalize();
    u.addScaledVector(tangent, -u.dot(tangent)).normalize(); // 앞 단면의 옆 축을 이어받아 비틀림을 막는다
    const r = profile(radius, s) * BULK;
    return { c: at(d), u: u.clone(), v: tangent.cross(u), a: r, b: r, color: (j: number) => color(s, j) };
  });
  const cap = (ring: Ring): Ring => ({ ...ring, a: 0.001, b: 0.001 });
  return [cap(rings[0]), ...rings, cap(rings[rings.length - 1])];
}

const p3 = (v: Vector3): P => [v.x, v.y, v.z];

/** 상체: 가슴·등·어깨·소매를 녹여 붙인다. 위로 갈수록 어깨 방향을 따라 비틀린다 */
function upperBones(
  hip: Vector3, chest: Vector3, hipSide: Vector3, shoulderSide: Vector3, uniform: Uniform,
  arms: Array<{ shoulder: Vector3; elbow: Vector3 }>,
): Bone[][] {
  const spine = chest.clone().sub(hip);
  const up = spine.clone().normalize();
  const at = (s: number) => hip.clone().addScaledVector(spine, s);
  const axes = (s: number) => {
    const u = hipSide.clone().lerp(shoulderSide, s).normalize();
    u.addScaledVector(up, -u.dot(up)).normalize();
    return { u, v: up.clone().cross(u) };
  };
  // [척추 위치, 옆 반지름, 앞 반지름]. 허리에서 가슴까지 굴곡 없이 넓어진다
  const table: Array<[number, number]> = [[0.163, 0.118], [0.167, 0.122], [0.174, 0.128], [0.183, 0.134], [0.192, 0.139], [0.198, 0.141], [0.2, 0.138], [0.19, 0.122], [0.15, 0.092], [0.085, 0.072]];
  const from = 0.25, to = 1.04;
  const trunk: Bone = {
    from: p3(at(from)), to: p3(at(to)), r0: 0.14, r1: 0.14,
    sections: table.map(([side, depth], i) => {
      const { u, v } = axes(from + ((to - from) * i) / (table.length - 1));
      return { r: depth, u: p3(u), v: p3(v), su: side / depth };
    }),
    color: () => uniform.shirt,
  };
  const torso: Bone[] = [trunk];
  return arms.map((arm, i) => {
    const { u } = axes(1);
    const side = u.clone().multiplyScalar(i === 0 ? -1 : 1);
    const upper = arm.elbow.clone().sub(arm.shoulder);
    const part = (t: number) => arm.shoulder.clone().addScaledVector(upper, t);
    const sleeve = () => uniform.shirt;
    return [
      ...torso,
      // 승모근: 목에서 어깨로 흘러내린다
      { from: p3(at(1.12)), to: p3(at(0.97).addScaledVector(side, 0.17)), r0: 0.054, r1: 0.052, color: sleeve },
      // 삼각근과 소매
      { from: p3(arm.shoulder), to: p3(part(0.3)), r0: 0.074, r1: 0.069, color: sleeve },
      { joined: true, from: p3(part(0.3)), to: p3(part(0.62)), r0: 0.069, r1: 0.061, wrinkle: (t: number) => 0.0015 * Math.sin(t * 14) * t, color: sleeve },
      // 언더셔츠
      { joined: true, from: p3(part(0.62)), to: p3(part(1)), r0: 0.058, r1: 0.05, color: () => uniform.cap },
    ];
  });
}

/** 하체: 골반과 두 다리. 다리끼리는 녹지 않는다 */
function lowerBones(
  hip: Vector3, hipSide: Vector3, up: Vector3, uniform: Uniform,
  legs: Array<{ root: Vector3; knee: Vector3; ankle: Vector3 }>,
): Bone[][] {
  const u = hipSide.clone().addScaledVector(up, -hipSide.dot(up)).normalize();
  const v = up.clone().cross(u);
  const pants = () => uniform.pants;
  return legs.map((leg) => {
    const thigh = leg.knee.clone().sub(leg.root), shin = leg.ankle.clone().sub(leg.knee);
    const down = (from: Vector3, along: Vector3, t: number) => p3(from.clone().addScaledVector(along, t));
    const cloth = (from: P, to: P, r0: number, r1: number, wrinkle?: (t: number) => number): Bone => ({ joined: true, from, to, r0, r1, wrinkle, color: pants });
    return [
      {
        from: p3(hip.clone().addScaledVector(u, -0.055)), to: p3(hip.clone().addScaledVector(u, 0.055)), r0: 0.122, r1: 0.122,
        flat: { u: p3(u), v: p3(v), su: 1, sv: 0.92 }, color: pants,
      },
      { from: p3(hip), to: p3(hip.clone().addScaledVector(up, 0.06)), r0: 0.14, r1: 0.12, flat: { u: p3(u), v: p3(v), su: 1.25, sv: 0.88 }, color: pants },
      // 엉덩이
      { from: p3(leg.root), to: p3(leg.root.clone().addScaledVector(v, -0.022).addScaledVector(up, -0.05)), r0: 0.104, r1: 0.096, color: pants },
      { ...cloth(p3(leg.root), down(leg.root, thigh, 0.55), 0.112, 0.097), joined: false },
      cloth(down(leg.root, thigh, 0.55), p3(leg.knee), 0.097, 0.082, (t) => 0.0014 * Math.sin(t * 16) * t),
      cloth(p3(leg.knee), down(leg.knee, shin, 0.42), 0.082, 0.072, (t) => 0.0014 * Math.sin(t * 15) * (1 - t)),
      cloth(down(leg.knee, shin, 0.42), down(leg.knee, shin, 0.8), 0.072, 0.059),
      // 양말
      { joined: true, from: down(leg.knee, shin, 0.8), to: p3(leg.ankle), r0: 0.053, r1: 0.046, color: () => uniform.cap },
    ];
  });
}

/** 최근에 만든 곡면. 서 있는 자세나 반복되는 달리기 자세는 다시 계산하지 않는다 */
const blobs = new Map<string, BufferGeometry>();
const BLOB_LIMIT = 60;

function blobGeometry(bones: Bone[][], cell: number | undefined): BufferGeometry {
  const key = JSON.stringify([bones, bones.map((g) => g.map((b) => b.color(0, 0, 0))), cell]);
  const found = blobs.get(key);
  if (found) return found;

  const surface = buildSurface(bones, cell, 0.03);
  const g = new BufferGeometry();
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
  g.computeBoundingSphere();

  blobs.set(key, g);
  if (blobs.size > BLOB_LIMIT) {
    const [oldest, old] = blobs.entries().next().value!;
    old.dispose();
    blobs.delete(oldest);
  }
  return g;
}

/** 녹여 붙인 곡면 */
function Blob({ bones, cell }: { bones: Bone[][]; cell?: number }) {
  return (
    <mesh geometry={blobGeometry(bones, cell)} dispose={null}>
      <Cloth roughness={0.82} />
    </mesh>
  );
}

/** 벨트처럼 몸을 두르는 띠 */
function beltRings(hip: Vector3, chest: Vector3, side: Vector3): Ring[] {
  const spine = chest.clone().sub(hip);
  const up = spine.clone().normalize();
  const u = side.clone().addScaledVector(up, -side.dot(up)).normalize();
  const v = up.clone().cross(u);
  return ([[0.215, 0.95], [0.225, 1], [0.285, 1], [0.295, 0.95]] as const).map(([s, k]) => ({
    c: hip.clone().addScaledVector(spine, s), u, v, a: 0.171 * k, b: 0.124 * k, color: DARK,
  }));
}

/** 신발: 뒤꿈치에서 발끝까지 */
function shoeRings(ankle: Vector3, forward: Vector3): Ring[] {
  const u = forward.clone().cross(UP).normalize();
  // [앞뒤 위치, 높이, 폭 반지름, 높이 반지름]
  const table: Array<[number, number, number, number]> = [
    [-0.085, -0.02, 0.005, 0.005], [-0.075, -0.015, 0.048, 0.052], [-0.02, -0.01, 0.062, 0.062],
    [0.06, -0.028, 0.064, 0.047], [0.13, -0.04, 0.058, 0.036], [0.175, -0.045, 0.038, 0.026], [0.19, -0.047, 0.004, 0.004],
  ];
  return table.map(([z, y, a, b]) => ({
    c: ankle.clone().addScaledVector(forward, z).addScaledVector(UP, y),
    u, v: forward.clone().cross(u), a, b,
    color: b > 0.02 ? (j: number) => (Math.sin((j / SEGMENTS) * Math.PI * 2) < -0.7 ? "#e5e7eb" : DARK) : DARK,
  }));
}

const BAT_PROFILE = [
  [0, 0], [0.028, 0.002], [0.029, 0.018], [0.015, 0.034], [0.0145, 0.3], [0.019, 0.45], [0.028, 0.6], [0.034, 0.72], [0.034, 0.97], [0.025, 1], [0, 1],
];

export function Bat({ knob, tip }: { knob: Vector3; tip: Vector3 }) {
  const geometry = useMemo(() => new LatheGeometry(BAT_PROFILE.map(([r, y]) => new Vector2(r, y)), 20), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const dir = tip.clone().sub(knob);
  const length = dir.length() || 0.001;
  return (
    <mesh geometry={geometry} position={knob} quaternion={new Quaternion().setFromUnitVectors(UP, dir.normalize())} scale={[1, length, 1]}>
      <meshStandardMaterial color="#b9803f" roughness={0.38} />
    </mesh>
  );
}

export function Batter({ pose, uniform, bat, watch = 0, cell, mood, blob = true }: {
  pose: Pose; uniform: Uniform;
  /** 들고 있는 방망이의 손잡이 끝과 끝. 있으면 두 손이 손잡이를 잡는다 */
  bat?: { knob: V; tip: V };
  /** 1이면 고개를 투수 쪽으로 돌린다 */
  watch?: number;
  /** 몸 곡면의 격자 크기(m). 멀리 작게 보일 때 키우면 렌더링이 빨라진다 */
  cell?: number;
  mood?: Mood;
  /** 바닥의 간이 그림자. 진짜 그림자가 지는 곳에서는 끈다 */
  blob?: boolean;
}) {
  const hip = v3(pose.hip), chest = v3(pose.chest), sh = v3(pose.sh), hp = v3(pose.hp);
  const knob = bat && v3(bat.knob), tip = bat && v3(bat.tip);
  const grip = knob && tip ? tip.clone().sub(knob).normalize() : undefined;
  const yaw = Math.atan2(-pose.sh[2], pose.sh[0]);
  const hipYaw = Math.atan2(-pose.hp[2], pose.hp[0]);
  const bodyFront = FRONT.clone().applyAxisAngle(UP, yaw);

  // 팔. 왼손이 방망이 아래쪽, 오른손이 위쪽을 잡는다
  const arms = ([-1, 1] as const).map((side) => {
    const shoulder = chest.clone().addScaledVector(sh, side * 0.78).add(new Vector3(0, -0.015, 0));
    const posed = v3(side < 0 ? pose.handL : pose.handR);
    let hand = posed;
    let holding = false;
    if (knob && grip) {
      const onBat = knob.clone().addScaledVector(grip, side < 0 ? 0.075 : 0.165);
      // 한 손을 놓는 자세(삼진)에서는 닿지 않는 손을 자세 값에 둔다
      if (side < 0 || onBat.distanceTo(shoulder) < 0.72) { hand = onBat; holding = true; }
    }
    // 손이 멀면 어깨가 따라 나간다
    const reach = hand.clone().sub(shoulder);
    const short = reach.length() - 0.6;
    if (short > 0) shoulder.addScaledVector(reach.normalize(), Math.min(0.13, short));
    const elbow = solveJoint(shoulder, hand, v3(side < 0 ? pose.elbowL : pose.elbowR), 0.31, 0.29);
    return { side, shoulder, elbow, hand, holding };
  });

  const legs = ([-1, 1] as const).map((side) => {
    const root = hip.clone().addScaledVector(hp, side * 0.8);
    const foot = v3(side < 0 ? pose.footL : pose.footR);
    // 다리 길이보다 먼 발은 당겨서 다리가 늘어나 보이지 않게 한다
    const span = foot.clone().sub(root);
    if (span.length() > 0.92) foot.copy(root).addScaledVector(span.normalize(), 0.92);
    const knee = solveJoint(root, foot, v3(side < 0 ? pose.kneeL : pose.kneeR).addScaledVector(bodyFront, 0.2), 0.45, 0.43);
    return { side, root, knee, foot };
  });

  const neck = chest.clone().addScaledVector(chest.clone().sub(hip).normalize(), 0.09);
  const headAt = v3(pose.head).lerp(neck.clone().add(new Vector3(0, 0.106, 0)), 0.8);
  const headYaw = yaw + (Math.max(yaw, 1.12) - yaw) * watch;
  // 목은 턱 뒤쪽으로 올라간다
  const nape = headAt.clone().addScaledVector(FRONT.clone().applyAxisAngle(UP, headYaw), -0.022).add(new Vector3(0, -0.012, 0));
  const lean = Math.atan2(pose.chest[2] - pose.head[2], 0.3);

  return (
    <group>
      <Blob cell={cell} bones={upperBones(hip, chest, hp.clone().normalize(), sh.clone().normalize(), uniform, arms)} />
      <Blob cell={cell} bones={lowerBones(hip, hp.clone().normalize(), UP, uniform, legs.map((l) => ({ ...l, ankle: l.foot.clone().add(new Vector3(0, 0.02, 0)) })))} />
      <Loft rings={beltRings(hip, chest, hp)} />
      {/* 소매 끝단 */}
      {arms.map(({ side, shoulder, elbow }) => (
        <Loft key={side} rings={limbRings(
          shoulder.clone().lerp(elbow, 0.57), shoulder.clone().lerp(elbow, 0.62), shoulder.clone().lerp(elbow, 0.67),
          [[0, 0.064], [0.5, 0.07], [1, 0.062]], () => uniform.cap, sh.clone().normalize(),
        )} />
      ))}
      {/* 목 */}
      <Loft skin rings={limbRings(
        chest.clone(), chest.clone().lerp(nape, 0.55), nape,
        [[0, 0.072], [0.5, 0.056], [1, 0.048]], () => SKIN, sh.clone().normalize(),
      )} />
      {arms.map(({ side, shoulder, elbow, hand, holding }) => {
        const wrist = hand.clone().addScaledVector(elbow.clone().sub(hand).normalize(), 0.07);
        const outward = sh.clone().multiplyScalar(side).normalize();
        const radius: Array<[number, number]> = [[0, 0.046], [0.3, 0.049], [0.5, 0.047], [0.64, 0.055], [0.82, 0.04], [0.94, 0.028], [1, 0.03]];
        const color = () => uniform.cap;
        return (
          <group key={side}>
            <Loft rings={limbRings(elbow.clone().lerp(shoulder, 0.25), elbow, wrist, radius, color, outward)} />
            {/* 투수 쪽 팔꿈치 보호대 */}
            {side < 0 && (
              <Loft roughness={0.35} rings={limbRings(
                elbow.clone().lerp(shoulder, 0.22), elbow, elbow.clone().lerp(wrist, 0.3),
                [[0, 0.063], [0.5, 0.064], [1, 0.059]], () => DARK, outward,
              )} />
            )}
            <Hand position={hand} axis={holding ? grip : undefined} wrist={elbow.clone().sub(hand).normalize()} side={side} accent={uniform.cap} />
          </group>
        );
      })}
      {legs.map(({ side, knee, foot }) => {
        const outward = hp.clone().multiplyScalar(side).normalize();
        const ankle = foot.clone().add(new Vector3(0, 0.02, 0));
        const forward = FRONT.clone().applyAxisAngle(UP, hipYaw * 0.7 - side * 0.12);
        return (
          <group key={side}>
            <Loft roughness={0.45} rings={shoeRings(foot, forward)} />
            {/* 바지 옆줄 */}
            <Loft rings={limbRings(
              hip.clone().addScaledVector(hp, side * 0.8).addScaledVector(outward, 0.116),
              knee.clone().addScaledVector(outward, 0.083),
              ankle.clone().lerp(knee, 0.2).addScaledVector(outward, 0.062),
              [[0, 0.006], [1, 0.006]], () => uniform.cap, forward,
            )} />
            {/* 앞다리 정강이 보호대 */}
            {side < 0 && (
              <Loft roughness={0.35} rings={limbRings(
                knee.clone().lerp(ankle, 0.5).addScaledVector(forward, 0.028), knee.clone().lerp(ankle, 0.72).addScaledVector(forward, 0.03), knee.clone().lerp(ankle, 0.94).addScaledVector(forward, 0.018),
                [[0, 0.036], [0.25, 0.058], [0.75, 0.048], [1, 0.032]], () => DARK, outward,
              )} />
            )}
          </group>
        );
      })}
      <Head position={headAt} yaw={headYaw} pitch={-lean * 0.6} uniform={uniform} mood={mood} />
      {knob && tip && <Bat knob={knob} tip={tip} />}
      {/* 바닥 그림자 */}
      {blob && (
        <mesh position={[pose.hip[0], 0.03, pose.hip[2]]} rotation={[-Math.PI / 2, 0, 0]} scale={[1.3, 0.8, 1]}>
          <circleGeometry args={[0.45, 24]} />
          <meshBasicMaterial color="#000000" transparent opacity={0.3} />
        </mesh>
      )}
    </group>
  );
}
