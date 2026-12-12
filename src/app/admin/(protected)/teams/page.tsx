"use client";

import Link from "next/link";
import { useState } from "react";
import { loadTeams, seedSampleLeague } from "../../../../lib/firebase/leagueData.ts";
import { errorText, useAsync } from "../../../../lib/useAsync.ts";

export default function TeamsPage() {
  const { data: teams, error, loading, reload } = useAsync(loadTeams);
  const [seed, setSeed] = useState("gbo-league-1");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  async function seedLeague() {
    setBusy(true);
    setActionError("");
    try {
      await seedSampleLeague(seed.trim() || "gbo-league-1");
      reload();
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="text-2xl font-bold">구단·선수</h1>
      {loading && <p className="mt-4 text-neutral-500">불러오는 중…</p>}
      {error && <p role="alert" className="mt-4 text-red-700">{error}</p>}

      {teams && teams.length === 0 && (
        <div className="mt-4 max-w-md rounded border border-neutral-200 p-4">
          <p>등록된 구단이 없습니다.</p>
          <p className="mt-1 text-sm text-neutral-500">
            샘플 리그(10개 구단, 선수 190명)를 만듭니다. 이름과 능력치는 시험용이며 이후 구단별 화면에서 고칠 수 있습니다.
          </p>
          <label className="mt-3 block text-sm">
            리그 시드
            <input value={seed} onChange={(e) => setSeed(e.target.value)} className="mt-1 w-full rounded border border-neutral-300 px-3 py-2" />
          </label>
          <button onClick={seedLeague} disabled={busy} className="mt-3 rounded bg-neutral-900 px-3 py-2 text-sm text-white disabled:opacity-50">
            {busy ? "만드는 중…" : "샘플 리그 만들기"}
          </button>
          {actionError && <p role="alert" className="mt-2 text-sm text-red-700">{actionError}</p>}
        </div>
      )}

      {teams && teams.length > 0 && (
        <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {teams.map((t) => (
            <li key={t.id}>
              <Link href={`/admin/teams/${t.id}`} className="block rounded border border-neutral-200 p-4 hover:bg-neutral-50">
                <span className="font-medium">{t.name}</span>
                <span className="ml-2 text-sm text-neutral-500">{t.id}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
