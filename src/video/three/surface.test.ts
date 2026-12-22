import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSurface } from "./surface.ts";
import type { Bone } from "./surface.ts";

const bone: Bone = { from: [0, 0, 0], to: [0, 0.3, 0], r0: 0.1, r1: 0.1, color: () => "#ff0000" };

test("곡면이 빈틈없이 닫혀 있고 바깥을 향한다", () => {
  const { positions, indices, colors } = buildSurface([[bone, { ...bone, from: [0, 0.3, 0], to: [0.2, 0.4, 0] }]]);
  assert.equal(colors.length, positions.length / 3);
  assert.ok(indices.length > 0 && indices.every((i) => i >= 0));

  const edges = new Map<string, number>();
  let volume = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const tri = indices.slice(i, i + 3);
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1));
    }
    const [a, b, c] = tri.map((v) => positions.slice(v * 3, v * 3 + 3));
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  assert.ok([...edges.values()].every((sum) => sum === 0), "모든 모서리를 양쪽 면이 한 번씩 쓴다");
  assert.ok(volume > 0.008, `바깥을 향하면 부피가 양수: ${volume}`);
});
