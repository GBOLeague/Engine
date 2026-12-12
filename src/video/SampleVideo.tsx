// 60초 검증 샘플 장면: 소개 10초, 투구·타격 15초, 홈런(주요 장면) 15초, 점수판 10초, 종료·수훈 선수 10초.
// Remotion 웹 렌더러는 일부 CSS만 지원하므로(공식 문서 limitations) 단순한 인라인 스타일만 쓴다.

import { AbsoluteFill, interpolate, Sequence, useCurrentFrame } from "remotion";
import type { CSSProperties, ReactNode } from "react";
import { PLATE_HALF_WIDTH_CM, ZONE_BOTTOM_CM, ZONE_TOP_CM } from "../engine/pitching.ts";
import type { SampleStory } from "./story.ts";

export const FPS = 30;
export const WIDTH = 1280;
export const HEIGHT = 720;
const SECONDS = { intro: 10, atBat: 15, highlight: 15, board: 10, end: 10 };
export const DURATION_IN_FRAMES = Object.values(SECONDS).reduce((a, b) => a + b, 0) * FPS;

const AWAY = "#2563eb";
const HOME = "#dc2626";

export function SampleVideo({ story }: { story: SampleStory }) {
  const scenes: Array<[keyof typeof SECONDS, ReactNode]> = [
    ["intro", <Intro key="intro" story={story} />],
    ["atBat", <AtBatScene key="atBat" story={story} />],
    ["highlight", <Highlight key="highlight" story={story} />],
    ["board", <Board key="board" story={story} />],
    ["end", <End key="end" story={story} />],
  ];
  let from = 0;
  return (
    <AbsoluteFill style={{ backgroundColor: "#0f172a", color: "#ffffff", fontFamily: "'Malgun Gothic', sans-serif" }}>
      {scenes.map(([key, scene]) => {
        const start = from;
        from += SECONDS[key] * FPS;
        return <Sequence key={key} from={start} durationInFrames={SECONDS[key] * FPS}>{scene}</Sequence>;
      })}
    </AbsoluteFill>
  );
}

/** `at` 프레임부터 떠오르며 나타난다 */
function Rise({ at, children, style }: { at: number; children: ReactNode; style?: CSSProperties }) {
  const frame = useCurrentFrame();
  const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
  const opacity = interpolate(frame, [at, at + 12], [0, 1], clamp);
  const y = interpolate(frame, [at, at + 12], [24, 0], clamp);
  return <div style={{ opacity, transform: `translateY(${y}px)`, ...style }}>{children}</div>;
}

const center: CSSProperties = { display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" };

function Intro({ story }: { story: SampleStory }) {
  return (
    <AbsoluteFill style={center}>
      <Rise at={0} style={{ fontSize: 32, color: "#94a3b8" }}>GBO 하이라이트 · {story.date}</Rise>
      <div style={{ display: "flex", alignItems: "center", gap: 48, marginTop: 40 }}>
        {(["away", "home"] as const).map((side, i) => (
          <Rise key={side} at={20 + i * 20} style={{ width: 440, padding: "40px 0", borderRadius: 24, textAlign: "center", backgroundColor: side === "away" ? AWAY : HOME }}>
            <div style={{ fontSize: 52, fontWeight: 700 }}>{story[side].name}</div>
            <div style={{ fontSize: 30, marginTop: 16 }}>선발 {story[side].starter}</div>
          </Rise>
        ))}
      </div>
    </AbsoluteFill>
  );
}

function AtBatScene({ story }: { story: SampleStory }) {
  const frame = useCurrentFrame();
  const { atBat } = story;
  // 마지막 3초는 결과를 보여 준다
  const step = Math.floor((12 * FPS - 30) / atBat.pitches.length);
  const shown = atBat.pitches.filter((_, i) => frame >= 30 + i * step).length;
  const scale = 3.2;
  const x = (cm: number) => 300 + cm * scale;
  const y = (cm: number) => 520 - cm * scale;

  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 80, top: 48, fontSize: 36, fontWeight: 700 }}>
        {atBat.inning} · 타자 {atBat.batter} <span style={{ color: "#94a3b8" }}>vs 투수 {atBat.pitcher}</span>
      </div>
      <svg width={600} height={600} viewBox="0 0 600 600" style={{ position: "absolute", left: 40, top: 100 }}>
        <rect x={x(-PLATE_HALF_WIDTH_CM)} y={y(ZONE_TOP_CM)} width={PLATE_HALF_WIDTH_CM * 2 * scale} height={(ZONE_TOP_CM - ZONE_BOTTOM_CM) * scale} fill="none" stroke="#e2e8f0" strokeWidth={3} />
        {atBat.pitches.slice(0, shown).map((p, i) => (
          <g key={i}>
            <circle cx={x(Math.max(-88, Math.min(88, p.x)))} cy={y(Math.max(-20, Math.min(155, p.z)))} r={18} fill={i === shown - 1 ? "#facc15" : "#64748b"} />
            <text x={x(Math.max(-88, Math.min(88, p.x)))} y={y(Math.max(-20, Math.min(155, p.z))) + 7} textAnchor="middle" fontSize={20} fontWeight={700} fill="#0f172a">{i + 1}</text>
          </g>
        ))}
      </svg>
      <div style={{ position: "absolute", left: 680, top: 140, width: 540 }}>
        {atBat.pitches.slice(0, shown).slice(-9).map((p) => (
          <div key={p.label} style={{ fontSize: 30, padding: "8px 0", borderBottom: "1px solid #334155" }}>{p.label}</div>
        ))}
        <Rise at={12 * FPS} style={{ fontSize: 44, fontWeight: 700, color: "#facc15", marginTop: 24 }}>{atBat.result}</Rise>
      </div>
    </AbsoluteFill>
  );
}

