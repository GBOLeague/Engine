import Link from "next/link";
import type { ReactNode } from "react";

export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-neutral-200">
        <div className="mx-auto flex max-w-4xl items-center gap-6 px-4 py-3">
          <Link href="/" className="text-xl font-bold">GBO</Link>
          <Link href="/" className="text-sm text-neutral-600">일정·결과</Link>
          <Link href="/standings" className="text-sm text-neutral-600">순위</Link>
          <Link href="/teams" className="text-sm text-neutral-600">구단</Link>
          <Link href="/records" className="text-sm text-neutral-600">기록실</Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">{children}</main>
      <footer className="border-t border-neutral-200 py-4 text-center text-xs text-neutral-500">
        가상 프로야구 리그 · <Link href="/admin" className="underline">관리자</Link>
      </footer>
    </div>
  );
}
