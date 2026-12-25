// 구장 바닥의 잔디·흙 결. Poly Haven의 grass_ground, dirt(CC0)를 scripts/ground-textures.mjs로 가공했다.
// 이미지는 명암만 담고, 색은 Stadium.tsx의 구장 색을 곱한다.

import { RepeatWrapping, SRGBColorSpace, TextureLoader } from "three";
import type { BufferGeometry, Texture } from "three";
import dirtImage from "./textures/dirt.jpg";
import grassImage from "./textures/grass.jpg";

export interface Ground {
  grass: Texture;
  dirt: Texture;
}
export type Surface = keyof Ground;

/** 이미지 한 장이 덮는 길이(m) */
export const TILE_M: Record<Surface, number> = { grass: 5, dirt: 3.5 };
/** 이미지의 평균 밝기(선형). 이만큼 나눠 전체 색이 단색 바닥과 같게 한다 */
export const MEAN = 0.5;

/** 렌더링 중에 비어 있는 프레임이 생기지 않도록 장면을 만들기 전에 모두 읽는다 */
export async function loadGround(): Promise<Ground> {
  const loader = new TextureLoader();
  const load = async (url: string) => {
    const texture = await loader.loadAsync(url);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8; // 비스듬히 멀리 보이는 바닥이 뭉개지지 않게 한다
    return texture;
  };
  const [grass, dirt] = await Promise.all([load(grassImage.src), load(dirtImage.src)]);
  return { grass, dirt };
}

/** 도형의 UV(0~1)를 실제 크기에 맞춰 늘려, 넓이가 달라도 결의 크기가 같게 한다 */
export function tileUv(geometry: BufferGeometry, width: number, height: number, tile: number) {
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * width) / tile, (uv.getY(i) * height) / tile);
  uv.needsUpdate = true;
}
