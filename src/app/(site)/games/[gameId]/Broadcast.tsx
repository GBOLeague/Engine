"use client";

// 문자중계 화면: 경과 시간까지의 장면만 보여 준다.

import { useState } from "react";
import { POSITION_NAME } from "../../../../league/leagueDocs.ts";
import type { PlayerDoc } from "../../../../league/leagueDocs.ts";
import { handLabel } from "../../../../league/handedness.ts";
import type { Hand } from "../../../../league/handedness.ts";
import { PLATE_HALF_WIDTH_CM, ZONE_BOTTOM_CM, ZONE_TOP_CM } from "../../../../engine/pitching.ts";
import type { Pitch } from "../../../../model/atBat.ts";
import { halfLabel, visibleCount } from "../../../../broadcast/replay.ts";
import type { Frame, LiveState } from "../../../../broadcast/replay.ts";

const COLOR: Record<Pitch["result"], string> = {
  BALL: "#16a34a", STRIKE: "#eab308", SWING_MISS: "#dc2626", FOUL: "#f97316", IN_PLAY: "#2563eb", HIT_BY_PITCH: "#7c3aed",
};
/** 수비 위치 번호 → 그림에서의 좌표 (%) */
const SPOTS: Record<number, [number, number]> = {
  1: [50, 62], 2: [50, 94], 3: [78, 53], 4: [63, 45], 5: [22, 53], 6: [37, 45], 7: [16, 24], 8: [50, 10], 9: [84, 24],
};

export default function Broadcast({ frames, elapsed, teamNames, players, teamIds }: {
  frames: Frame[];
  elapsed: number;
  teamNames: { away: string; home: string };
  teamIds: { away: string; home: string };
  players: PlayerDoc[];
}) {
  const count = visibleCount(frames, elapsed);
  const shown = frames.slice(0, count);
  const current = shown.at(-1);
  const [picked, setPicked] = useState<number | null>(null); // null = 최신 이닝을 따라간다

  if (!current) return <p className="mt-6 text-center text-neutral-500">곧 경기가 시작됩니다.</p>;

  const state = current.state;
  const inning = picked ?? current.inning;
  const innings = [...new Set(shown.map((f) => f.inning))];
  const player = new Map(players.map((p) => [p.id, p]));
  const name = (id: string | null) => (id ? (player.get(id)?.name ?? id) : "-");
  const fieldingTeam = state.half === "TOP" ? teamIds.home : teamIds.away;
  const batter = state.batterId ? player.get(state.batterId) : undefined;
  const pitcher = state.pitcherId ? player.get(state.pitcherId) : undefined;

  return (
    <div className="mt-4">
      <LineScore state={state} teamNames={teamNames} />

      <div className="mt-4 grid gap-4 md:grid-cols-[1fr_220px]">
        <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-green-700 text-xs text-white">
          <svg viewBox="0 0 100 75" className="absolute inset-0 h-full w-full" aria-hidden>
            <path d="M50 66 L2 24 Q50 -18 98 24 Z" fill="#15803d" />
            <path d="M50 66 L30 48 L50 30 L70 48 Z" fill="#a16207" opacity="0.8" />
            {([["third", 30, 48], ["second", 50, 30], ["first", 70, 48]] as const).map(([base, x, y]) => (
              <rect key={base} x={x - 2.5} y={y - 2.5} width="5" height="5" transform={`rotate(45 ${x} ${y})`} fill={state.runners[base] ? "#facc15" : "#ffffff"} />
            ))}
          </svg>
          {players.filter((p) => p.kind === "batter" && p.teamId === fieldingTeam && p.position !== "DH").map((p) => (
            p.kind === "batter" && p.position !== "DH" && <Spot key={p.id} at={SPOTS[p.position]} label={p.name} title={POSITION_NAME[p.position]} />
          ))}
          <Spot at={SPOTS[1]} label={name(state.pitcherId)} title="투수" />
          {([["first", 80, 74], ["second", 50, 30], ["third", 20, 74]] as const).map(([base, x, y]) =>
            state.runners[base] && <Spot key={base} at={[x, y]} label={name(state.runners[base])} title="주자" runner />,
          )}
          <svg viewBox="0 0 100 75" className="absolute inset-0 h-full w-full" aria-hidden>
            <path d="M47.5 63.5 h5 v2.2 l-2.5 2.3 l-2.5 -2.3 Z" fill="#ffffff" />
          </svg>
          {/* 포수 시점: 우타자는 홈플레이트 왼쪽, 좌타자는 오른쪽 타석 */}
          {batter?.bats && <Spot at={[batter.bats === "R" ? 36 : 64, 87]} label={batter.name} title={`타자 (${handLabel(batter)})`} runner />}
          <div className="absolute left-2 top-2 rounded bg-black/60 px-2 py-1">
            <p className="font-bold">{halfLabel(state.inning, state.half)}</p>
            <Dots label="B" n={state.balls} max={3} color="bg-green-400" />
            <Dots label="S" n={state.strikes} max={2} color="bg-yellow-400" />
            <Dots label="O" n={Math.min(state.outs, 3)} max={state.outs >= 3 ? 3 : 2} color="bg-red-500" />
          </div>
        </div>

        <div className="rounded-lg border border-neutral-200 p-3 text-sm">
          <p><span className="text-neutral-500">투수</span> <b>{name(state.pitcherId)}</b> <span className="text-neutral-400">{handLabel(pitcher)} {state.pitcherPitches}구</span></p>
          <p><span className="text-neutral-500">타자</span> <b>{name(state.batterId)}</b> <span className="text-neutral-400">{handLabel(batter)}</span></p>
          <Zone pitches={state.atBatPitches} batterSide={batter?.bats} />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap gap-1" aria-label="이닝 선택">
        {innings.map((n) => (
          <button key={n} aria-pressed={n === inning} onClick={() => setPicked(n === current.inning ? null : n)} className={`rounded border px-3 py-1 text-sm ${n === inning ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300"}`}>
            {n}회
          </button>
        ))}
      </div>
      <ol className="mt-3 space-y-1 text-sm" aria-live="polite">
        {shown.filter((f) => f.inning === inning).reverse().map((f, i) => <Entry key={`${inning}-${i}`} frame={f} />)}
      </ol>
    </div>
  );
}

