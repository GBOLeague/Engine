import test from "node:test";
import assert from "node:assert/strict";
import { generateLeague, generateNames, rotationStarter, TEAM_NAMES } from "./teams.ts";
import { runGame } from "./game.ts";
import { validateGame } from "./validateGame.ts";
import { deriveBoxScore } from "./stats.ts";
import { simulatePitch } from "./pitching.ts";
import { resolveInPlay } from "./inPlay.ts";
import { createRng, deriveSeed } from "./rng.ts";
import { hitMoves, walkMoves, advanceForced, applyMoves } from "./runners.ts";
import type { Runners } from "./runners.ts";
import { formatBoxScore, formatGameLog, formatLineScore, movesText, nameMap } from "./format.ts";
import { ENGINE_VERSION } from "./types.ts";
import type { GameResult } from "./game.ts";
import type { Team } from "./types.ts";

const league = generateLeague("test-league");

function play(seed: string, a = 0, h = 1): GameResult {
  return runGame({ gameId: `G-${seed}`, seed, date: "2027-03-02", stadiumId: "S1", home: league[h], away: league[a] });
}

function sampleGames(n: number, prefix = "s"): GameResult[] {
  return Array.from({ length: n }, (_, i) => {
    const a = i % 10;
    const h = (i * 3 + 1) % 10 === a ? (a + 1) % 10 : (i * 3 + 1) % 10;
    return play(`${prefix}-${i}`, a, h);
  });
}

test("리그 생성은 시드로 재현되고 선수 ID가 겹치지 않는다", () => {
  assert.deepEqual(generateLeague("x"), generateLeague("x"));
  assert.notDeepEqual(generateLeague("x"), generateLeague("y"));
  const ids = league.flatMap((t) => [...t.lineup.map((b) => b.id), t.starter.id, ...t.relievers.map((r) => r.id), t.closer.id]);
  assert.equal(new Set(ids).size, ids.length);
  for (const t of league) {
    assert.equal(t.lineup.length, 9);
    for (const p of [t.starter, t.closer, ...t.relievers]) assert.ok(p.repertoire.length >= 3);
  }
});

test("구단명 10개가 확정 이름대로이고, 선수 이름은 한국식 3글자로 리그 전체에서 겹치지 않는다", () => {
  assert.deepEqual([...TEAM_NAMES], [
    "핑크 피치스", "블루 블루베리", "레드 체리스", "옐로 바나나즈", "그린 키위즈",
    "퍼플 그레이프스", "오렌지 오렌즈", "블랙 베리즈", "골드 파인애플즈", "화이트 코코넛즈",
  ]);
  assert.deepEqual(league.map((t) => t.name), [...TEAM_NAMES]);
  const names = league.flatMap((t) => [...t.lineup.map((b) => b.name), t.starter.name, ...t.relievers.map((r) => r.name), t.closer.name]);
  assert.equal(names.length, 150);
  assert.equal(new Set(names).size, 150);
  for (const n of names) assert.match(n, /^[가-힣]{3}$/, n);
  assert.deepEqual(generateNames("k", 30), generateNames("k", 30));
});

test("이름을 정하는 난수는 능력치와 분리되어 있다 (이름 변경이 경기 결과에 영향 없음)", () => {
  const renamed = league.map((t) => ({ ...t, lineup: t.lineup.map((b) => ({ ...b, name: "X" })) }));
  const a = runGame({ gameId: "g", seed: "rn", date: "2027-03-02", stadiumId: "S", away: league[0], home: league[1] });
  const b = runGame({ gameId: "g", seed: "rn", date: "2027-03-02", stadiumId: "S", away: renamed[0], home: renamed[1] });
  assert.deepEqual(a.atBats, b.atBats);
});

test("같은 시드는 같은 경기, 다른 시드는 다른 경기 (재현성)", () => {
  const a = play("seed-a");
  const b = play("seed-a");
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.atBats, play("seed-b").atBats);
  assert.equal(a.engineVersion, ENGINE_VERSION);
  assert.equal(a.seed, "seed-a");
});

test("엔진은 Math.random을 쓰지 않는다", () => {
  const orig = Math.random;
  Math.random = () => { throw new Error("Math.random 호출 금지"); };
  try {
    play("no-random");
  } finally {
    Math.random = orig;
  }
});

