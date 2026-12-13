import test from "node:test";
import assert from "node:assert/strict";
import { runGame } from "../../engine/game.ts";
import { generateLeague } from "../../engine/teams.ts";
import { buildClips, CLIP_KINDS } from "./clip.ts";

test("장면의 값은 기록과 일치한다", () => {
  const league = generateLeague("clip");
  const seen = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const home = league[i % 10], away = league[(i + 3) % 10];
    const g = runGame({ gameId: `G${i}`, seed: `clip-${i}`, date: "2027-03-02", stadiumId: "S", home, away });
    const clips = buildClips(g.atBats, []);
    const homers = g.atBats.filter((ab) => ab.result.outcome === "HOME_RUN");
    assert.equal(clips.some((c) => c.kind === "HOME_RUN"), homers.length > 0);
    for (const clip of clips) {
      seen.add(clip.kind);
      // 같은 구속·위치의 투구가 기록에 있고, 직전 카운트가 같다
      assert.ok(g.atBats.flatMap((ab) => ab.pitches).some(
        (p) => p.location.x === clip.pitch.x && p.location.z === clip.pitch.z && p.speedKmh === clip.pitch.speedKmh &&
          p.situation.balls === clip.before.balls && p.situation.strikes === clip.before.strikes && p.situation.outs === clip.before.outs,
      ));
      assert.ok(clip.after.balls <= 4 && clip.after.strikes <= 3 && clip.after.outs <= 3);
      assert.ok(clip.score.after.away <= g.score.away && clip.score.after.home <= g.score.home);
      if (clip.kind === "BALL" || clip.kind === "CALLED_STRIKE" || clip.kind === "WALK") assert.equal(clip.swung, false);
      if (clip.kind === "SWING_MISS" || clip.kind === "FOUL") assert.equal(clip.swung, true);
      if (clip.kind === "HOME_RUN") assert.ok(homers.some((ab) => ab.pitches.at(-1)!.battedBall!.homeRunDistanceM === clip.ball!.distanceM));
      else assert.equal(clip.ball?.distanceM, undefined);
    }
  }
  assert.deepEqual([...seen].sort(), [...CLIP_KINDS].sort());
});
