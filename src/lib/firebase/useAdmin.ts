"use client";

// 로그인한 사용자가 관리자인지 확인한다. 관리자 = Firestore `admins/{uid}` 문서가 있는 사용자.
// 화면 표시용 확인이며, 실제 데이터 접근 차단은 보안 규칙이 한다.

import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import type { User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { firebaseAuth, firebaseDb } from "./client.ts";

export type AdminState =
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "not-admin"; user: User }
  | { status: "admin"; user: User }
  | { status: "error"; message: string };

export function useAdmin(): AdminState {
  const [state, setState] = useState<AdminState>({ status: "loading" });

  useEffect(() => {
    let latest = 0; // 늦게 끝난 이전 사용자의 확인 결과가 덮어쓰지 않게 한다
    const unsubscribe = onAuthStateChanged(firebaseAuth(), async (user) => {
      const turn = ++latest;
      if (!user) return setState({ status: "signed-out" });
      setState({ status: "loading" });
      try {
        const snap = await getDoc(doc(firebaseDb(), "admins", user.uid));
        if (turn === latest) setState({ status: snap.exists() ? "admin" : "not-admin", user });
      } catch (e) {
        if (turn === latest) setState({ status: "error", message: e instanceof Error ? e.message : String(e) });
      }
    });
    return () => {
      latest++;
      unsubscribe();
    };
  }, []);

  return state;
}
