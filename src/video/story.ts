// 60초 검증 샘플(roadmap.md 6단계)에 넣을 내용을 경기 기록에서 고른다.
// 저장된 값만 쓴다. 타구 궤적처럼 기록에 없는 것은 만들지 않는다(video-pipeline.md §3).

import { movesText, PITCH_NAME, resultText } from "../engine/format.ts";
import { deriveBoxScore } from "../engine/stats.ts";
import type { AtBat, Pitch } from "../model/atBat.ts";

export interface StoryInput {
  date: string;
  awayName: string;
  homeName: string;
  score: { away: number; home: number };
  lineScore: { away: Array<number | null>; home: Array<number | null> };
  awayStarterId: string;
  homeStarterId: string;
  atBats: AtBat[];
  playerNames: Array<[string, string]>;
}

export interface SamplePitch {
  x: number;
  z: number;
  label: string;
}

export interface SampleStory {
  date: string;
  away: { name: string; starter: string };
  home: { name: string; starter: string };
  atBat: { inning: string; batter: string; pitcher: string; pitches: SamplePitch[]; result: string };
  highlight: {
    title: string; inning: string; batter: string; result: string; moves: string;
    facts: Array<{ label: string; value: string }>;
    before: { away: number; home: number }; after: { away: number; home: number };
  };
  lineScore: StoryInput["lineScore"];
  score: StoryInput["score"];
  winner: string;
  /** 수훈 타자. 선정 기준은 정해지지 않아 임시로 타점 → 안타 → 득점 순 */
  player: { name: string; line: string };
}

const RESULT: Record<Pitch["result"], string> = {
  BALL: "볼", STRIKE: "스트라이크", SWING_MISS: "헛스윙", FOUL: "파울", IN_PLAY: "타격", HIT_BY_PITCH: "사구",
};
const inningText = (ab: AtBat) => {
  const s = ab.pitches[0].situation;
  return `${s.inning}회${s.half === "TOP" ? "초" : "말"}`;
};
const runs = (ab: AtBat) => ab.result.runnerMoves.filter((m) => m.to === "HOME").length;
const isHomeRun = (ab: AtBat) => ab.result.outcome === "HOME_RUN" || ab.result.outcome === "INSIDE_THE_PARK_HOME_RUN";

/** 점수가 가장 크게 움직인 타석. 홈런이 있으면 홈런 가운데서 고르고, 같으면 뒤 이닝 */
function pickHighlight(atBats: AtBat[]): AtBat {
  const homers = atBats.filter(isHomeRun);
  const pool = homers.length > 0 ? homers : atBats;
  return pool.reduce((best, ab) => (runs(ab) >= runs(best) ? ab : best));
}

/** 투구가 가장 많은 삼진 타석. 없으면 투구가 가장 많은 타석 */
function pickAtBat(atBats: AtBat[], except: AtBat): AtBat {
  const rest = atBats.filter((ab) => ab !== except);
  const strikeouts = rest.filter((ab) => ab.result.outcome === "STRIKEOUT");
  return (strikeouts.length > 0 ? strikeouts : rest).reduce((best, ab) => (ab.pitches.length > best.pitches.length ? ab : best));
}

export function buildSampleStory(input: StoryInput): SampleStory {
  const atBats = input.atBats.filter((ab) => ab.pitches.length > 0);
  if (atBats.length < 2) throw new Error("타석 기록이 부족해 샘플을 만들 수 없습니다");
  const names = new Map(input.playerNames);
  const name = (id: string) => names.get(id) ?? id;

  const big = pickHighlight(atBats);
  const duel = pickAtBat(atBats, big);
  const before = big.pitches.at(-1)!.situation.score;
  const side = big.pitches[0].situation.half === "TOP" ? "away" : "home";
  const bb = big.pitches.at(-1)!.battedBall;

  const box = deriveBoxScore({ atBats: input.atBats });
  const winnerSide = input.score.away > input.score.home ? "away" : input.score.home > input.score.away ? "home" : null;
  const candidates = winnerSide ? box.batting[winnerSide] : [...box.batting.away, ...box.batting.home];
  const mvp = [...candidates].sort((a, b) => b.rbi - a.rbi || b.h - a.h || b.r - a.r)[0];

  return {
    date: input.date,
    away: { name: input.awayName, starter: name(input.awayStarterId) },
    home: { name: input.homeName, starter: name(input.homeStarterId) },
    atBat: {
      inning: inningText(duel), batter: name(duel.batterId), pitcher: name(duel.pitcherId),
      pitches: duel.pitches.map((p, i) => ({
        x: p.location.x, z: p.location.z, label: `${i + 1}구 ${p.speedKmh}km/h ${PITCH_NAME[p.type]} ${RESULT[p.result]}`,
      })),
      result: resultText(duel).replace(/ \[.*/, ""),
    },
    highlight: {
      title: isHomeRun(big) ? "홈런" : runs(big) > 0 ? "득점 장면" : "주요 장면",
      inning: inningText(big), batter: name(big.batterId),
      result: resultText(big).replace(/ \[.*/, ""), moves: movesText(big, names),
      facts: bb ? [
        ...(bb.homeRunDistanceM === undefined ? [] : [{ label: "비거리", value: `${bb.homeRunDistanceM}m` }]),
        { label: "타구 속도", value: `${bb.exitSpeedKmh}km/h` },
        { label: "발사각", value: `${bb.launchAngleDeg}°` },
      ] : [],
      before: { ...before }, after: { ...before, [side]: before[side] + runs(big) },
    },
    lineScore: input.lineScore,
    score: input.score,
    winner: winnerSide === "away" ? input.awayName : winnerSide === "home" ? input.homeName : "",
    player: { name: name(mvp.id), line: `${mvp.ab}타수 ${mvp.h}안타 ${mvp.rbi}타점 ${mvp.r}득점${mvp.hr ? ` · 홈런 ${mvp.hr}` : ""}` },
  };
}
