import test from "node:test";
import assert from "node:assert/strict";
import { runGame } from "../engine/game.ts";
import { generateLeague } from "../engine/teams.ts";
import { buildSampleStory } from "./story.ts";

test("샘플 내용은 경기 기록과 일치한다", () => {
  const league = generateLeague("story");
  for (let i = 0; i < 60; i++) {
    const home = league[i % 10], away = league[(i + 3) % 10];
    const g = runGame({ gameId: `G${i}`, seed: `story-${i}`, date: "2027-03-02", stadiumId: "S", home, away });
    const story = buildSampleStory({
      date: "2027-03-02", awayName: away.name, homeName: home.name, score: g.score, lineScore: g.lineScore,
      awayStarterId: away.rotation[0].id, homeStarterId: home.rotation[0].id, atBats: g.atBats, playerNames: [],
    });
    const h = story.highlight;
    const scored = h.after.away + h.after.home - h.before.away - h.before.home;
    assert.ok(h.after.away <= g.score.away && h.after.home <= g.score.home);
    const homers = g.atBats.filter((ab) => ab.result.outcome.endsWith("HOME_RUN"));
    assert.equal(h.title === "홈런", homers.length > 0);
    if (h.title === "득점 장면") assert.ok(scored > 0);
    if (!h.facts.some((f) => f.label === "비거리")) assert.ok(!h.result.includes("비거리 "));
    assert.ok(story.atBat.pitches.length > 0);
  }
});
