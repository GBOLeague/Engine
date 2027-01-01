// 3D 장면 하나를 그린다. 무엇을 어떻게 보여 줄지는 scenes.ts(동작·공 경로)와 cameras.ts(구도)에 있다.
// 공의 방향·비거리·투구 위치와 화면의 글자는 기록값이고, 공이 그리는 곡선과 선수 동작은 연출이다(video-pipeline.md §3).

import { useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { ThreeCanvas } from "@remotion/three";
import { AbsoluteFill, interpolate } from "remotion";
import { Vector3 } from "three";
import type { PerspectiveCamera } from "three";
import { Batter } from "./Batter.tsx";
import { CAMERAS, INTRO } from "./cameras.ts";
import type { Clip } from "./clip.ts";
import { Crowd } from "./Crowd.tsx";
import { Figure, poseAt } from "./Figure.tsx";
import type { Uniform, V } from "./Figure.tsx";
import { GlbBatter, PLATE_Z } from "./GlbBatter.tsx";
import { GlbCatcher } from "./GlbCatcher.tsx";
import { ballInHand, GlbPitcher } from "./GlbPitcher.tsx";
import { GlbRunner } from "./GlbRunner.tsx";
import { hasBatterMotion, missTarget, RUN_SPEED } from "./glbModel.ts";
import type { BatterPlan, GlbModel } from "./glbModel.ts";
import type { Ground } from "./ground.ts";
import { Lights, Shadowed } from "./look.tsx";
import { jogPose, READY, STAND } from "./motions.ts";
import { Overlay } from "./Overlay.tsx";
import { Scoreboard } from "./Scoreboard.tsx";
import { ARRIVE, buildScene, CATCHER_Z, LANDING, RELEASE, useActionFrame } from "./scenes.ts";
import type { SceneSpec } from "./scenes.ts";
import { BASE_M, fenceRadius, MOUND_M, polar, Stadium } from "./Stadium.tsx";

const UNIFORM: Record<"away" | "home", Uniform> = {
  away: { shirt: "#2563eb", pants: "#cbd5e1", cap: "#1e3a8a" },
  home: { shirt: "#dc2626", pants: "#f8fafc", cap: "#7f1d1d" },
};
/** 외부 타자가 스윙 말고 하는 일 */
function batterPlan(clip: Clip, scene: SceneSpec): BatterPlan {
  return {
    take: !clip.swung,
    // 스윙했으면 배트를 거둔 뒤에 낙담한다
    dejectedFrom: clip.kind === "STRIKEOUT" ? ARRIVE + (clip.swung ? 45 : 30) : undefined,
    walkFrom: clip.kind === "WALK" ? scene.runFrom : undefined,
  };
}
/** 마운드 위에서 투수가 서는 높이 */
const MOUND_Y = 0.2;
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
/** 내야 4명과 외야 3명의 [방향(도), 거리(m)] */
const FIELDERS: Array<[number, number]> = [[33, 31], [14, 38], [-14, 38], [-33, 31], [-29, 85], [0, 95], [29, 85]];

function Camera({ clip, scene }: { clip: Clip; scene: SceneSpec }) {
  const frame = useActionFrame(clip.kind);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const shot = CAMERAS[scene.camera]({ frame, batSide: clip.batter.hand === "R" ? 1 : -1, ball: scene.ball, runner: scene.runner, fenceScale: scene.fenceScale });
  camera.position.copy(shot.position);
  camera.fov = shot.fov;
  camera.near = 0.1;
  camera.far = 600;
  camera.lookAt(shot.target);
  camera.updateProjectionMatrix();
  return null;
}

/** 점수에 따라 바뀌는 구장 요소: 관중과 전광판 */
function Stands({ clip, scene }: { clip: Clip; scene: SceneSpec }) {
  const frame = useActionFrame(clip.kind);
  const homeRun = clip.kind === "HOME_RUN";
  return (
    <>
      <Crowd scale={scene.fenceScale} frame={frame} cheerFrom={homeRun ? LANDING - 6 : undefined} home={clip.battingSide === "home"} />
      <Scoreboard clip={clip} scale={scene.fenceScale} scored={frame >= (homeRun ? LANDING : ARRIVE + 40)} />
    </>
  );
}

function Actors({ clip, scene, glb }: { clip: Clip; scene: SceneSpec; glb?: GlbModel }) {
  const frame = useActionFrame(clip.kind);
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
  const homeRun = clip.kind === "HOME_RUN";
  // 홈런 타구 쪽 외야수는 담장으로 물러나다 멈춘다
  const direction = clip.ball?.directionDeg ?? 0;
  const chaser = !homeRun ? -1 : direction < -15 ? 4 : direction > 15 ? 6 : 5;
  const chase = interpolate(frame, [ARRIVE + 20, LANDING - 30], [0, 1], clamp);
  // 기록된 투구 위치를 타석 그룹의 좌표로 바꾼다
  const arrived = scene.ball(ARRIVE);
  const pitched: V = [arrived.z + 0.1, arrived.y, PLATE_Z - batSide * arrived.x];
  const batterGlb = glb && hasBatterMotion(glb, clip.kind) ? glb : undefined;
  const missed = clip.kind === "SWING_MISS" || clip.kind === "STRIKEOUT";
  // 1루 방향(타석 그룹의 좌표). 외부 타자는 볼넷에서 타석부터 이어서 걸어간다
  const first = BASE_M / Math.SQRT2;
  const walkTo: V = [-first + 0.1, 0, -batSide * first - 0.85];
  const flying = homeRun && frame > ARRIVE;

  return (
    <group>
      {/* 선수는 -z를 보므로 투수는 180도 돌려 포수를 보게 한다 */}
      <group position={[0, MOUND_Y, -MOUND_M]} rotation={[0, Math.PI, 0]}>
        <group scale={[mirror, 1, 1]}>
          {glb?.pitch
            ? <GlbPitcher model={glb} frame={frame} release={RELEASE} uniform={defense} />
            : <Figure pose={poseAt(frame, scene.pitcher)} uniform={defense} glove="L" />}
        </group>
      </group>
      <group position={[0, 0, CATCHER_Z]}>
        {glb?.catch
          ? <GlbCatcher model={glb} frame={frame} mitt={scene.mitt} release={RELEASE} arrive={ARRIVE} caught={!clip.ball} uniform={defense} />
          : <Figure pose={poseAt(frame, scene.catcher)} uniform={defense} glove="mitt" gear="catcher" />}
      </group>

      {running && !(batterGlb && clip.kind === "WALK") ? (
        <group position={scene.runner(frame)} rotation={[0, -Math.PI / 4, 0]}>
          {homeRun && glb?.run
            ? <GlbRunner model={glb} elapsed={frame - scene.runFrom!} uniform={offense} />
            : <Batter pose={jogPose(frame)} uniform={offense} cell={0.022} mood={homeRun ? "joy" : "focus"} />}
        </group>
      ) : (
        <Shadowed><group scale={[batSide, 1, 1]}>
          {/* 타석: 홈플레이트를 보도록 90도 돌린다 */}
          <group position={[-0.85, 0, -0.1]} rotation={[0, -Math.PI / 2, 0]}>
            {batterGlb ? (
              <GlbBatter model={batterGlb} frame={frame} arrive={ARRIVE} ball={missed ? missTarget(pitched, PLATE_Z) : pitched}
                plan={batterPlan(clip, scene)} walkTo={walkTo} uniform={offense} />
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
        <sphereGeometry args={[flying ? interpolate(frame, [ARRIVE, ARRIVE + 10, ARRIVE + 24, LANDING], [0.065, 0.1, 0.35, 0.75], clamp) : 0.065, 12, 10]} />
        <meshBasicMaterial color="#ffffff" />
      </mesh>
      {clip.ball && frame > ARRIVE && frame < LANDING + 6 && Array.from({ length: 10 }, (_, i) => {
        const at = frame - (i + 1) * 2;
        if (at <= ARRIVE) return null;
        return (
          <mesh key={i} position={scene.ball(at)}>
            <sphereGeometry args={[(homeRun ? interpolate(at, [ARRIVE + 8, ARRIVE + 30], [0.04, 0.4], clamp) : 0.06) * (1 - i / 11), 8, 6]} />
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

/** glb를 주면 투수, 포수, 타자, 홈런 주자에 외부 모델을 쓴다. 없는 동작은 도형 선수다. ground를 주면 바닥에 결을 입힌다 */
export function ClipScene({ clip, glb, ground }: { clip: Clip; glb?: GlbModel; ground?: Ground }) {
  const inHand = useMemo(() => {
    if (!glb?.pitch) return undefined;
    // 투수 좌표를 구장 좌표로: 좌완은 좌우를 뒤집고, 180도 돌려 마운드에 세운다
    const mirror = clip.pitcher.hand === "R" ? 1 : -1;
    return ballInHand(glb, RELEASE).map((p) => new Vector3(-p.x * mirror, p.y + MOUND_Y, -p.z - MOUND_M));
  }, [glb, clip.pitcher.hand]);
  const scene = buildScene(clip, { inHand, runSpeed: clip.kind === "HOME_RUN" && glb?.run ? RUN_SPEED : undefined });
  return (
    <AbsoluteFill style={{ backgroundColor: "#7dbbe8", color: "#ffffff", fontFamily: "'Malgun Gothic', sans-serif" }}>
      <ThreeCanvas width={1280} height={720} shadows="percentage" gl={{ preserveDrawingBuffer: true, antialias: true }}>
        <color attach="background" args={["#7dbbe8"]} />
        <fog attach="fog" args={["#a9d3ef", 160, 520]} />
        <Lights batSide={clip.batter.hand === "R" ? 1 : -1} />
        <Camera clip={clip} scene={scene} />
        <Stadium scale={scene.fenceScale} ground={ground} />
        <Stands clip={clip} scene={scene} />
        <Actors clip={clip} scene={scene} glb={glb} />
      </ThreeCanvas>
      <Overlay clip={clip} />
    </AbsoluteFill>
  );
}