test("투구 단독 재현: 저장된 투구 시드와 직전 상황만으로 같은 투구가 나온다", () => {
  const g = play("repro", 2, 5);
  const all: Team[] = [league[2], league[5]];
  const pitchers = new Map(all.flatMap((t) => [t.starter, ...t.relievers, t.closer]).map((p) => [p.id, p]));
  const batters = new Map(all.flatMap((t) => t.lineup).map((b) => [b.id, b]));
  const counts = new Map<string, number>();
  let checked = 0;
  for (const ab of g.atBats) {
    for (const p of ab.pitches) {
      const pid = p.pitcherId ?? ab.pitcherId;
      const pc = counts.get(pid) ?? 0;
      const sim = simulatePitch(
        { pitcher: pitchers.get(pid)!, batter: batters.get(ab.batterId)!, balls: p.situation.balls, strikes: p.situation.strikes, pitchCount: pc,
          bunt: p.buntStance === true, runnersOn: Object.values(p.situation.runners).filter(Boolean).length },
        createRng(p.pitchSeed),
      );
      assert.equal(p.pitchSeed, deriveSeed(g.seed, "pitch", p.pitchNo));
      assert.equal(sim.type, p.type);
      assert.equal(sim.speedKmh, p.speedKmh);
      assert.deepEqual(sim.location, p.location);
      assert.equal(sim.swung, p.swung);
      assert.equal(sim.result, p.result);
      if (sim.battedBall) {
        const { homeRunDistanceM: _ignored, ...stored } = p.battedBall!;
        assert.deepEqual(sim.battedBall, stored);
      }
      counts.set(pid, pc + 1);
      checked++;
    }
  }
  assert.equal(checked, g.totalPitches);
});

test("여러 경기가 타석·경기 단위 검증을 모두 통과한다", () => {
  const games = sampleGames(150);
  for (const g of games) assert.deepEqual(validateGame(g), [], g.gameId);
});

test("경기 구조: 연장·무승부·끝내기·말 공격 생략이 모두 규칙대로 나온다", () => {
  const games = sampleGames(300, "struct");
  assert.ok(games.some((g) => g.lineScore.away.length > 9), "연장 경기가 없음");
  assert.ok(games.some((g) => g.winner === "DRAW"), "무승부가 없음");
  assert.ok(games.some((g) => g.lineScore.home.at(-1) === null && g.lineScore.away.length === 9), "9회말 생략 경기가 없음");
  for (const g of games) {
    assert.ok(g.lineScore.away.length <= 11);
    if (g.winner === "DRAW") assert.equal(g.lineScore.away.length, 11);
    // 9회말 생략: 홈이 이기고 있을 때만
    if (g.lineScore.home.at(-1) === null) assert.ok(g.score.home > g.score.away);
  }
});

test("박스스코어는 타석 기록에서 파생되며 최종 점수·결과와 일치한다", () => {
  for (const g of sampleGames(40, "box")) {
    const box = deriveBoxScore(g);
    for (const side of ["away", "home"] as const) {
      assert.equal(box.batting[side].reduce((n, l) => n + l.r, 0), g.score[side], "득점 합계");
      // 타자의 타점은 득점 합계를 넘을 수 없다
      assert.ok(box.batting[side].reduce((n, l) => n + l.rbi, 0) <= g.score[side]);
      // 투수 실점 합계 = 상대 팀 득점
      const opp = side === "away" ? "home" : "away";
      assert.equal(box.pitching[opp].reduce((n, l) => n + l.r, 0), g.score[side], "투수 실점 합계");
    }
    const hits = box.batting.away.concat(box.batting.home).reduce((n, l) => n + l.h, 0);
    const pitchedHits = box.pitching.away.concat(box.pitching.home).reduce((n, l) => n + l.h, 0);
    assert.equal(hits, pitchedHits);
    const pitchSum = box.pitching.away.concat(box.pitching.home).reduce((n, l) => n + l.pitches, 0);
    assert.equal(pitchSum, g.totalPitches);
  }
});

