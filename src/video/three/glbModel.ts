// 외부에서 만든 선수 GLB(video-pipeline.md §8.3)를 읽고 스윙·투구·달리기 자세를 계산한다.
// 원본은 저장소와 public/에 두지 않는다. 관리자가 고른 파일을 브라우저 안에서만 읽는다.

import { AnimationMixer, Matrix4, Mesh, Object3D, Quaternion, SkinnedMesh, Vector3 } from "three";
import type { AnimationClip } from "three";
import type { ClipKind } from "./clip.ts";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

export interface GlbModel {
  fileName: string;
  scene: Object3D;
  swing: AnimationClip;
  /** 아래 동작은 없을 수 있다(이전 파일). 없으면 그 동작이 필요한 장면은 도형 선수를 쓴다 */
  pitch?: AnimationClip;
  run?: AnimationClip;
  /** 타석 대기. 첫 자세가 스윙의 첫 자세와 같다 */
  idle?: AnimationClip;
  /** 삼진 뒤 낙담 */
  dejected?: AnimationClip;
  /** 제자리 걷기 */
  walk?: AnimationClip;
  /** 포수. 앉아 기다리다가 일어나 받아 던지고 다시 앉는다 */
  catch?: AnimationClip;
}

const OPTIONAL = { pitch: "투구", run: "달리기", idle: "대기", dejected: "삼진 뒤", walk: "걷기", catch: "포수" } as const;

/** 파일에 없는 동작의 이름 */
export const missingMotions = (model: GlbModel): string[] =>
  (Object.keys(OPTIONAL) as Array<keyof typeof OPTIONAL>).filter((k) => !model[k]).map((k) => OPTIONAL[k]);

/** 이 장면의 타자를 외부 모델로 그릴 수 있는지 */
export function hasBatterMotion(model: GlbModel, kind: ClipKind): boolean {
  switch (kind) {
    case "SWING_MISS": case "FOUL": case "HOME_RUN": return true;
    case "BALL": case "CALLED_STRIKE": return !!model.idle;
    case "STRIKEOUT": return !!model.idle && !!model.dejected;
    case "WALK": return !!model.idle && !!model.walk;
  }
}

const FPS = 30;
/** 배트가 홈플레이트를 가로지르는 동작 프레임. 손가락 뼈로 잰 배트 방향이 플레이트를 향하는 때다 */
export const CONTACT_FRAME = 43;
const FIRST_FRAME = 1;
/** 스윙 뒤 느려지기 시작하는 프레임과 멈추는 프레임. 원본은 그 뒤 홈플레이트로 걸어 들어간다 */
const SETTLE_FROM = 76;
const SETTLE_AT = 92;
/** 투수가 공을 놓는 동작 프레임. 손이 머리 앞으로 나와 내려가기 시작하는 때다 */
export const RELEASE_FRAME = 61;
/** 달리기 한 주기(두 걸음)의 동작 프레임 수. 처음과 끝 자세가 같다 */
const RUN_CYCLE = 25;
/** 대기와 걷기 한 주기의 동작 프레임 수. 처음과 끝 자세가 같다 */
const IDLE_CYCLE = 45;
const WALK_CYCLE = 31;
/** 포수가 앉아 있는 구간: 다시 앉은 프레임부터, 끝과 처음이 이어져, 일어나기 전까지 */
const CROUCH_FROM = 222;
const CROUCH_LENGTH = 80;
const CATCH_CYCLE = 275;
/** 다른 동작으로 넘어가며 섞는 프레임 수 */
export const BLEND = 20;
/** 원본보다 빠르게 재생하는 비율 */
const RUN_RATE = 1.3;
/** 지금 타자와 비슷한 키가 되게 키운다 (원본은 모자를 빼고 약 1.68m) */
export const MODEL_SCALE = 1.07;
/** 발이 땅에서 미끄러지지 않는 이동 속도(m/초). 디딘 발이 원본에서 초당 2.25m 뒤로 간다 */
export const RUN_SPEED = 2.25 * MODEL_SCALE * RUN_RATE;
/** 걷는 속도(m/초). 원본이 31프레임에 1.585m 나아간다 */
export const WALK_SPEED = (1.585 / WALK_CYCLE) * FPS * MODEL_SCALE;
/** 배트 길이(m, 모델 좌표)와 왼손이 잡는 위치 */
const BAT_LENGTH = 0.79;
const GRIP = 0.075;
/** 공이 맞는 곳: 손잡이 끝에서의 비율 */
const SWEET_SPOT = 0.8;

