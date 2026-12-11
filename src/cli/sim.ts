// 시뮬레이션 실행 도구 (개발·시험용)
//   npm run sim                         한 경기를 돌리고 중계 로그와 박스스코어를 출력
//   npm run sim -- --seed abc --pitches 같은 시드는 항상 같은 경기. 투구 단위까지 출력
//   npm run sim -- --games 100          여러 경기를 돌려 리그 통계 요약을 출력
// 자세한 옵션은 npm run sim -- --help

import { parseArgs } from "node:util";
import { writeFileSync } from "node:fs";
import { createRng, deriveSeed } from "../engine/rng.ts";
import { generateLeague, rotationStarter } from "../engine/teams.ts";
import { runGame } from "../engine/game.ts";
import { validateGame } from "../engine/validateGame.ts";
import { deriveBoxScore } from "../engine/stats.ts";
import { formatBoxScore, formatGameLog, formatLineScore } from "../engine/format.ts";
import { ENGINE_VERSION } from "../engine/types.ts";

const HELP = `사용법: npm run sim -- [옵션]

  --seed <문자열>     경기 시드 (기본: 현재 시각 기반, 출력에 표시되어 재현 가능)
  --home <1~10>       홈 팀 번호 (기본 1)
  --away <1~10>       원정 팀 번호 (기본 2)
  --league <문자열>   리그(팀·선수) 생성 시드 (기본 gbo-league-1)
  --away-sp <1~5>     원정 선발 (로테이션 번호, 기본 1선발)
  --home-sp <1~5>     홈 선발 (로테이션 번호, 기본 1선발)
  --pitches           투구 단위 로그까지 출력
  --quiet             로그 없이 점수표와 박스스코어만 출력
  --games <N>         N경기를 돌려 리그 통계 요약만 출력 (팀 조합은 시드에서 정해짐)
  --json <파일>       경기 결과(타석·투구 기록 전체)를 JSON으로 저장 (단일 경기)
  --help              도움말
`;

const { values } = parseArgs({
  options: {
    seed: { type: "string" },
    "home-sp": { type: "string" },
    "away-sp": { type: "string" },
    home: { type: "string", default: "1" },
    away: { type: "string", default: "2" },
    league: { type: "string", default: "gbo-league-1" },
    pitches: { type: "boolean", default: false },
    quiet: { type: "boolean", default: false },
    games: { type: "string" },
    json: { type: "string" },
    help: { type: "boolean", default: false },
  },
});

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

const league = generateLeague(values.league!);
const seed = values.seed ?? `gbo-${Date.now()}`;

if (values.games) {
  runBatch(Number(values.games));
} else {
  runSingle();
}

function teamAt(n: string, label: string) {
  const i = Number(n) - 1;
  if (!Number.isInteger(i) || i < 0 || i >= league.length) {
    console.error(`${label} 팀 번호는 1~${league.length} 사이여야 합니다: ${n}`);
    process.exit(1);
  }
  return league[i];
}

function runSingle() {
  const home = teamAt(values.home!, "홈");
  const away = teamAt(values.away!, "원정");
  if (home.id === away.id) {
    console.error("홈과 원정은 서로 다른 팀이어야 합니다.");
    process.exit(1);
  }
  const pick = (t: typeof home, raw: string | undefined, label: string) => {
    if (raw === undefined) return t.starter;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > t.rotation.length) {
      console.error(`${label} 선발은 1~${t.rotation.length} 사이여야 합니다: ${raw}`);
      process.exit(1);
    }
    return t.rotation[n - 1];
  };
  const g = runGame({
    gameId: "G001", seed, date: "2027-03-02", stadiumId: "S01", home, away,
    homeStarter: pick(home, values["home-sp"], "홈"), awayStarter: pick(away, values["away-sp"], "원정"),
  });
  const teams = { away, home };

  console.log(`GBO 시뮬레이션  ${away.name} (원정) vs ${home.name} (홈)`);
  console.log(`시드: ${seed}   엔진 v${ENGINE_VERSION}   리그: ${values.league}`);
  if (!values.quiet) console.log(formatGameLog(g, teams, { pitches: values.pitches! }));

  console.log("\n━━━━━━━━ 경기 종료 ━━━━━━━━");
  console.log(formatLineScore(g, teams));
  const result = g.winner === "DRAW" ? "무승부" : `${g.winner === "HOME" ? home.name : away.name} 승`;
  console.log(`\n결과: ${result}   총 ${g.totalPitches}구   중계 시간 약 ${Math.round(g.durationMs / 60000)}분`);
  console.log(formatBoxScore(g, teams));

  const errors = validateGame(g);
  console.log(errors.length === 0 ? "\n검증: 통과 (타석·경기 정합성)" : `\n검증 실패 ${errors.length}건:\n${errors.slice(0, 20).join("\n")}`);

  if (values.json) {
    writeFileSync(values.json, JSON.stringify(g, null, 2), "utf-8");
    console.log(`JSON 저장: ${values.json}`);
  }
  if (errors.length > 0) process.exitCode = 1;
}

