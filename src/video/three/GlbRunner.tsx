// 외부 GLB 타자주자. 좌표는 Figure와 같고 -z로 달린다.

import { useMemo } from "react";
import type { Uniform } from "./Figure.tsx";
import { Blob, HeadHelmet, useBody } from "./GlbBody.tsx";
import { MODEL_SCALE, RunRig } from "./glbModel.ts";
import type { GlbModel } from "./glbModel.ts";

export function GlbRunner({ model, elapsed, uniform }: { model: GlbModel; elapsed: number; uniform: Uniform }) {
  const rig = useMemo(() => new RunRig(model), [model]);
  useBody(rig, uniform, false);
  const { head } = rig.pose(elapsed);
  return (
    <group rotation={[0, -Math.PI / 2, 0]} scale={MODEL_SCALE}>
      <primitive object={rig.root} />
      <Blob />
      <HeadHelmet head={head} color={uniform.cap} />
    </group>
  );
}