function Entry({ frame }: { frame: Frame }) {
  if (frame.kind === "half" || frame.kind === "end") return <li className="border-t border-neutral-200 py-2 text-center font-bold">{frame.text}</li>;
  if (frame.kind === "batter") return <li className="mb-2 border-b border-neutral-100 pb-1 font-medium">{frame.text}</li>;
  if (frame.kind === "result") {
    return (
      <li className="rounded bg-neutral-100 px-3 py-2">
        <p className="font-bold">{frame.text}</p>
        {frame.detail && <p className="text-neutral-600">{frame.detail}</p>}
      </li>
    );
  }
  return <li className={`px-3 ${frame.kind === "event" ? "font-medium text-blue-700" : "text-neutral-700"}`}>{frame.text}</li>;
}

function LineScore({ state, teamNames }: { state: LiveState; teamNames: { away: string; home: string } }) {
  const innings = Math.max(9, state.line.away.length);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-neutral-500">
            <th />
            {Array.from({ length: innings }, (_, i) => <th key={i} className="px-2 font-medium">{i + 1}</th>)}
            <th className="px-2 font-medium">R</th>
          </tr>
        </thead>
        <tbody>
          {(["away", "home"] as const).map((side) => (
            <tr key={side} className="border-t border-neutral-100">
              <th className="whitespace-nowrap py-1 pr-3 text-left font-medium">{teamNames[side]}</th>
              {Array.from({ length: innings }, (_, i) => <td key={i} className="px-2 text-center tabular-nums">{state.line[side][i] ?? ""}</td>)}
              <td className="px-2 text-center font-bold tabular-nums">{state.score[side]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 타석에 선 타자 그림. 포수 시점이라 우타자는 왼쪽(x 음수), 좌타자는 오른쪽에 서고 방망이는 플레이트 반대쪽 위로 든다 */
function BatterFigure({ side, ground }: { side: Hand; ground: number }) {
  const mirror = side === "R" ? 1 : -1;
  return (
    <g transform={`translate(${-62 * mirror} 0) scale(${mirror} 1)`} stroke="#a3a3a3" strokeWidth="6" strokeLinecap="round" fill="none">
      <circle cx="0" cy={ground - 122} r="8" fill="#a3a3a3" stroke="none" />
      <path d={`M0 ${ground - 110} L0 ${ground - 60} M0 ${ground - 60} L-10 ${ground - 8} M0 ${ground - 60} L12 ${ground - 8} M0 ${ground - 100} L12 ${ground - 92} L-6 ${ground - 108}`} />
      <path d={`M-6 ${ground - 108} L-15 ${ground - 142}`} strokeWidth="4" />
    </g>
  );
}

function Spot({ at: [x, y], label, title, runner }: { at: [number, number]; label: string; title: string; runner?: boolean }) {
  return (
    <span title={title} style={{ left: `${x}%`, top: `${y}%` }} className={`absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded px-1.5 py-0.5 ${runner ? "bg-yellow-300 font-bold text-neutral-900" : "bg-black/50"}`}>
      {label}
    </span>
  );
}

function Dots({ label, n, max, color }: { label: string; n: number; max: number; color: string }) {
  return (
    <p className="mt-0.5 flex items-center gap-1" aria-label={`${label} ${n}`}>
      <span className="w-3">{label}</span>
      {Array.from({ length: max }, (_, i) => <span key={i} className={`h-2.5 w-2.5 rounded-full ${i < n ? color : "bg-white/25"}`} />)}
    </p>
  );
}

/** 투구 위치 (포수 시점). 저장된 좌표(cm)를 그대로 찍는다 */
function Zone({ pitches, batterSide }: { pitches: Pitch[]; batterSide: Hand | undefined }) {
  const HEIGHT = 150;
  return (
    <svg viewBox={`-80 0 160 ${HEIGHT}`} className="mx-auto mt-2 w-48" role="img" aria-label={`투구 위치 (포수 시점${batterSide ? `, ${batterSide === "R" ? "우타자 왼쪽" : "좌타자 오른쪽"}` : ""})`}>
      {batterSide && <BatterFigure side={batterSide} ground={HEIGHT} />}
      <rect x={-PLATE_HALF_WIDTH_CM} y={HEIGHT - ZONE_TOP_CM} width={PLATE_HALF_WIDTH_CM * 2} height={ZONE_TOP_CM - ZONE_BOTTOM_CM} fill="none" stroke="#525252" />
      {pitches.map((p, i) => (
        <g key={p.pitchNo}>
          <circle cx={p.location.x} cy={HEIGHT - p.location.z} r="6" fill={COLOR[p.result]} />
          <text x={p.location.x} y={HEIGHT - p.location.z + 2.8} textAnchor="middle" fontSize="8" fill="#ffffff">{i + 1}</text>
        </g>
      ))}
    </svg>
  );
}