function runBatch(n: number) {
  if (!Number.isInteger(n) || n < 1) {
    console.error("--games 는 1 이상의 정수여야 합니다.");
    process.exit(1);
  }
  let pa = 0, ab = 0, h = 0, tb = 0, bb = 0, hbp = 0, so = 0, hr = 0, sf = 0, runs = 0;
  let rare = 0, foulOuts = 0, pk = 0, pkErr = 0, dropped = 0, sb = 0, cs = 0, wp = 0, balks = 0, sh = 0, bunts = 0;
  let pitches = 0, minutes = 0, draws = 0, homeWins = 0, failed = 0, extra = 0, changes = 0, doubles = 0, triples = 0;
  const startPitches: number[] = [];
  const gamesPlayed = league.map(() => 0);

  for (let i = 0; i < n; i++) {
    const rng = createRng(deriveSeed(seed, "matchup", i));
    const a = rng.int(0, league.length - 1);
    let b = rng.int(0, league.length - 2);
    if (b >= a) b++;
    // 구단별 경기 수에 따라 5선발이 순서대로 등판한다
    const g = runGame({
      gameId: `G${i + 1}`, seed: `${seed}-${i}`, date: "2027-03-02", stadiumId: "S01", home: league[b], away: league[a],
      homeStarter: rotationStarter(league[b], gamesPlayed[b]++), awayStarter: rotationStarter(league[a], gamesPlayed[a]++),
    });
    if (validateGame(g).length > 0) failed++;
    const box = deriveBoxScore(g);
    for (const l of [...box.batting.away, ...box.batting.home]) {
      pa += l.pa; ab += l.ab; h += l.h; bb += l.bb; hbp += l.hbp; so += l.so; hr += l.hr; sf += l.sf;
      doubles += l.doubles; triples += l.triples;
      tb += l.h + l.doubles + 2 * l.triples + 3 * l.hr;
    }
    runs += g.score.away + g.score.home;
    pitches += g.totalPitches;
    minutes += g.durationMs / 60000;
    if (g.winner === "DRAW") draws++;
    if (g.winner === "HOME") homeWins++;
    if (g.lineScore.away.length > 9) extra++;
    for (const x of g.atBats) {
      for (const e of x.events) {
        if (e.type === "STOLEN_BASE") sb++;
        else if (e.type === "CAUGHT_STEALING") cs++;
        else if (e.type === "WILD_PITCH" || e.type === "PASSED_BALL") wp++;
        else if (e.type === "BALK") balks++;
        else if (e.type === "PICKOFF") pk++;
        else if (e.type === "PICKOFF_ERROR") pkErr++;
      }
      if (x.result.outcome === "SAC_BUNT") sh++;
      if (x.result.outcome === "FOUL_OUT") foulOuts++;
      if (["GROUND_RULE_DOUBLE", "INSIDE_THE_PARK_HOME_RUN", "TRIPLE_PLAY"].includes(x.result.outcome)) rare++;
      if (x.result.outcome === "STRIKEOUT_REACHED") dropped++;
      if (x.pitches.at(-1)?.battedBall?.isBunt) bunts++;
    }
    changes += g.atBats.reduce((c, x) => c + x.events.filter((e) => e.type === "PITCHING_CHANGE").length, 0);
    for (const side of ["away", "home"] as const) startPitches.push(box.pitching[side][0]?.pitches ?? 0);
  }

  const teamGames = n * 2;
  const f = (x: number, d = 3) => x.toFixed(d);
  console.log(`GBO 리그 시뮬레이션 요약  ${n}경기   시드: ${seed}   엔진 v${ENGINE_VERSION}`);
  console.log(`  검증 실패 경기      ${failed}건`);
  console.log(`  팀당 득점/경기      ${f(runs / teamGames, 2)}`);
  console.log(`  타율 AVG            ${f(h / ab)}`);
  console.log(`  출루율 OBP          ${f((h + bb + hbp) / (ab + bb + hbp + sf))}`);
  console.log(`  장타율 SLG          ${f(tb / ab)}`);
  console.log(`  삼진율 K%           ${f((so / pa) * 100, 1)}%`);
  console.log(`  볼넷율 BB%          ${f((bb / pa) * 100, 1)}%`);
  console.log(`  팀당 홈런/경기      ${f(hr / teamGames, 2)}`);
  console.log(`  팀당 2루타·3루타    ${f(doubles / teamGames, 2)} · ${f(triples / teamGames, 2)}`);
  console.log(`  경기당 투구 수      ${f(pitches / n, 0)}`);
  console.log(`  경기당 중계 시간    ${f(minutes / n, 0)}분`);
  console.log(`  선발 평균 투구 수   ${f(startPitches.reduce((s, x) => s + x, 0) / startPitches.length, 0)}`);
  console.log(`  팀당 도루 성공/실패 ${f(sb / teamGames, 2)} / ${f(cs / teamGames, 2)}  (성공률 ${f((100 * sb) / Math.max(1, sb + cs), 1)}%)`);
  console.log(`  팀당 폭투·포일/보크 ${f(wp / teamGames, 2)} / ${f(balks / teamGames, 2)}`);
  console.log(`  팀당 견제사/견제실책 ${f(pk / teamGames, 3)} / ${f(pkErr / teamGames, 3)}   낫아웃 출루 ${f(dropped / teamGames, 3)}   파울 플라이 아웃 ${f(foulOuts / teamGames, 2)}`);
  console.log(`  인정 2루타·장내 홈런·삼중살  ${rare}회 (경기당 ${f(rare / n, 3)})`);
  console.log(`  팀당 희생번트/번트  ${f(sh / teamGames, 2)} / ${f(bunts / teamGames, 2)}`);
  console.log(`  경기당 투수 교체    ${f(changes / n, 1)}회`);
  console.log(`  무승부 / 연장       ${draws}경기 / ${extra}경기`);
  console.log(`  홈팀 승률           ${f(homeWins / n, 3)}`);
  if (failed > 0) process.exitCode = 1;
}
