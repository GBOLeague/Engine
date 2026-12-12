"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback } from "react";
import type { ReactNode } from "react";
import { handLabel } from "../../../../league/handedness.ts";
import { POSITION_NAME, ROLE_NAME } from "../../../../league/leagueDocs.ts";
import type { PlayerDoc } from "../../../../league/leagueDocs.ts";
import { loadTeam } from "../../../../lib/firebase/publicData.ts";
import { useAsync } from "../../../../lib/useAsync.ts";
import { BATTING, PITCHING } from "../../columns.ts";
import type { Column } from "../../columns.ts";
import { dateText } from "../../format.ts";

/** 구단 페이지에는 주요 기록만 둔다. 전체 기록은 선수 페이지와 기록실에서 본다 */
const pick = <T,>(columns: Column<T>[], labels: string[]) => labels.map((l) => columns.find((c) => c.label === l)!);
const BATTER_COLUMNS = pick(BATTING, ["타율", "경기", "타석", "안타", "홈런", "타점", "도루", "OPS"]);
const PITCHER_COLUMNS = pick(PITCHING, ["9이닝 실점", "경기", "선발", "이닝", "삼진", "볼넷", "WHIP"]);

export default function TeamPage() {
  const { teamId } = useParams<{ teamId: string }>();
  const load = useCallback(() => loadTeam(teamId), [teamId]);
  const { data, error, loading } = useAsync(load);

  if (error) return <p role="alert" className="text-red-700">{error}</p>;
  if (loading) return <p className="text-neutral-500">불러오는 중…</p>;
  if (!data) return <p className="text-neutral-500">구단을 찾을 수 없습니다.</p>;

  const { team, stats, players } = data;
  const record = stats?.standings.find((t) => t.teamId === team.id);
  const batters = players.filter((p) => p.kind === "batter").sort((a, b) => a.lineupOrder - b.lineupOrder);
  // 선발을 먼저, 같은 역할끼리는 ID 순
  const pitchers = players.filter((p) => p.kind === "pitcher").sort((a, b) => a.id.localeCompare(b.id));
  const roleOrder = Object.keys(ROLE_NAME);
  pitchers.sort((a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role));

  return (
    <>
      <Link href="/teams" className="text-sm text-neutral-500 underline">← 구단 목록</Link>
      <h1 className="mt-2 text-2xl font-bold">{team.name}</h1>
      <p className="mt-1 text-sm text-neutral-500">
        {record ? `${record.rank}위 · ${record.wins}승 ${record.losses}패 ${record.draws}무 (${dateText(stats!.date)} 경기까지)` : "경기 전"}
        {team.stadiumName && ` · 홈 ${team.stadiumName}`}
      </p>

      <Roster title="타자" head={["타순", "수비"]} players={batters} lead={(p) => [p.lineupOrder, POSITION_NAME[p.position]]}
        columns={BATTER_COLUMNS} lines={new Map(stats?.batting.map((l) => [l.playerId, l]))} />
      <Roster title="투수" head={["역할"]} players={pitchers} lead={(p) => [ROLE_NAME[p.role]]}
        columns={PITCHER_COLUMNS} lines={new Map(stats?.pitching.map((l) => [l.playerId, l]))} />
    </>
  );
}

function Roster<P extends PlayerDoc, T>({ title, head, players, lead, columns, lines }: {
  title: string;
  head: string[];
  players: P[];
  lead: (p: P) => ReactNode[];
  columns: Column<T>[];
  lines: Map<string, T>;
}) {
  return (
    <section className="mt-6">
      <h2 className="font-bold">{title}</h2>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
          <thead className="border-b border-neutral-300 text-neutral-500">
            <tr>
              {head.map((h) => <th key={h} className="px-2 py-2 text-left font-medium">{h}</th>)}
              <th className="px-2 py-2 text-left font-medium">선수</th>
              <th className="px-2 py-2 text-left font-medium">투타</th>
              {columns.map((c) => <th key={c.label} className="px-2 py-2 font-medium">{c.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {players.map((p) => {
              const line = lines.get(p.id);
              return (
                <tr key={p.id} className="border-b border-neutral-100">
                  {lead(p).map((cell, i) => <td key={head[i]} className="px-2 py-1.5 text-left">{cell}</td>)}
                  <td className="px-2 py-1.5 text-left font-medium"><Link href={`/players/${p.id}`} className="hover:underline">{p.name}</Link></td>
                  <td className="px-2 py-1.5 text-left text-neutral-500">{handLabel(p)}</td>
                  {columns.map((c) => <td key={c.label} className="px-2 py-1.5">{line ? (c.text ? c.text(line) : c.value(line)) : "-"}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
