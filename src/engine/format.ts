// 사람이 읽는 출력: 문자중계 형식의 로그, 이닝별 점수표, 박스스코어.
// 모든 문장은 저장된 기록(타석·투구)에서만 만든다. 기록에 없는 정보는 쓰지 않는다.

import type { GameResult } from "./game.ts";
import { deriveBoxScore } from "./stats.ts";
import type { Team } from "./types.ts";
import type { AtBat, Pitch, PitchType } from "../model/atBat.ts";
import type { FielderPosition } from "../model/base.ts";
import { classifyBattedBall, fieldZone } from "../model/battedBall.ts";
import type { Runners } from "./runners.ts";
import type { NonPitchEvent, RunnerMove } from "../model/play.ts";

export const PITCH_NAME: Record<PitchType, string> = {
  FOUR_SEAM: "포심", TWO_SEAM: "투심", SINKER: "싱커", CUTTER: "커터", SLIDER: "슬라이더", SWEEPER: "스위퍼",
  CURVE: "커브", CHANGEUP: "체인지업", FORKBALL: "포크", KNUCKLEBALL: "너클볼",
};
const RESULT_TEXT: Record<Pitch["result"], string> = {
  BALL: "볼", STRIKE: "스트라이크", SWING_MISS: "헛스윙", FOUL: "파울", IN_PLAY: "타격", HIT_BY_PITCH: "몸에 맞는 공",
};
const POS: Record<FielderPosition, string> = {
  1: "투수", 2: "포수", 3: "1루수", 4: "2루수", 5: "3루수", 6: "유격수", 7: "좌익수", 8: "중견수", 9: "우익수",
};
const KIND_TEXT = { GROUNDBALL: "땅볼", LINE_DRIVE: "라인드라이브", FLY_BALL: "뜬공", POP_UP: "팝업" } as const;
const ZONE_TEXT = { LEFT: "좌측", LEFT_CENTER: "좌중간", CENTER: "중앙", RIGHT_CENTER: "우중간", RIGHT: "우측", FOUL: "파울 지역" } as const;

export function nameMap(teams: { away: Team; home: Team }): Map<string, string> {
  const m = new Map<string, string>();
  for (const t of [teams.away, teams.home]) {
    for (const b of t.lineup) m.set(b.id, b.name);
    for (const p of [...t.rotation, ...t.relievers, t.closer]) m.set(p.id, p.name);
  }
  return m;
}

function runnersText(r: Runners, names: Map<string, string>): string {
  const on = [r.first ? "1" : "", r.second ? "2" : "", r.third ? "3" : ""].filter(Boolean);
  if (on.length === 0) return "주자 없음";
  if (on.length === 3) return `만루 (${[r.first, r.second, r.third].map((id) => names.get(id!)).join(", ")})`;
  return `주자 ${on.join("·")}루`;
}

export function pitchText(p: Pitch, indexInAtBat: number): string {
  return `${indexInAtBat}구 ${p.speedKmh}km/h ${PITCH_NAME[p.type]} ${RESULT_TEXT[p.result]}${p.buntStance ? " (번트 자세)" : ""}`;
}

export function resultText(ab: AtBat): string {
  const last = ab.pitches.at(-1);
  const r = ab.result;
  const f = last?.defense ? POS[last.defense.fielder] : "";
  const bb = last?.battedBall;
  const bunt = bb?.isBunt === true;
  const detail = bb
    ? ` [${bunt ? "번트" : `${KIND_TEXT[classifyBattedBall(bb)]}, ${ZONE_TEXT[fieldZone(bb.directionDeg)]}`}, ${bb.exitSpeedKmh}km/h, ${bb.launchAngleDeg}°]`
    : "";
  const spec = last?.defense?.spectacular ? " ★호수비" : "";
  const seq = r.fieldingSequence ? ` (${r.fieldingSequence.join("-")})` : "";
  switch (r.outcome) {
    case "STRIKEOUT": return `삼진 아웃 (${last?.result === "STRIKE" ? "루킹" : "헛스윙"})`;
    case "STRIKEOUT_REACHED": return `삼진, 낫아웃 출루 (${last?.result === "STRIKE" ? "루킹" : "헛스윙"})`;
    case "WALK": return "볼넷";
    case "INTENTIONAL_WALK": return "고의사구";
    case "HIT_BY_PITCH": return "몸에 맞는 공";
    case "SINGLE": return `${f} 쪽 안타${detail}`;
    case "INFIELD_SINGLE": return `${f} 앞 ${bunt ? "번트안타" : "내야안타"}${detail}`;
    case "DOUBLE": return `${f} 쪽 2루타${detail}`;
    case "TRIPLE": return `${f} 쪽 3루타${detail}`;
    case "GROUND_RULE_DOUBLE": return `${f} 쪽 인정 2루타 (펜스 직접 맞고 넘어감)${detail}`;
    case "INSIDE_THE_PARK_HOME_RUN": return `장내 홈런! (${f} 쪽)${detail}`;
    case "TRIPLE_PLAY": return `${f} 삼중살!${seq}${detail}`;
    case "HOME_RUN": return `홈런! 비거리 ${bb?.homeRunDistanceM}m${detail}`;
    case "GROUNDOUT": return `${f} ${bunt ? "번트 땅볼" : "땅볼"} 아웃${seq}${detail}${spec}`;
    case "FLYOUT": return `${f} 플라이 아웃${detail}${spec}`;
    case "LINEOUT": return `${f} 라인드라이브 아웃${detail}${spec}`;
    case "POPOUT": return `${f} ${bunt ? "번트 팝플라이" : "팝플라이"} 아웃${detail}`;
    case "FOUL_OUT": return `${f} 파울 플라이 아웃${detail}`;
    case "SAC_BUNT": return `${f} 희생번트${seq}${detail}`;
    case "INFIELD_FLY_OUT": return `인필드플라이 아웃 (${f})${detail}`;
    case "GROUNDOUT_DOUBLE_PLAY": return `${f} 땅볼 병살타${seq}${detail}`;
    case "LINEOUT_DOUBLE_PLAY": return `${f} 라인드라이브 병살타${detail}`;
    case "SAC_FLY": return `${f} 희생플라이${detail}`;
    case "FIELDERS_CHOICE": return `${f} ${bunt ? "번트" : "땅볼,"} 야수선택${seq}${detail}`;
    case "ERROR": return `${f} ${bunt ? "번트 처리 " : ""}실책으로 출루${detail}`;
    default: return r.outcome;
  }
}

