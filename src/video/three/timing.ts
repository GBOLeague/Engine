// 영상 프레임과 장면 시각을 나눈다. 장면(동작·공·카메라·글자)은 장면 시각으로 만들고,
// 슬로모션은 영상 한 프레임에 장면 시각이 덜 흐르게 해서 만든다. 기록값(구속 등)은 그대로다.

export interface Slow {
  /** 느려지기 시작, 가장 느려짐, 다시 빨라지기 시작, 원래 속도 (장면 시각) */
  from: number;
  full: number;
  until: number;
  to: number;
  /** 가장 느릴 때의 속도 (1이 원래 속도) */
  speed: number;
}

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

export function speedAt(time: number, slows: Slow[]): number {
  return slows.reduce((speed, s) => {
    const weight = Math.min(smooth((time - s.from) / (s.full - s.from)), smooth((s.to - time) / (s.to - s.until)));
    return Math.min(speed, 1 - (1 - s.speed) * weight);
  }, 1);
}

/** 영상 프레임 순서대로의 장면 시각. 배열 길이가 영상 길이(프레임)다 */
export function makeTimeline(frames: number, slows: Slow[] = []): number[] {
  const timeline: number[] = [];
  for (let time = 0; time < frames; time += speedAt(time, slows)) timeline.push(time);
  return timeline;
}
