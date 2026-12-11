// 경기 단위 정합성 검증: 타석 간 연결(아웃카운트·점수·타순·번호)과 최종 결과.
// 타석 하나 안의 검증은 validateAtBat이 맡는다 (CLAUDE.md MUST: 이벤트 합계, 최종 스코어 정합성).

import { validateAtBat } from "../model/validateAtBat.ts";
import { countRuns } from "./runners.ts";
import type { GameResult } from "./game.ts";

export function validateGame(g: GameResult): string[] {
  const errors: string[] = [];
  const err = (m: string) => errors.push(`[경기 ${g.gameId}] ${m}`);

  let inning = 1;
  let half: "TOP" | "BOTTOM" = "TOP";
  let outs = 0;
  const score = { away: 0, home: 0 };
  const lineIdx = { away: 0, home: 0 };
  let expectedPitchNo = 1;
  let expectedHalfNo = 1;
  let ended = false;
  const runsByHalf: Record<string, number> = {};

  g.atBats.forEach((ab, i) => {
    errors.push(...validateAtBat(ab));
    if (ended) err(`경기가 끝난 뒤 타석이 계속됨 (타석 ${ab.atBatNo})`);
    if (ab.atBatNo !== i + 1) err(`타석 번호 불연속: ${ab.atBatNo} (기대 ${i + 1})`);
    if (ab.halfInningNo !== expectedHalfNo) err(`반이닝 번호 불일치: ${ab.halfInningNo} (기대 ${expectedHalfNo})`);

    const side = half === "TOP" ? "away" : "home";
    if (ab.batterId !== g.lineups[side][lineIdx[side]]) err(`타석 ${ab.atBatNo}: 타순이 어긋남`);
    if (ab.result.outcome !== "INCOMPLETE") lineIdx[side] = (lineIdx[side] + 1) % 9; // 미완료 타석의 타자는 다음 공격에 다시 선다

    for (const p of ab.pitches) {
      if (p.pitchNo !== expectedPitchNo) err(`투구 번호 불연속: ${p.pitchNo} (기대 ${expectedPitchNo})`);
      expectedPitchNo++;
    }

    const first = ab.pitches[0]?.situation;
    if (first) {
      if (first.inning !== inning || first.half !== half) err(`타석 ${ab.atBatNo}: 이닝/초말 불일치`);
      if (first.outs !== outs) err(`타석 ${ab.atBatNo}: 시작 아웃카운트 ${first.outs} (기대 ${outs})`);
      if (first.score.away !== score.away || first.score.home !== score.home) err(`타석 ${ab.atBatNo}: 시작 점수 불일치`);
    }

    // 아웃과 득점 누적 (타석 중 이벤트 + 타석 결과)
    const allMoves = [...ab.events.flatMap((e) => e.runnerMoves), ...ab.result.runnerMoves];
    outs += ab.events.reduce((n, e) => n + e.outsAdded, 0) + ab.result.outsAdded;
    const runs = countRuns(allMoves);
    score[side] += runs;
    runsByHalf[`${inning}${half}`] = (runsByHalf[`${inning}${half}`] ?? 0) + runs;

    if (outs > 3) err(`타석 ${ab.atBatNo}: 아웃카운트 3 초과`);
    if (outs >= 3) {
      outs = 0;
      expectedHalfNo++;
      if (half === "TOP") half = "BOTTOM";
      else {
        half = "TOP";
        inning++;
      }
    } else if (half === "BOTTOM" && inning >= 9 && score.home > score.away) {
      ended = true; // 끝내기
    }
  });

  // 최종 결과
  if (score.away !== g.score.away || score.home !== g.score.home)
    err(`최종 점수 불일치: 타석 합계 ${score.away}-${score.home}, 기록 ${g.score.away}-${g.score.home}`);
  const lsAway = g.lineScore.away.reduce<number>((n, x) => n + (x ?? 0), 0);
  const lsHome = g.lineScore.home.reduce<number>((n, x) => n + (x ?? 0), 0);
  if (lsAway !== g.score.away || lsHome !== g.score.home) err("이닝별 득점 합계가 최종 점수와 다름");
  const maxHalf = g.lineScore.away.length;
  if (maxHalf > 11) err(`11회를 넘겨 진행됨 (${maxHalf}회)`);
  if (g.totalPitches !== expectedPitchNo - 1) err("totalPitches 불일치");

  const expectedWinner = g.score.home > g.score.away ? "HOME" : g.score.away > g.score.home ? "AWAY" : "DRAW";
  if (g.winner !== expectedWinner) err("승패 표기 불일치");
  if (g.winner === "DRAW" && maxHalf !== 11) err("무승부는 11회까지 진행된 경기에서만 가능");
  if (g.winner !== "DRAW" && maxHalf < 9) err("9회 미만에 종료됨");

  // 마지막 반이닝: 3아웃으로 끝났거나 끝내기여야 한다
  const lastOutsOk = outs === 0 || ended;
  if (!lastOutsOk) err(`마지막 반이닝이 3아웃 없이 끝남 (아웃 ${outs})`);

  return errors;
}
