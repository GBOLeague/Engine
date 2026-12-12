"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { signOut } from "firebase/auth";
import { firebaseAuth } from "../../../lib/firebase/client.ts";
import { useAdmin } from "../../../lib/firebase/useAdmin.ts";
import AdminShell from "../_components/AdminShell.tsx";
import LeagueStatus from "../_components/LeagueStatus.tsx";

/** 관리자만 안쪽 화면을 볼 수 있다. 로그인하지 않았으면 로그인 화면으로 보낸다. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  const admin = useAdmin();
  const router = useRouter();

  useEffect(() => {
    if (admin.status === "signed-out") router.replace("/admin/login");
  }, [admin.status, router]);

  if (admin.status === "loading" || admin.status === "signed-out") {
    return <p className="p-8 text-neutral-500">확인 중…</p>;
  }
  if (admin.status === "error") {
    return (
      <div className="p-8">
        <p className="text-red-700">관리자 확인에 실패했습니다: {admin.message}</p>
        <p className="mt-2 text-sm text-neutral-500">Firestore 데이터베이스와 보안 규칙이 설정돼 있는지 확인하세요.</p>
        <button className="mt-4 text-sm underline" onClick={() => signOut(firebaseAuth())}>로그아웃</button>
      </div>
    );
  }
  if (admin.status === "not-admin") {
    return (
      <div className="p-8">
        <p>관리자 권한이 없는 계정입니다.</p>
        <p className="mt-2 text-sm text-neutral-500">
          관리자로 등록하려면 Firestore <code>admins</code> 컬렉션에 다음 ID의 문서를 만드세요: <code>{admin.user.uid}</code>
        </p>
        <button className="mt-4 text-sm underline" onClick={() => signOut(firebaseAuth())}>로그아웃</button>
      </div>
    );
  }

  return (
    <AdminShell email={admin.user.email ?? ""} onSignOut={() => signOut(firebaseAuth())} aside={<LeagueStatus />}>
      {children}
    </AdminShell>
  );
}
