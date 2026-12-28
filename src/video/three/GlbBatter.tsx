// 외부 GLB 타자의 스윙. 좌표는 Batter.tsx와 같다: 미터, +x가 오른손 쪽, 몸 정면은 -z.
// 타격 순간 배트가 기록된 투구 위치의 공에 맞도록 서는 자리·상체·팔을 보정한다(glbModel.ts).

import { useMemo } from "react";
import { Vector3 } from "three";
import { Bat } from "./Batter.tsx";
import type { Uniform, V } from "./Figure.tsx";
import { HeadHelmet, useBody } from "./GlbBody.tsx";
import { MODEL_SCALE, SwingRig } from "./glbModel.ts";
import type { GlbModel } from "./glbModel.ts";

/** 타석에서 본 홈플레이트 가운데의 z */
export const PLATE_Z = -0.85;

export function GlbBatter({ model, frame, arrive, ball, uniform }: {
  model: GlbModel; frame: number;
  /** 공이 도착하는 프레임 */
  arrive: number;
  /** 도착하는 순간 배트가 지나는 곳. 맞는 공이면 공의 위치, 헛스윙이면 missTarget이다. z는 타자에서 홈플레이트 쪽으로 -다 */
  ball: V;
  uniform: Uniform;
}) {
  const rig = useMemo(() => new SwingRig(model), [model]);
  useBody(rig, uniform, false);

  const [x, y, z] = ball;
  const aim = useMemo(() => rig.aimAt(
    new Vector3(x, y, z).divideScalar(MODEL_SCALE), new Vector3(x, y, PLATE_Z).divideScalar(MODEL_SCALE),
  ), [rig, x, y, z]);
  const { knob, tip, head } = rig.pose(frame, arrive, aim);

  return (
    <group position={aim.stand.clone().multiplyScalar(MODEL_SCALE)} scale={MODEL_SCALE}>
      <primitive object={rig.root} />
      <HeadHelmet head={head} color={uniform.cap} />
      <Bat knob={knob} tip={tip} />
    </group>
  );
}
