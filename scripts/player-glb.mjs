// 선수 GLB에 다른 GLB의 동작을 더한다. 골격(뼈 이름과 기본 자세)이 같아야 한다.
// 사용법: node scripts/player-glb.mjs <몸.glb> <출력.glb> [--in-place=동작이름] <동작.glb>...
// --in-place: 앞으로 나아가는 동작(In Place를 끄고 받은 걷기 등)에서 이동만 뺀다. 이동은 장면이 한다.
// 입력과 출력은 Mixamo 동작이 든 원본이므로 저장소 밖에 둔다(docs/video-pipeline.md §8.3).

import { readFileSync, writeFileSync } from "node:fs";

const SIZE = { SCALAR: 1, VEC3: 3, VEC4: 4 };

function open(path) {
  const file = readFileSync(path);
  const length = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + length));
  const start = 28 + length;
  return { json, bin: file.subarray(start, start + file.readUInt32LE(20 + length)) };
}

function values({ json, bin }, index) {
  const a = json.accessors[index];
  if (a.componentType !== 5126) throw new Error("float 동작만 다룹니다");
  const start = (json.bufferViews[a.bufferView].byteOffset ?? 0) + (a.byteOffset ?? 0);
  const count = a.count * SIZE[a.type];
  return Float32Array.from({ length: count }, (_, i) => bin.readFloatLE(start + i * 4));
}

const REST = { translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
const args = process.argv.slice(2);
const inPlace = new Set(args.filter((a) => a.startsWith("--in-place=")).map((a) => a.slice(11)));
const [bodyPath, outPath, ...motions] = args.filter((a) => !a.startsWith("--"));
if (motions.length === 0) throw new Error("동작 GLB를 하나 이상 지정하세요.");
const body = open(bodyPath);
const chunks = [body.bin];
let size = body.bin.length;

function add(data, type, extra = {}) {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  body.json.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: bytes.length });
  chunks.push(bytes);
  size += bytes.length;
  body.json.accessors.push({ bufferView: body.json.bufferViews.length - 1, componentType: 5126, count: data.length / SIZE[type], type, ...extra });
  return body.json.accessors.length - 1;
}

for (const path of motions) {
  const from = open(path);
  for (const animation of from.json.animations) {
    const samplers = [], channels = [], times = new Map();
    for (const channel of animation.channels) {
      const source = from.json.nodes[channel.target.node];
      const node = body.json.nodes.findIndex((n) => n.name === source.name);
      if (node < 0) throw new Error(`${path}: 몸에 없는 뼈 ${source.name}`);
      const { path: property } = channel.target;
      const sampler = animation.samplers[channel.sampler];
      const output = values(from, sampler.output);
      if (inPlace.has(animation.name) && property === "translation" && source.name.endsWith("Hips")) {
        const last = output.length / 3 - 1;
        const drift = [0, 1, 2].map((k) => output[last * 3 + k] - output[k]);
        for (let i = 0; i <= last; i++) for (let k = 0; k < 3; k++) output[i * 3 + k] -= (drift[k] * i) / last;
        console.log(animation.name, "뺀 이동", drift.map((d) => d.toFixed(3)).join(" / "));
      }
      const rest = body.json.nodes[node][property] ?? REST[property];
      // 기본 자세 그대로인 값은 넣지 않아 파일을 줄인다
      if (property !== "rotation" && output.every((v, i) => Math.abs(v - rest[i % 3]) < 1e-4)) continue;
      if (!times.has(sampler.input)) {
        const time = values(from, sampler.input);
        times.set(sampler.input, add(time, "SCALAR", { min: [time[0]], max: [time.at(-1)] }));
      }
      samplers.push({ input: times.get(sampler.input), output: add(output, output.length % 4 === 0 && property === "rotation" ? "VEC4" : "VEC3"), interpolation: sampler.interpolation });
      channels.push({ sampler: samplers.length - 1, target: { node, path: property } });
    }
    body.json.animations = body.json.animations.filter((a) => a.name !== animation.name);
    body.json.animations.push({ name: animation.name, samplers, channels });
    console.log(animation.name, `${channels.length}개 채널`);
  }
}

body.json.buffers[0].byteLength = size;
const text = Buffer.from(JSON.stringify(body.json));
const json = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
const head = (length, type) => {
  const b = Buffer.alloc(8);
  b.writeUInt32LE(length, 0);
  b.write(type, 4, "latin1");
  return b;
};
const header = Buffer.alloc(12);
header.write("glTF", 0, "latin1");
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + json.length + 8 + size, 8);
writeFileSync(outPath, Buffer.concat([header, head(json.length, "JSON"), json, head(size, "BIN\0"), ...chunks]));
console.log(outPath, `${((header.length + 16 + json.length + size) / 1024 / 1024).toFixed(1)}MB`);
