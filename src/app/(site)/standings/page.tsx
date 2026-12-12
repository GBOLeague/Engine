"use client";

import Link from "next/link";
import { loadStandings } from "../../../lib/firebase/publicData.ts";
import { useAsync } from "../../../lib/useAsync.ts";
import { dateText } from "../format.ts";

export default function StandingsPage() {
  const { data, error, loading } = useAsync(loadStandings);

  if (error) return <p role="alert" className="text-red-700">{error}</p>;
  if (!data || loading) return <p className="text-neutral-500">불러오는 중…</p>;
  const { teams, stats } = data;
  if (!stats) return <p className="text-neutral-500">아직 끝난 경기가 없습니다.</p>;

  const name = new Map(teams.map((t) => [t.id, t.name]));
  const head = ["순위", "구단", "경기", "승", "패", "무", "승률", "게임차", "득점", "실점", "득실차"];

  return (
    <>
      <h1 className="text-lg font-bold">순위</h1>
      <p className="mt-1 text-sm text-neutral-500">{dateText(stats.date)} 경기까지</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
          <thead className="border-b border-neutral-300 text-neutral-500">
            <tr>{head.map((h) => <th key={h} className={`px-2 py-2 font-medium ${h === "구단" ? "text-left" : ""}`}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {stats.standings.map((t) => (
              <tr key={t.teamId} className={`border-b border-neutral-100 ${t.rank === 5 ? "!border-neutral-400" : ""}`}>
                <td className="px-2 py-2">{t.rank}</td>
                <td className="px-2 py-2 text-left font-medium"><Link href={`/teams/${t.teamId}`} className="hover:underline">{name.get(t.teamId) ?? t.teamId}</Link></td>
                <td className="px-2 py-2">{t.wins + t.losses + t.draws}</td>
                <td className="px-2 py-2">{t.wins}</td>
                <td className="px-2 py-2">{t.losses}</td>
                <td className="px-2 py-2">{t.draws}</td>
                <td className="px-2 py-2">{t.winPct.toFixed(3)}</td>
                <td className="px-2 py-2">{t.gamesBehind === 0 ? "-" : t.gamesBehind.toFixed(1)}</td>
                <td className="px-2 py-2">{t.runsFor}</td>
                <td className="px-2 py-2">{t.runsAgainst}</td>
                <td className="px-2 py-2">{t.runDiff > 0 ? `+${t.runDiff}` : t.runDiff}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-neutral-500">승률은 무승부를 빼고 계산합니다. 승률이 같으면 상대 전적, 득실차 순으로 가립니다.</p>
    </>
  );
}
