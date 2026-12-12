import Link from "next/link";

const SECTIONS = [
  { name: "구단·선수", note: "구단, 선수, 능력치 관리", href: "/admin/teams" },
  { name: "경기 일정", note: "시즌 일정 생성·조회", href: "/admin/schedule" },
  { name: "시뮬레이션 실행·상태", note: "준비 중 (3~4단계)" },
  { name: "영상 제작", note: "준비 중 (6~7단계)" },
];

export default function AdminHomePage() {
  return (
    <>
      <h1 className="text-2xl font-bold">대시보드</h1>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {SECTIONS.map((s) => {
          const body = (
            <>
              <p className="font-medium">{s.name}</p>
              <p className="text-sm text-neutral-500">{s.note}</p>
            </>
          );
          return (
            <li key={s.name}>
              {s.href ? (
                <Link href={s.href} className="block rounded border border-neutral-200 p-4 hover:bg-neutral-50">{body}</Link>
              ) : (
                <div className="rounded border border-neutral-200 p-4 opacity-60">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
