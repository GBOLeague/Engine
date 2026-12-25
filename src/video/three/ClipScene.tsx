// 3D 장면 하나를 그린다. 무엇을 어떻게 보여 줄지는 scenes.ts(동작·공 경로)와 cameras.ts(구도)에 있다.
// 공의 방향·비거리·투구 위치와 화면의 글자는 기록값이고, 공이 그리는 곡선과 선수 동작은 연출이다(video-pipeline.md §3).

import { useThree } from "@react-three/fiber";
import { ThreeCanvas } from "@remotion/three";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import type { PerspectiveCamera } from "three";
import { Batter } from "./Batter.tsx";
import { CAMERAS, INTRO } from "./cameras.ts";
import type { Clip } from "./clip.ts";
import { Figure, poseAt } from "./Figure.tsx";
import type { Uniform } from "./Figure.tsx";
import { GlbBatter, PLATE_Z } from "./GlbBatter.tsx";
import type { GlbModel } from "./glbModel.ts";
import type { Ground } from "./ground.ts";
import { Lights, Shadowed } from "./look.tsx";
import { jogPose, READY, STAND } from "./motions.ts";
import { Overlay } from "./Overlay.tsx";
import { ARRIVE, buildScene, CATCHER_Z, LANDING } from "./scenes.ts";
import type { SceneSpec } from "./scenes.ts";
import { BASE_M, fenceRadius, MOUND_M, polar, Stadium } from "./Stadium.tsx";

const UNIFORM: Record<"away" | "home", Uniform> = {
  away: { shirt: "#2563eb", pants: "#cbd5e1", cap: "#1e3a8a" },
  home: { shirt: "#dc2626", pants: "#f8fafc", cap: "#7f1d1d" },
};
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
/** 내야 4명과 외야 3명의 [방향(도), 거리(m)] */
const FIELDERS: Array<[number, number]> = [[33, 31], [14, 38], [-14, 38], [-33, 31], [-29, 85], [0, 95], [29, 85]];

function Camera({ clip, scene }: { clip: Clip; scene: SceneSpec }) {
  const frame = useCurrentFrame();
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const shot = CAMERAS[scene.camera]({ frame, batSide: clip.batter.hand === "R" ? 1 : -1, ball: scene.ball });
  camera.position.copy(shot.position);
  camera.fov = shot.fov;
  camera.near = 0.1;
  camera.far = 600;
  camera.lookAt(shot.target);
  camera.updateProjectionMatrix();
  return null;
}

