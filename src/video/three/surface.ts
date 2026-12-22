// 굵기가 변하는 막대(뼈)들을 부드럽게 녹여 붙인 하나의 곡면을 만든다(surface nets).
// 같은 묶음 안의 갈래끼리는 녹아 붙고, 묶음끼리는 녹지 않는다(두 다리가 달라붙지 않게).

export type P = [number, number, number];

export interface Bone {
  from: P; to: P;
  /** 양 끝 반지름 */
  r0: number; r1: number;
  /** 단면을 타원으로 만들 때의 옆 축·앞 축(단위 벡터)과 배율 */
  flat?: { u: P; v: P; su: number; sv: number };
  /** 길이를 따라 굵기와 납작한 정도가 매끄럽게 변하는 몸통용 단면(같은 간격). 있으면 r0·r1·flat 대신 쓴다 */
  sections?: Array<{ r: number; u: P; v: P; su: number }>;
  /** 앞 뼈에 이어지는 마디. 마디 사이는 부풀리지 않는다(녹이면 이음매마다 혹이 생긴다) */
  joined?: boolean;
  /** 옷 주름: 길이 방향 위치 t(0~1)에서 반지름에 더할 값 */
  wrinkle?: (t: number) => number;
  /** t는 뼈를 따라간 위치, du·dv는 뼈 중심에서 flat의 두 축 방향으로 떨어진 거리(m) */
  color: (t: number, du: number, dv: number) => string;
}

export interface Surface {
  positions: number[];
  indices: number[];
  /** 꼭짓점마다의 색(#rrggbb) */
  colors: string[];
}

/** 기본 녹임 폭(m) */
const BLEND = 0.04;

/** 마지막 measure에서 본 뼈 위의 위치. 격자점마다 객체를 만들지 않으려고 따로 둔다 */
const last = { t: 0, du: 0, dv: 0 };

/** 뼈 겉면까지의 거리(안쪽은 음수) */
function measure(bone: Bone, x: number, y: number, z: number) {
  const [ax, ay, az] = bone.from;
  const bx = bone.to[0] - ax, by = bone.to[1] - ay, bz = bone.to[2] - az;
  const length2 = bx * bx + by * by + bz * bz || 1e-9;
  const t = Math.min(1, Math.max(0, ((x - ax) * bx + (y - ay) * by + (z - az) * bz) / length2));
  let qx = x - ax - bx * t, qy = y - ay - by * t, qz = z - az - bz * t;
  let du = 0, dv = 0;
  const rows = bone.sections;
  if (rows) {
    const at = t * (rows.length - 1);
    const i = Math.min(rows.length - 2, Math.floor(at));
    const a = rows[i], b = rows[i + 1], k = at - i;
    const ux = a.u[0] + (b.u[0] - a.u[0]) * k, uy = a.u[1] + (b.u[1] - a.u[1]) * k, uz = a.u[2] + (b.u[2] - a.u[2]) * k;
    const su = a.su + (b.su - a.su) * k;
    du = qx * ux + qy * uy + qz * uz;
    dv = qx * a.v[0] + qy * a.v[1] + qz * a.v[2];
    const ku = du * (1 / su - 1);
    qx += ux * ku;
    qy += uy * ku;
    qz += uz * ku;
    // 끝을 납작하게 마감해 아래·위로 둥글게 튀어나오지 않게 한다
    const axial = (qx * bx + qy * by + qz * bz) / length2;
    qx += bx * axial * 2;
    qy += by * axial * 2;
    qz += bz * axial * 2;
    last.t = t;
    last.du = du;
    last.dv = dv;
    return Math.sqrt(qx * qx + qy * qy + qz * qz) - (a.r + (b.r - a.r) * k);
  }
  const f = bone.flat;
  if (f) {
    du = qx * f.u[0] + qy * f.u[1] + qz * f.u[2];
    dv = qx * f.v[0] + qy * f.v[1] + qz * f.v[2];
    const ku = du * (1 / f.su - 1), kv = dv * (1 / f.sv - 1);
    qx += f.u[0] * ku + f.v[0] * kv;
    qy += f.u[1] * ku + f.v[1] * kv;
    qz += f.u[2] * ku + f.v[2] * kv;
  }
  const radius = bone.r0 + (bone.r1 - bone.r0) * t + (bone.wrinkle?.(t) ?? 0);
  last.t = t;
  last.du = du;
  last.dv = dv;
  return Math.sqrt(qx * qx + qy * qy + qz * qz) - radius;
}

/** 부드러운 합집합 */
const smin = (a: number, b: number, blend: number) => {
  const h = Math.max(0, blend - Math.abs(a - b)) / blend;
  return Math.min(a, b) - h * h * blend * 0.25;
};

const CORNERS: P[] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

