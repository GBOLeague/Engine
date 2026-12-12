"use client";

import { useState } from "react";
import Link from "next/link";
import { qualifiedBatter, qualifiedPitcher } from "../../../league/aggregate.ts";
import type { PlayerLine } from "../../../league/aggregate.ts";
import { loadRecords } from "../../../lib/firebase/publicData.ts";
import { useAsync } from "../../../lib/useAsync.ts";
import { BATTING, PITCHING } from "../columns.ts";
import type { Column } from "../columns.ts";
import { dateText } from "../format.ts";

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
              <td className="sticky left-0 bg-white px-2 py-1.5 text-left font-medium"><Link href={`/players/${line.playerId}`} className="hover:underline">{playerName.get(line.playerId) ?? line.playerId}</Link></td>
              <td className="px-2 py-1.5 text-left text-neutral-500">{teamName.get(line.teamId) ?? line.teamId}</td>
              {columns.map((c) => <td key={c.label} className="px-2 py-1.5">{c.text ? c.text(line) : c.value(line)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