test("3아웃이 되는 플레이에서는 득점이 없다 (타자 아웃·강제 아웃)", () => {
  for (const g of sampleGames(120, "third")) {
    for (const ab of g.atBats) {
      const last = ab.pitches.at(-1)!.situation;
      if (last.outs + ab.result.outsAdded >= 3) {
        assert.equal(ab.result.runnerMoves.filter((m) => m.to === "HOME").length, 0, `타석 ${ab.atBatNo} ${ab.result.outcome}`);
      }
    }
  }
});

test("투수 교체: 선발은 투구 수 한도 근처에서 교체되고, 이벤트와 기록이 맞는다", () => {
  const games = sampleGames(60, "pc");
  const starts = games.flatMap((g) => {
    const box = deriveBoxScore(g);
    return [box.pitching.away[0].pitches, box.pitching.home[0].pitches];
  });
  const max = Math.max(...starts);
  assert.ok(max <= 150, `선발 투구 수가 너무 큼: ${max}`);
  assert.ok(starts.some((n) => n > 60) && starts.some((n) => n < 120));
  const changes = games.flatMap((g) => g.atBats.flatMap((ab) => ab.events.filter((e) => e.type === "PITCHING_CHANGE")));
  assert.ok(changes.length > 0);
  for (const ev of changes) assert.ok(ev.playerId && ev.replacedPlayerId && ev.playerId !== ev.replacedPlayerId);
});

test("구속이 KBO 수준이다: 포심 평균 약 144, 150 이상은 일부, 155 이상은 극소수, 160은 없음", () => {
  const fs: number[] = [];
  const all: number[] = [];
  for (const g of sampleGames(120, "velo")) {
    for (const ab of g.atBats) for (const p of ab.pitches) {
      all.push(p.speedKmh);
      if (p.type === "FOUR_SEAM") fs.push(p.speedKmh);
    }
  }
  const mean = fs.reduce((s, x) => s + x, 0) / fs.length;
  const share = (th: number) => fs.filter((x) => x >= th).length / fs.length;
  // 리그 구성(투수 구속 능력치)에 따라 평균이 1~2km/h 달라질 수 있어 범위를 둔다
  assert.ok(mean > 140.5 && mean < 146.5, `포심 평균 ${mean}`);
  assert.ok(share(150) > 0.015 && share(150) < 0.12, `150+ ${share(150)}`);
  assert.ok(share(155) < 0.015, `155+ ${share(155)}`);
  assert.equal(all.filter((x) => x >= 160).length, 0);
});

test("문자중계 타임라인: offsetMs가 단조 증가하고 경기 길이가 합리적이다", () => {
  for (const g of sampleGames(30, "time")) {
    const offs = g.atBats.flatMap((ab) => ab.pitches.map((p) => p.offsetMs));
    for (let i = 1; i < offs.length; i++) assert.ok(offs[i] > offs[i - 1]);
    const minutes = g.durationMs / 60000;
    assert.ok(minutes > 25 && minutes < 120, `중계 시간 ${minutes}분`);
  }
});

test("리그 통계가 비현실적이지 않다 (200경기 요약)", () => {
  const games = sampleGames(200, "lg");
  let pa = 0, ab = 0, h = 0, bb = 0, so = 0, hr = 0, runs = 0;
  for (const g of games) {
    const box = deriveBoxScore(g);
    for (const l of [...box.batting.away, ...box.batting.home]) {
      pa += l.pa; ab += l.ab; h += l.h; bb += l.bb; so += l.so; hr += l.hr;
    }
    runs += g.score.away + g.score.home;
  }
  const perTeam = runs / (games.length * 2);
  assert.ok(perTeam > 3.2 && perTeam < 6.0, `팀당 득점 ${perTeam}`);
  assert.ok(h / ab > 0.22 && h / ab < 0.3, `타율 ${h / ab}`);
  assert.ok(so / pa > 0.15 && so / pa < 0.27, `삼진율 ${so / pa}`);
  assert.ok(bb / pa > 0.06 && bb / pa < 0.13, `볼넷율 ${bb / pa}`);
  const hrPerTeam = hr / (games.length * 2);
  assert.ok(hrPerTeam > 0.6 && hrPerTeam < 1.6, `팀당 홈런 ${hrPerTeam}`);
});