const MATERIALS = ["skin", "eyes", "hair", "shirt", "pants", "shoes", "cap"];
const ARMS = [["LeftArm", "LeftForeArm", "LeftHand"], ["RightArm", "RightForeArm", "RightHand"]] as const;
const BONES = ["Head", "LeftHandIndex1", "LeftHandPinky1", "LeftHandMiddle1", "LeftHandMiddle3", "Spine", ...ARMS.flat()];
const PITCH_BONES = ["RightHandMiddle1", "RightHandMiddle3"];
const CATCH_BONES = ["Spine1", "Spine2", "LeftLeg", "RightLeg"];
/** 미트 안에서 공이 멈추는 곳(미트 자리 좌표) */
export const MITT_POCKET = new Vector3(0, 0.055, -0.06);
/** 손끝을 위로 두는 높이와 아래로 다 돌리는 높이(m, 모델 좌표), 다 돌린 각도 */
const MITT_UP = 0.72;
const MITT_DOWN = 0.25;
const MITT_TURN = 2.4;
/** 보정이 바꾸는 관절 */
const AIMED = ["Spine", ...ARMS.flat()];
/** 팔 보정이 걸리는 동작 프레임: 시작, 타격, 끝. 끝은 오른손이 배트를 놓은 뒤다 */
const AIM_FROM = 35;
const AIM_TO = 50;
/** 공의 높낮이 가운데 손을 올리고 내려 맞추는 몫. 나머지는 배트를 기울여 맞춘다 */
const HAND_SHARE = 0.35;
/** 배트를 기울이는 범위(라디안, 위가 +). 넘는 만큼은 손 높이로 맞춘다 */
const TILT_MIN = -1.05;
const TILT_MAX = 0.25;
/** 투구가 가운데에서 벗어난 만큼을 서는 자리로 맞추는 몫. 나머지는 팔과 상체로 맞춘다 */
const STAND_SHARE = 0.6;
/** 팔이 모자랄 때 상체를 기울이는 한도(라디안) */
const LEAN_MAX = 0.75;
/** 헛스윙에서 배트가 공의 위나 아래로 비켜 가는 거리(m) */
const MISS_GAP = 0.24;
/** 헛스윙 때 배트가 따라가는 좌우 한도(m). 크게 빠진 공까지 몸을 옮기지 않는다 */
const CHASE_MAX = 0.35;
const boneName = (name: string) => `mixamorig${name}`;

/** 필요한 동작·재질·뼈가 없으면 무엇이 없는지 알린다 */
export function checkModel(fileName: string, scene: Object3D, animations: AnimationClip[]): GlbModel {
  const found = new Set<string>();
  scene.traverse((o) => {
    if (o instanceof SkinnedMesh) for (const m of [o.material].flat()) found.add(m.name);
  });
  const clip = (name: string) => animations.find((a) => a.name === name);
  const swing = clip("swing"), pitch = clip("pitch"), run = clip("run"), crouch = clip("catch");
  const missing = [
    ...(swing ? [] : ["동작 swing"]),
    ...MATERIALS.filter((m) => !found.has(m)).map((m) => `재질 ${m}`),
    ...[...BONES, ...(pitch ? PITCH_BONES : []), ...(crouch ? CATCH_BONES : [])].filter((b) => !scene.getObjectByName(boneName(b))).map((b) => `뼈 ${b}`),
  ];
  if (!swing || missing.length) throw new Error(`선수 GLB에 필요한 항목이 없습니다: ${missing.join(", ")}`);
  return { fileName, scene, swing, pitch, run, idle: clip("idle"), dejected: clip("dejected"), walk: clip("walk"), catch: crouch };
}

export async function loadGlbModel(file: File): Promise<GlbModel> {
  const { scene, animations } = await new GLTFLoader().parseAsync(await file.arrayBuffer(), "");
  return checkModel(file.name, scene, animations);
}

/** 동작 시각(초)을 동작 안으로 제한한다. 끝에 닿으면 재생이 멈춘 상태가 되어 되감을 수 없으므로 조금 앞에서 멈춘다 */
const within = (time: number, duration: number) => Math.min(duration - 0.001, Math.max(FIRST_FRAME / FPS, time));

