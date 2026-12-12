// 4단계 시뮬레이션 검증 (roadmap.md): 시즌 반복과 능력치 영향력 시험.
//
//   npm run verify -- --seasons 500                 리그·팀·개인 기록 분포
//   npm run verify -- --sensitivity 6000            능력치 하나를 올렸을 때의 승률 변화
//   공통: --out <JSON 경로>, --workers <개수>
//
// 시즌마다 다른 샘플 리그(시드 verify-N)로 실제 일정(270경기)을 돌린다. 저장은 하지 않는다.

import { writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { parseArgs } from "node:util";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { runGame } from "../engine/game.ts";
import { deriveBoxScore } from "../engine/stats.ts";
import { generateLeague, rotationStarter } from "../engine/teams.ts";
import { ENGINE_VERSION } from "../engine/types.ts";
import type { Team } from "../engine/types.ts";
import { validateGame } from "../engine/validateGame.ts";
import { availableBullpen, dayNumber } from "../league/bullpen.ts";
import type { Outing } from "../league/bullpen.ts";
import { generateSchedule } from "../league/schedule.ts";

const BATTING = ["contact", "power", "eye", "speed", "defense", "arm"] as const;
const PITCHING = ["velocity", "control", "stuff", "breaking", "stamina", "clutch"] as const;
const BOOST = 15;

type Metrics = Record<string, number>;
type Task = { kind: "season"; index: number } | { kind: "sens"; side: "bat" | "pit"; ability: string; games: number };

function runSeason(index: number): Metrics {
  const league = generateLeague(`verify-${index}`);
  const team = new Map(league.map((t) => [t.id, t]));
  const played = new Map<string, number>(), wins = new Map<string, number>(), losses = new Map<string, number>();
  const streak = new Map<string, number>();
  const outings = new Map<string, Outing[]>();
  const outingsOf = (id: string) => outings.get(id) ?? [];
  const bat = new Map<string, { pa: number; ab: number; h: number; hr: number; tb: number; bb: number; so: number; sb: number; rbi: number }>();
  const pit = new Map<string, { g: number; outs: number; r: number; so: number; pitches: number; run: number; bestRun: number; lastDay: number; team: string }>();
  let pa = 0, ab = 0, h = 0, tb = 0, bb = 0, hbp = 0, so = 0, hr = 0, sf = 0, runs = 0;
  let draws = 0, homeWins = 0, extra = 0, failed = 0, pitches = 0, maxRuns = 0, maxStreakW = 0, maxStreakL = 0, maxGamePitches = 0;

  const schedule = generateSchedule(league.map((t) => t.id), "2027-03-02");
  for (const s of schedule) {
    const home = team.get(s.homeTeamId)!, away = team.get(s.awayTeamId)!;
    const n = (id: string) => { const v = played.get(id) ?? 0; played.set(id, v + 1); return v; };
    const day = dayNumber(s.date);
    const g = runGame({
      gameId: s.gameId, seed: `verify-${index}-${s.gameId}`, date: s.date, stadiumId: "S", home, away,
      homeStarter: rotationStarter(home, n(home.id)), awayStarter: rotationStarter(away, n(away.id)),
      bullpen: { home: availableBullpen(home, day, outingsOf), away: availableBullpen(away, day, outingsOf) },
    });
    if (validateGame(g).length > 0) failed++;
    const box = deriveBoxScore(g);
    for (const side of ["away", "home"] as const) {
      const tid = side === "home" ? home.id : away.id;
      for (const l of box.batting[side]) {
        pa += l.pa; ab += l.ab; h += l.h; bb += l.bb; hbp += l.hbp; so += l.so; hr += l.hr; sf += l.sf;
        const total = l.h + l.doubles + 2 * l.triples + 3 * l.hr;
        tb += total;
        const p = bat.get(l.id) ?? { pa: 0, ab: 0, h: 0, hr: 0, tb: 0, bb: 0, so: 0, sb: 0, rbi: 0 };
        p.pa += l.pa; p.ab += l.ab; p.h += l.h; p.hr += l.hr; p.tb += total; p.bb += l.bb; p.so += l.so; p.rbi += l.rbi;
        bat.set(l.id, p);
      }
      for (const l of box.pitching[side]) {
        const p = pit.get(l.id) ?? { g: 0, outs: 0, r: 0, so: 0, pitches: 0, run: 0, bestRun: 0, lastDay: -9, team: tid };
        outings.set(l.id, [...outingsOf(l.id), { day, pitches: l.pitches }]);
        p.g++; p.outs += l.outs; p.r += l.r; p.so += l.so; p.pitches += l.pitches;
        // 연일 등판(월요일 휴식은 연투를 끊는다)
        p.run = p.lastDay === s.dayIndex - 1 && s.dayIndex % 6 !== 0 ? p.run + 1 : 1;
        p.bestRun = Math.max(p.bestRun, p.run);
        p.lastDay = s.dayIndex;
        pit.set(l.id, p);
      }
    }
    for (const x of g.atBats) for (const e of x.events) {
      if (e.type === "STOLEN_BASE" && e.playerId) { const p = bat.get(e.playerId); if (p) p.sb++; }
    }
    runs += g.score.away + g.score.home;
    maxRuns = Math.max(maxRuns, g.score.away, g.score.home);
    pitches += g.totalPitches;
    maxGamePitches = Math.max(maxGamePitches, g.totalPitches);
    if (g.lineScore.away.length > 9) extra++;
    if (g.winner === "DRAW") { draws++; continue; }
    if (g.winner === "HOME") homeWins++;
    const [w, l] = g.winner === "HOME" ? [home.id, away.id] : [away.id, home.id];
    wins.set(w, (wins.get(w) ?? 0) + 1);
    losses.set(l, (losses.get(l) ?? 0) + 1);
    streak.set(w, Math.max(0, streak.get(w) ?? 0) + 1);
    streak.set(l, Math.min(0, streak.get(l) ?? 0) - 1);
    maxStreakW = Math.max(maxStreakW, streak.get(w)!);
    maxStreakL = Math.max(maxStreakL, -streak.get(l)!);
  }

  const pct = league.map((t) => (wins.get(t.id) ?? 0) / Math.max(1, (wins.get(t.id) ?? 0) + (losses.get(t.id) ?? 0)));
  const batters = [...bat.values()], pitchers = [...pit.values()];
  const qualified = batters.filter((b) => b.pa >= 54 * 3.1); // 규정 타석 = 팀 경기 × 3.1
  const qualifiedP = pitchers.filter((p) => p.outs >= 54 * 3); // 규정 이닝 = 팀 경기 × 1
  const relief = league.flatMap((t: Team) => [...t.relievers, t.closer]).map((p) => pit.get(p.id)).filter((p) => p !== undefined);
  const max = (xs: number[]) => (xs.length ? Math.max(...xs) : 0);
  const min = (xs: number[]) => (xs.length ? Math.min(...xs) : 0);
  const teamGames = schedule.length * 2;

  return {
    "리그.득점/팀경기": runs / teamGames,
    "리그.타율": h / ab,
    "리그.출루율": (h + bb + hbp) / (ab + bb + hbp + sf),
    "리그.장타율": tb / ab,
    "리그.삼진%": (100 * so) / pa,
    "리그.볼넷%": (100 * bb) / pa,
    "리그.홈런/팀경기": hr / teamGames,
    "리그.평균투구수": pitches / schedule.length,
    "리그.홈승률": homeWins / (schedule.length - draws),
    "리그.무승부(경기)": draws,
    "리그.연장(경기)": extra,
    "팀.최고승률": max(pct),
    "팀.최저승률": min(pct),
    "팀.최다연승": maxStreakW,
    "팀.최다연패": maxStreakL,
    "경기.한팀최다득점": maxRuns,
    "경기.최다투구수": maxGamePitches,
    "타자.타격왕타율": max(qualified.map((b) => b.h / b.ab)),
    "타자.홈런왕": max(batters.map((b) => b.hr)),
    "타자.타점왕": max(batters.map((b) => b.rbi)),
    "타자.최다안타": max(batters.map((b) => b.h)),
    "타자.도루왕": max(batters.map((b) => b.sb)),
    "타자.규정타석최저타율": min(qualified.map((b) => b.h / b.ab)),
    "투수.최저RA9(규정)": min(qualifiedP.map((p) => (p.r * 27) / p.outs)),
    "투수.탈삼진왕": max(pitchers.map((p) => p.so)),
    "구원.최다등판": max(relief.map((p) => p!.g)),
    "구원.최다연일등판": max(relief.map((p) => p!.bestRun)),
    "구원.최다투구수": max(relief.map((p) => p!.pitches)),
    "검증실패(경기)": failed,
  };
}

/** 같은 구단끼리 붙이되 한쪽만 능력치 하나를 올린다. 홈·원정은 번갈아 맡는다. */
function runSensitivity(side: "bat" | "pit", ability: string, games: number): Metrics {
  const league = generateLeague("verify-sensitivity");
  let win = 0, decided = 0, diff = 0;
  const up = (v: number) => Math.min(100, v + BOOST);
  for (let i = 0; i < games; i++) {
    const base = league[i % league.length];
    const boosted: Team = structuredClone(base);
    const players = side === "bat" ? boosted.lineup : [...boosted.rotation, ...boosted.relievers, boosted.closer];
    for (const p of players) {
      const a = p.abilities as unknown as Record<string, number>;
      a[ability] = up(a[ability]);
    }
    boosted.starter = boosted.rotation[0];
    const boostedHome = i % 2 === 0;
    const turn = Math.floor(i / league.length);
    const home = boostedHome ? boosted : base, away = boostedHome ? base : boosted;
    const g = runGame({
      gameId: `S${i}`, seed: `sens-${i}`, date: "2027-03-02", stadiumId: "S", home, away,
      homeStarter: rotationStarter(home, turn), awayStarter: rotationStarter(away, turn),
    });
    const mine = boostedHome ? g.score.home : g.score.away, theirs = boostedHome ? g.score.away : g.score.home;
    diff += mine - theirs;
    if (mine !== theirs) { decided++; if (mine > theirs) win++; }
  }
  return { winPct: win / decided, runDiff: diff / games, se: Math.sqrt(0.25 / decided) };
}

const run = (t: Task) => (t.kind === "season" ? runSeason(t.index) : runSensitivity(t.side, t.ability, t.games));

async function parallel(tasks: Task[], workers: number): Promise<Metrics[]> {
  const out: Metrics[] = new Array(tasks.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(workers, tasks.length) }, () => new Promise<void>((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: "verify" });
    let current = -1;
    const feed = () => {
      if (next >= tasks.length) return void w.terminate().then(() => resolve());
      current = next++;
      w.postMessage(tasks[current]);
    };
    w.on("message", (m: Metrics) => { out[current] = m; feed(); });
    w.on("error", reject);
    feed();
  })));
  return out;
}

