// 헬멧 쓴 머리. 타원체를 눌러 이마·눈구멍·코·입·턱을 조각한 하나의 곡면이다(외부 모델 없음).
// 정면은 -z. 특정 실존 인물을 본뜨지 않은 가상 얼굴이다.

import { BufferAttribute, CatmullRomCurve3, Color, SphereGeometry, TubeGeometry, Vector3 } from "three";
import type { Uniform } from "./Figure.tsx";
import { Coated, Skin } from "./look.tsx";

const SKIN = "#c68a63";
const HAIR = "#241914";

const gauss = (d: number, width: number) => Math.exp(-((d / width) ** 2));
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 표정. 기록에 없는 연출이다 */
export type Mood = "focus" | "effort" | "joy" | "down";

/** 0~1 값 잡음. 피부의 얼룩과 결에 쓴다 */
function noise(x: number, y: number, z: number): number {
  const hash = (i: number, j: number, k: number) => {
    const h = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const fx = smooth(0, 1, x - i), fy = smooth(0, 1, y - j), fz = smooth(0, 1, z - k);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const plane = (dz: number) => mix(
    mix(hash(i, j, k + dz), hash(i + 1, j, k + dz), fx),
    mix(hash(i, j + 1, k + dz), hash(i + 1, j + 1, k + dz), fx), fy,
  );
  return mix(plane(0), plane(1), fz);
}

/**
 * 얼굴형은 높이별 [y, 반폭, 앞 깊이, 뒤 깊이]로 정한다(m).
 * 지금은 계란형만 있다. 둥근형·각진형·긴형·역삼각형은 추후 과제(docs/video-pipeline.md §8.2)
 */
export type FaceShape = "oval";
const FACE_SHAPES: Record<FaceShape, Array<[number, number, number, number]>> = {
  oval: [
    [-0.108, 0.004, 0.05, 0.012], [-0.104, 0.022, 0.07, 0.022], [-0.092, 0.042, 0.082, 0.032], [-0.072, 0.0625, 0.0855, 0.054],
    [-0.048, 0.07, 0.087, 0.072], [-0.022, 0.0745, 0.088, 0.087], [0.006, 0.079, 0.0885, 0.096], [0.036, 0.0805, 0.09, 0.098],
    [0.066, 0.077, 0.085, 0.094], [0.09, 0.064, 0.07, 0.08], [0.106, 0.043, 0.048, 0.056], [0.115, 0.004, 0.004, 0.004],
  ],
};

/** 표의 값을 꺾임 없이 잇는다(Catmull-Rom) */
function outline(shape: FaceShape, y: number): [number, number, number] {
  const rows = FACE_SHAPES[shape];
  let i = 0;
  while (i < rows.length - 2 && y > rows[i + 1][0]) i++;
  const p0 = rows[Math.max(0, i - 1)], p1 = rows[i], p2 = rows[i + 1], p3 = rows[Math.min(rows.length - 1, i + 2)];
  const h = p2[0] - p1[0];
  const t = Math.min(1, Math.max(0, (y - p1[0]) / h));
  const value = (k: 1 | 2 | 3) => {
    const m1 = ((p2[k] - p0[k]) / (p2[0] - p0[0] || h)) * h, m2 = ((p3[k] - p1[k]) / (p3[0] - p1[0] || h)) * h;
    const t2 = t * t, t3 = t2 * t;
    return Math.max(0, (2 * t3 - 3 * t2 + 1) * p1[k] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[k] + (t3 - t2) * m2);
  };
  return [value(1), value(2), value(3)];
}

/** 눈의 위치와 크기. half는 눈꼬리까지의 반폭 */
const EYE = { x: 0.031, y: 0.007, half: 0.0138 };
/** 표정별 눈 뜬 정도 [위, 아래] */
const OPENING: Record<Mood, [number, number]> = {
  focus: [0.0056, 0.0042], effort: [0.0045, 0.0031], joy: [0.0045, 0.0026], down: [0.0048, 0.0042],
};
const MOUTH_HALF = 0.0235;

/** x 위치에서 눈이 열리는 위·아래 높이. 눈 밖이면 null. 눈꼬리가 눈 앞머리보다 조금 높다 */
function eyeEdges(x: number, mood: Mood): { top: number; bottom: number } | null {
  const u = (Math.abs(x) - EYE.x) / EYE.half;
  if (Math.abs(u) >= 1) return null;
  const base = EYE.y + u * 0.0011;
  const w = 1 - u * u;
  const [up, down] = OPENING[mood];
  return { top: base + up * w ** 0.75, bottom: base - down * w ** 0.9 };
}

/** 입 모양. 표정에 따라 입꼬리와 벌어진 정도가 달라진다 */
function mouth(x: number, mood: Mood) {
  const open = mood === "effort" ? 0.0052 : mood === "joy" ? 0.0045 : 0;
  const curve = mood === "joy" ? 0.0058 : mood === "down" ? -0.0042 : mood === "effort" ? -0.0012 : -0.0004;
  const u = x / MOUTH_HALF;
  const inside = Math.max(0, 1 - u * u);
  const line = -0.056 + curve * u * u - open * 0.45 * gauss(x, 0.02);
  const gap = open * Math.max(0, 1 - (x / 0.022) ** 2);
  const ax = Math.abs(x);
  // 윗입술 가운데가 살짝 파인 활 모양
  const top = line + gap / 2 + 0.0058 * inside ** 0.8 + (0.0013 * gauss(ax - 0.0055, 0.004) - 0.0008 * gauss(x, 0.003)) * inside;
  const bottom = line - gap / 2 - 0.0082 * inside ** 0.9;
  return { open, line, gap, top, bottom, u, taper: Math.max(0, 1 - u ** 4) };
}

/** 윤곽에서 앞으로 나온 정도(+면 앞으로) */
function relief(x: number, y: number, mood: Mood): number {
  const ax = Math.abs(x);
  const browY = 0.029 - 6 * (ax - 0.033) ** 2 - (mood === "focus" ? 0.0018 : mood === "effort" ? 0.0048 : mood === "down" ? -0.0042 : -0.001) * smooth(0.04, 0.01, ax);
  const eye = gauss(ax - EYE.x, 0.0125);
  let out = 0;
  // 눈썹뼈, 눈구멍, 눈알이 비치는 도톰함, 쌍꺼풀 선
  out += 0.0048 * gauss(y - browY - 0.001, 0.012) * gauss(x, 0.055);
  out -= 0.0092 * gauss(ax - EYE.x, 0.016) * gauss(y - 0.008, 0.012);
  out += 0.0026 * eye * gauss(y - EYE.y, 0.009);
  out -= 0.0013 * eye * gauss(y - EYE.y - OPENING[mood][0] - 0.0036, 0.0015);
  // 콧대: 미간에서 시작해 코끝으로 갈수록 높고 넓어지며, 코 밑에서 끊긴다
  const t = smooth(0.022, -0.026, y);
  const under = smooth(-0.0378, -0.0305, y);
  out += (0.0022 + 0.0118 * t) * under * smooth(0.032, 0.012, y) * Math.exp(-((ax / (0.0058 + 0.0028 * t)) ** 1.8));
  out += 0.0058 * gauss(x, 0.0078) * gauss(y + 0.0265, 0.0072); // 코끝
  out += 0.0066 * gauss(ax - 0.0114, 0.0052) * gauss(y + 0.0302, 0.0056); // 콧방울
  out -= 0.0016 * gauss(ax - 0.0195, 0.0032) * gauss(y + 0.0315, 0.0065); // 콧방울 옆 골
  out -= 0.0042 * gauss(ax - 0.0064, 0.0032) * gauss(y + 0.0368, 0.0022); // 콧구멍
  out += 0.002 * gauss(ax - 0.05, 0.02) * gauss(y + 0.01, 0.016); // 광대
  out -= 0.0008 * gauss(ax - 0.046, 0.02) * gauss(y + 0.046, 0.019); // 볼
  out -= 0.0008 * gauss(ax - 0.022 - 0.25 * (-0.032 - y), 0.0035) * gauss(y + 0.048, 0.014) * (mood === "joy" || mood === "effort" ? 1.6 : 1); // 팔자 주름
  // 인중
  const philtrum = gauss(y + 0.0455, 0.0045);
  out -= 0.0013 * gauss(x, 0.0028) * philtrum;
  out += 0.0007 * gauss(ax - 0.0048, 0.0022) * philtrum;
  // 입술, 다문 선, 입꼬리, 아랫입술 밑 골
  const m = mouth(x, mood);
  out += 0.0034 * m.taper * gauss(y - m.line - m.gap / 2 - 0.0031, 0.0029);
  out += 0.0043 * m.taper * gauss(y - m.line + m.gap / 2 + 0.0043, 0.0035);
  out -= (0.0022 + m.open * 1.4) * m.taper * gauss(y - m.line, 0.0012 + m.gap * 0.55);
  out -= 0.0014 * gauss(ax - MOUTH_HALF, 0.0035) * gauss(y - m.line, 0.004);
  out -= 0.0017 * gauss(x, 0.016) * gauss(y - m.bottom + 0.0042, 0.0032);
  out += 0.0028 * gauss(x, 0.024) * gauss(y + 0.088, 0.012); // 턱 끝
  return out;
}

/** (x, y)에서 얼굴 앞면의 z */
function surfaceZ(x: number, y: number, mood: Mood, shape: FaceShape): number {
  const [width, deep] = outline(shape, y);
  return -deep * Math.max(0, 1 - Math.min(1, Math.abs(x) / width) ** 2.3) ** (1 / 2.3) - relief(x, y, mood);
}

function sculpt(mood: Mood, shape: FaceShape): SphereGeometry {
  const geometry = new SphereGeometry(1, 256, 192);
  const position = geometry.getAttribute("position") as BufferAttribute;
  const colors = new Float32Array(position.count * 3);
  const gloss = new Float32Array(position.count);
  const n = new Vector3();
  const skin = new Color(SKIN), hair = new Color(HAIR), paint = new Color();
  const blush = new Color("#b9604c"), shade = new Color("#8d5a45"), light = new Color("#dba47c");
  const upperLip = new Color("#96554a"), lowerLip = new Color("#b06c5e"), lipLine = new Color("#57291f");
  const cavity = new Color("#5a281c"), beard = new Color("#665a66");
  const nostril = new Color("#3a1d16"), mouthDark = new Color("#2b1210"), teeth = new Color("#e8e1d4");
  const tilt = mood === "focus" ? 0.0018 : mood === "effort" ? 0.0048 : mood === "down" ? -0.0042 : -0.001;

  for (let i = 0; i < position.count; i++) {
    n.fromBufferAttribute(position, i);
    // 위도는 높이로, 둘레 방향은 그 높이의 윤곽으로 옮긴다. 앞면은 살짝 평평하게(초타원)
    let y = -0.108 + ((n.y + 1) / 2) * 0.223;
    const [width, deep, rear] = outline(shape, y);
    const ring = Math.hypot(n.x, n.z) || 1;
    const cx = n.x / ring, cz = n.z / ring;
    const power = cz < 0 ? 2.3 : 2;
    // 꼭대기·바닥의 점은 둘레 방향이 없다
    const squash = ring < 1e-6 || (!cx && !cz) ? 0 : (Math.abs(cx) ** power + Math.abs(cz) ** power) ** (-1 / power);
    const x = cx * squash * width;
    let z = cz * squash * (cz < 0 ? deep : rear);
    const front = smooth(0.1, 0.6, -n.z);
    const ax = Math.abs(x);

    z -= relief(x, y, mood) * front;
    // 눈 안에 든 점은 가까운 눈꺼풀 선으로 옮겨 눈 모양을 또렷하게 만든다
    const edges = n.z < 0 ? eyeEdges(x, mood) : null;
    if (edges && y < edges.top && y > edges.bottom) {
      y = edges.top - y < y - edges.bottom ? edges.top : edges.bottom;
      z = surfaceZ(x, y, mood, shape);
    }
    position.setXYZ(i, x, y, z);

    paint.copy(skin);
    // 얼룩, 결, 홍조, 눈 주위 그늘
    paint.lerp(shade, 0.2 * noise(x * 90, y * 90, z * 90));
    paint.lerp(light, 0.14 * noise(x * 230 + 7, y * 230, z * 230));
    paint.multiplyScalar(0.965 + 0.07 * noise(x * 700, y * 700, z * 700));
    paint.lerp(blush, front * 0.4 * gauss(ax - 0.045, 0.02) * gauss(y + 0.015, 0.018));
    paint.lerp(blush, front * 0.45 * gauss(x, 0.012) * gauss(y + 0.028, 0.01));
    paint.lerp(shade, front * 0.3 * gauss(ax - EYE.x, 0.015) * gauss(y - 0.006, 0.012));
    paint.lerp(light, front * 0.35 * gauss(x, 0.0035) * smooth(-0.028, -0.012, y) * smooth(0.02, 0.004, y)); // 콧대의 빛
    paint.lerp(light, front * 0.25 * gauss(x, 0.03) * gauss(y - 0.055, 0.018));
    paint.lerp(nostril, front * gauss(ax - 0.0064, 0.0036) * gauss(y + 0.0372, 0.0024));
    // 면도 자국
    const m = mouth(x, mood);
    paint.lerp(beard, front * smooth(-0.036, -0.066, y) * 0.09 * (1 - 0.8 * gauss(y - m.line, 0.013) * gauss(x, 0.025)));
    paint.lerp(hair, front * smooth(-0.036, -0.066, y) * 0.13 * (0.5 + noise(x * 900, y * 900, z * 900)) * (1 - 0.8 * gauss(y - m.line, 0.013) * gauss(x, 0.025)));
    // 입술: 경계를 또렷하게 칠하고, 다문 선을 긋는다
    const onLip = front * smooth(1, 0.82, Math.abs(m.u)) * smooth(m.top + 0.0009, m.top - 0.0006, y) * smooth(m.bottom - 0.0012, m.bottom + 0.0009, y);
    paint.lerp(y > m.line ? upperLip : lowerLip, onLip);
    paint.lerp(light, onLip * 0.3 * gauss(y - m.line + m.gap / 2 + 0.0042, 0.0018) * gauss(x, 0.011));
    paint.lerp(lipLine, front * m.taper * gauss(y - m.line, 0.0008) * (m.open ? 0 : 0.95));
    if (m.open) {
      const inMouth = front * smooth(m.gap / 2 + 0.0012, m.gap / 2, Math.abs(y - m.line)) * smooth(0.023, 0.019, ax);
      paint.lerp(mouthDark, inMouth);
      paint.lerp(teeth, inMouth * smooth(m.line - 0.0004, m.line + 0.001, y) * smooth(0.019, 0.015, ax));
    }
    // 눈썹(결이 보이게)
    const browY = 0.029 - 6 * (ax - 0.033) ** 2 - tilt * smooth(0.04, 0.01, ax);
    const strand = 0.55 + 0.9 * noise(x * 1400, y * 500, z * 200);
    // 안쪽은 도톰하고 바깥으로 갈수록 가늘어진다
    const along = smooth(0.009, 0.019, ax) * smooth(0.056, 0.042, ax);
    paint.lerp(hair, Math.min(0.82, front * along * gauss(y - browY, 0.0034 - 0.04 * Math.max(0, ax - 0.02)) * (0.75 + 0.4 * strand)));
    // 헬멧 밖으로 보이는 뒷머리와 구레나룻
    const back = smooth(-0.012, 0.02, n.z * 0.097) * smooth(-0.085, -0.055, y);
    const sideburn = gauss(n.z * 0.097 + 0.008, 0.013) * smooth(-0.042, -0.012, y) * smooth(0.058, 0.074, ax);
    paint.lerp(hair, Math.min(1, Math.max(back, sideburn) * strand * 1.3));
    // 가짜 음영: 주변보다 들어간 곳(눈두덩, 콧방울 옆, 인중, 입술 사이, 턱 밑)을 어둡고 붉게
    const d = 0.0045;
    const hollow = (relief(x - d, y, mood) + relief(x + d, y, mood) + relief(x, y - d, mood) + relief(x, y + d, mood)) / 4 - relief(x, y, mood);
    paint.lerp(cavity, front * Math.min(0.55, Math.max(0, hollow) * 300));
    paint.lerp(cavity, smooth(-0.09, -0.108, y) * 0.22);
    // 코와 광대, 이마는 조금 번들거리게
    gloss[i] = front * Math.min(1, gauss(x, 0.011) * gauss(y + 0.015, 0.022) + gauss(ax - 0.046, 0.016) * gauss(y + 0.008, 0.012) * 0.8 + gauss(x, 0.035) * gauss(y - 0.05, 0.016) * 0.5);
    colors.set([paint.r, paint.g, paint.b], i * 3);
  }

  // 눈이 열린 자리의 면을 없앤다
  const index = geometry.getIndex()!;
  const kept: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const x = (position.getX(tri[0]) + position.getX(tri[1]) + position.getX(tri[2])) / 3;
    const y = (position.getY(tri[0]) + position.getY(tri[1]) + position.getY(tri[2])) / 3;
    const z = (position.getZ(tri[0]) + position.getZ(tri[1]) + position.getZ(tri[2])) / 3;
    const edges = z < 0 ? eyeEdges(x, mood) : null;
    if (!edges || y >= edges.top - 0.0002 || y <= edges.bottom + 0.0002) kept.push(...tri);
  }
  geometry.setIndex(kept);
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  geometry.setAttribute("gloss", new BufferAttribute(gloss, 1));
  geometry.computeVertexNormals();
  return geometry;
}

