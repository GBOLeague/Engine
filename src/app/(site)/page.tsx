"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback } from "react";
import { isRevealed, loadDay } from "../../lib/firebase/publicData.ts";
import { useAsync } from "../../lib/useAsync.ts";
import { dateText, timeText } from "./format.ts";
import { useNow } from "./useNow.ts";

export default function HomePage() {
  // useSearchParams는 Suspense 안에서만 정적 빌드가 된다
  return (
    <Suspense fallback={<p className="text-neutral-500">불러오는 중…</p>}>
      <Day />
    </Suspense>
  );
}

function Day() {
  const requested = useSearchParams().get("date");
  const load = useCallback(() => loadDay(requested), [requested]);
  const { data, error, loading } = useAsync(load);
  const now = useNow(30_000);

  if (error) return <p role="alert" className="text-red-700">{error}</p>;
  if (!data || loading) return <p className="text-neutral-500">불러오는 중…</p>;
  if (!data.date) return <p className="text-neutral-500">아직 시즌 일정이 없습니다.</p>;

  const name = new Map(data.teams.map((t) => [t.id, t.name]));
  const arrow = (date: string | null, label: string) =>
    date ? (
      <Link href={`/?date=${date}`} className="rounded border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-50">{label}</Link>
    ) : (
      <span className="rounded border border-neutral-200 px-3 py-1 text-sm text-neutral-300">{label}</span>
    );

  return (
    <>
      <div className="flex items-center justify-between">
        {arrow(data.prev, "← 이전")}
        <h1 className="text-lg font-bold">{dateText(data.date)}</h1>
        {arrow(data.next, "다음 →")}
      </div>
      <ul className="mt-5 grid gap-3 sm:grid-cols-2">
        {data.games.map(({ game, result }) => {
          // 중계가 끝나기 전에는 점수를 숨긴다
          const live = result !== null && now < game.revealAt + result.durationMs;
          const final = live ? null : result;
          return (
          <li key={game.id}>
            <Link href={`/games/${game.id}`} className="block rounded-lg border border-neutral-200 p-4 hover:bg-neutral-50">
              <p className="text-xs text-neutral-500">
                {live ? <span className="font-medium text-red-600">● 문자중계 중</span>
                  : final ? "경기 종료" : isRevealed(game) ? "결과 없음" : `${timeText(game.revealAt)} 공개 예정`}
              </p>
              {(["away", "home"] as const).map((side) => {
                const id = side === "away" ? game.awayTeamId : game.homeTeamId;
                const won = final?.winner === side.toUpperCase();
                return (
                  <p key={side} className={`mt-1 flex justify-between ${won ? "font-bold" : ""}`}>
                    <span>{name.get(id) ?? id}{side === "home" && <span className="ml-1 text-xs font-normal text-neutral-400">홈</span>}</span>
                    <span className="tabular-nums">{final ? final.score[side] : "-"}</span>
                  </p>
                );
              })}
            </Link>
          </li>
          );
        })}
      </ul>
    </>
  );
}