test("능력치가 높을수록 성적이 좋다 (방향성 확인)", () => {
  // 같은 팀 구성에서 타자 능력치만 크게 올린 팀과 낮춘 팀을 비교한다.
  const base = league[0];
  const boost = (t: Team, d: number): Team => ({
    ...t,
    id: d > 0 ? "HI" : "LO",
    lineup: t.lineup.map((b) => ({
      ...b, id: `${d > 0 ? "HI" : "LO"}-${b.id}`,
      abilities: { ...b.abilities, contact: b.abilities.contact + d, power: b.abilities.power + d, eye: b.abilities.eye + d },
    })),
  });
  const hi = boost(base, 15);
  const lo = boost(base, -15);
  let hiRuns = 0, loRuns = 0;
  for (let i = 0; i < 80; i++) {
    const g1 = runGame({ gameId: `a${i}`, seed: `ab-${i}`, date: "2027-03-02", stadiumId: "S", away: hi, home: league[3] });
    const g2 = runGame({ gameId: `b${i}`, seed: `ab-${i}`, date: "2027-03-02", stadiumId: "S", away: lo, home: league[3] });
    hiRuns += g1.score.away;
    loRuns += g2.score.away;
  }
  assert.ok(hiRuns > loRuns * 1.3, `높은 능력치 ${hiRuns} vs 낮은 능력치 ${loRuns}`);
});

// ── 주자 이동 단위 테스트 ──
const R = (first: string | null, second: string | null, third: string | null): Runners => ({ first, second, third });
const rng = () => createRng("runner-test");

test("홈런: 모든 주자와 타자가 득점", () => {
  const moves = hitMoves("HOME_RUN", "B", R("A", "C", "D"), 0, rng());
  assert.equal(moves.length, 4);
  assert.ok(moves.every((m) => m.to === "HOME"));
});

test("안타 종류별 최소 진루와 베이스 겹침 없음 (여러 시드·상황 전수)", () => {
  const states: Runners[] = [];
  for (const a of [null, "A"]) for (const b of [null, "B"]) for (const c of [null, "C"]) states.push(R(a, b, c));
  for (const kind of ["SINGLE", "INFIELD_SINGLE", "DOUBLE", "TRIPLE", "HOME_RUN"] as const) {
    for (const st of states) {
      for (let s = 0; s < 40; s++) {
        for (const outs of [0, 1, 2]) {
          const moves = hitMoves(kind, "BAT", st, outs, createRng(`h-${kind}-${s}`));
          const { runners } = applyMoves(st, moves);
          const onBase = [runners.first, runners.second, runners.third].filter(Boolean);
          assert.equal(new Set(onBase).size, onBase.length);
          const batter = moves.find((m) => m.from === "BATTER")!;
          const minBase = { SINGLE: 1, INFIELD_SINGLE: 1, DOUBLE: 2, TRIPLE: 3, HOME_RUN: 4 }[kind];
          assert.ok(batter.to === "HOME" ? minBase === 4 : batter.to === minBase);
          // 모든 주자는 적어도 타자가 진루한 만큼 이동
          for (const m of moves) if (m.from !== "BATTER") assert.ok(m.to === "HOME" || (m.to as number) >= (m.from as number) + minBase);
        }
      }
    }
  }
});

test("볼넷: 강제 진루만, 만루면 밀어내기 1타점", () => {
  const w1 = walkMoves(R("A", null, "C"), "B", rng());
  assert.equal(w1.rbi, 0);
  const { runners } = applyMoves(R("A", null, "C"), w1.moves);
  assert.deepEqual(runners, R("B", "A", "C"));
  const w2 = walkMoves(R("A", "B", "C"), "X", rng());
  assert.equal(w2.rbi, 1);
  assert.equal(w2.moves.filter((m) => m.to === "HOME").length, 1);
  assert.deepEqual(applyMoves(R("A", "B", "C"), w2.moves).runners, R("X", "A", "B"));
});

test("강제 진루 계산", () => {
  const m = advanceForced(R(null, "B", "C"), "BATTED_BALL", { third: 0, second: 0 }, rng());
  assert.equal(m.length, 0); // 1루가 비어 있으면 강제 진루 없음
  const m2 = advanceForced(R("A", "B", null), "BATTED_BALL", { third: 0, second: 0 }, rng());
  assert.deepEqual(m2.map((x) => [x.from, x.to]).sort(), [[1, 2], [2, 3]]);
});