function Highlight({ story }: { story: SampleStory }) {
  const h = story.highlight;
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, 18], [2.4, 1], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={center}>
      <div style={{ fontSize: 120, fontWeight: 700, color: "#facc15", transform: `scale(${scale})` }}>{h.title}</div>
      <Rise at={30} style={{ fontSize: 44, marginTop: 8 }}>{h.inning} {h.batter} · {h.result}</Rise>
      <div style={{ display: "flex", gap: 32, marginTop: 40 }}>
        {h.facts.map((f, i) => (
          <Rise key={f.label} at={90 + i * 30} style={{ width: 260, padding: "20px 0", textAlign: "center", borderRadius: 16, backgroundColor: "#1e293b" }}>
            <div style={{ fontSize: 24, color: "#94a3b8" }}>{f.label}</div>
            <div style={{ fontSize: 56, fontWeight: 700 }}>{f.value}</div>
          </Rise>
        ))}
      </div>
      <Rise at={210} style={{ fontSize: 28, marginTop: 36, color: "#cbd5e1", maxWidth: 1100, textAlign: "center" }}>{h.moves}</Rise>
      <Rise at={270} style={{ fontSize: 48, marginTop: 24, fontWeight: 700 }}>
        {story.away.name} {frame < 310 ? h.before.away : h.after.away} : {frame < 310 ? h.before.home : h.after.home} {story.home.name}
      </Rise>
    </AbsoluteFill>
  );
}

function Board({ story }: { story: SampleStory }) {
  const frame = useCurrentFrame();
  const innings = Math.max(9, story.lineScore.away.length);
  // 반이닝이 하나씩 채워진다 (8초 동안)
  const revealed = Math.floor(interpolate(frame, [15, 8 * FPS], [0, innings * 2], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const cell: CSSProperties = { width: 72, textAlign: "center", fontSize: 36, padding: "18px 0" };
  return (
    <AbsoluteFill style={center}>
      <div style={{ fontSize: 32, color: "#94a3b8", marginBottom: 32 }}>이닝별 점수</div>
      <div style={{ display: "flex", color: "#94a3b8" }}>
        <div style={{ width: 320 }} />
        {Array.from({ length: innings }, (_, i) => <div key={i} style={cell}>{i + 1}</div>)}
        <div style={{ ...cell, width: 100 }}>R</div>
      </div>
      {(["away", "home"] as const).map((side, row) => {
        const values = story.lineScore[side];
        const visible = (i: number) => i * 2 + row < revealed;
        const total = values.reduce<number>((sum, v, i) => sum + (visible(i) ? v ?? 0 : 0), 0);
        return (
          <div key={side} style={{ display: "flex", borderTop: "2px solid #334155" }}>
            <div style={{ ...cell, width: 320, textAlign: "left", fontWeight: 700 }}>{story[side].name}</div>
            {Array.from({ length: innings }, (_, i) => (
              <div key={i} style={cell}>{visible(i) ? (i < values.length ? values[i] ?? "X" : "") : ""}</div>
            ))}
            <div style={{ ...cell, width: 100, fontWeight: 700, color: "#facc15" }}>{total}</div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
}

function End({ story }: { story: SampleStory }) {
  return (
    <AbsoluteFill style={center}>
      <Rise at={0} style={{ fontSize: 40, color: "#94a3b8" }}>경기 종료</Rise>
      <Rise at={20} style={{ fontSize: 68, fontWeight: 700, marginTop: 16 }}>
        {story.away.name} {story.score.away} : {story.score.home} {story.home.name}
      </Rise>
      <Rise at={40} style={{ fontSize: 34, marginTop: 8, color: "#facc15" }}>{story.winner ? `${story.winner} 승리` : "무승부"}</Rise>
      <Rise at={90} style={{ marginTop: 56, padding: "32px 80px", borderRadius: 24, backgroundColor: "#1e293b", textAlign: "center" }}>
        <div style={{ fontSize: 26, color: "#94a3b8" }}>오늘의 타자</div>
        <div style={{ fontSize: 60, fontWeight: 700, marginTop: 8 }}>{story.player.name}</div>
        <div style={{ fontSize: 32, marginTop: 8 }}>{story.player.line}</div>
      </Rise>
    </AbsoluteFill>
  );
}
