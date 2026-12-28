// 외야 전광판. 글자는 모두 기록값이다(Overlay.tsx와 같은 값).

import { useEffect, useMemo } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import type { Clip } from "./clip.ts";
import { fenceRadius } from "./Stadium.tsx";

const W = 1024, H = 392;
const FONT = "'Malgun Gothic', sans-serif";

function draw(lines: { inning: string; away: number; home: number; main: string; sub: string; big: boolean }): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#0b1220";
  c.fillRect(0, 0, W, H);
  c.textAlign = "center";
  c.textBaseline = "middle";
  const text = (value: string, x: number, y: number, size: number, color: string) => {
    c.font = `700 ${size}px ${FONT}`;
    c.fillStyle = color;
    c.fillText(value, x, y, W - 60);
  };
  text(lines.inning, W / 2, 48, 46, "#94a3b8");
  text("원정", W * 0.17, 140, 60, "#e2e8f0");
  text(String(lines.away), W * 0.36, 140, 108, "#facc15");
  text(":", W / 2, 132, 80, "#64748b");
  text(String(lines.home), W * 0.64, 140, 108, "#facc15");
  text("홈", W * 0.83, 140, 60, "#e2e8f0");
  c.fillStyle = lines.big ? "#b91c1c" : "#1e293b";
  c.fillRect(24, 214, W - 48, 154);
  text(lines.main, W / 2, 270, lines.big ? 90 : 68, "#ffffff");
  text(lines.sub, W / 2, 337, 38, lines.big ? "#fef08a" : "#94a3b8");
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export const boardPosition = (scale: number): [number, number, number] => [0, 23, -fenceRadius(0, scale) - 26];

/** `scored`부터 점수가 바뀌고, 홈런이면 타구 기록을 보여 준다 */
export function Scoreboard({ clip, scale, scored }: { clip: Clip; scale: number; scored: boolean }) {
  const score = scored ? clip.score.after : clip.score.before;
  const homeRun = scored && clip.kind === "HOME_RUN";
  const main = homeRun ? "HOME RUN" : clip.batter.name;
  const sub = homeRun ? `${clip.batter.name} · ${clip.ball!.distanceM}m · ${clip.ball!.exitSpeedKmh}km/h` : `투수 ${clip.pitcher.name}`;
  const map = useMemo(
    () => draw({ inning: clip.inning, away: score.away, home: score.home, main, sub, big: homeRun }),
    [clip.inning, score.away, score.home, main, sub, homeRun],
  );
  useEffect(() => () => map.dispose(), [map]);
  return (
    <group position={boardPosition(scale)}>
      <mesh>
        <boxGeometry args={[36, 15, 1]} />
        <meshLambertMaterial color="#334155" />
      </mesh>
      <mesh position={[0, 0, 0.52]}>
        <planeGeometry args={[34, 13]} />
        <meshBasicMaterial map={map} toneMapped={false} />
      </mesh>
      {[-12, 12].map((x) => (
        <mesh key={x} position={[x, -13, -0.3]}>
          <boxGeometry args={[1.4, 12, 1]} />
          <meshLambertMaterial color="#334155" />
        </mesh>
      ))}
    </group>
  );
}
