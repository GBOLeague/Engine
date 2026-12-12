// 기록 표의 열. 기록실·선수 페이지·구단 페이지가 함께 쓴다.

import { battingAverage, onBase, runsPer9, slugging, whip } from "../../league/aggregate.ts";
import type { BattingStats, PitchingStats } from "../../league/aggregate.ts";
import { inningsText } from "./format.ts";

/** `low`는 낮을수록 좋은 기록 */
export interface Column<T> { label: string; value: (s: T) => number; text?: (s: T) => string; low?: boolean }

const three = (v: number) => v.toFixed(3);
const rate = <T,>(label: string, value: (s: T) => number, digits: (v: number) => string, low = false): Column<T> =>
  ({ label, value, text: (s) => digits(value(s)), low });
const count = <T,>(label: string, key: keyof T, low = false): Column<T> => ({ label, value: (s) => s[key] as number, low });

export const BATTING: Column<BattingStats>[] = [
  rate("타율", battingAverage, three),
  count("경기", "g"), count("타석", "pa"), count("타수", "ab"), count("안타", "h"), count("2루타", "doubles"), count("3루타", "triples"),
  count("홈런", "hr"), count("타점", "rbi"), count("득점", "r"), count("도루", "sb"), count("도실", "cs", true),
  count("볼넷", "bb"), count("사구", "hbp"), count("삼진", "so", true),
  rate("출루율", onBase, three), rate("장타율", slugging, three), rate("OPS", (s) => onBase(s) + slugging(s), three),
];

export const PITCHING: Column<PitchingStats>[] = [
  rate("9이닝 실점", runsPer9, (v) => v.toFixed(2), true),
  count("경기", "g"), count("선발", "gs"),
  { label: "이닝", value: (s) => s.outs, text: (s) => inningsText(s.outs) },
  count("삼진", "so"), count("피안타", "h", true), count("피홈런", "hr", true), count("볼넷", "bb", true), count("사구", "hbp", true),
  count("실점", "r", true), count("투구", "pitches"),
  rate("WHIP", whip, (v) => v.toFixed(2), true),
];
