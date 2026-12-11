// 시드 기반 PRNG (simulation-engine.md §4)
// - Math.random 사용 금지. 같은 시드 → 항상 같은 수열.
// - 알고리즘: 시드 문자열 → cyrb128 해시 → sfc32 생성기.
// - 주의: 이 파일의 알고리즘을 바꾸면 기존 경기 재현이 깨진다.
//   변경은 시즌 종료 후 엔진 버전을 올릴 때만 한다 (rng.test.ts의 고정값 테스트가 감지).
//
// 투구별 시드 파생 방식은 확정됐다(decisions.md "시드 파생·재현").
// 여기서는 "경기 시드 + 투구 번호"로 파생하는 제안안을 deriveSeed로 제공한다.

export type Seed = string;

/** cyrb128: 문자열을 128비트(32비트 4개)로 해시. */
function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;
  readonly seed: Seed;

  constructor(seed: Seed) {
    this.seed = seed;
    [this.a, this.b, this.c, this.d] = cyrb128(seed);
    // 초기 혼합: 비슷한 시드 간 상관 제거
    for (let i = 0; i < 15; i++) this.nextUint32();
  }

  /** sfc32 한 단계. 0 ~ 2^32-1 */
  nextUint32(): number {
    this.a |= 0; this.b |= 0; this.c |= 0; this.d |= 0;
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** [0, 1) 실수 */
  next(): number {
    return this.nextUint32() / 4294967296;
  }

  /** [min, max] 정수 (양끝 포함). 편향 없는 거절 샘플링. */
  int(min: number, max: number): number {
    if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
      throw new RangeError(`잘못된 정수 범위: ${min}..${max}`);
    }
    const span = max - min + 1;
    if (span > 4294967296) throw new RangeError("범위가 너무 큽니다");
    const limit = 4294967296 - (4294967296 % span);
    let x: number;
    do x = this.nextUint32(); while (x >= limit);
    return min + (x % span);
  }

  /** [min, max) 실수 */
  float(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /** 확률 p로 true */
  chance(p: number): boolean {
    if (p < 0 || p > 1 || Number.isNaN(p)) throw new RangeError(`확률 범위 오류: ${p}`);
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError("빈 배열에서 선택할 수 없습니다");
    return items[this.int(0, items.length - 1)];
  }

  /** 가중치 선택. 가중치는 0 이상이며 합이 0보다 커야 한다. */
  weighted<T>(items: ReadonlyArray<{ value: T; weight: number }>): T {
    let total = 0;
    for (const it of items) {
      if (it.weight < 0 || Number.isNaN(it.weight)) throw new RangeError("가중치 오류");
      total += it.weight;
    }
    if (total <= 0) throw new RangeError("가중치 합이 0 이하입니다");
    let r = this.next() * total;
    for (const it of items) {
      if (r < it.weight) return it.value;
      r -= it.weight;
    }
    return items[items.length - 1].value; // 부동소수 오차 대비
  }

  /** 정규분포 (Box-Muller). 구속 같은 연속값용. */
  normal(mean = 0, stdDev = 1): number {
    const u1 = 1 - this.next(); // (0,1]
    const u2 = this.next();
    return mean + stdDev * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }
}

export function createRng(seed: Seed): Rng {
  return new Rng(seed);
}

/**
 * 하위 시드 파생. 부모 시드와 라벨/번호 조합이 같으면 항상 같은 시드가 나온다.
 * 예) deriveSeed(gameSeed, "pitch", 42)
 * 구분자 충돌을 막기 위해 각 부분의 길이를 함께 인코딩한다.
 */
export function deriveSeed(parent: Seed, ...parts: Array<string | number>): Seed {
  const encoded = parts.map((p) => {
    const s = String(p);
    return `${s.length}:${s}`;
  });
  const [a, b] = cyrb128(`${parent.length}:${parent}|${encoded.join("|")}`);
  return `${a.toString(16).padStart(8, "0")}${b.toString(16).padStart(8, "0")}`;
}
