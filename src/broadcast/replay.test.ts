import test from "node:test";
import assert from "node:assert/strict";
import { nameMap } from "../engine/format.ts";
import { runGame } from "../engine/game.ts";
import { generateLeague } from "../engine/teams.ts";
import { buildFrames, visibleCount } from "./replay.ts";

const league = generateLeague("replay");

test("재생 상태가 모든 투구 직전 상황·이닝별 득점·최종 점수와 일치한다 (200경기)", () => {
  for (let i = 0; i < 200; i++) {
    const away = league[i % 10], home = league[(i + 1 + (i % 9)) % 10];
    const g = runGame({ gameId: `R${i}`, seed: `replay-${i}`, date: "2027-03-02", stadiumId: "S", home, away });
    const frames = buildFrames(g.atBats, nameMap({ away, home }), g.durationMs);
    assert.ok(frames.every((f, k) => k === 0 || f.t >= frames[k - 1].t), "시간 순서");

    let k = 0;
    for (const ab of g.atBats) {
      for (const p of ab.pitches) {
        while (!(frames[k].kind === "pitch" && frames[k].state.atBatPitches.at(-1)?.pitchNo === p.pitchNo)) k++;
        const before = frames[k - 1].state; // 이 투구 직전 장면
        const where = `경기 ${i} 투구 ${p.pitchNo}`;
        assert.deepEqual(
          { balls: before.balls, strikes: before.strikes, outs: before.outs, runners: before.runners, score: before.score },
          {
            balls: p.situation.balls, strikes: p.situation.strikes, outs: p.situation.outs,
            runners: p.situation.runners, score: p.situation.score,
          },
          where,
        );
        assert.equal(frames[k].inning, p.situation.inning, where);
        assert.equal(frames[k].half, p.situation.half, where);
        assert.equal(frames[k].state.pitcherId, p.pitcherId ?? ab.pitcherId, where);
      }
    }
    const end = frames.at(-1)!.state;
    assert.deepEqual(end.score, g.score);
    assert.deepEqual(end.line.away, g.lineScore.away);
    assert.deepEqual(end.line.home, g.lineScore.home.filter((x) => x !== null));
  }
});

test("경과 시간 전의 장면은 보이지 않는다", () => {
  const g = runGame({ gameId: "R", seed: "replay-v", date: "2027-03-02", stadiumId: "S", home: league[1], away: league[0] });
  const frames = buildFrames(g.atBats, nameMap({ away: league[0], home: league[1] }), g.durationMs);
  assert.equal(visibleCount(frames, 0), 0);
  assert.equal(visibleCount(frames, g.durationMs), frames.length);
  const n = visibleCount(frames, g.durationMs / 2);
  assert.ok(n > 0 && n < frames.length);
  assert.ok(frames[n - 1].t <= g.durationMs / 2 && frames[n].t > g.durationMs / 2);
});
