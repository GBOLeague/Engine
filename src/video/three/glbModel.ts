// 외부에서 만든 타자 GLB(무료 에셋 시험, video-pipeline.md §8.3)를 읽고 스윙 자세를 계산한다.
// 원본은 저장소와 public/에 두지 않는다. 관리자가 고른 파일을 브라우저 안에서만 읽는다.

import { AnimationMixer, Matrix4, Mesh, Object3D, Quaternion, SkinnedMesh, Vector3 } from "three";
import type { AnimationClip } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

export interface GlbModel {
  fileName: string;
  scene: Object3D;
  swing: AnimationClip;
}

const FPS = 30;
/** 배트가 홈플레이트를 가로지르는 동작 프레임. 손가락 뼈로 잰 배트 방향이 플레이트를 향하는 때다 */
export const CONTACT_FRAME = 43;
const FIRST_FRAME = 1;
/** 지금 타자와 비슷한 키가 되게 키운다 (원본은 모자를 빼고 약 1.68m) */
export const MODEL_SCALE = 1.07;
/** 배트 길이(m, 모델 좌표)와 왼손이 잡는 위치 */
const BAT_LENGTH = 0.79;
const GRIP = 0.075;
/** 공이 맞는 곳: 손잡이 끝에서의 비율 */
const SWEET_SPOT = 0.8;

const MATERIALS = ["skin", "eyes", "hair", "shirt", "pants", "shoes", "cap"];
const ARMS = [["LeftArm", "LeftForeArm", "LeftHand"], ["RightArm", "RightForeArm", "RightHand"]] as const;
const BONES = ["Head", "LeftHandIndex1", "LeftHandPinky1", "LeftHandMiddle1", "LeftHandMiddle3", "Spine", ...ARMS.flat()];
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
const boneName = (name: string) => `mixamorig${name}`;

/** 필요한 동작·재질·뼈가 없으면 무엇이 없는지 알린다 */
export function checkModel(fileName: string, scene: Object3D, animations: AnimationClip[]): GlbModel {
  const found = new Set<string>();
  scene.traverse((o) => {
    if (o instanceof SkinnedMesh) for (const m of [o.material].flat()) found.add(m.name);
  });
  const swing = animations.find((a) => a.name === "swing");
  const missing = [
    ...(swing ? [] : ["동작 swing"]),
    ...MATERIALS.filter((m) => !found.has(m)).map((m) => `재질 ${m}`),
    ...BONES.filter((b) => !scene.getObjectByName(boneName(b))).map((b) => `뼈 ${b}`),
  ];
  if (!swing || missing.length) throw new Error(`타자 GLB에 필요한 항목이 없습니다: ${missing.join(", ")}`);
  return { fileName, scene, swing };
}

export async function loadGlbModel(file: File): Promise<GlbModel> {
  const { scene, animations } = await new GLTFLoader().parseAsync(await file.arrayBuffer(), "");
  return checkModel(file.name, scene, animations);
}

/** 장면 프레임을 동작 시각(초)으로 바꾼다. 공이 도착하는 `arrive`에 배트가 맞는다 */
export function swingTime(frame: number, arrive: number, duration: number): number {
  const at = (CONTACT_FRAME + frame - arrive) / FPS;
  // 동작이 끝에 닿으면 재생이 멈춘 상태가 되어 되감을 수 없으므로 조금 앞에서 멈춘다
  return Math.min(duration - 0.001, Math.max(FIRST_FRAME / FPS, at));
}