/** 눈꺼풀 가장자리와 속눈썹: 눈이 열린 선을 따라가는 가는 관 */
function lidLine(side: 1 | -1, edge: "top" | "bottom", drop: number, lift: number, radius: number, mood: Mood, shape: FaceShape): TubeGeometry {
  const points = Array.from({ length: 21 }, (_, i) => {
    const x = side * (EYE.x + (i / 10 - 1) * EYE.half * 0.999);
    const u = (Math.abs(x) - EYE.x) / EYE.half;
    const y = (eyeEdges(x, mood)?.[edge] ?? EYE.y + u * 0.0011) - drop;
    return new Vector3(x, y, surfaceZ(x, y + drop, mood, shape) - lift);
  });
  return new TubeGeometry(new CatmullRomCurve3(points), 40, radius, 8);
}

/** 표정마다 한 번만 조각한다 */
const faces = new Map<string, { skin: SphereGeometry; lids: Array<[TubeGeometry, string]>; eyes: Array<{ side: 1 | -1; z: number; yaw: number }> }>();
function face(mood: Mood, shape: FaceShape) {
  const key = `${shape}-${mood}`;
  let made = faces.get(key);
  if (!made) {
    const sides = [-1, 1] as const;
    made = {
      skin: sculpt(mood, shape),
      lids: sides.flatMap((side): Array<[TubeGeometry, string]> => [
        [lidLine(side, "top", 0, 0, 0.00105, mood, shape), "#a86f4f"],
        [lidLine(side, "top", 0.0007, 0.0006, 0.00058, mood, shape), "#2a1a12"],
        [lidLine(side, "bottom", 0, -0.0001, 0.0007, mood, shape), "#b47b59"],
      ]),
      eyes: sides.map((side) => {
        const z = (x: number) => surfaceZ(x, EYE.y, mood, shape);
        // 얼굴 곡면을 따라 눈알을 살짝 옆으로 돌린다
        const yaw = -side * Math.atan((z(EYE.x + EYE.half) - z(EYE.x - EYE.half)) / (2 * EYE.half)) * 0.6;
        return { side, z: z(EYE.x), yaw };
      }),
    };
    faces.set(key, made);
  }
  return made;
}