const OUT_TEXT: Partial<Record<string, string>> = {
  FORCE_OUT: "포스 아웃", TAG_OUT: "태그 아웃", DOUBLED_OFF: "귀루 실패 아웃", OUT_ADVANCING: "진루 중 아웃",
  CAUGHT_STEALING: "도루 실패", PICKOFF: "견제사", OVERRUN: "오버런 아웃",
};
const MOVE_NOTE: Partial<Record<string, string>> = {
  TAG_UP: "태그업", ERROR: "실책", WILD_PITCH: "폭투", PASSED_BALL: "포일", BALK: "보크",
  STOLEN_BASE: "도루", SACRIFICE: "희생", AWARDED: "인정",
};

/** 타석 결과의 주자 이동을 문장으로 만든다. 예: "1루 김민준 → 3루 · 타자주자 이영호 → 2루" */
export function movesText(ab: AtBat, names: Map<string, string>): string {
  return moveListText(ab.result.runnerMoves, ab.result.outcome, names);
}

function moveListText(moves: RunnerMove[], outcome: string, names: Map<string, string>): string {
  const nm = (id: string) => names.get(id) ?? id;
  const parts: string[] = [];
  for (const m of moves) {
    // 타자 본인의 단순 아웃·출루는 결과 문장에 이미 있다 (안타·야수선택·실책의 진루는 보여준다)
    if (m.from === "BATTER") {
      if (m.to === "OUT") continue;
      if (["WALK", "INTENTIONAL_WALK", "HIT_BY_PITCH"].includes(outcome)) continue;
    }
    const who = m.from === "BATTER" ? `타자주자 ${nm(m.runnerId)}` : `${m.from}루 ${nm(m.runnerId)}`;
    // 강제 진루는 득점일 때만 "밀어내기", 그 외에는 "강제 진루"
    const note = m.cause === "FORCED" ? (m.to === "HOME" ? "밀어내기" : "강제 진루") : MOVE_NOTE[m.cause];
    let dest: string;
    if (m.to === "OUT") dest = `아웃(${OUT_TEXT[m.cause] ?? "아웃"})`;
    else if (m.to === "HOME") dest = `득점${note ? `(${note})` : ""}`;
    else dest = `${m.to}루${note ? `(${note})` : ""}`;
    parts.push(`${who} → ${dest}`);
  }
  return parts.join(" · ");
}

const EVENT_TITLE: Partial<Record<string, string>> = {
  STOLEN_BASE: "도루 성공", CAUGHT_STEALING: "도루 실패", WILD_PITCH: "폭투", PASSED_BALL: "포일", BALK: "보크",
  PICKOFF: "견제사", PICKOFF_ERROR: "견제 실책",
};

/** 투구 외 이벤트(주루)를 한 줄로 만든다. 예: "도루 성공 — 1루 김민준 → 2루(도루)" */
export function eventText(ev: NonPitchEvent, names: Map<string, string>): string {
  const title = EVENT_TITLE[ev.type] ?? ev.type;
  const seq = ev.fieldingSequence ? ` (${ev.fieldingSequence.join("-")})` : "";
  return `${title}${seq} — ${moveListText(ev.runnerMoves, ev.type, names)}`;
}

export interface LogOptions {
  /** 투구 단위 로그까지 출력 */
  pitches: boolean;
}

