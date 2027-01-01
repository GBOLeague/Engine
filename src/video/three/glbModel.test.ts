import test from "node:test";
import assert from "node:assert/strict";
import {
  AnimationClip, Bone, BufferGeometry, Group, Matrix4, MeshStandardMaterial, Quaternion, QuaternionKeyframeTrack, Skeleton, SkinnedMesh, Vector3,
} from "three";
import { CLIP_KINDS } from "./clip.ts";
import {
  aimWeight, BLEND, CatchRig, crouchTime, MITT_POCKET, blendWeight, checkModel, CONTACT_FRAME, hasBatterMotion, missingMotions, missTarget, WALK_SPEED, walkDistance,
  MODEL_SCALE, PitchRig, pitchTime, RELEASE_FRAME, RUN_SPEED, RunRig, runTime, swingTime, SwingRig,
} from "./glbModel.ts";

const ARRIVE = 78;

/** 타격 순간과 비슷하게 두 손을 앞(-z)으로 뻗은 간이 골격. 관절 위치는 모델 좌표다 */
const JOINTS: Array<[name: string, parent: string | null, at: [number, number, number]]> = [
  ["Spine", null, [0, 0.9, 0]],
  ["Spine1", "Spine", [0, 1.05, -0.02]], ["Spine2", "Spine1", [0, 1.2, -0.05]], ["LeftLeg", "Spine", [-0.15, 0.4, 0]], ["RightLeg", "Spine", [0.15, 0.4, 0]],
  ["Head", "Spine", [0, 1.45, -0.1]],
  ["LeftArm", "Spine", [-0.12, 1.25, -0.2]], ["LeftForeArm", "LeftArm", [-0.28, 1.08, -0.32]], ["LeftHand", "LeftForeArm", [-0.2, 0.96, -0.5]],
  ["LeftHandIndex1", "LeftHand", [-0.2, 0.95, -0.59]], ["LeftHandPinky1", "LeftHand", [-0.2, 0.97, -0.52]],
  ["LeftHandMiddle1", "LeftHand", [-0.2, 0.96, -0.56]], ["LeftHandMiddle3", "LeftHand", [-0.2, 0.94, -0.56]],
  ["RightArm", "Spine", [0.05, 1.25, -0.25]], ["RightForeArm", "RightArm", [0.02, 1.02, -0.38]], ["RightHand", "RightForeArm", [-0.16, 0.93, -0.58]],
  ["RightHandMiddle1", "RightHand", [-0.24, 0.93, -0.58]], ["RightHandMiddle3", "RightHand", [-0.3, 0.93, -0.58]],
];

function fakeScene(materials: string[]) {
  const scene = new Group();
  const bones = new Map<string, Bone>();
  for (const [name, parent, at] of JOINTS) {
    const bone = new Bone();
    bone.name = `mixamorig${name}`;
    const from = JOINTS.find(([n]) => n === parent)?.[2] ?? [0, 0, 0];
    bone.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    (parent ? bones.get(parent)! : scene).add(bone);
    bones.set(name, bone);
  }
  scene.updateMatrixWorld(true);
  const skeleton = new Skeleton([...bones.values()]);
  for (const name of materials) {
    const mesh = new SkinnedMesh(new BufferGeometry(), new MeshStandardMaterial({ name }));
    scene.add(mesh);
    mesh.bind(skeleton);
  }
  return scene;
}
const ALL = ["skin", "eyes", "hair", "shirt", "pants", "shoes", "cap"];

test("GLB 스윙: 공이 도착하는 프레임에 타격 자세가 되고, 동작 범위를 벗어나지 않는다", () => {
  const duration = 118 / 30;
  assert.ok(Math.abs(swingTime(ARRIVE, ARRIVE, duration) - CONTACT_FRAME / 30) < 1e-9);
  assert.equal(swingTime(0, ARRIVE, duration), 1 / 30);
  // 스윙 뒤에는 갑자기 멈추지 않고 느려지며, 홈플레이트로 걷기 전에 선다
  assert.ok(swingTime(10_000, ARRIVE, duration) <= 92 / 30 + 1e-9);
  for (let f = 1; f < 300; f++) {
    const step = swingTime(f, ARRIVE, duration) - swingTime(f - 1, ARRIVE, duration);
    assert.ok(step >= 0 && step <= 1 / 30 + 1e-9);
  }
});