async function main() {
  const { values } = parseArgs({ options: { seasons: { type: "string" }, sensitivity: { type: "string" }, out: { type: "string" }, workers: { type: "string" } } });
  const workers = Number(values.workers ?? Math.max(1, availableParallelism() - 1));
  const report: Record<string, unknown> = { engineVersion: ENGINE_VERSION };
  const started = Date.now();

  if (values.seasons) {
    const n = Number(values.seasons);
    const rows = await parallel(Array.from({ length: n }, (_, index) => ({ kind: "season", index }) as Task), workers);
    const summary: Record<string, Record<string, number>> = {};
    for (const key of Object.keys(rows[0])) {
      const xs = rows.map((r) => r[key]).sort((a, b) => a - b);
      const q = (p: number) => Number(xs[Math.round(p * (xs.length - 1))].toFixed(3));
      summary[key] = { 평균: Number((xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(3)), 최소: q(0), "1%": q(0.01), 중앙: q(0.5), "99%": q(0.99), 최대: q(1) };
    }
    console.log(`시즌 ${n}개 (${n * 270}경기), 엔진 v${ENGINE_VERSION}. 값은 시즌별 값의 분포다.`);
    console.table(summary);
    report.seasons = n;
    report.summary = summary;
  }
  if (values.sensitivity) {
    const games = Number(values.sensitivity);
    const tasks: Task[] = [
      ...BATTING.map((ability) => ({ kind: "sens", side: "bat", ability, games }) as Task),
      ...PITCHING.map((ability) => ({ kind: "sens", side: "pit", ability, games }) as Task),
    ];
    const rows = await parallel(tasks, workers);
    const table = Object.fromEntries(tasks.map((t, i) => {
      const x = t as Extract<Task, { kind: "sens" }>;
      return [`${x.side === "bat" ? "타자" : "투수"}.${x.ability}`, { 승률: Number(rows[i].winPct.toFixed(3)), 경기당득실차: Number(rows[i].runDiff.toFixed(2)), 오차95: Number((1.96 * rows[i].se).toFixed(3)) }];
    }));
    console.log(`\n한 팀의 타자 전원 또는 투수 전원의 능력치 하나를 +${BOOST} 올렸을 때 (항목당 ${games}경기, 기준 승률 0.500)`);
    console.table(table);
    report.sensitivity = { boost: BOOST, games, table };
  }
  console.log(`소요 ${((Date.now() - started) / 1000).toFixed(0)}초 (작업자 ${workers})`);
  if (values.out) writeFileSync(values.out, JSON.stringify(report, null, 2), "utf-8");
}

if (isMainThread) await main();
else if (workerData === "verify") parentPort!.on("message", (t: Task) => parentPort!.postMessage(run(t)));