export function buildSurface(groups: Bone[][], cell = 0.015, blend = BLEND): Surface {
  const bones = groups.flat();
  const reach = (b: Bone) => (b.sections
    ? Math.max(...b.sections.map((s) => s.r * Math.max(1, s.su)))
    : Math.max(b.r0, b.r1) * Math.max(1, b.flat?.su ?? 1, b.flat?.sv ?? 1)) + blend;
  const min = [0, 1, 2].map((i) => Math.min(...bones.map((b) => Math.min(b.from[i], b.to[i]) - reach(b))));
  const max = [0, 1, 2].map((i) => Math.max(...bones.map((b) => Math.max(b.from[i], b.to[i]) + reach(b))));
  const size = min.map((v, i) => Math.ceil((max[i] - v) / cell) + 1);
  const [nx, ny, nz] = size;
  const stride = [1, nx, nx * ny];

  const field = new Float32Array(nx * ny * nz).fill(1);
  const part = new Float32Array(nx * ny * nz);
  const chain = new Float32Array(nx * ny * nz);
  for (const group of groups) {
    part.fill(1);
    group.forEach((bone, index) => {
      if (!bone.joined) chain.fill(1);
      const lo = [0, 1, 2].map((i) => Math.max(0, Math.floor((Math.min(bone.from[i], bone.to[i]) - reach(bone) - min[i]) / cell)));
      const hi = [0, 1, 2].map((i) => Math.min(size[i] - 1, Math.ceil((Math.max(bone.from[i], bone.to[i]) + reach(bone) - min[i]) / cell)));
      for (let k = lo[2]; k <= hi[2]; k++) {
        for (let j = lo[1]; j <= hi[1]; j++) {
          for (let i = lo[0]; i <= hi[0]; i++) {
            const n = i + j * stride[1] + k * stride[2];
            chain[n] = Math.min(chain[n], measure(bone, min[0] + i * cell, min[1] + j * cell, min[2] + k * cell));
          }
        }
      }
      if (group[index + 1]?.joined) return;
      for (let n = 0; n < part.length; n++) if (chain[n] < 1) part[n] = smin(part[n], chain[n], blend);
    });
    for (let n = 0; n < field.length; n++) if (part[n] < field[n]) field[n] = part[n];
  }

  const positions: number[] = [], colors: string[] = [], indices: number[] = [];
  /** 곡면이 지나는 칸마다 꼭짓점 하나 */
  const vertex = new Int32Array(nx * ny * nz).fill(-1);
  const values = new Array<number>(8);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const n = i + j * stride[1] + k * stride[2];
        let inside = 0;
        for (let c = 0; c < 8; c++) {
          values[c] = field[n + CORNERS[c][0] + CORNERS[c][1] * stride[1] + CORNERS[c][2] * stride[2]];
          if (values[c] < 0) inside++;
        }
        if (inside === 0 || inside === 8) continue;
        let x = 0, y = 0, z = 0, count = 0;
        for (const [a, b] of EDGES) {
          if (values[a] < 0 === values[b] < 0) continue;
          const s = values[a] / (values[a] - values[b]);
          x += CORNERS[a][0] + (CORNERS[b][0] - CORNERS[a][0]) * s;
          y += CORNERS[a][1] + (CORNERS[b][1] - CORNERS[a][1]) * s;
          z += CORNERS[a][2] + (CORNERS[b][2] - CORNERS[a][2]) * s;
          count++;
        }
        const px = min[0] + (i + x / count) * cell, py = min[1] + (j + y / count) * cell, pz = min[2] + (k + z / count) * cell;
        vertex[n] = colors.length;
        positions.push(px, py, pz);
        let best = Infinity, owner = bones[0], t = 0, du = 0, dv = 0;
        for (const bone of bones) {
          const d = measure(bone, px, py, pz);
          if (d >= best) continue;
          best = d;
          owner = bone;
          ({ t, du, dv } = last);
        }
        colors.push(owner.color(t, du, dv));
      }
    }
  }

  // 부호가 바뀌는 격자 모서리마다, 그 모서리를 둘러싼 네 칸의 꼭짓점을 사각형으로 잇는다
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const n = i + j * stride[1] + k * stride[2];
        const at = [i, j, k];
        for (let axis = 0; axis < 3; axis++) {
          const u = (axis + 1) % 3, v = (axis + 2) % 3;
          if (at[u] === 0 || at[v] === 0) continue;
          const inside = field[n] < 0;
          if (inside === field[n + stride[axis]] < 0) continue;
          const a = vertex[n - stride[u] - stride[v]], b = vertex[n - stride[v]], c = vertex[n], d = vertex[n - stride[u]];
          if (inside) indices.push(a, b, c, a, c, d);
          else indices.push(a, c, b, a, d, c);
        }
      }
    }
  }
  relax(positions, indices, 3);
  return { positions, indices, colors };
}

/** 격자 때문에 생긴 잔 굴곡을 편다. 당겼다가 다시 밀어(Taubin) 부피가 줄지 않게 한다 */
function relax(positions: number[], indices: number[], rounds: number) {
  const count = positions.length / 3;
  const sum = new Float64Array(count * 3), uses = new Uint16Array(count);
  for (let pass = 0; pass < rounds * 2; pass++) {
    const weight = pass % 2 ? -0.53 : 0.5;
    sum.fill(0);
    uses.fill(0);
    for (let i = 0; i < indices.length; i += 3) {
      for (let e = 0; e < 3; e++) {
        const a = indices[i + e], b = indices[i + ((e + 1) % 3)];
        for (let k = 0; k < 3; k++) {
          sum[a * 3 + k] += positions[b * 3 + k];
          sum[b * 3 + k] += positions[a * 3 + k];
        }
        uses[a]++;
        uses[b]++;
      }
    }
    for (let v = 0; v < count; v++) {
      if (!uses[v]) continue;
      for (let k = 0; k < 3; k++) positions[v * 3 + k] += (sum[v * 3 + k] / uses[v] - positions[v * 3 + k]) * weight;
    }
  }
}