test("GLB 검사: 필요한 동작·재질이 없으면 이름을 알려 준다", () => {
  const swing = new AnimationClip("swing", 1, []);
  assert.equal(checkModel("a.glb", fakeScene(ALL), [swing]).swing, swing);
  assert.throws(() => checkModel("a.glb", fakeScene(ALL), []), /동작 swing/);
  assert.throws(() => checkModel("a.glb", fakeScene(ALL.filter((m) => m !== "cap")), [swing]), /재질 cap/);
  assert.throws(() => checkModel("a.glb", new Group(), [swing]), /뼈 Head/);
});

test("GLB 팔 보정: 배트가 투구 위치에 맞고, 되풀이해도 같으며, 타격 앞뒤에서는 원래 동작이다", () => {
  // 팔이 움직이지 않는 동작: mixer가 값을 다시 쓰지 않아도 보정이 쌓이지 않아야 한다
  const still = new QuaternionKeyframeTrack("mixamorigLeftArm.quaternion", [0, 4], [0, 0, 0, 1, 0, 0, 0, 1]);
  const rig = new SwingRig(checkModel("a.glb", fakeScene(ALL), [new AnimationClip("swing", 4, [still])]));
  const middle = -0.8;
  for (const mirrored of [false, true]) {
    // 좌타는 바깥 그룹에서 좌우를 뒤집는다. 모델 좌표의 결과는 같아야 한다
    const outer = new Group();
    outer.scale.x = mirrored ? -1 : 1;
    outer.add(rig.root);
    for (const y of [0.45, 0.75, 1.05]) for (const x of [-0.25, 0, 0.25]) {
      const ball = new Vector3(-0.1, y, middle - x);
      const aim = rig.aimAt(ball, new Vector3(-0.1, y, middle));
      for (let i = 0; i < 3; i++) {
        const miss = rig.sweetSpot(aim).add(aim.stand).distanceTo(ball);
        assert.ok(miss < 0.01, `높이 ${y}, 좌우 ${x}, 오차 ${miss}`);
      }
      const before = rig.pose(ARRIVE - 20, ARRIVE), aimed = rig.pose(ARRIVE - 20, ARRIVE, aim);
      assert.ok(before.tip.distanceTo(aimed.tip) < 1e-9);
      assert.ok(rig.root.getObjectByName("mixamorigLeftArm")!.quaternion.angleTo(new Quaternion()) < 1e-6);
    }
  }
});

test("GLB 팔 보정의 세기는 타격 순간에만 1이고 앞뒤로 사라진다", () => {
  assert.equal(aimWeight(CONTACT_FRAME), 1);
  assert.equal(aimWeight(1), 0);
  assert.equal(aimWeight(118), 0);
  for (let f = 1; f < 118; f++) assert.ok(Math.abs(aimWeight(f + 1) - aimWeight(f)) < 0.3);
});

test("GLB 정리 뒤에도 같은 자세를 만든다 (React가 정리한 rig를 다시 쓰는 경우)", () => {
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1);
  const swing = new QuaternionKeyframeTrack("mixamorigLeftArm.quaternion", [0, 4], [0, 0, 0, 1, ...turn.toArray()]);
  const rig = new SwingRig(checkModel("a.glb", fakeScene(ALL), [new AnimationClip("swing", 4, [swing])]));
  const before = rig.pose(ARRIVE, ARRIVE).tip;
  assert.ok(before.distanceTo(rig.pose(0, ARRIVE).tip) > 0.05); // 동작이 실제로 움직인다
  rig.dispose();
  assert.ok(before.distanceTo(rig.pose(ARRIVE, ARRIVE).tip) < 1e-9);
});

test("GLB 투구: 릴리스 프레임에 공을 놓고, 끝나면 마지막 자세로 선다", () => {
  const duration = 157 / 30;
  assert.ok(Math.abs(pitchTime(60, 60, duration) - RELEASE_FRAME / 30) < 1e-9);
  assert.equal(pitchTime(0, 60, duration), 1 / 30);
  assert.ok(pitchTime(300, 60, duration) < duration);
});

