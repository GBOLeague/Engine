// 에뮬레이터 시험 데이터에서는 관리자 로그인을 할 수 없어 두는 영상 검증 페이지.
// 실제 프로젝트에 연결한 실행에서는 404다. 실제 영상 제작은 관리자 화면(/admin/video)에서 한다.

import { notFound } from "next/navigation";
import VideoLab from "../../video/VideoLab.tsx";

export default function VideoDemoPage() {
  if (!process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR) notFound();
  return <main className="p-6"><VideoLab /></main>;
}
