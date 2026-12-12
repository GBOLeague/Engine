"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { signInWithEmailAndPassword } from "firebase/auth";
import { firebaseAuth } from "../../../lib/firebase/client.ts";
import { useAdmin } from "../../../lib/firebase/useAdmin.ts";

export default function AdminLoginPage() {
  const admin = useAdmin();
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // 로그인되면 관리자 영역으로 이동한다 (관리자가 아니면 그쪽에서 안내한다)
    if (admin.status === "admin" || admin.status === "not-admin") router.replace("/admin");
  }, [admin.status, router]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setError("");
    setBusy(true);
    try {
      await signInWithEmailAndPassword(firebaseAuth(), String(form.get("email")), String(form.get("password")));
    } catch {
      // 계정 존재 여부가 드러나지 않게 같은 문구를 쓴다
      setError("로그인하지 못했습니다. 이메일과 비밀번호를 확인하세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-sm px-6 py-24">
      <h1 className="text-2xl font-bold">관리자 로그인</h1>
      <form onSubmit={submit} className="mt-6 flex flex-col gap-3">
        <label className="text-sm">
          이메일
          <input name="email" type="email" required autoComplete="username" className="mt-1 w-full rounded border border-neutral-300 px-3 py-2" />
        </label>
        <label className="text-sm">
          비밀번호
          <input name="password" type="password" required autoComplete="current-password" className="mt-1 w-full rounded border border-neutral-300 px-3 py-2" />
        </label>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button disabled={busy} className="rounded bg-neutral-900 px-3 py-2 text-white disabled:opacity-50">
          {busy ? "확인 중…" : "로그인"}
        </button>
      </form>
    </main>
  );
}
