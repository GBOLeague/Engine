"use client";

import Link from "next/link";
import { useState } from "react";
import type { FormEvent } from "react";
import { buildSeason } from "../../../../league/seasonDocs.ts";
import type { GameDoc, SeasonDoc } from "../../../../league/seasonDocs.ts";
import type { TeamDoc } from "../../../../league/leagueDocs.ts";
import { createSeason, loadSeason, loadTeams } from "../../../../lib/firebase/leagueData.ts";
import { errorText, useAsync } from "../../../../lib/useAsync.ts";

const load = async () => ({ teams: await loadTeams(), current: await loadSeason() });

export default function SchedulePage() {
  const { data, error, loading, reload } = useAsync(load);

  return (
    <>
      <h1 className="text-2xl font-bold">경기 일정</h1>
      {loading && <p className="mt-4 text-neutral-500">불러오는 중…</p>}
      {error && <p role="alert" className="mt-4 text-red-700">{error}</p>}
      {data && data.teams.length !== 10 && (
        <p className="mt-4">
          구단 10개가 있어야 일정을 만들 수 있습니다. <Link href="/admin/teams" className="underline">구단 만들기</Link>
        </p>
      )}
      {data && data.teams.length === 10 && !data.current && <CreateForm teams={data.teams} onCreated={reload} />}
      {data?.current && <ScheduleView teams={data.teams} season={data.current.season} games={data.current.games} />}
    </>
  );
}

function CreateForm({ teams, onCreated }: { teams: TeamDoc[]; onCreated: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError("");
    setBusy(true);
    try {
      const { season, games } = buildSeason(teams.map((t) => t.id), {
        id: "season-1",
        name: String(f.get("name")).trim() || "시즌 1",
        startDate: String(f.get("startDate")),
        revealTime: String(f.get("revealTime")),
      });
      await createSeason(season, games);
      onCreated();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const field = "mt-1 w-full rounded border border-neutral-300 px-3 py-2";
  return (
    <form onSubmit={submit} className="mt-4 flex max-w-sm flex-col gap-3">
      <p className="text-sm text-neutral-500">9주, 화~일 하루 5경기, 총 270경기를 만듭니다. 만든 일정은 이 화면에서 지울 수 없습니다.</p>
      <label className="text-sm">시즌 이름<input name="name" defaultValue="시즌 1" className={field} /></label>
      <label className="text-sm">개막일 (화요일)<input name="startDate" type="date" required className={field} /></label>
      <label className="text-sm">매일 결과 공개 시각 (KST)<input name="revealTime" type="time" required className={field} /></label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button disabled={busy} className="rounded bg-neutral-900 px-3 py-2 text-sm text-white disabled:opacity-50">
        {busy ? "저장 중…" : "일정 생성·저장"}
      </button>
    </form>
  );
}

function ScheduleView({ teams, season, games }: { teams: TeamDoc[]; season: SeasonDoc; games: GameDoc[] }) {
  const [week, setWeek] = useState(1);
  const name = new Map(teams.map((t) => [t.id, t.name]));
  const shown = games.filter((g) => g.week === week);
  const dates = [...new Set(shown.map((g) => g.date))];
  const weeks = [...new Set(games.map((g) => g.week))];

  return (
    <>
      <p className="mt-2 text-sm text-neutral-500">
        {season.name} · 개막 {season.startDate} · 매일 {season.revealTime}(KST) 공개 · {games.length}경기
        {games.length !== season.totalGames && <span className="text-red-700"> (저장 누락: 기대 {season.totalGames}경기)</span>}
      </p>
      <div className="mt-4 flex flex-wrap gap-1">
        {weeks.map((w) => (
          <button key={w} onClick={() => setWeek(w)} aria-pressed={w === week} className={`rounded border px-3 py-1 text-sm ${w === week ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300"}`}>
            {w}주
          </button>
        ))}
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {dates.map((date) => (
          <section key={date} className="rounded border border-neutral-200 p-3">
            <h2 className="font-medium">{date} ({"일월화수목금토"[new Date(`${date}T00:00:00Z`).getUTCDay()]})</h2>
            <ul className="mt-2 space-y-1 text-sm">
              {shown.filter((g) => g.date === date).map((g) => (
                <li key={g.id}>{name.get(g.awayTeamId) ?? g.awayTeamId} <span className="text-neutral-400">at</span> {name.get(g.homeTeamId) ?? g.homeTeamId}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
