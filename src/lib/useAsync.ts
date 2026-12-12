"use client";

import { useCallback, useEffect, useState } from "react";

/** 화면이 열릴 때 데이터를 읽는다. reload()로 다시 읽는다. load는 모듈 수준 함수처럼 고정된 것을 넘긴다. */
export function useAsync<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    load().then(
      (data) => alive && setState({ data, loading: false }),
      (e) => alive && setState({ error: errorText(e), loading: false }),
    );
    return () => {
      alive = false;
    };
  }, [load, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { ...state, reload };
}

export function errorText(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  return message.includes("insufficient permissions")
    ? "권한이 없습니다. Firestore 규칙 탭에 최신 firestore.rules를 게시했는지 확인하세요."
    : message;
}