export function formatGameLog(g: GameResult, teams: { away: Team; home: Team }, opt: LogOptions): string {
  const names = nameMap(teams);
  const nm = (id: string) => names.get(id) ?? id;
  const out: string[] = [];
  let lastHalf = 0;

  for (const ab of g.atBats) {
    const first = ab.pitches[0]?.situation;
    if (ab.halfInningNo !== lastHalf && first) {
      lastHalf = ab.halfInningNo;
      const team = first.half === "TOP" ? teams.away : teams.home;
      out.push("", `━━ ${first.inning}회${first.half === "TOP" ? "초" : "말"} ${team.name} 공격 ━━`);
    }
    for (const ev of ab.events) {
      if (ev.type === "PITCHING_CHANGE") out.push(`  [투수 교체] ${nm(ev.replacedPlayerId!)} → ${nm(ev.playerId!)}`);
    }
    const runEvents = (pitchNo: number) => ab.events.filter((e) => e.type !== "PITCHING_CHANGE" && e.afterPitchNo === pitchNo);
    if (first) {
      out.push(`▶ ${nm(ab.batterId)} (투수 ${nm(ab.pitcherId)}) · ${first.outs}아웃 · ${runnersText(first.runners, names)}`);
    }
    if (opt.pitches) {
      ab.pitches.forEach((p, i) => {
        const next = ab.pitches[i + 1]?.situation;
        const count = next ? ` (${next.balls}-${next.strikes})` : "";
        out.push(`    ${pitchText(p, i + 1)}${count}`);
        for (const ev of runEvents(p.pitchNo)) out.push(`      ※ ${eventText(ev, names)}`);
      });
    } else {
      // 투구 로그를 끄면 타석 도중 주루 이벤트를 결과 앞에 모아서 보여 준다
      for (const ev of ab.events) if (ev.type !== "PITCHING_CHANGE") out.push(`  ※ ${eventText(ev, names)}`);
    }
    out.push(`  → ${resultText(ab)}`);
    const moved = movesText(ab, names);
    if (moved) out.push(`     주자: ${moved}`);
    const scorers = ab.result.runnerMoves.filter((m) => m.to === "HOME").map((m) => nm(m.runnerId));
    if (scorers.length > 0) {
      const last = ab.pitches.at(-1)!.situation;
      const side = last.half === "TOP" ? "away" : "home";
      const sc = { ...last.score };
      sc[side] += scorers.length;
      out.push(`     득점 ${scorers.join(", ")}  (${teams.away.name} ${sc.away} : ${sc.home} ${teams.home.name})`);
    }
  }
  return out.join("\n");
}

export function formatLineScore(g: GameResult, teams: { away: Team; home: Team }): string {
  const n = Math.max(g.lineScore.away.length, g.lineScore.home.length);
  const head = ["", ...Array.from({ length: n }, (_, i) => String(i + 1)), "R"];
  const cell = (v: number | null | undefined) => (v === null || v === undefined ? "X" : String(v));
  const row = (name: string, arr: Array<number | null>, total: number) => [
    name, ...Array.from({ length: n }, (_, i) => cell(arr[i])), String(total),
  ];
  const rows = [head, row(teams.away.name, g.lineScore.away, g.score.away), row(teams.home.name, g.lineScore.home, g.score.home)];
  const w0 = Math.max(...rows.map((r) => displayWidth(r[0])));
  return rows
    .map((r) => pad(r[0], w0) + "  " + r.slice(1).map((c) => c.padStart(2)).join(" "))
    .join("\n");
}

export function formatBoxScore(g: GameResult, teams: { away: Team; home: Team }): string {
  const names = nameMap(teams);
  const box = deriveBoxScore(g);
  const lines: string[] = [];
  for (const side of ["away", "home"] as const) {
    const team = teams[side];
    lines.push("", `■ ${team.name} 타격`);
    for (const l of box.batting[side]) {
      const extra = [
        l.doubles ? `2루타 ${l.doubles}` : "", l.triples ? `3루타 ${l.triples}` : "", l.hr ? `홈런 ${l.hr}` : "",
        l.bb ? `볼넷 ${l.bb}` : "", l.hbp ? `사구 ${l.hbp}` : "", l.so ? `삼진 ${l.so}` : "", l.sf ? `희플 ${l.sf}` : "",
      ].filter(Boolean).join(" ");
      lines.push(`  ${pad(names.get(l.id) ?? l.id, 12)} ${l.ab}타수 ${l.h}안타 ${l.rbi}타점 ${l.r}득점  ${extra}`);
    }
    lines.push(`■ ${team.name} 투구`);
    for (const l of box.pitching[side]) {
      const ip = `${Math.floor(l.outs / 3)}.${l.outs % 3}`;
      lines.push(
        `  ${pad(names.get(l.id) ?? l.id, 12)} ${ip}이닝 ${l.h}피안타 ${l.hr}피홈런 ${l.bb + l.hbp}사사구 ${l.so}삼진 ${l.r}실점 (${l.pitches}구)`,
      );
    }
  }
  return lines.join("\n");
}

/** 한글 등 전각 문자 폭을 2로 계산한 표시 폭 */
function displayWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += /[ᄀ-ᇿ㄰-㆏가-힯─-╿]/.test(ch) ? 2 : 1;
  return w;
}
function pad(s: string, width: number): string {
  return s + " ".repeat(Math.max(0, width - displayWidth(s)));
}