// ── 출력 ──
test("출력 포맷: 점수표·박스스코어·중계 로그가 오류 없이 만들어진다", () => {
  const g = play("fmt", 0, 1);
  const teams = { away: league[0], home: league[1] };
  const line = formatLineScore(g, teams);
  assert.ok(line.includes(league[0].name) && line.includes("R"));
  const log = formatGameLog(g, teams, { pitches: true });
  assert.ok(log.includes("1구") && log.includes("회초"));
  assert.ok(!log.includes("undefined"), "로그에 undefined가 섞임");
  const box = formatBoxScore(g, teams);
  assert.ok(box.includes("타격") && box.includes("투구") && !box.includes("undefined"));
});

test("중계 로그: 야수선택·안타·희생플라이 등 주자 이동이 문장으로 서술된다", () => {
  let checked = 0;
  for (const [i, g] of sampleGames(60, "mv").entries()) {
    const a = i % 10;
    const h = (i * 3 + 1) % 10 === a ? (a + 1) % 10 : (i * 3 + 1) % 10;
    const names = nameMap({ away: league[a], home: league[h] });
    for (const ab of g.atBats) {
      const text = movesText(ab, names);
      for (const m of ab.result.runnerMoves) {
        if (m.from === "BATTER") continue;
        // 베이스에 있던 주자가 움직였다면 반드시 이름이 문장에 나와야 한다
        assert.ok(text.includes(names.get(m.runnerId)!), `${ab.result.outcome}: ${text}`);
        checked++;
      }
      if (ab.result.outcome === "FIELDERS_CHOICE") assert.ok(text.includes("아웃("), text);
      if (ab.result.outcome === "SAC_FLY") assert.ok(text.includes("득점(태그업)"), text);
    }
  }
  assert.ok(checked > 200, `검사한 주자 이동이 적음: ${checked}`);
});

test("호수비 표시는 쉬운 타구에는 붙지 않는다", () => {
  const easy = sampleGames(80, "spec").flatMap((g) => g.atBats).filter((ab) => {
    const l = ab.pitches.at(-1)!;
    return l.defense?.spectacular && l.battedBall && l.battedBall.exitSpeedKmh < 100 && ab.result.outcome === "GROUNDOUT";
  });
  assert.equal(easy.length, 0);
});

test("주루·작전 플레이: 도루·폭투·번트가 KBO 수준으로 나오고 모두 검증을 통과한다", () => {
  const c = { sb: 0, cs: 0, wp: 0, sh: 0, bunts: 0, incomplete: 0 };
  const games = sampleGames(150, "run");
  for (const g of games) {
    assert.deepEqual(validateGame(g), []);
    for (const ab of g.atBats) {
      for (const e of ab.events) {
        if (e.type === "STOLEN_BASE") c.sb++;
        if (e.type === "CAUGHT_STEALING") c.cs++;
        if (e.type === "WILD_PITCH" || e.type === "PASSED_BALL") c.wp++;
      }
      if (ab.result.outcome === "SAC_BUNT") c.sh++;
      if (ab.pitches.at(-1)?.battedBall?.isBunt) c.bunts++;
      if (ab.result.outcome === "INCOMPLETE") c.incomplete++;
    }
  }
  const per = (x: number) => x / (games.length * 2);
  assert.ok(per(c.sb) > 0.35 && per(c.sb) < 1.0, `도루 ${per(c.sb)}`);
  assert.ok(c.cs > 0 && c.sb / (c.sb + c.cs) > 0.6 && c.sb / (c.sb + c.cs) < 0.88, "도루 성공률");
  assert.ok(per(c.wp) > 0.15 && per(c.wp) < 0.6, `폭투·포일 ${per(c.wp)}`);
  assert.ok(per(c.sh) > 0.2 && per(c.sh) < 0.8, `희생번트 ${per(c.sh)}`);
  assert.ok(c.bunts >= c.sh, "번트 타구가 희생번트보다 적을 수 없다");
});