/** 동작 프레임별 팔 보정의 세기(0~1). 타격 순간에만 1이고 앞뒤로 부드럽게 사라진다 */
export function aimWeight(motionFrame: number): number {
  const t = motionFrame <= CONTACT_FRAME
    ? (motionFrame - AIM_FROM) / (CONTACT_FRAME - AIM_FROM)
    : (AIM_TO - motionFrame) / (AIM_TO - CONTACT_FRAME);
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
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

/** 장면마다 따로 움직이는 복사본. 도형은 원본과 함께 쓴다 */
export class SwingRig {
  readonly root: Object3D;
  readonly meshes: SkinnedMesh[] = [];
  private readonly mixer: AnimationMixer;
  private readonly duration: number;
  private readonly bones: Record<string, Object3D>;
  private readonly headInverse: Matrix4;
  /** 보정하기 전 관절의 회전. mixer는 값이 그대로면 다시 쓰지 않으므로 직접 되돌린다 */
  private readonly unaimed = new Map<Object3D, Quaternion>();

  constructor(model: GlbModel) {
    this.root = clone(model.scene);
    this.root.traverse((o) => {
      if (o instanceof Mesh) o.frustumCulled = false; // 뼈로 움직인 뒤의 크기를 three가 알지 못한다
      if (o instanceof SkinnedMesh) this.meshes.push(o);
    });
    this.bones = Object.fromEntries(BONES.map((b) => [b, this.root.getObjectByName(boneName(b))!]));
    const { skeleton } = this.meshes[0];
    this.headInverse = skeleton.boneInverses[skeleton.bones.findIndex((b) => b === this.bones.Head)];
    this.mixer = new AnimationMixer(this.root);
    this.mixer.clipAction(model.swing).play();
    this.duration = model.swing.duration;
  }

  /** 자세를 바꾸고 배트·머리 위치를 모델 좌표로 돌려준다. 같은 프레임이면 언제나 같은 값이다 */
  pose(frame: number, arrive: number, aim?: Aim): SwingPose {
    for (const [bone, q] of this.unaimed) bone.quaternion.copy(q);
    const time = swingTime(frame, arrive, this.duration);
    this.mixer.setTime(time);
    this.root.updateMatrixWorld(true);
    for (const name of AIMED) this.unaimed.set(this.bones[name], this.bones[name].quaternion.clone());
    const weight = aim ? aimWeight(time * FPS) : 0;
    if (aim && weight > 0) this.moveArms(aim, weight);
    return this.read();
  }

  private at(bone: string): Vector3 {
    // worldToLocal은 부모 행렬만 새로 고쳐 뼈와 어긋나므로, pose에서 갱신한 행렬만 쓴다
    return new Vector3().setFromMatrixPosition(this.bones[bone].matrixWorld).applyMatrix4(this.root.matrixWorld.clone().invert());
  }

  /** 모델 좌표에서 본 회전. 좌타는 바깥에서 좌우를 뒤집으므로 matrixWorld로 구하지 않는다 */
  private turn(bone: Object3D): Quaternion {
    const q = new Quaternion();
    for (let o: Object3D | null = bone; o && o !== this.root; o = o.parent) q.premultiply(o.quaternion);
    return q;
  }

  private setTurn(bone: Object3D, turn: Quaternion) {
    bone.quaternion.copy(this.turn(bone.parent!).invert().multiply(turn));
    bone.updateMatrixWorld(true);
  }

  /** 두 손을 배트와 함께 옮기고 어깨·팔꿈치를 맞춘다. 팔꿈치는 원래 굽은 쪽으로 굽힌다 */
  private moveArms(aim: Aim, weight: number) {
    const { knob } = this.read();
    const rotation = new Quaternion().slerp(aim.rotation, weight);
    const shift = aim.shift.clone().multiplyScalar(weight);
    const goals = ARMS.map(([, , hand]) => ({
      turn: rotation.clone().multiply(this.turn(this.bones[hand])),
      at: this.at(hand).sub(knob).applyQuaternion(rotation).add(knob).add(shift),
    }));
    this.lean(goals.map((g) => g.at));
    ARMS.forEach(([upper, lower, hand], i) => {
      const shoulder = this.at(upper), elbow = this.at(lower), wrist = this.at(hand);
      const target = goals[i].at;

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
      this.setTurn(this.bones[hand], goals[i].turn);
    });
  }

  /** 팔 길이가 모자란 만큼 허리를 굽혀 어깨를 손 쪽으로 가져간다 */
  private lean(hands: Vector3[]) {
    const spine = this.bones.Spine;
    const start = this.turn(spine);
    for (let i = 0; i < 8; i++) {
      let short = 0;
      let from = new Vector3(), to = new Vector3();
      ARMS.forEach(([upper, lower, hand], side) => {
        const shoulder = this.at(upper), elbow = this.at(lower);
        const length = shoulder.distanceTo(elbow) + elbow.distanceTo(this.at(hand)) - 0.002;
        const line = hands[side].clone().sub(shoulder);
        if (line.length() - length <= short) return;
        short = line.length() - length;
        from = shoulder;
        to = shoulder.clone().addScaledVector(line.normalize(), short);
      });
      if (short < 0.0005) return;
      const pivot = this.at("Spine");
      const step = new Quaternion().setFromUnitVectors(from.sub(pivot).normalize(), to.sub(pivot).normalize());
      const next = step.multiply(this.turn(spine));
      const angle = start.angleTo(next);
      this.setTurn(spine, angle > LEAN_MAX ? start.clone().slerp(next, LEAN_MAX / angle) : next);
    }
  }

  private read(): SwingPose {
    const toModel = this.root.matrixWorld.clone().invert();
    const at = (bone: string) => this.at(bone);
    // 왼손은 스윙 내내 배트를 놓지 않는다. 새끼손가락에서 집게손가락 쪽이 배트 끝 방향이다
    const axis = at("LeftHandIndex1").sub(at("LeftHandPinky1")).normalize();
    const palm = at("LeftHandMiddle1").lerp(at("LeftHandMiddle3"), 0.5);
    const knob = palm.addScaledVector(axis, -GRIP);
    return {
      knob,
      tip: knob.clone().addScaledVector(axis, BAT_LENGTH),
      head: toModel.multiply(this.bones.Head.matrixWorld).multiply(this.headInverse),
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

  /** GPU 자원만 놓는다. React가 정리한 뒤 같은 rig를 다시 쓸 수 있으므로 동작은 멈추지 않는다 */
  dispose() {
    for (const m of this.meshes) m.skeleton.dispose();
  }
}