test("GLB 투구: 공은 오른손 손가락, 글러브는 왼손에 있고 되감아도 같다", () => {
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1);
  const track = new QuaternionKeyframeTrack("mixamorigRightArm.quaternion", [0, 157 / 30], [0, 0, 0, 1, ...turn.toArray()]);
  const model = checkModel("a.glb", fakeScene(ALL), [new AnimationClip("swing", 1, []), new AnimationClip("pitch", 157 / 30, [track])]);
  const rig = new PitchRig(model);
  const first = rig.pose(0, 60), last = rig.pose(290, 60), again = rig.pose(0, 60);
  assert.ok(first.ball.distanceTo(last.ball) > 0.1);
  assert.ok(first.ball.distanceTo(again.ball) < 1e-9);
  assert.ok(first.ball.distanceTo(new Vector3(-0.27, 0.93, -0.58)) < 0.02);
  assert.ok(new Vector3().setFromMatrixPosition(first.glove).distanceTo(new Vector3(-0.2, 0.96, -0.56)) < 1e-6);
  assert.ok(Math.abs(first.glove.determinant() - 1) < 1e-6);
});

test("GLB 달리기: 주기마다 되풀이되고, 이동 속도는 재생 속도에 맞는다", () => {
  for (let f = 0; f < 300; f++) assert.ok(runTime(f) >= 1 / 30 && runTime(f) < 26 / 30);
  // 원본에서 디딘 발은 초당 2.25m 뒤로 간다. 한 프레임에 재생되는 동작과 이동 거리가 같아야 한다
  assert.ok(Math.abs((runTime(1) - runTime(0)) * 2.25 * MODEL_SCALE - RUN_SPEED / 30) < 1e-9);
});

test("타자만 든 이전 GLB도 열리고, 없는 동작은 비어 있다", () => {
  const model = checkModel("batter.glb", fakeScene(ALL), [new AnimationClip("swing", 1, [])]);
  assert.equal(model.pitch, undefined);
  assert.throws(() => new PitchRig(model), /투구 동작/);
  assert.throws(() => new RunRig(model), /달리기 동작/);
});

test("GLB 헛스윙: 기록되는 모든 투구 높이에서 배트가 공을 비켜 가고, 크게 빠진 공은 끝까지 따라가지 않는다", () => {
  const plate = -0.85;
  for (let y = 0.1; y <= 1.4; y += 0.02) for (const x of [-0.5, 0, 0.5]) {
    const [, height, z] = missTarget([-0.1, y, plate - x], plate);
    assert.ok(Math.abs(height - y) >= 0.24 - 1e-9, `높이 ${y}`);
    assert.ok(height >= 0.55 && height <= 1.14 + 1e-9);
    assert.ok(Math.abs(z - plate) <= 0.35 + 1e-9);
  }
});

/** 왼팔이 시작 각도에서 끝 각도로 도는 간이 동작 */
function armClip(name: string, frames: number, from: number, to: number) {
  const q = (angle: number) => new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle).toArray();
  return new AnimationClip(name, frames / 30, [new QuaternionKeyframeTrack("mixamorigLeftArm.quaternion", [0, frames / 30], [...q(from), ...q(to)])]);
}

test("GLB 타자 동작 전환: 갑자기 튀지 않고, 되감아도 같은 자세다", () => {
  const model = checkModel("a.glb", fakeScene(ALL), [
    armClip("swing", 118, 0, 1), armClip("idle", 46, 0, 0), armClip("dejected", 203, -1, -1.2), armClip("walk", 32, 1.2, 1.2),
  ]);
  const rig = new SwingRig(model);
  const from = ARRIVE + 45;
  for (const plan of [{ dejectedFrom: from }, { take: true, dejectedFrom: from }, { take: true, walkFrom: from }]) {
    const angles = Array.from({ length: 210 }, (_, f) => {
      rig.pose(f, ARRIVE, undefined, plan);
      return rig.root.getObjectByName("mixamorigLeftArm")!.quaternion.clone();
    });
    for (let f = 1; f < angles.length; f++) assert.ok(angles[f].angleTo(angles[f - 1]) < 0.2, `프레임 ${f}`);
    assert.ok(angles[200].angleTo(angles[0]) > 0.8); // 넘어간 동작이 실제로 보인다
    for (const f of [200, 10, 130, 60]) {
      rig.pose(f, ARRIVE, undefined, plan);
      const again = rig.root.getObjectByName("mixamorigLeftArm")!.quaternion.toArray();
      // 각도로 바꾸면 acos 오차가 커지므로 값을 비교한다
      angles[f].toArray().forEach((v, i) => assert.ok(Math.abs(v - again[i]) < 1e-9));
    }
  }
});

