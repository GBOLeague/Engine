import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-24">
      <h1 className="text-4xl font-bold">GBO</h1>
      <p className="mt-3 text-neutral-600">가상 프로야구 리그. 개막 준비 중입니다.</p>
      <Link href="/admin" className="mt-8 inline-block text-sm underline">
        관리자
      </Link>
    </main>
  );
}