/** 장면 프레임을 동작 시각(초)으로 바꾼다. 공이 도착하는 `arrive`에 배트가 지나고, 스윙 뒤에는 선 자세로 천천히 멈춘다 */
export function swingTime(frame: number, arrive: number, duration: number): number {
  const at = CONTACT_FRAME + frame - arrive;
  const room = SETTLE_AT - SETTLE_FROM;
  const settled = at <= SETTLE_FROM ? at : SETTLE_FROM + room * (1 - Math.exp((SETTLE_FROM - at) / room));
  return within(settled / FPS, duration);
}

/** 장면의 `release` 프레임에 공을 놓는다. 동작이 끝나면 마지막 자세로 선다 */
export function pitchTime(frame: number, release: number, duration: number): number {
  return within((RELEASE_FRAME + frame - release) / FPS, duration);
}

/** 달리기 시작부터 지난 프레임을 되풀이되는 동작 시각(초)으로 바꾼다 */
export function runTime(elapsed: number): number {
  return (FIRST_FRAME + ((Math.max(0, elapsed) * RUN_RATE) % RUN_CYCLE)) / FPS;
}

/** 되풀이되는 동작의 시각(초). `elapsed`가 0이면 첫 자세이고 음수도 된다 */
const looped = (elapsed: number, cycle: number) => (FIRST_FRAME + ((elapsed % cycle) + cycle) % cycle) / FPS;

/** 포수의 앉은 구간을 앞뒤로 오가는 동작 시각(초). 양 끝에서 천천히 돌아선다 */
export function crouchTime(frame: number): number {
  const at = CROUCH_FROM + (CROUCH_LENGTH * (1 - Math.cos((Math.PI * frame) / CROUCH_LENGTH))) / 2;
  return (FIRST_FRAME + ((at - FIRST_FRAME) % CATCH_CYCLE)) / FPS;
}

/** 다른 동작으로 넘어간 정도(0~1) */
export function blendWeight(elapsed: number): number {
  const c = Math.min(1, Math.max(0, elapsed / BLEND));
  return c * c * (3 - 2 * c);
}

/** 걷기 시작부터 지난 프레임에 나아간 거리(m). 섞는 동안 천천히 빨라진다 */
export function walkDistance(elapsed: number): number {
  const e = Math.max(0, elapsed);
  return (WALK_SPEED / FPS) * (e < BLEND ? (e * e) / (2 * BLEND) : e - BLEND / 2);
}

