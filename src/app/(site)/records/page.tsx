"use client";

import { useState } from "react";
import {
  battingAverage, onBase, qualifiedBatter, qualifiedPitcher, runsPer9, slugging, whip,
} from "../../../league/aggregate.ts";
import type { BattingStats, PitchingStats, PlayerLine } from "../../../league/aggregate.ts";
import { loadRecords } from "../../../lib/firebase/publicData.ts";
import { useAsync } from "../../../lib/useAsync.ts";
import { dateText, inningsText } from "../format.ts";

/** `low`는 낮을수록 좋은 기록 */
interface Column<T> { label: string; value: (s: T) => number; text?: (s: T) => string; low?: boolean }

const three = (v: number) => v.toFixed(3);
const rate = <T,>(label: string, value: (s: T) => number, digits: (v: number) => string, low = false): Column<T> =>
  ({ label, value, text: (s) => digits(value(s)), low });
const count = <T,>(label: string, key: keyof T, low = false): Column<T> => ({ label, value: (s) => s[key] as number, low });

const BATTING: Column<BattingStats>[] = [
  rate("타율", battingAverage, three),
  count("경기", "g"), count("타석", "pa"), count("타수", "ab"), count("안타", "h"), count("2루타", "doubles"), count("3루타", "triples"),
  count("홈런", "hr"), count("타점", "rbi"), count("득점", "r"), count("도루", "sb"), count("도실", "cs", true),
  count("볼넷", "bb"), count("사구", "hbp"), count("삼진", "so", true),
  rate("출루율", onBase, three), rate("장타율", slugging, three), rate("OPS", (s) => onBase(s) + slugging(s), three),
];

const PITCHING: Column<PitchingStats>[] = [
  rate("9이닝 실점", runsPer9, (v) => v.toFixed(2), true),
  count("경기", "g"), count("선발", "gs"),
  { label: "이닝", value: (s) => s.outs, text: (s) => inningsText(s.outs) },
  count("삼진", "so"), count("피안타", "h", true), count("피홈런", "hr", true), count("볼넷", "bb", true), count("사구", "hbp", true),
  count("실점", "r", true), count("투구", "pitches"),
  rate("WHIP", whip, (v) => v.toFixed(2), true),
];

export default function RecordsPage() {
  const { data, error, loading } = useAsync(loadRecords);
  const [tab, setTab] = useState<"batting" | "pitching">("batting");
  const [team, setTeam] = useState("");
  const [qualifiedOnly, setQualifiedOnly] = useState(true);

  if (error) return <p role="alert" className="text-red-700">{error}</p>;
  if (!data || loading) return <p className="text-neutral-500">불러오는 중…</p>;
  const { teams, stats, players } = data;
  if (!stats) return <p className="text-neutral-500">아직 끝난 경기가 없습니다.</p>;

  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const playerName = new Map(players.map((p) => [p.id, p.name]));
  const played = new Map(stats.standings.map((t) => [t.teamId, t.wins + t.losses + t.draws]));
  const keep = (teamId: string, qualified: boolean) => (!team || teamId === team) && (!qualifiedOnly || qualified);

  const shared = { playerName, teamName };
  return (
    <>
      <h1 className="text-lg font-bold">기록실</h1>
      <p className="mt-1 text-sm text-neutral-500">{dateText(stats.date)} 경기까지</p>

      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
        <div className="flex gap-1" role="tablist">
          {(["batting", "pitching"] as const).map((key) => (
            <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
              className={`rounded border px-3 py-1 ${tab === key ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300"}`}>
              {key === "batting" ? "타자" : "투수"}
            </button>
          ))}
        </div>
        <select aria-label="구단" value={team} onChange={(e) => setTeam(e.target.value)} className="rounded border border-neutral-300 px-2 py-1">
          <option value="">전체 구단</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={qualifiedOnly} onChange={(e) => setQualifiedOnly(e.target.checked)} />
          {tab === "batting" ? "규정 타석" : "규정 이닝"}만
        </label>
      </div>

      {tab === "batting" ? (
        <StatsTable key="batting" {...shared} columns={BATTING}
          lines={stats.batting.filter((l) => keep(l.teamId, qualifiedBatter(l, played.get(l.teamId) ?? 0)))} />
      ) : (
        <StatsTable key="pitching" {...shared} columns={PITCHING}
          lines={stats.pitching.filter((l) => keep(l.teamId, qualifiedPitcher(l, played.get(l.teamId) ?? 0)))} />
      )}
      <p className="mt-3 text-xs text-neutral-500">열 제목을 누르면 그 기록 순으로 정렬합니다. 규정 타석은 팀 경기 × 3.1, 규정 이닝은 팀 경기 × 1입니다.</p>
    </>
  );
}

function StatsTable<T>({ lines, columns, playerName, teamName }: {
  lines: PlayerLine<T>[];
  columns: Column<T>[];
  playerName: Map<string, string>;
  teamName: Map<string, string>;
}) {
  const [sortBy, setSortBy] = useState(columns[0].label);
  const column = columns.find((c) => c.label === sortBy) ?? columns[0];
  const sorted = [...lines].sort((a, b) => (column.low ? 1 : -1) * (column.value(a) - column.value(b)));

  if (sorted.length === 0) return <p className="mt-4 text-sm text-neutral-500">해당하는 선수가 없습니다.</p>;
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
        <thead className="border-b border-neutral-300 text-neutral-500">
          <tr>
            <th className="px-2 py-2 font-medium">#</th>
            <th className="sticky left-0 bg-white px-2 py-2 text-left font-medium">선수</th>
            <th className="px-2 py-2 text-left font-medium">구단</th>
            {columns.map((c) => (
              <th key={c.label} aria-sort={c === column ? (c.low ? "ascending" : "descending") : undefined} className="px-2 py-2 font-medium">
                <button onClick={() => setSortBy(c.label)} className={c === column ? "font-bold text-neutral-900" : ""}>{c.label}</button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((line, i) => (
            <tr key={line.playerId} className="border-b border-neutral-100">
              <td className="px-2 py-1.5 text-neutral-400">{i + 1}</td>
              <td className="sticky left-0 bg-white px-2 py-1.5 text-left font-medium">{playerName.get(line.playerId) ?? line.playerId}</td>
              <td className="px-2 py-1.5 text-left text-neutral-500">{teamName.get(line.teamId) ?? line.teamId}</td>
              {columns.map((c) => <td key={c.label} className="px-2 py-1.5">{c.text ? c.text(line) : c.value(line)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