function Eye({ side, z, yaw, mood }: { side: 1 | -1; z: number; yaw: number; mood: Mood }) {
  const gaze = mood === "down" ? -0.0028 : 0;
  return (
    <group position={[side * EYE.x, EYE.y, z]} rotation={[0, yaw, 0]}>
      <mesh position={[0, 0, 0.0128]} scale={[0.0168, 0.0118, 0.0118]}>
        <sphereGeometry args={[1, 32, 24]} />
        <Coated color="#cdc3ba" roughness={0.3} />
      </mesh>
      {/* 홍채 테두리, 홍채, 동공, 반사광. 윗눈꺼풀에 조금 가린다 */}
      {([[0.0055, 0.0012, "#24160e"], [0.0046, 0.0009, "#5a3820"], [0.0023, 0.0006, "#0b0705"]] as const).map(([r, at, color]) => (
        <mesh key={r} position={[0, gaze + 0.0003, at]} scale={[r, r, 0.0014]}>
          <sphereGeometry args={[1, 24, 14]} />
          <Coated color={color} roughness={0.15} />
        </mesh>
      ))}
      {([[-0.0017, 0.0019, 0.00095], [0.0016, -0.0015, 0.00045]] as const).map(([x, y, r]) => (
        <mesh key={r} position={[side * x, gaze + y, -0.0012]}>
          <sphereGeometry args={[r, 8, 6]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      ))}
    </group>
  );
}

function Ear({ side }: { side: 1 | -1 }) {
  return (
    <group position={[side * 0.0765, -0.004, 0.01]} rotation={[0, side * (Math.PI / 2 - 0.35), 0]}>
      <mesh scale={[0.8, 1.25, 1]}>
        <torusGeometry args={[0.018, 0.0065, 10, 24]} />
        <Skin color="#bd7a5a" />
      </mesh>
      <mesh scale={[0.016, 0.022, 0.005]}>
        <sphereGeometry args={[1, 16, 12]} />
        <meshStandardMaterial color="#ad7050" roughness={0.8} />
      </mesh>
    </group>
  );
}

/** 귀 보호대는 투수 쪽 귀(-x)에 하나 */
export function Helmet({ color }: { color: string }) {
  const shell = <Coated color={color} side={2} />;
  return (
    <group position={[0, 0.047, 0.006]} scale={[0.95, 0.86, 0.98]}>
      <mesh scale={[0.93, 0.95, 1.08]}>
        <sphereGeometry args={[0.102, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
        {shell}
      </mesh>
      {/* 뒤통수와 옆을 덮는 아랫부분 */}
      <mesh scale={[0.93, 0.95, 1.08]}>
        <sphereGeometry args={[0.102, 32, 8, Math.PI * 0.02, Math.PI * 0.96, Math.PI * 0.5, Math.PI * 0.17]} />
        {shell}
      </mesh>
      {/* 챙 */}
      <mesh position={[0, 0.006, -0.098]} rotation={[-0.06, 0, 0]} scale={[1, 1, 0.72]}>
        <cylinderGeometry args={[0.074, 0.08, 0.008, 36, 1, false, Math.PI / 2, Math.PI]} />
        {/* 챙은 납작해서 반사가 넓게 번지므로 광택을 줄인다 */}
        <meshStandardMaterial color={new Color(color).multiplyScalar(0.55)} roughness={0.6} />
      </mesh>
      {/* 챙 테두리 */}
      <mesh rotation={[Math.PI / 2, 0, 0]} scale={[0.93, 1.08, 1]}>
        <torusGeometry args={[0.102, 0.0028, 8, 64]} />
        <meshStandardMaterial color="#111318" roughness={0.6} />
      </mesh>
      {/* 귀 보호대 */}
      <group position={[-0.088, -0.048, 0.006]}>
        <mesh scale={[0.015, 0.046, 0.038]}>
          <sphereGeometry args={[1, 24, 18]} />
          {shell}
        </mesh>
        <mesh position={[-0.014, -0.004, 0]} scale={[0.004, 0.011, 0.009]}>
          <sphereGeometry args={[1, 12, 10]} />
          <meshStandardMaterial color="#111318" roughness={0.7} />
        </mesh>
      </group>
      {/* 정수리 통풍구 */}
      {[-0.026, 0, 0.026].map((x) => (
        <mesh key={x} position={[x, 0.0935 - Math.abs(x) * 0.12, 0.004]} scale={[0.0045, 0.002, 0.024]}>
          <sphereGeometry args={[1, 10, 8]} />
          <meshStandardMaterial color="#111318" roughness={0.7} />
        </mesh>
      ))}
    </group>
  );
}

export function Head({ position, yaw, pitch, uniform, mood = "focus", shape = "oval" }: { position: Vector3; yaw: number; pitch: number; uniform: Uniform; mood?: Mood; shape?: FaceShape }) {
  const made = face(mood, shape);
  return (
    <group position={position} rotation={[pitch, yaw, 0, "YXZ"]} scale={1.1}>
      <mesh geometry={made.skin} dispose={null}>
        <Skin vertexColors gloss />
      </mesh>
      {made.lids.map(([geometry, color]) => (
        <mesh key={geometry.uuid} geometry={geometry} dispose={null}>
          <Skin color={color} />
        </mesh>
      ))}
      {made.eyes.map((eye) => <Eye key={eye.side} {...eye} mood={mood} />)}
      <Ear side={-1} />
      <Ear side={1} />
      <Helmet color={uniform.cap} />
    </group>
  );
}
