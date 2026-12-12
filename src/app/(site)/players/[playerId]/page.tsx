"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback } from "react";
import { handLabel } from "../../../../league/handedness.ts";
import { POSITION_NAME, ROLE_NAME } from "../../../../league/leagueDocs.ts";
import { loadPlayer } from "../../../../lib/firebase/publicData.ts";
import { useAsync } from "../../../../lib/useAsync.ts";
import { BATTING, PITCHING } from "../../columns.ts";
import type { Column } from "../../columns.ts";
import { dateText } from "../../format.ts";

export default function PlayerPage() {
  const { playerId } = useParams<{ playerId: string }>();
  const load = useCallback(() => loadPlayer(playerId), [playerId]);
  const { data, error, loading } = useAsync(load);

  if (error) return <p role="alert" className="text-red-700">{error}</p>;
  if (loading) return <p className="text-neutral-500">불러오는 중…</p>;
  if (!data) return <p className="text-neutral-500">선수를 찾을 수 없습니다.</p>;

  const { player, team, stats } = data;
  const batting = stats?.batting.find((l) => l.playerId === player.id);
  const pitching = stats?.pitching.find((l) => l.playerId === player.id);

  return (
    <>
      <Link href={`/teams/${player.teamId}`} className="text-sm text-neutral-500 underline">← {team?.name ?? player.teamId}</Link>
      <h1 className="mt-2 text-2xl font-bold">{player.name}</h1>
      <p className="mt-1 text-sm text-neutral-500">
        {[player.kind === "batter" ? POSITION_NAME[player.position] : `투수 (${ROLE_NAME[player.role]})`, handLabel(player)].filter(Boolean).join(" · ")}
      </p>

      {stats && (batting || pitching) ? (
        <>
          <p className="mt-6 text-sm text-neutral-500">시즌 기록 · {dateText(stats.date)} 경기까지</p>
          {batting && <Summary title="타격" columns={BATTING} line={batting} />}
          {pitching && <Summary title="투구" columns={PITCHING} line={pitching} />}
        </>
      ) : (
        <p className="mt-6 text-sm text-neutral-500">아직 출전 기록이 없습니다.</p>
      )}
    </>
  );
}

function Summary<T>({ title, columns, line }: { title: string; columns: Column<T>[]; line: T }) {
  return (
    <section className="mt-3">
      <h2 className="font-bold">{title}</h2>
      <dl className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
        {columns.map((c) => (
          <div key={c.label} className="rounded border border-neutral-200 px-3 py-2">
            <dt className="text-xs text-neutral-500">{c.label}</dt>
            <dd className="mt-0.5 text-lg font-medium tabular-nums">{c.text ? c.text(line) : c.value(line)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