/** 동작 프레임별 팔 보정의 세기(0~1). 타격 순간에만 1이고 앞뒤로 부드럽게 사라진다 */
export function aimWeight(motionFrame: number): number {
  const t = motionFrame <= CONTACT_FRAME
    ? (motionFrame - AIM_FROM) / (CONTACT_FRAME - AIM_FROM)
    : (AIM_TO - motionFrame) / (AIM_TO - CONTACT_FRAME);
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/**
 * 헛스윙 때 배트가 지나갈 곳(타석 기준, 미터). 낮은 공은 위로, 높은 공은 아래로 비켜 휘두른다.
 * 공의 위치는 기록값이라 옮기지 않는다.
 */
export function missTarget([x, y, z]: [number, number, number], plateZ: number): [number, number, number] {
  const side = Math.min(CHASE_MAX, Math.max(-CHASE_MAX, z - plateZ));
  const height = y < 0.9 ? Math.max(0.55, y + MISS_GAP) : Math.min(1.1, y - MISS_GAP);
  return [x, height, plateZ + side];
}

/** 타격 순간의 보정(모델 좌표). 두 손과 배트를 손잡이 끝을 중심으로 돌린 뒤 옮긴다 */
export interface Aim {
  rotation: Quaternion;
  shift: Vector3;
  /** 타자가 서는 자리. 동작 내내 그대로다 */
  stand: Vector3;
}

export interface SwingPose {
  knob: Vector3;
  tip: Vector3;
  /** 원본 자세(바인드) 좌표를 지금 머리 위치로 옮기는 행렬. 헬멧을 붙일 때 쓴다 */
  head: Matrix4;
}

/** 스윙 말고 타자가 하는 일 */
export interface BatterPlan {
  /** 휘두르지 않고 지켜본다 */
  take?: boolean;
  /** 낙담하기 시작하는 프레임 */
  dejectedFrom?: number;
  /** 걷기 시작하는 프레임 */
  walkFrom?: number;
}

/** 손목을 옮길 곳과 손의 회전(모델 좌표) */
interface ArmGoal {
  arm: (typeof ARMS)[number];
  at: Vector3;
  turn: Quaternion;
}

type Layer = [clip: AnimationClip, time: number, weight: number];

/** 장면마다 따로 움직이는 복사본. 도형은 원본과 함께 쓴다 */
export class BodyRig {
  readonly root: Object3D;
  readonly meshes: SkinnedMesh[] = [];
  protected readonly bones: Record<string, Object3D>;
  protected readonly duration: number;
  private readonly clip: AnimationClip;
  private readonly used = new Set<AnimationClip>();
  private readonly mixer: AnimationMixer;
  /** 직접 바꾸기 전 관절의 회전. mixer는 값이 그대로면 다시 쓰지 않으므로 직접 되돌린다 */
  private readonly before = new Map<Object3D, Quaternion>();

  constructor(model: GlbModel, clip: AnimationClip) {
    this.root = clone(model.scene);
    this.root.traverse((o) => {
      if (o instanceof Mesh) o.frustumCulled = false; // 뼈로 움직인 뒤의 크기를 three가 알지 못한다
      if (o instanceof SkinnedMesh) this.meshes.push(o);
    });
    this.bones = Object.fromEntries([...BONES, ...PITCH_BONES, ...CATCH_BONES].map((b) => [b, this.root.getObjectByName(boneName(b))!]));
    this.mixer = new AnimationMixer(this.root);
    this.clip = clip;
    this.duration = clip.duration;
  }

  /** 동작을 무게대로 섞은 자세로 바꾼다. 무게의 합은 1이다 */
  protected blend(layers: Layer[]) {
    for (const [bone, q] of this.before) bone.quaternion.copy(q);
    for (const [clip] of layers) this.used.add(clip);
    for (const clip of this.used) {
      const layer = layers.find(([c]) => c === clip);
      const action = this.mixer.clipAction(clip).play().setEffectiveWeight(layer?.[2] ?? 0);
      if (layer) action.time = layer[1];
    }
    this.mixer.update(0);
    this.root.updateMatrixWorld(true);
  }

  /** 직접 바꿀 관절의 지금 회전을 기억한다. 다음 자세를 만들 때 되돌린다 */
  protected remember(bones: Object3D[]) {
    for (const bone of bones) this.before.set(bone, bone.quaternion.clone());
  }

  /** 기억한 회전에서 지금 회전까지 `weight`만큼만 바꾼다 */
  protected soften(weight: number) {
    for (const [bone, q] of this.before) bone.quaternion.copy(q.clone().slerp(bone.quaternion, weight));
    this.root.updateMatrixWorld(true);
  }

  protected play(time: number) {
    this.blend([[this.clip, time, 1]]);
  }

  protected at(bone: string): Vector3 {
    // worldToLocal은 부모 행렬만 새로 고쳐 뼈와 어긋나므로, play에서 갱신한 행렬만 쓴다
    return new Vector3().setFromMatrixPosition(this.bones[bone].matrixWorld).applyMatrix4(this.root.matrixWorld.clone().invert());
  }

  /** 원본 자세(바인드) 좌표를 지금 뼈 위치로 옮기는 행렬. 헬멧과 보호대를 붙일 때 쓴다 */
  protected follow(name: string): Matrix4 {
    const bone = this.bones[name];
    const { skeleton } = this.meshes[0];
    return this.root.matrixWorld.clone().invert().multiply(bone.matrixWorld).multiply(skeleton.boneInverses[skeleton.bones.findIndex((b) => b === bone)]);
  }

  protected head(): Matrix4 {
    return this.follow("Head");
  }

  /** 왼손 글러브 자리: +y 손가락 쪽, +x 엄지 쪽, -z 손바닥 쪽 */
  protected glove(): Matrix4 {
    const palm = this.at("LeftHandMiddle1");
    const y = palm.clone().sub(this.at("LeftHand")).normalize();
    const x = this.at("LeftHandIndex1").sub(this.at("LeftHandPinky1"));
    x.addScaledVector(y, -x.dot(y)).normalize();
    return new Matrix4().makeBasis(x, y, x.clone().cross(y)).setPosition(palm);
  }

  /** 모델 좌표에서 본 회전. 좌타는 바깥에서 좌우를 뒤집으므로 matrixWorld로 구하지 않는다 */
  protected turn(bone: Object3D): Quaternion {
    const q = new Quaternion();
    for (let o: Object3D | null = bone; o && o !== this.root; o = o.parent) q.premultiply(o.quaternion);
    return q;
  }

  private setTurn(bone: Object3D, turn: Quaternion) {
    bone.quaternion.copy(this.turn(bone.parent!).invert().multiply(turn));
    bone.updateMatrixWorld(true);
  }

  /** 손목을 목표로 옮기고 어깨·팔꿈치를 맞춘다. 팔꿈치는 원래 굽은 쪽으로 굽힌다 */
  protected reach(goals: ArmGoal[]) {
    this.lean(goals);
    for (const { arm: [upper, lower, hand], at: target, turn } of goals) {
      const shoulder = this.at(upper), elbow = this.at(lower), wrist = this.at(hand);

      const a = elbow.distanceTo(shoulder), b = wrist.distanceTo(elbow);
      const line = target.clone().sub(shoulder);
      const d = Math.min(a + b - 0.001, Math.max(Math.abs(a - b) + 0.001, line.length()));
      line.normalize();
      const along = (a * a + d * d - b * b) / (2 * d);
      const bend = elbow.clone().sub(shoulder);
      bend.addScaledVector(line, -bend.dot(line)).normalize();
      const nextElbow = shoulder.clone().addScaledVector(line, along).addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)));
      const nextWrist = shoulder.clone().addScaledVector(line, d);

      const swing = (bone: Object3D, from: Vector3, to: Vector3) =>
        this.setTurn(bone, new Quaternion().setFromUnitVectors(from.normalize(), to.normalize()).multiply(this.turn(bone)));
      swing(this.bones[upper], elbow.clone().sub(shoulder), nextElbow.clone().sub(shoulder));
      swing(this.bones[lower], this.at(hand).sub(nextElbow), nextWrist.sub(nextElbow));
      this.setTurn(this.bones[hand], turn);
    }
  }

  /** 팔 길이가 모자란 만큼 허리를 굽혀 어깨를 손 쪽으로 가져간다 */
  private lean(goals: ArmGoal[]) {
    const spine = this.bones.Spine;
    const start = this.turn(spine);
    for (let i = 0; i < 8; i++) {
      let short = 0;
      let from = new Vector3(), to = new Vector3();
      for (const { arm: [upper, lower, hand], at: goal } of goals) {
        const shoulder = this.at(upper), elbow = this.at(lower);
        const length = shoulder.distanceTo(elbow) + elbow.distanceTo(this.at(hand)) - 0.002;
        const line = goal.clone().sub(shoulder);
        if (line.length() - length <= short) continue;
        short = line.length() - length;
        from = shoulder;
        to = shoulder.clone().addScaledVector(line.normalize(), short);
      }
      if (short < 0.0005) return;
      const pivot = this.at("Spine");
      const step = new Quaternion().setFromUnitVectors(from.sub(pivot).normalize(), to.sub(pivot).normalize());
      const next = step.multiply(this.turn(spine));
      const angle = start.angleTo(next);
      this.setTurn(spine, angle > LEAN_MAX ? start.clone().slerp(next, LEAN_MAX / angle) : next);
    }
  }

  /** GPU 자원만 놓는다. React가 정리한 뒤 같은 rig를 다시 쓸 수 있으므로 동작은 멈추지 않는다 */
  dispose() {
    for (const m of this.meshes) m.skeleton.dispose();
  }
}