test("GLB 걷기: 서서히 출발해 발에 맞는 속도로 걷는다", () => {
  assert.equal(walkDistance(-5), 0);
  assert.equal(blendWeight(0), 0);
  assert.equal(blendWeight(BLEND), 1);
  for (let f = 1; f < 100; f++) {
    const step = walkDistance(f) - walkDistance(f - 1);
    assert.ok(step > 0 && step <= WALK_SPEED / 30 + 1e-9);
  }
  assert.ok(Math.abs(walkDistance(60) - walkDistance(59) - WALK_SPEED / 30) < 1e-9);
});

test("GLB 타자는 파일에 필요한 동작이 있는 장면에만 쓴다", () => {
  const clips = (names: string[]) => names.map((n) => new AnimationClip(n, 1, []));
  const old = checkModel("batter.glb", fakeScene(ALL), clips(["swing"]));
  assert.deepEqual(CLIP_KINDS.filter((k) => hasBatterMotion(old, k)), ["SWING_MISS", "FOUL", "HOME_RUN"]);
  assert.deepEqual(missingMotions(old), ["투구", "달리기", "대기", "삼진 뒤", "걷기", "포수"]);
  const all = checkModel("player.glb", fakeScene(ALL), clips(["swing", "pitch", "run", "idle", "dejected", "walk", "catch"]));
  assert.ok(CLIP_KINDS.every((k) => hasBatterMotion(all, k)));
  assert.deepEqual(missingMotions(all), []);
});

test("GLB 포수: 앉은 구간만 쓰고, 프레임 사이가 튀지 않는다", () => {
  const cycle = 275;
  for (let f = 0; f < 400; f++) {
    const at = crouchTime(f) * 30;
    assert.ok(at <= 30 || at >= 220, `프레임 ${f}: ${at}`); // 31~219는 일어나서 던지는 구간
    const step = Math.abs(crouchTime(f + 1) * 30 - at);
    assert.ok(Math.min(step, cycle - step) < 1.7);
  }
});

test("GLB 포수: 미트 주머니가 공에 맞고, 손바닥은 투수를 보며, 되감아도 같다", () => {
  const rig = new CatchRig(checkModel("a.glb", fakeScene(ALL), [armClip("swing", 118, 0, 0), armClip("catch", 276, 0, 0.3)]));
  const pocket = (m: { mitt: Matrix4 }) => MITT_POCKET.clone().applyMatrix4(m.mitt);
  for (const [y, z] of [[1.1, -0.2], [0.75, 0], [0.9, 0.1]]) {
    const target = new Vector3(-0.35, y, z);
    const pose = rig.pose(78, target);
    assert.ok(pocket(pose).distanceTo(target) < 0.005, `높이 ${y}: ${pocket(pose).distanceTo(target)}`);
    assert.ok(new Vector3(0, 0, -1).transformDirection(pose.mitt).x < -0.99);
    rig.pose(200, new Vector3(-0.2, 0.9, 0.1), 0.4);
    assert.ok(pocket(rig.pose(78, target)).distanceTo(pocket(pose)) < 1e-9);
  }
  // 세기가 0이면 원래 동작이다
  const free = pocket(rig.pose(78, new Vector3(-0.35, 1.1, 0), 0));
  assert.ok(free.distanceTo(pocket(rig.pose(78, new Vector3(-0.35, 0.8, 0), 0))) < 1e-9);
});
