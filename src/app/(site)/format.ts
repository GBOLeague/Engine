const time = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export const timeText = (ms: number) => time.format(ms);

/** "2027-03-02" → "3월 2일 (화)" */
export function dateText(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${"일월화수목금토"[d.getUTCDay()]})`;
}

/** 아웃 수 → 이닝 표기 (17 → "5 2/3") */
export function inningsText(outs: number): string {
  const full = Math.floor(outs / 3), rest = outs % 3;
  return rest === 0 ? String(full) : full === 0 ? `${rest}/3` : `${full} ${rest}/3`;
}