function Actors({ clip, scene, glb }: { clip: Clip; scene: SceneSpec; glb?: GlbModel }) {
  const frame = useCurrentFrame();
  const offense = UNIFORM[clip.battingSide];
  const defense = UNIFORM[clip.battingSide === "away" ? "home" : "away"];
  const mirror = clip.pitcher.hand === "R" ? 1 : -1;
  const batSide = clip.batter.hand === "R" ? 1 : -1;
  const batter = poseAt(frame, scene.batter);
  // 삼진을 당하면 투수를 보던 고개를 거둔다
  const watch = clip.kind === "STRIKEOUT" ? interpolate(frame, [ARRIVE + 45, ARRIVE + 70], [1, 0], clamp) : 1;
  // 표정: 스윙하는 순간에는 힘을 주고, 삼진 뒤에는 낙담한다
  const mood = clip.kind === "STRIKEOUT" && frame > ARRIVE + 40 ? "down"
    : clip.swung && frame >= ARRIVE - 8 && frame < ARRIVE + 30 ? "effort" : "focus";
  const running = scene.runFrom !== undefined && frame >= scene.runFrom;
  // 타자주자: 1루 쪽으로 뛴다
  const run = scene.runFrom === undefined ? 0 : interpolate(frame, [scene.runFrom, scene.frames], [0, clip.kind === "WALK" ? 0.55 : 0.95], clamp);
  const first = BASE_M / Math.SQRT2;
  const homeRun = clip.kind === "HOME_RUN";
  // 홈런 타구 쪽 외야수는 담장으로 물러나다 멈춘다
  const direction = clip.ball?.directionDeg ?? 0;
  const chaser = !homeRun ? -1 : direction < -15 ? 4 : direction > 15 ? 6 : 5;
  const chase = interpolate(frame, [ARRIVE + 20, LANDING - 30], [0, 1], clamp);
  const contact = scene.ball(ARRIVE);
  const flying = homeRun && frame > ARRIVE;

  return (
    <group>
      {/* 선수는 -z를 보므로 투수는 180도 돌려 포수를 보게 한다 */}
      <group position={[0, 0.2, -MOUND_M]} rotation={[0, Math.PI, 0]}>
        <group scale={[mirror, 1, 1]}><Figure pose={poseAt(frame, scene.pitcher)} uniform={defense} glove="L" /></group>
      </group>
      <group position={[0, 0, CATCHER_Z]}>
        <Figure pose={poseAt(frame, scene.catcher)} uniform={defense} glove="mitt" gear="catcher" />
      </group>

      {running ? (
        <group position={[-batSide * 0.8 + (first + batSide * 0.8) * run, 0, -first * run]} rotation={[0, -Math.PI / 4, 0]}>
          <Batter pose={jogPose(frame)} uniform={offense} cell={0.022} mood={homeRun ? "joy" : "focus"} />
        </group>
      ) : (
        <Shadowed><group scale={[batSide, 1, 1]}>
          {/* 타석: 홈플레이트를 보도록 90도 돌린다 */}
          <group position={[-0.85, 0, -0.1]} rotation={[0, -Math.PI / 2, 0]}>
            {glb && homeRun ? (
              // 스윙 동작만 있어 홈런에만 쓴다. 기록된 투구 위치를 이 그룹 좌표로 바꿔 넘긴다
              <GlbBatter model={glb} frame={frame} arrive={ARRIVE} ball={[contact.z + 0.1, contact.y, PLATE_Z - batSide * contact.x]} uniform={offense} />
            ) : (
              <Batter pose={batter} uniform={offense} bat={batter} watch={watch} mood={mood} cell={homeRun && frame < INTRO ? 0.011 : undefined} blob={false} />
            )}
          </group>
        </group></Shadowed>
      )}

      {FIELDERS.map(([deg, r], i) => {
        const back = i === chaser ? chase : 0;
        const [x, , z] = polar(deg + (direction - deg) * back * 0.7, r + (fenceRadius(deg, 1) - 8 - r) * back);
        return (
          <group key={i} position={[x, 0, z]} rotation={[0, Math.atan2(x, z), 0]}>
            <Figure pose={homeRun && frame >= ARRIVE + 20 ? STAND : READY} uniform={defense} glove="L" />
          </group>
        );
      })}

      <mesh position={scene.ball(frame)}>
        {/* 멀어져도 보이도록 실제보다 크게 그린다 */}
        <sphereGeometry args={[flying ? interpolate(frame, [ARRIVE, LANDING], [0.16, 0.75], clamp) : 0.065, 12, 10]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      {clip.ball && frame > ARRIVE && frame < LANDING + 6 && Array.from({ length: 10 }, (_, i) => {
        const at = frame - (i + 1) * 2;
        if (at <= ARRIVE) return null;
        return (
          <mesh key={i} position={scene.ball(at)}>
            <sphereGeometry args={[(homeRun ? 0.4 : 0.06) * (1 - i / 11), 8, 6]} />
            <meshBasicMaterial color="#fde047" transparent opacity={0.6 * (1 - i / 10)} />
          </mesh>
        );
      })}
      {/* 홈런이 떨어지는 순간의 반짝임 */}
      {homeRun && frame >= LANDING && frame < LANDING + 24 && (
        <mesh position={scene.ball(frame)}>
          <sphereGeometry args={[interpolate(frame, [LANDING, LANDING + 24], [0.8, 4], clamp), 16, 12]} />
          <meshBasicMaterial color="#fde047" transparent opacity={interpolate(frame, [LANDING, LANDING + 24], [0.7, 0], clamp)} />
        </mesh>
      )}
    </group>
  );
}

/** glb를 주면 홈런 스윙에 외부 모델을 쓴다(시험). 없으면 지금 타자다. ground를 주면 바닥에 결을 입힌다 */
export function ClipScene({ clip, glb, ground }: { clip: Clip; glb?: GlbModel; ground?: Ground }) {
  const scene = buildScene(clip);
  return (
    <AbsoluteFill style={{ backgroundColor: "#7dbbe8", color: "#ffffff", fontFamily: "'Malgun Gothic', sans-serif" }}>
      <ThreeCanvas width={1280} height={720} shadows="percentage" gl={{ preserveDrawingBuffer: true, antialias: true }}>
        <color attach="background" args={["#7dbbe8"]} />
        <fog attach="fog" args={["#a9d3ef", 160, 520]} />
        <Lights batSide={clip.batter.hand === "R" ? 1 : -1} />
        <Camera clip={clip} scene={scene} />
        <Stadium scale={scene.fenceScale} ground={ground} />
        <Actors clip={clip} scene={scene} glb={glb} />
      </ThreeCanvas>
      <Overlay clip={clip} />
    </AbsoluteFill>
  );
}