test("타석 도중 도루사로 이닝이 끝나면 타석은 미완료이고, 그 타자가 다음 공격에 선두로 선다", () => {
  let found = 0;
  for (const g of sampleGames(200, "inc")) {
    g.atBats.forEach((ab, i) => {
      if (ab.result.outcome !== "INCOMPLETE") return;
      found++;
      assert.ok(ab.events.some((e) => e.outsAdded > 0) || ab.events.length > 0);
      const side = ab.pitches[0].situation.half;
      const nextSame = g.atBats.slice(i + 1).find((x) => x.pitches[0]?.situation.half === side);
      if (nextSame) assert.equal(nextSame.batterId, ab.batterId);
    });
  }
  assert.ok(found > 0, "미완료 타석이 한 번도 나오지 않음");
});

test("낫아웃 출루와 견제: 발생하고 규칙을 지킨다", () => {
  let dropped = 0, pk = 0, pkErr = 0;
  for (const g of sampleGames(250, "dp")) {
    assert.deepEqual(validateGame(g), []);
    for (const ab of g.atBats) {
      if (ab.result.outcome === "STRIKEOUT_REACHED") {
        dropped++;
        const s = ab.pitches.at(-1)!.situation;
        assert.ok(!s.runners.first || s.outs === 2, "1루가 차 있고 2아웃 미만이면 낫아웃 출루 불가");
        assert.equal(ab.result.outsAdded, 0);
      }
      for (const e of ab.events) {
        if (e.type === "PICKOFF") pk++;
        if (e.type === "PICKOFF_ERROR") pkErr++;
      }
    }
  }
  assert.ok(dropped > 0 && pk > 0 && pkErr > 0, `낫아웃 ${dropped}, 견제사 ${pk}, 견제 실책 ${pkErr}`);
});

test("파울 플라이 아웃: 마지막 투구가 포구된 파울이고 타자만 아웃된다", () => {
  let n = 0;
  for (const g of sampleGames(250, "fo")) {
    assert.deepEqual(validateGame(g), []);
    for (const ab of g.atBats) {
      if (ab.result.outcome !== "FOUL_OUT") continue;
      n++;
      const last = ab.pitches.at(-1)!;
      assert.equal(last.result, "FOUL");
      assert.ok(last.battedBall && last.defense);
      assert.ok(last.battedBall.launchAngleDeg >= 25, "낮은 파울은 잡히지 않는다");
      assert.equal(ab.result.outsAdded, 1);
    }
  }
  assert.ok(n > 30, `파울 플라이 아웃 ${n}`);
});

test("제구 흔들림: 주자가 쌓이거나 투구 수가 많을수록 볼넷 비율이 높아진다", () => {
  const rate = { empty: [0, 0], crowded: [0, 0], fresh: [0, 0], tired: [0, 0] };
  const tally = (k: keyof typeof rate, walk: boolean) => { rate[k][0]++; if (walk) rate[k][1]++; };
  for (const g of sampleGames(600, "wob")) {
    const cnt = new Map<string, number>();
    for (const ab of g.atBats) {
      const pid = ab.pitches[0].pitcherId ?? ab.pitcherId;
      const pc = cnt.get(pid) ?? 0;
      cnt.set(pid, pc + ab.pitches.length);
      if (ab.result.outcome === "INCOMPLETE") continue;
      const walk = ab.result.outcome === "WALK";
      const on = Object.values(ab.pitches[0].situation.runners).filter(Boolean).length;
      if (on === 0) tally("empty", walk);
      if (on >= 2) tally("crowded", walk);
      if (pc < 70) tally("fresh", walk);
      if (pc >= 90) tally("tired", walk);
    }
  }
  const r = (k: keyof typeof rate) => rate[k][1] / rate[k][0];
  assert.ok(r("crowded") > r("empty"), `주자 2+ ${r("crowded")} vs 없음 ${r("empty")}`);
  assert.ok(r("tired") > r("fresh") * 1.1, `90구+ ${r("tired")} vs 70구 미만 ${r("fresh")}`);
});

