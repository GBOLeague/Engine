// 3D 화면 위에 얹는 글자. 모두 기록값이다.

import type { CSSProperties } from "react";
import { interpolate } from "remotion";
import { PLATE_HALF_WIDTH_CM, ZONE_BOTTOM_CM, ZONE_TOP_CM } from "../../engine/pitching.ts";
import type { Clip } from "./clip.ts";
import { ARRIVE, CONTACT_CUT, LANDING, useActionFrame } from "./scenes.ts";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const panel: CSSProperties = { position: "absolute", backgroundColor: "rgba(15, 23, 42, 0.85)", borderRadius: 12, padding: "12px 24px" };

function call(clip: Clip): { text: string; color: string; from: number } | null {
  switch (clip.kind) {
    case "BALL": return { text: "볼", color: "#4ade80", from: ARRIVE + 8 };
    case "CALLED_STRIKE": return { text: "스트라이크", color: "#facc15", from: ARRIVE + 8 };
    case "SWING_MISS": return { text: "헛스윙", color: "#facc15", from: ARRIVE + 8 };
    case "FOUL": return { text: "파울", color: "#facc15", from: ARRIVE + 24 };
    case "STRIKEOUT": return { text: clip.swung ? "헛스윙 삼진" : "루킹 삼진", color: "#f87171", from: ARRIVE + 14 };
    case "WALK": return { text: clip.runs ? "밀어내기 볼넷" : "볼넷", color: "#4ade80", from: ARRIVE + 14 };
    case "HOME_RUN": return null;
  }
}

function Dots({ label, total, on, color }: { label: string; total: number; on: number; color: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, height: 26 }}>
      <div style={{ width: 20, fontSize: 20, fontWeight: 700 }}>{label}</div>
      {Array.from({ length: total }, (_, i) => (
        <div key={i} style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: i < on ? color : "#475569" }} />
      ))}
    </div>
  );
}

/** 투구 위치(포수 시점) */
function ZoneMap({ clip }: { clip: Clip }) {
  const k = 0.9;
  const x = (cm: number) => 70 + Math.max(-70, Math.min(70, cm)) * k;
  const y = (cm: number) => 150 - Math.max(0, Math.min(160, cm)) * k;
  return (
    <svg width={140} height={156} viewBox="0 0 140 156">
      <rect x={x(-PLATE_HALF_WIDTH_CM)} y={y(ZONE_TOP_CM)} width={PLATE_HALF_WIDTH_CM * 2 * k} height={(ZONE_TOP_CM - ZONE_BOTTOM_CM) * k} fill="none" stroke="#e2e8f0" strokeWidth={2} />
      <circle cx={x(clip.pitch.x)} cy={y(clip.pitch.z)} r={9} fill="#facc15" />
    </svg>
  );
}

export function Overlay({ clip }: { clip: Clip }) {
  const frame = useActionFrame(clip.kind);
  const show = (from: number) => interpolate(frame, [from, from + 6], [0, 1], clamp);
  const big = call(clip);
  const count = frame >= ARRIVE + 10 ? clip.after : clip.before;
  const scored = frame >= (clip.kind === "HOME_RUN" ? LANDING : ARRIVE + 40);
  const score = scored ? clip.score.after : clip.score.before;
  // 홈런은 타격 근접 컷을 가리지 않게 컷이 끝난 뒤에 투구 위치를 보여 준다
  const zoneFrom = clip.kind === "HOME_RUN" ? CONTACT_CUT.to : ARRIVE + 2;

  return (
    <>
      <div style={{ ...panel, left: 32, top: 32, padding: "12px 18px" }}>
        <div style={{ fontSize: 24, fontWeight: 700, marginBottom: 4 }}>{clip.inning} · 원정 {score.away} : {score.home} 홈</div>
        <Dots label="B" total={4} on={count.balls} color="#4ade80" />
        <Dots label="S" total={3} on={count.strikes} color="#facc15" />
        <Dots label="O" total={3} on={count.outs} color="#f87171" />
      </div>
      <div style={{ ...panel, left: 32, bottom: 32 }}>
        <div style={{ fontSize: 34, fontWeight: 700 }}>{clip.batter.name}</div>
        <div style={{ fontSize: 24, color: "#cbd5e1" }}>투수 {clip.pitcher.name}</div>
      </div>
      {frame >= zoneFrom && (clip.kind !== "HOME_RUN" || frame < ARRIVE + 50) && (
        <div style={{ ...panel, right: 32, bottom: 32, textAlign: "center", opacity: show(zoneFrom) }}>
          <ZoneMap clip={clip} />
          <div style={{ fontSize: 28, fontWeight: 700 }}>{clip.pitch.speedKmh}km/h {clip.pitch.name}</div>
        </div>
      )}
      {big && frame >= big.from && (
        <div style={{ position: "absolute", left: 0, right: 0, top: 36, textAlign: "center", opacity: show(big.from) }}>
          <div style={{ fontSize: 96, fontWeight: 700, color: big.color, textShadow: "0 5px 0 #0f172a" }}>{big.text}</div>
        </div>
      )}
      {clip.kind === "HOME_RUN" && frame >= LANDING - 8 && (
        <div style={{ position: "absolute", left: 0, right: 0, top: 24, textAlign: "center", opacity: show(LANDING - 8) }}>
          <div style={{ fontSize: 104, fontWeight: 700, color: "#facc15", textShadow: "0 6px 0 #0f172a" }}>
            {clip.runs === 4 ? "만루 홈런" : clip.runs > 1 ? `${clip.runs}점 홈런` : "홈런"}
          </div>
          <div style={{ fontSize: 36, fontWeight: 700, textShadow: "0 3px 0 #0f172a" }}>비거리 {clip.ball!.distanceM}m · 타구 {clip.ball!.exitSpeedKmh}km/h</div>
        </div>
      )}
    </>
  );
}
