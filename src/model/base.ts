// 여러 모델 파일이 공유하는 기본 타입

export type TeamId = string;
export type PlayerId = string;

export type HalfInning = "TOP" | "BOTTOM";

/** 야수 포지션 번호: 1투 2포 3(1루) 4(2루) 5(3루) 6유 7좌 8중 9우 */
export type FielderPosition = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type Base = 1 | 2 | 3;