test("희귀 플레이: 인정 2루타·장내 홈런·삼중살이 규칙대로 나온다", () => {
  const batter = { ...league[0].lineup[0], abilities: { ...league[0].lineup[0].abilities, speed: 90 } };
  const count = { grd: 0, ipHr: 0, tp: 0 };
  const loaded: Runners = { first: "R1", second: "R2", third: null };
  for (let i = 0; i < 20000; i++) {
    const rng = createRng(`rare-${i}`);
    // 펜스 앞까지 날아가는 라인드라이브 (인정 2루타·장내 홈런 후보)
    const deep = resolveInPlay({
      bb: { isBunt: false, directionDeg: 40, launchAngleDeg: 20, exitSpeedKmh: 160 }, batter,
      runners: { first: "R1", second: null, third: "R3" }, outs: 0, defenseAvg: 50,
    }, rng);
    if (deep.outcome === "GROUND_RULE_DOUBLE") {
      count.grd++;
      assert.equal(deep.runnerMoves.find((m) => m.from === "BATTER")?.to, 2);
      assert.equal(deep.runnerMoves.find((m) => m.from === 3)?.to, "HOME"); // 3루 주자 득점
      assert.equal(deep.runnerMoves.find((m) => m.from === 1)?.to, 3); // 1루 주자 3루
    }
    if (deep.outcome === "INSIDE_THE_PARK_HOME_RUN") {
      count.ipHr++;
      assert.ok(deep.runnerMoves.every((m) => m.to === "HOME"));
      assert.equal(deep.rbi, 3);
    }
    // 무사 1·2루 땅볼 (삼중살 후보)
    const gb = resolveInPlay({
      bb: { isBunt: false, directionDeg: -10, launchAngleDeg: 2, exitSpeedKmh: 120 }, batter: league[0].lineup[1],
      runners: loaded, outs: 0, defenseAvg: 50,
    }, rng);
    if (gb.outcome === "TRIPLE_PLAY") {
      count.tp++;
      assert.equal(gb.outsAdded, 3);
      assert.equal(gb.rbi, 0);
    }
  }
  assert.ok(count.grd > 0 && count.ipHr > 0 && count.tp > 0, JSON.stringify(count));
});

test("선발 5인 로테이션: 구성·순환·지정 선발 등판", () => {
  const allIds = new Set<string>();
  const allNames = new Set<string>();
  for (const t of league) {
    assert.equal(t.rotation.length, 5);
    assert.equal(t.rotation[0].id, t.starter.id);
    for (const p of [...t.lineup, ...t.rotation, ...t.relievers, t.closer]) { allIds.add(p.id); allNames.add(p.name); }
    // 5경기마다 한 바퀴
    assert.equal(rotationStarter(t, 0).id, t.rotation[0].id);
    assert.equal(rotationStarter(t, 7).id, t.rotation[2].id);
    assert.equal(rotationStarter(t, -1).id, t.rotation[4].id);
  }
  assert.equal(allIds.size, league.length * 19);
  assert.equal(allNames.size, league.length * 19, "리그 전체에서 이름이 겹치지 않아야 한다");

  const away = league[2], home = league[5];
  const g = runGame({ gameId: "R1", seed: "rot-1", date: "2027-03-02", stadiumId: "S", away, home, awayStarter: away.rotation[3], homeStarter: home.rotation[1] });
  assert.deepEqual(validateGame(g), []);
  const top = g.atBats.find((ab) => ab.pitches[0].situation.half === "TOP")!;
  const bottom = g.atBats.find((ab) => ab.pitches[0].situation.half === "BOTTOM")!;
  assert.equal(top.pitcherId, home.rotation[1].id); // 원정 공격 때 홈 선발이 던진다
  assert.equal(bottom.pitcherId, away.rotation[3].id);
  assert.throws(() => runGame({ gameId: "R2", seed: "x", date: "2027-03-02", stadiumId: "S", away, home, awayStarter: home.rotation[0] }), /로테이션에 없는/);
});

test("포지션별 수비: 구단마다 8개 수비 위치와 지명타자가 한 명씩이고, 지명타자의 수비가 가장 낮다", () => {
  for (const team of league) {
    const pos = team.lineup.map((b) => b.position);
    assert.deepEqual([...pos].map(String).sort(), ["2", "3", "4", "5", "6", "7", "8", "9", "DH"]);
    const dh = team.lineup.find((b) => b.position === "DH")!;
    assert.ok(team.lineup.every((b) => b.abilities.defense >= dh.abilities.defense));
    // 유격수는 1루수보다 수비가 같거나 좋다 (수비 부담이 큰 포지션부터 배정)
    const d = (p: number) => team.lineup.find((b) => b.position === p)!.abilities.defense;
    assert.ok(d(6) >= d(3));
  }
});

