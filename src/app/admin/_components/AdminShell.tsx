"use client";

// 관리자 화면 틀: 왼쪽 메뉴 / 본문 / 오른쪽 현황. 좁은 화면에서는 메뉴가 위로 가고 현황은 숨긴다.

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

interface NavItem {
  label: string;
  href?: string; // 없으면 준비 중
}

const NAV: NavItem[] = [
  { label: "대시보드", href: "/admin" },
  { label: "구단·선수", href: "/admin/teams" },
  { label: "경기 일정", href: "/admin/schedule" },
  { label: "시뮬레이션" },
  { label: "영상 제작", href: "/admin/video" },
];

export default function AdminShell({ email, onSignOut, aside, children }: {
  email: string;
  onSignOut: () => void;
  aside: ReactNode;
  children: ReactNode;
}) {
  const path = usePathname();
  const active = (href: string) => (href === "/admin" ? path === href : path.startsWith(href));

  return (
    <div className="min-h-screen bg-neutral-100 md:flex">
      <div className="bg-neutral-900 text-neutral-300 md:sticky md:top-0 md:flex md:h-screen md:w-56 md:shrink-0 md:flex-col">
        <Link href="/admin" className="block px-5 py-4 text-lg font-bold text-white">GBO 관리자</Link>
        <nav aria-label="관리자 메뉴" className="flex flex-wrap gap-1 px-3 pb-3 md:flex-col">
          {NAV.map((item) =>
            item.href ? (
              <Link
                key={item.label} href={item.href} aria-current={active(item.href) ? "page" : undefined}
                className={`rounded px-3 py-2 text-sm ${active(item.href) ? "bg-white font-medium text-neutral-900" : "hover:bg-neutral-800"}`}
              >
                {item.label}
              </Link>
            ) : (
              <span key={item.label} className="flex items-center justify-between gap-2 px-3 py-2 text-sm text-neutral-600">
                {item.label}<span className="text-xs">준비 중</span>
              </span>
            ),
          )}
        </nav>
        <div className="border-t border-neutral-800 px-5 py-3 text-sm md:mt-auto">
          <p className="truncate text-neutral-500" title={email}>{email}</p>
          <div className="mt-2 flex gap-4">
            <Link href="/" className="hover:text-white">홈페이지</Link>
            <button onClick={onSignOut} className="hover:text-white">로그아웃</button>
          </div>
        </div>
      </div>

      <main className="min-w-0 flex-1 p-4 md:p-6">
        <div className="mx-auto max-w-5xl rounded-lg border border-neutral-200 bg-white p-6">{children}</div>
      </main>

      <aside aria-label="리그 현황" className="hidden w-72 shrink-0 border-l border-neutral-200 bg-white p-5 xl:sticky xl:top-0 xl:block xl:h-screen xl:overflow-y-auto">
        {aside}
      </aside>
    </div>
  );
}
