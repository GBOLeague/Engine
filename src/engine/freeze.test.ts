// 시즌 1 엔진 동결(v0.4.0) 감시. 이 테스트가 실패하면 동결된 경기 결과가 달라진 것이다.
// 시즌 중에는 기대값을 고치지 말고 변경을 되돌린다 (docs/simulation-engine.md "엔진 버전과 동결 기준").

import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { availableBullpen, dayNumber } from "../league/bullpen.ts";
import type { Outing } from "../league/bullpen.ts";
import { generateSchedule } from "../league/schedule.ts";
import { runGame } from "./game.ts";
import { deriveBoxScore } from "./stats.ts";
import { generateLeague, rotationStarter } from "./teams.ts";
import { ENGINE_VERSION } from "./types.ts";

const FROZEN = { version: "0.4.0", hash: "69b733460c897b85cf940a64860904e9832f931f287bb0039b1278d3b4ff4897" };

test("동결된 엔진은 같은 2주 일정에서 투구 하나까지 같은 결과를 낸다", () => {
  assert.equal(ENGINE_VERSION, FROZEN.version);
  const league = generateLeague("freeze-v0.4.0");
  const team = (id: string) => league.find((t) => t.id === id)!;
  const outings = new Map<string, Outing[]>();
  const of = (id: string) => outings.get(id) ?? [];
  const played = new Map<string, number>();
  const next = (id: string) => { const n = played.get(id) ?? 0; played.set(id, n + 1); return n; };
  const hash = createHash("sha256");

  // 2주 = 60경기: 선발 로테이션, 구원 휴식, 연장, 투수 교체가 모두 나온다
  for (const s of generateSchedule(league.map((t) => t.id), "2027-03-02").slice(0, 60)) {
    const home = team(s.homeTeamId), away = team(s.awayTeamId), day = dayNumber(s.date);
    const g = runGame({
      gameId: s.gameId, seed: `freeze-${s.gameId}`, date: s.date, stadiumId: "S", home, away,
      homeStarter: rotationStarter(home, next(home.id)), awayStarter: rotationStarter(away, next(away.id)),
      bullpen: { home: availableBullpen(home, day, of), away: availableBullpen(away, day, of) },
    });
    const box = deriveBoxScore(g);
    for (const p of [...box.pitching.away, ...box.pitching.home]) outings.set(p.id, [...of(p.id), { day, pitches: p.pitches }]);
    hash.update(JSON.stringify([g.score, g.atBats]));
  }
  assert.equal(hash.digest("hex"), FROZEN.hash);
});