test("포지션별 수비: 타구를 처리하는 야수의 수비가 나쁘면 안타·실책이 늘어난다", () => {
  const batter = league[0].lineup[2];
  const run = (def: number) => {
    let hits = 0, errors = 0;
    for (let i = 0; i < 6000; i++) {
      const r = resolveInPlay({
        bb: { isBunt: false, directionDeg: 0, launchAngleDeg: 3, exitSpeedKmh: 125 }, batter,
        runners: { first: null, second: null, third: null }, outs: 0, defenseAvg: 50, defenseAt: () => def,
      }, createRng(`def-${i}`));
      if (["SINGLE", "INFIELD_SINGLE", "DOUBLE"].includes(r.outcome)) hits++;
      if (r.outcome === "ERROR") errors++;
    }
    return { hits, errors };
  };
  const bad = run(25), good = run(80);
  assert.ok(bad.hits > good.hits && bad.errors > good.errors, JSON.stringify({ bad, good }));
});

test("리그 지표가 KBO 리그 합계(목표값) 근처에 있다", () => {
  // 목표: KBO 팀 기록 합계(144경기 완주 시즌, docs/simulation-engine.md 표). 허용 범위는 표본 오차를 감안해 넉넉히 둔다.
  // 구단 전력 편차가 있으므로 표준 샘플 리그(`gbo-league-1`)로 측정한다
  const kbo = generateLeague("gbo-league-1");
  const games = Array.from({ length: 400 }, (_, i) => {
    const a = i % 10;
    const b = (i * 3 + 1) % 10 === a ? (a + 1) % 10 : (i * 3 + 1) % 10;
    return runGame({ gameId: `K${i}`, seed: `kbo-${i}`, date: "2027-03-02", stadiumId: "S", away: kbo[a], home: kbo[b], awayStarter: rotationStarter(kbo[a], i), homeStarter: rotationStarter(kbo[b], i) });
  });
  let pa = 0, ab = 0, h = 0, bb = 0, hbp = 0, so = 0, hr = 0, tb = 0, runs = 0;
  for (const g of games) {
    const box = deriveBoxScore(g);
    for (const l of [...box.batting.away, ...box.batting.home]) {
      pa += l.pa; ab += l.ab; h += l.h; bb += l.bb; hbp += l.hbp; so += l.so; hr += l.hr;
      tb += l.h + l.doubles + 2 * l.triples + 3 * l.hr;
    }
    runs += g.score.away + g.score.home;
  }
  const tg = games.length * 2;
  const within = (v: number, target: number, tol: number, name: string) =>
    assert.ok(Math.abs(v - target) <= tol, `${name}: ${v.toFixed(3)} (목표 ${target} ±${tol})`);
  within(runs / tg, 5.07, 0.35, "팀당 득점");
  within(h / ab, 0.268, 0.012, "타율");
  within(tb / ab, 0.404, 0.02, "장타율");
  within(so / pa, 0.195, 0.015, "삼진율");
  within(bb / pa, 0.094, 0.01, "볼넷율");
  within(hr / tg, 0.95, 0.12, "팀당 홈런");
});

test("번트가 높이 뜨면 번트 팝플라이가 된다", () => {
  const r = resolveInPlay({
    bb: { isBunt: true, directionDeg: 0, launchAngleDeg: 60, exitSpeedKmh: 50 }, batter: league[0].lineup[0],
    runners: { first: "R1", second: null, third: null }, outs: 0, defenseAvg: 50, buntIntent: "SAC",
  }, createRng("bunt-pop"));
  assert.equal(r.outcome, "POPOUT");
});

test("고정 시드 회귀: 알고리즘이 바뀌면 이 값이 바뀐다 (시즌 중 엔진 동결 확인용)", () => {
  const g = play("regression-fixture", 0, 1);
  // 값은 첫 실행 결과를 고정한 것이다. 엔진을 의도적으로 바꿨다면 ENGINE_VERSION을 올리고 값을 갱신한다.
  assert.deepEqual(
    { away: g.score.away, home: g.score.home, pitches: g.totalPitches, atBats: g.atBats.length },
    REGRESSION_FIXTURE,
  );
});
const REGRESSION_FIXTURE = { away: 8, home: 3, pitches: 250, atBats: 74 };