/** 투수. 좌표는 모델 좌표이고 -x가 홈플레이트 쪽이다(우완 기준) */
export class PitchRig extends BodyRig {
  constructor(model: GlbModel) {
    if (!model.pitch) throw new Error("선수 GLB에 투구 동작이 없습니다");
    super(model, model.pitch);
  }

  /** 던지는 손의 공 위치와, 왼손 글러브 자리(+y 손가락 쪽, +x 엄지 쪽)를 돌려준다 */
  pose(frame: number, release: number): { ball: Vector3; glove: Matrix4 } {
    this.play(pitchTime(frame, release, this.duration));
    return {
      ball: this.at("RightHandMiddle1").lerp(this.at("RightHandMiddle3"), 0.5),
      glove: this.glove(),
    };
  }
}

/** 제자리 달리기. 모델 좌표의 -x로 달린다. 이동은 장면이 RUN_SPEED로 한다 */
export class RunRig extends BodyRig {
  constructor(model: GlbModel) {
    if (!model.run) throw new Error("선수 GLB에 달리기 동작이 없습니다");
    super(model, model.run);
  }

  pose(elapsed: number): { head: Matrix4 } {
    this.play(runTime(elapsed));
    return { head: this.head() };
  }
}

export interface CatchPose {
  /** 원본 자세(바인드) 좌표를 지금 위치로 옮기는 행렬 */
  head: Matrix4;
  /** 가슴과 배. 허리를 굽히면 따로 움직인다 */
  chest: Matrix4;
  belly: Matrix4;
  shins: Matrix4[];
  /** 미트 자리: +y 손가락 쪽, +x 엄지 쪽, -z 손바닥 쪽 */
  mitt: Matrix4;
}

