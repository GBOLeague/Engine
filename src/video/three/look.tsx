// 조명, 그림자, 환경 반사, 재질. 외부 이미지 없이 코드로 만든다.

import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import type { ReactNode } from "react";
import {
  BackSide, Color, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, PMREMGenerator, Scene, SphereGeometry,
} from "three";
import type { WebGLProgramParametersWithUniforms } from "three";

/** 헬멧·눈의 반사에 비치는 하늘, 잔디, 조명탑. 처음 한 번 만든다 */
function Environment() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useLayoutEffect(() => {
    const room = new Scene();
    const made: Array<{ dispose: () => void }> = [];
    const add = (geometry: PlaneGeometry | SphereGeometry, color: string, power: number, position: [number, number, number], side = DoubleSide) => {
      const material = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power), side });
      const mesh = new Mesh(geometry, material);
      mesh.position.set(...position);
      mesh.lookAt(0, 0, 0);
      room.add(mesh);
      made.push(geometry, material);
    };
    add(new SphereGeometry(20, 32, 16), "#7f9fc4", 0.6, [0, 0, 0], BackSide as typeof DoubleSide); // 하늘
    add(new PlaneGeometry(30, 30), "#3f7a3c", 0.7, [0, -6, 0]); // 잔디
    add(new PlaneGeometry(6, 2.5), "#ffffff", 5, [6, 7, -6]); // 조명탑
    add(new PlaneGeometry(6, 2.5), "#ffffff", 3, [-8, 6, 4]);
    add(new PlaneGeometry(14, 5), "#cfe2ff", 1.4, [0, 9, 1]);

    const generator = new PMREMGenerator(gl);
    const target = generator.fromScene(room, 0.02);
    scene.environment = target.texture;
    scene.environmentIntensity = 0.32;
    return () => {
      scene.environment = null;
      target.dispose();
      generator.dispose();
      made.forEach((m) => m.dispose());
    };
  }, [gl, scene]);
  return null;
}

/** 야구장 조명. 그림자를 만드는 주광은 타석 둘레만 정밀하게 비춘다 */
export function Lights({ batSide }: { batSide: 1 | -1 }) {
  const target = useMemo(() => new Object3D(), []);
  const at: [number, number, number] = [-0.85 * batSide, 1, -0.1];
  return (
    <>
      <Environment />
      <hemisphereLight args={["#eaf2ff", "#6b7a4c", 0.8]} />
      <primitive object={target} position={at} />
      <directionalLight
        target={target}
        position={[at[0] + 3.2 * batSide, at[1] + 3, at[2] - 3]}
        intensity={2.5}
        color="#fff4e2"
        castShadow
        shadow-intensity={0.75}
        shadow-radius={3}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-2.2}
        shadow-camera-right={2.2}
        shadow-camera-top={2.2}
        shadow-camera-bottom={-2.2}
        shadow-camera-far={14}
        shadow-bias={-0.0002}
        shadow-normalBias={0.008}
      />
      {/* 포수 뒤에서 보는 컷의 등과 그라운드를 받치는 빛 */}
      <directionalLight position={[40, 60, 30]} intensity={1.25} />
    </>
  );
}

/** 안의 모든 물체가 그림자를 만들고 받게 한다(빛을 받지 않는 재질은 뺀다) */
export function Shadowed({ children }: { children: ReactNode }) {
  const ref = useRef<Group>(null);
  useLayoutEffect(() => {
    ref.current?.traverse((object) => {
      if (object instanceof Mesh && !(object.material instanceof MeshBasicMaterial)) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
  });
  return <group ref={ref}>{children}</group>;
}

export const SHEEN = { sheen: 0.3, sheenRoughness: 0.6, sheenColor: "#ff9988" } as const;

/** 코·광대처럼 `gloss` 값이 있는 꼭짓점은 덜 거칠게 */
function glossy(shader: WebGLProgramParametersWithUniforms) {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nattribute float gloss;\nvarying float vGloss;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGloss = gloss;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying float vGloss;")
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.36, vGloss);");
}

/** 피부. 가장자리에 붉은 기가 도는 sheen을 준다 */
export function Skin({ color, vertexColors, gloss }: { color?: string; vertexColors?: boolean; gloss?: boolean }) {
  return (
    <meshPhysicalMaterial
      color={color} vertexColors={vertexColors} roughness={0.56} {...SHEEN}
      onBeforeCompile={gloss ? glossy : undefined} customProgramCacheKey={() => (gloss ? "skin-gloss" : "skin")}
    />
  );
}

/** UV 없는 곡면에 직물·가죽 결: 위치 잡음의 높낮이로 법선을 흔든다. 멀어지면 결을 없애 반짝임을 막는다 */
function grain(shader: WebGLProgramParametersWithUniforms) {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vGrain;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGrain = position;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>
varying vec3 vGrain;
float grainHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float grainNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(grainHash(i), grainHash(i + vec3(1,0,0)), f.x), mix(grainHash(i + vec3(0,1,0)), grainHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(grainHash(i + vec3(0,0,1)), grainHash(i + vec3(1,0,1)), f.x), mix(grainHash(i + vec3(0,1,1)), grainHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`)
    .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
{
  float fade = 1.0 - smoothstep(0.35, 1.1, length(fwidth(vGrain * 240.0)));
  float height = (grainNoise(vGrain * 240.0) * 0.0009 + grainNoise(vGrain * 45.0) * 0.0016 * 0.6) * fade;
  vec3 surf = -vViewPosition;
  vec3 sx = dFdx(surf), sy = dFdy(surf);
  vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  vec3 slope = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2);
  normal = normalize(abs(det) * normal - slope);
}`);
}

export function Cloth({ roughness }: { roughness: number }) {
  return <meshStandardMaterial vertexColors roughness={roughness} onBeforeCompile={grain} customProgramCacheKey={() => "cloth"} />;
}

/** 외부 모델의 옷에 쓰는 같은 직물 재질 */
export function clothMaterial(color: string) {
  const material = new MeshStandardMaterial({ color, roughness: 0.85, side: DoubleSide });
  material.onBeforeCompile = grain;
  material.customProgramCacheKey = () => "cloth";
  return material;
}

/** 헬멧·눈처럼 겉이 코팅된 면 */
export function Coated({ color, roughness = 0.35, side }: { color: string; roughness?: number; side?: 0 | 1 | 2 }) {
  return <meshPhysicalMaterial color={color} roughness={roughness} clearcoat={0.8} clearcoatRoughness={0.18} side={side} />;
}
