// Poly Haven 바닥 텍스처(CC0)에서 결(명암)만 뽑아 1K 회색 이미지로 만든다. 색은 Stadium.tsx가 곱한다.
// 사용법: node scripts/ground-textures.mjs <텍스처 폴더>   (예: E:/gbo-3d-test/textures)

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const SIZE = 1024;
const OUT = "src/video/three/textures";
const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSrgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** 넓은 얼룩을 지워 반복해도 무늬가 눈에 띄지 않게 하고, 평균 밝기(선형)를 0.5로 맞춘다 */
async function detail(source, target, { blur, contrast }) {
  const { data } = await sharp(source).resize(SIZE, SIZE).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const light = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < light.length; i++) {
    light[i] = 0.2126 * toLinear(data[i * 3] / 255) + 0.7152 * toLinear(data[i * 3 + 1] / 255) + 0.0722 * toLinear(data[i * 3 + 2] / 255);
  }
  // 이어 붙여도 경계가 보이지 않도록 가장자리를 반대쪽과 이어 평균 낸다
  const average = (input, step, lines) => {
    const out = new Float32Array(input.length);
    for (let line = 0; line < SIZE; line++) {
      const at = (k) => input[line * lines + ((k + SIZE) % SIZE) * step];
      let sum = 0;
      for (let k = -blur; k <= blur; k++) sum += at(k);
      for (let k = 0; k < SIZE; k++) {
        out[line * lines + k * step] = sum / (blur * 2 + 1);
        sum += at(k + blur + 1) - at(k - blur);
      }
    }
    return out;
  };
  let base = light;
  for (let pass = 0; pass < 2; pass++) base = average(average(base, 1, SIZE), SIZE, 1);
  const ratio = light.map((v, i) => Math.min(2, (v / base[i]) ** contrast));
  const mean = ratio.reduce((a, b) => a + b, 0) / ratio.length;
  const pixels = Buffer.from(Uint8Array.from(ratio, (v) => Math.round(255 * toSrgb(Math.min(1, (v / mean) * 0.5)))));
  const info = await sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 1 } }).jpeg({ quality: 82 }).toFile(target);
  console.log(target, `${Math.round(info.size / 1024)}KB`);
}

const root = process.argv[2];
if (!root) throw new Error("텍스처 폴더를 지정하세요.");
mkdirSync(OUT, { recursive: true });
await Promise.all([
  detail(join(root, "grass_ground/grass_ground_diff_2k.jpg"), `${OUT}/grass.jpg`, { blur: 40, contrast: 1.3 }),
  detail(join(root, "dirt/dirt_diff_2k.jpg"), `${OUT}/dirt.jpg`, { blur: 40, contrast: 0.8 }),
]);
