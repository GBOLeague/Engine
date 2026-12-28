// 외부 GLB 타자. 좌표는 Batter.tsx와 같다: 미터, +x가 오른손 쪽, 몸 정면은 -z, 투수는 -x 쪽.
// 휘두르면 배트가 정해진 곳을 지나도록 서는 자리·상체·팔을 보정한다(glbModel.ts).

import { useMemo } from "react";
import { Vector3 } from "three";
import { Bat } from "./Batter.tsx";
import type { Uniform, V } from "./Figure.tsx";
import { Blob, HeadHelmet, useBody } from "./GlbBody.tsx";
import { blendWeight, MODEL_SCALE, SwingRig, walkDistance } from "./glbModel.ts";
import type { BatterPlan, GlbModel } from "./glbModel.ts";

/** 타석에서 본 홈플레이트 가운데의 z */
export const PLATE_Z = -0.85;
/** 걷기 시작하고 배트를 놓기까지, 놓고 땅에 닿기까지의 프레임 수 */
const DROP_AFTER = 12;
const DROP_FRAMES = 11;
const UP = new Vector3(0, 1, 0);

export function GlbBatter({ model, frame, arrive, ball, plan, walkTo, uniform }: {
  model: GlbModel; frame: number;
  /** 공이 도착하는 프레임 */
  arrive: number;
  /** 도착하는 순간 배트가 지나는 곳. 맞는 공이면 공의 위치, 헛스윙이면 missTarget이다. z는 타자에서 홈플레이트 쪽으로 -다 */
  ball: V;
  plan: BatterPlan;
  /** 걸어가는 방향(이 그룹 좌표). plan.walkFrom과 함께 쓴다 */
  walkTo?: V;
  uniform: Uniform;
}) {
  const rig = useMemo(() => new SwingRig(model), [model]);
  useBody(rig, uniform, false);

  const [x, y, z] = ball;
  const aim = useMemo(() => (plan.take ? undefined : rig.aimAt(
    new Vector3(x, y, z).divideScalar(MODEL_SCALE), new Vector3(x, y, PLATE_Z).divideScalar(MODEL_SCALE),
  )), [rig, x, y, z, plan.take]);

  // 서거나 걷는 자리. 걷기의 정면은 -x이므로 가는 쪽으로 몸을 돌린다
  const toward = new Vector3(...(walkTo ?? [-1, 0, 0])).normalize();
  const place = (at: number) => {
    const elapsed = plan.walkFrom === undefined ? 0 : at - plan.walkFrom;
    return {
      position: toward.clone().multiplyScalar(walkDistance(elapsed) / MODEL_SCALE).add(aim?.stand ?? new Vector3()),
      yaw: Math.atan2(toward.z, -toward.x) * blendWeight(elapsed),
    };
  };

  // 볼넷: 배트를 놓은 뒤에는 그 자리에서 땅으로 떨어진다
  const dropAt = plan.walkFrom === undefined ? Infinity : plan.walkFrom + DROP_AFTER;
  let dropped: { knob: Vector3; tip: Vector3 } | null = null;
  if (frame > dropAt) {
    const hand = rig.pose(dropAt, arrive, aim, plan);
    const from = place(dropAt);
    const fall = Math.min(1, (frame - dropAt) / DROP_FRAMES) ** 2;
    const land = (p: Vector3) => {
      const start = p.clone().applyAxisAngle(UP, from.yaw).add(from.position);
      return start.setY(start.y + (0.035 - start.y) * fall);
    };
    dropped = { knob: land(hand.knob), tip: land(hand.tip) };
  }

  const { knob, tip, head } = rig.pose(frame, arrive, aim, plan);
  const { position, yaw } = place(frame);
  return (
    <group scale={MODEL_SCALE}>
      <group position={position} rotation={[0, yaw, 0]}>
        <primitive object={rig.root} />
        <HeadHelmet head={head} color={uniform.cap} />
        {!dropped && <Bat knob={knob} tip={tip} />}
        {/* 타석 둘레만 비추는 주광 그림자를 벗어난 뒤 */}
        {plan.walkFrom !== undefined && walkDistance(frame - plan.walkFrom) > 1.6 && <Blob />}
      </group>
      {dropped && <Bat knob={dropped.knob} tip={dropped.tip} />}
    </group>
  );
}