/** 손가락이 향하는 각도(라디안, 0이 위, +가 왼쪽). 낮은 공은 손끝을 내려 받는다 */
function mittAngle(height: number): number {
  const t = Math.min(1, Math.max(0, (MITT_UP - height) / (MITT_UP - MITT_DOWN)));
  return t * t * (3 - 2 * t) * MITT_TURN;
}

/** 앉은 포수. 모델 좌표의 -x가 투수 쪽이고 왼손(+z 쪽)에 미트를 낀다 */
export class CatchRig extends BodyRig {
  constructor(model: GlbModel) {
    if (!model.catch) throw new Error("선수 GLB에 포수 동작이 없습니다");
    super(model, model.catch);
  }

  /** 공이 들어올 `target`(모델 좌표)에 미트를 댄다. `weight`가 0이면 원래 동작이다 */
  pose(frame: number, target: Vector3, weight = 1): CatchPose {
    this.play(crouchTime(frame));
    this.remember(["Spine", ...ARMS[0]].map((name) => this.bones[name]));
    if (weight > 0) {
      const now = this.glove();
      const angle = mittAngle(target.y);
      // 손바닥은 투수를 보고, 손가락은 위(높은 공)나 왼쪽 아래(낮은 공)를 본다
      const y = new Vector3(0, Math.cos(angle), Math.sin(angle)), z = new Vector3(1, 0, 0);
      const wanted = new Matrix4().makeBasis(y.clone().cross(z), y, z);
      const rotation = new Quaternion().setFromRotationMatrix(wanted).multiply(new Quaternion().setFromRotationMatrix(now).invert());
      const offset = MITT_POCKET.clone().applyMatrix4(now).sub(this.at("LeftHand")).applyQuaternion(rotation);
      this.reach([{ arm: ARMS[0], at: target.clone().sub(offset), turn: rotation.multiply(this.turn(this.bones.LeftHand)) }]);
      if (weight < 1) this.soften(weight);
    }
    return { head: this.head(), chest: this.follow("Spine2"), belly: this.follow("Spine1"), shins: [this.follow("LeftLeg"), this.follow("RightLeg")], mitt: this.glove() };
  }
}

export class SwingRig extends BodyRig {
  /** 배트를 쥔 왼손 손가락의 회전. 배트가 없는 동작에서도 손을 쥐게 한다 */
  private readonly grip = new Map<Object3D, Quaternion>();

  private readonly model: GlbModel;

  constructor(model: GlbModel) {
    super(model, model.swing);
    this.model = model;
    this.play(FIRST_FRAME / FPS);
    const { LeftHand } = this.bones;
    LeftHand.traverse((o) => { if (o !== LeftHand) this.grip.set(o, o.quaternion.clone()); });
  }

