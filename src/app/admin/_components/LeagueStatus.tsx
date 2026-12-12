"use client";

// 오른쪽 사이드바: 리그 현황과 다가오는 경기. 화면을 옮길 때마다 다시 읽으므로 읽기 건수를 적게 유지한다.

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { loadLeagueStatus } from "../../../lib/firebase/leagueData.ts";
import { useAsync } from "../../../lib/useAsync.ts";

const kst = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export default function LeagueStatus() {
  const { data, error, reload } = useAsync(loadLeagueStatus);
  const path = usePathname();
  useEffect(() => reload(), [path, reload]);

  const name = new Map(data?.teams.map((t) => [t.id, t.name]));

  return (
    <>
      <h2 className="text-sm font-bold">리그 현황</h2>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {!data && !error && <p className="mt-2 text-sm text-neutral-500">불러오는 중…</p>}
      {data && (
        <>
          <dl className="mt-3 space-y-2 text-sm">
            <Row label="시즌" value={data.season?.name ?? "일정 없음"} />
            {data.season && <Row label="개막일" value={data.season.startDate} />}
            <Row label="구단" value={`${data.teams.length}개`} />
            <Row label="선수" value={`${data.playerCount}명`} />
            <Row label="경기" value={`${data.gameCount}경기`} />
          </dl>
          <h2 className="mt-6 border-t border-neutral-200 pt-4 text-sm font-bold">다가오는 경기</h2>
          {data.upcoming.length === 0 && <p className="mt-2 text-sm text-neutral-500">예정된 경기가 없습니다.</p>}
          <ul className="mt-2 space-y-3 text-sm">
            {data.upcoming.map((g) => (
              <li key={g.id}>
                <p className="text-xs text-neutral-500">{kst.format(g.revealAt)} 공개</p>
                <p>{name.get(g.awayTeamId) ?? g.awayTeamId} <span className="text-neutral-400">at</span> {name.get(g.homeTeamId) ?? g.homeTeamId}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-neutral-500">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}
