"use client";

import Link from "next/link";
import { loadStandings } from "../../../lib/firebase/publicData.ts";
import { useAsync } from "../../../lib/useAsync.ts";

export default function TeamsPage() {
  const { data, error, loading } = useAsync(loadStandings);

  if (error) return <p role="alert" className="text-red-700">{error}</p>;
  if (!data || loading) return <p className="text-neutral-500">불러오는 중…</p>;
  const { teams, stats } = data;
  if (teams.length === 0) return <p className="text-neutral-500">아직 구단이 없습니다.</p>;

  const record = new Map(stats?.standings.map((t) => [t.teamId, t]));
  return (
    <>
      <h1 className="text-lg font-bold">구단</h1>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {teams.map((t) => {
          const r = record.get(t.id);
          return (
            <li key={t.id}>
              <Link href={`/teams/${t.id}`} className="block rounded-lg border border-neutral-200 p-4 hover:bg-neutral-50">
                <p className="font-medium">{t.name}</p>
                <p className="mt-1 text-sm text-neutral-500">{r ? `${r.rank}위 · ${r.wins}승 ${r.losses}패 ${r.draws}무` : "경기 전"}</p>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
