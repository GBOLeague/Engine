"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback } from "react";
import type { ReactNode } from "react";
import { deriveBoxScore } from "../../../../engine/stats.ts";
import { POSITION_NAME } from "../../../../league/leagueDocs.ts";
import type { PlayerDoc } from "../../../../league/leagueDocs.ts";
import { isRevealed, loadGame } from "../../../../lib/firebase/publicData.ts";
import { useAsync } from "../../../../lib/useAsync.ts";
import { dateText, inningsText, timeText } from "../../format.ts";

const SIDES = ["away", "home"] as const;

export default function GamePage() {
  const { gameId } = useParams<{ gameId: string }>();
  const load = useCallback(() => loadGame(gameId), [gameId]);
  const { data, error, loading } = useAsync(load);

  if (error) return <p role="alert" className="text-red-700">{error}</p>;
  if (loading) return <p className="text-neutral-500">불러오는 중…</p>;
  if (!data) return <p className="text-neutral-500">경기를 찾을 수 없습니다.</p>;

  const { game, result, atBats } = data;
  const teamName = (side: "away" | "home") => {
    const id = side === "away" ? game.awayTeamId : game.homeTeamId;
    return data.teams.find((t) => t.id === id)?.name ?? id;
  };
  const back = <Link href={`/?date=${game.date}`} className="text-sm text-neutral-500 underline">← {dateText(game.date)} 경기</Link>;

  if (!result) {
    return (
      <>
        {back}
        <h1 className="mt-3 text-2xl font-bold">{teamName("away")} <span className="text-neutral-400">at</span> {teamName("home")}</h1>
        <p className="mt-2 text-neutral-500">{isRevealed(game) ? "결과가 아직 없습니다." : `${dateText(game.date)} ${timeText(game.revealAt)}에 공개됩니다.`}</p>
      </>
    );
  }

  const box = deriveBoxScore({ atBats });
  const player = new Map(data.players.map((p) => [p.id, p]));
  const name = (id: string) => player.get(id)?.name ?? id;
  const position = (p: PlayerDoc | undefined) => (p?.kind === "batter" ? POSITION_NAME[p.position] : "");
  const innings = Math.max(9, result.lineScore.away.length);
  const sum = (side: "away" | "home", key: "h" | "bb") => box.batting[side].reduce((n, l) => n + l[key], 0);
  const errors = (side: "away" | "home") =>
    atBats.filter((ab) => (ab.halfInningNo % 2 === 1 ? "home" : "away") === side && ab.pitches.at(-1)?.defense?.error).length;

  return (
    <>
      {back}
      <h1 className="mt-3 flex items-center justify-center gap-4 text-xl font-bold sm:text-2xl">
        <span>{teamName("away")}</span>
        <span className="tabular-nums">{result.score.away} : {result.score.home}</span>
        <span>{teamName("home")}</span>
      </h1>
      <p className="mt-1 text-center text-sm text-neutral-500">경기 종료{result.winner === "DRAW" && " · 무승부"}</p>

      <Table head={["팀", ...Array.from({ length: innings }, (_, i) => String(i + 1)), "R", "H", "E", "B"]}>
        {SIDES.map((side) => (
          <tr key={side} className="border-t border-neutral-100">
            <th className="whitespace-nowrap py-1 pr-3 text-left font-medium">{teamName(side)}</th>
            {Array.from({ length: innings }, (_, i) => {
              const runs = result.lineScore[side][i];
              return <td key={i} className="px-2 text-center tabular-nums">{runs === undefined ? "" : runs === null ? "×" : runs}</td>;
            })}
            <td className="px-2 text-center font-bold tabular-nums">{result.score[side]}</td>
            <td className="px-2 text-center tabular-nums">{sum(side, "h")}</td>
            <td className="px-2 text-center tabular-nums">{errors(side)}</td>
            <td className="px-2 text-center tabular-nums">{sum(side, "bb")}</td>
          </tr>
        ))}
      </Table>

      {SIDES.map((side) => (
        <section key={side} className="mt-8">
          <h2 className="font-bold">{teamName(side)}</h2>
          <Table head={["타자", "타석", "타수", "안타", "홈런", "타점", "득점", "볼넷", "삼진"]}>
            {box.batting[side].map((l) => (
              <tr key={l.id} className="border-t border-neutral-100">
                <th className="whitespace-nowrap py-1 pr-3 text-left font-normal">
                  {name(l.id)} <span className="text-xs text-neutral-400">{position(player.get(l.id))}</span>
                </th>
                {[l.pa, l.ab, l.h, l.hr, l.rbi, l.r, l.bb, l.so].map((v, i) => <td key={i} className="px-2 text-center tabular-nums">{v}</td>)}
              </tr>
            ))}
          </Table>
          <Table head={["투수", "이닝", "투구", "피안타", "실점", "볼넷", "삼진", "피홈런"]}>
            {box.pitching[side].map((l) => (
              <tr key={l.id} className="border-t border-neutral-100">
                <th className="whitespace-nowrap py-1 pr-3 text-left font-normal">{name(l.id)}</th>
                {[inningsText(l.outs), l.pitches, l.h, l.r, l.bb, l.so, l.hr].map((v, i) => <td key={i} className="px-2 text-center tabular-nums">{v}</td>)}
              </tr>
            ))}
          </Table>
        </section>
      ))}
    </>
  );
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>{head.map((h, i) => <th key={i} className={`px-2 pb-1 font-medium text-neutral-500 ${i === 0 ? "pl-0 text-left" : "text-center"}`}>{h}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