  /** 지금 프레임의 바탕 동작(대기나 스윙)과 그 위에 섞을 동작 */
  private layers(frame: number, arrive: number, plan: BatterPlan): Layer[] {
    const { swing, idle, dejected, walk } = this.model;
    // 대기는 스윙이 시작되는 때에 첫 자세로 돌아오게 거꾸로 맞춘다
    const started = CONTACT_FRAME + frame - arrive - FIRST_FRAME;
    const base: Layer = idle && (plan.take || started < 0)
      ? [idle, looped(started, IDLE_CYCLE), 1]
      : [swing, swingTime(frame, arrive, this.duration), 1];
    const over = (clip: AnimationClip, from: number, time: number): Layer[] => {
      const weight = blendWeight(frame - from);
      return [[base[0], base[1], 1 - weight], [clip, time, weight]];
    };
    if (dejected && plan.dejectedFrom !== undefined && frame > plan.dejectedFrom) {
      return over(dejected, plan.dejectedFrom, within((FIRST_FRAME + frame - plan.dejectedFrom) / FPS, dejected.duration));
    }
    if (walk && plan.walkFrom !== undefined && frame > plan.walkFrom) {
      return over(walk, plan.walkFrom, looped(frame - plan.walkFrom, WALK_CYCLE));
    }
    return [base];
  }

  /** 자세를 바꾸고 배트·머리 위치를 모델 좌표로 돌려준다. 같은 프레임이면 언제나 같은 값이다 */
  pose(frame: number, arrive: number, aim?: Aim, plan: BatterPlan = {}): SwingPose {
    this.blend(this.layers(frame, arrive, plan));
    this.remember([...AIMED.map((name) => this.bones[name]), ...this.grip.keys()]);
    if (plan.dejectedFrom !== undefined || plan.walkFrom !== undefined) {
      for (const [bone, q] of this.grip) bone.quaternion.copy(q);
      this.bones.LeftHand.updateMatrixWorld(true);
    }
    const weight = aim && !plan.take ? aimWeight(swingTime(frame, arrive, this.duration) * FPS) : 0;
    if (aim && weight > 0) this.moveArms(aim, weight);
    return this.read();
  }

  /** 두 손을 배트와 함께 옮긴다 */
  private moveArms(aim: Aim, weight: number) {
    const { knob } = this.read();
    const rotation = new Quaternion().slerp(aim.rotation, weight);
    const shift = aim.shift.clone().multiplyScalar(weight);
    const goals = ARMS.map((arm) => ({
      arm,
      turn: rotation.clone().multiply(this.turn(this.bones[arm[2]])),
      at: this.at(arm[2]).sub(knob).applyQuaternion(rotation).add(knob).add(shift),
    }));
    this.reach(goals);
  }

  private read(): SwingPose {
    const at = (bone: string) => this.at(bone);
    // 왼손은 스윙 내내 배트를 놓지 않는다. 새끼손가락에서 집게손가락 쪽이 배트 끝 방향이다
    const axis = at("LeftHandIndex1").sub(at("LeftHandPinky1")).normalize();
    const palm = at("LeftHandMiddle1").lerp(at("LeftHandMiddle3"), 0.5);
    const knob = palm.addScaledVector(axis, -GRIP);
    return {
      knob,
      tip: knob.clone().addScaledVector(axis, BAT_LENGTH),
      head: this.head(),
    };
  }

  /** 타격 순간 공이 맞는 배트 위치(모델 좌표) */
  sweetSpot(aim?: Aim): Vector3 {
    const { knob, tip } = this.pose(0, 0, aim);
    return knob.lerp(tip, SWEET_SPOT);
  }

  /**
   * 타격 순간 배트가 `ball`에 맞게 하는 보정. `middle`은 같은 깊이의 홈플레이트 가운데다(모두 타석 기준 모델 좌표).
   * 높이는 배트 기울기와 손으로, 좌우는 서는 자리와 팔로 나눠 맞춘다.
   */
  aimAt(ball: Vector3, middle: Vector3): Aim {
    const { knob, tip } = this.pose(0, 0);
    const axis = tip.clone().sub(knob).normalize();
    const reach = BAT_LENGTH * SWEET_SPOT;
    const hands = knob.y + (ball.y - knob.y - axis.y * reach) * HAND_SHARE;
    const tilt = Math.min(TILT_MAX, Math.max(TILT_MIN, Math.asin(Math.min(1, Math.max(-1, (ball.y - hands) / reach)))));
    const aimed = axis.clone().setY(0).normalize().multiplyScalar(Math.cos(tilt)).setY(Math.sin(tilt));
    const move = ball.clone().addScaledVector(aimed, -reach).sub(knob);
    const reaching = ball.clone().sub(middle).setY(0).multiplyScalar(1 - STAND_SHARE);
    const stand = move.clone().setY(0).sub(reaching);
    return { rotation: new Quaternion().setFromUnitVectors(axis, aimed), shift: move.sub(stand), stand };
  }
}
