"use client";

// 6단계 기술 검증 화면: 경기 선택 → 미리보기 → 브라우저 렌더링 → 임시 저장 → 다운로드(재시도).
// 영상 상태 기록(data-model.md §4.2)은 7단계에서 붙인다. 경기 데이터는 읽기만 한다.

import { Player } from "@remotion/player";
import type { PlayerRef } from "@remotion/player";
import { canRenderMediaOnWeb, renderMediaOnWeb } from "@remotion/web-renderer";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentType } from "react";
import { loadGame, loadRecentGames } from "../lib/firebase/publicData.ts";
import { errorText, useAsync } from "../lib/useAsync.ts";
import { deleteBatterFile, loadBatterFile, saveBatterFile } from "./modelStore.ts";
import { DURATION_IN_FRAMES, FPS, HEIGHT, SampleVideo, WIDTH } from "./SampleVideo.tsx";
import { buildSampleStory } from "./story.ts";
import { buildClips, CLIP_NAME } from "./three/clip.ts";
import type { Clip, ClipKind } from "./three/clip.ts";
import { ClipScene } from "./three/ClipScene.tsx";
import { hasBatterMotion, loadGlbModel, missingMotions } from "./three/glbModel.ts";
import type { GlbModel } from "./three/glbModel.ts";
import { loadGround } from "./three/ground.ts";
import type { Ground } from "./three/ground.ts";
import { videoFrames } from "./three/scenes.ts";
import { deleteVideo, loadVideos, saveVideo } from "./videoStore.ts";
import type { StoredVideo } from "./videoStore.ts";

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)}MB`;
/** Chrome 계열만 제공한다. JS 힙만 재며 GPU·인코더 메모리는 포함하지 않는다 */
const heapBytes = () => (performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;

export default function VideoLab() {
  const games = useAsync(loadRecentGames);
  const [gameId, setGameId] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [measure, setMeasure] = useState("");
  const [stored, setStored] = useState<StoredVideo[]>([]);
  const [usage, setUsage] = useState("");
  const [kind, setKind] = useState<"sample" | ClipKind>("sample");
  const [glb, setGlb] = useState<GlbModel | null>(null);
  /** GLB 선수가 기본이다. 파일이 없으면 도형 선수를 쓴다 */
  const [useGlb, setUseGlb] = useState(true);
  /** 바닥의 잔디·흙 결. 읽기 전이나 실패하면 단색 바닥이다 */
  const [ground, setGround] = useState<Ground>();
  const abort = useRef<AbortController | null>(null);
  const mainPlayer = useRef<PlayerRef>(null);
  const otherPlayer = useRef<PlayerRef>(null);

  const selected = gameId || games.data?.[0]?.id || "";
  const load = useCallback(() => (selected ? loadGame(selected) : Promise.resolve(null)), [selected]);
  const game = useAsync(load);

  const story = useMemo(() => {
    const data = game.data;
    if (!data?.result || data.game.id !== selected) return null;
    const teamName = (id: string) => data.teams.find((t) => t.id === id)?.name ?? id;
    return buildSampleStory({
      date: data.game.date,
      awayName: teamName(data.game.awayTeamId), homeName: teamName(data.game.homeTeamId),
      score: data.result.score, lineScore: data.result.lineScore,
      awayStarterId: data.result.awayStarterId, homeStarterId: data.result.homeStarterId,
      atBats: data.atBats, playerNames: data.players.map((p) => [p.id, p.name]),
    });
  }, [game.data, selected]);

  const clips = useMemo(() => {
    const data = game.data;
    return data?.result && data.game.id === selected ? buildClips(data.atBats, data.players) : [];
  }, [game.data, selected]);
  const clip = clips.find((c) => c.kind === kind);

  // 모델은 직렬화할 수 없어 props로 넘기지 않고 컴포넌트에 묶는다
  const ShapeScene = useMemo(() => function ShapeClipScene({ clip }: { clip: Clip }) { return <ClipScene clip={clip} ground={ground} />; }, [ground]);
  const GlbScene = useMemo(() => {
    if (!glb) return null;
    return function GlbClipScene({ clip }: { clip: Clip }) { return <ClipScene clip={clip} glb={glb} ground={ground} />; };
  }, [glb, ground]);
  /** 파일에 든 동작으로 그릴 수 있는 선수가 있는 장면만 비교한다 */
  const comparing = kind !== "sample" && !!GlbScene && !!glb && (hasBatterMotion(glb, kind) || !!glb.pitch || !!glb.catch);
  const renderGlb = comparing && useGlb;

  // 무엇을 렌더링할지. 미리보기와 렌더러가 같은 값을 쓴다
  const video = useMemo(() => {
    if (kind === "sample") return story ? { component: SampleVideo, props: { story }, frames: DURATION_IN_FRAMES } : null;
    return clip ? { component: renderGlb ? GlbScene : ShapeScene, props: { clip }, frames: videoFrames(clip.kind) } : null;
  }, [kind, story, clip, renderGlb, GlbScene, ShapeScene]) as { component: ComponentType<Record<string, unknown>>; props: Record<string, unknown>; frames: number } | null;
  // 임시 저장 키. 같은 경기라도 종류가 다르면 따로 둔다
  const storeKey = kind === "sample" ? selected : `${selected}-${kind.toLowerCase()}${renderGlb ? "-glb" : ""}`;

  // 비교 화면은 위쪽 미리보기의 프레임을 따라간다
  const previewing = !!video && progress === null;
  useEffect(() => {
    const main = mainPlayer.current;
    if (!comparing || !previewing || !main) return;
    // 이벤트가 React effect 안에서 오므로 바로 옮기면 갱신이 중첩된다. 다음 화면 갱신 때 최신 프레임으로 한 번만 옮긴다
    let pending = 0;
    const follow = () => {
      if (pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        otherPlayer.current?.seekTo(main.getCurrentFrame());
      });
    };
    main.addEventListener("frameupdate", follow);
    return () => {
      cancelAnimationFrame(pending);
      main.removeEventListener("frameupdate", follow);
    };
  }, [comparing, previewing, selected, kind]);

  useEffect(() => {
    loadGround().then(setGround, (e) => setMessage(`바닥 텍스처를 불러오지 못해 단색 바닥을 씁니다: ${errorText(e)}`));
  }, []);

  // 이 브라우저에 저장해 둔 선수를 불러온다
  useEffect(() => {
    let live = true;
    (async () => {
      const file = await loadBatterFile();
      const model = file && await loadGlbModel(file);
      // 불러오는 사이에 새 파일을 골랐으면 그것을 쓴다
      if (live && model) setGlb((now) => now ?? model);
    })().catch((e) => { if (live) setMessage(`저장된 선수 GLB를 불러오지 못했습니다. 파일을 다시 골라 주세요: ${errorText(e)}`); });
    return () => { live = false; };
  }, []);

  /** 열 수 있는 파일만 저장한다. 실패하면 쓰던 선수를 그대로 둔다 */
  async function chooseGlb(file: File | undefined) {
    if (!file) return;
    setMessage("");
    try {
      setGlb(await loadGlbModel(file));
      setUseGlb(true);
    } catch (e) {
      setMessage(`선수 GLB를 열 수 없습니다: ${errorText(e)}`);
      return;
    }
    try {
      await saveBatterFile(file);
    } catch (e) {
      setMessage(`이번에는 쓸 수 있지만 브라우저에 저장하지 못했습니다: ${errorText(e)}`);
    }
  }

  async function removeGlb() {
    if (!window.confirm("이 브라우저에 저장한 선수 GLB를 지울까요? PC의 원본 파일은 그대로입니다.")) return;
    try {
      await deleteBatterFile();
      setGlb(null);
      setMeasure("");
    } catch (e) {
      setMessage(`저장된 선수 GLB를 지우지 못했습니다: ${errorText(e)}`);
    }
  }

  const refresh = useCallback(async () => {
    setStored(await loadVideos());
    const estimate = await navigator.storage?.estimate?.();
    if (estimate?.usage !== undefined && estimate.quota) setUsage(`저장 공간 ${mb(estimate.usage)} / ${mb(estimate.quota)} 사용`);
  }, []);
  useEffect(() => {
    refresh().catch((e) => setMessage(`임시 저장소를 열 수 없습니다: ${errorText(e)}`));
  }, [refresh]);

  const rendering = progress !== null;
  // 렌더 중에 창을 닫으면 작업이 사라지므로 브라우저 확인 창을 띄운다
  useEffect(() => {
    if (!rendering) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [rendering]);

  async function render() {
    if (!video) return;
    if (stored.some((v) => v.gameId === storeKey) && !window.confirm("이 경기의 임시 저장본이 있습니다. 다시 만들어 덮어쓸까요?")) return;
    setProgress(0);
    setMessage("");
    setMeasure("");
    abort.current = new AbortController();
    let peak = heapBytes() ?? 0;
    const sample = window.setInterval(() => { peak = Math.max(peak, heapBytes() ?? 0); }, 500);
    const started = performance.now();
    try {
      const check = await canRenderMediaOnWeb({ container: "mp4", videoCodec: "h264", width: WIDTH, height: HEIGHT, muted: true });
      if (!check.canRender) throw new Error(`이 브라우저에서는 렌더링할 수 없습니다: ${check.issues.map((i) => i.message).join(" / ")}`);
      const { getBlob } = await renderMediaOnWeb({
        composition: { id: kind === "sample" ? "sample" : "clip-3d", component: video.component, defaultProps: video.props, durationInFrames: video.frames, fps: FPS, width: WIDTH, height: HEIGHT },
        inputProps: video.props,
        container: "mp4",
        videoCodec: "h264",
        muted: true,
        signal: abort.current.signal,
        onProgress: (p) => setProgress(p.progress),
      });
      const blob = await getBlob();
      const renderMs = performance.now() - started;
      setMeasure([
        `렌더링 ${(renderMs / 1000).toFixed(1)}초 (영상 ${video.frames / FPS}초)`,
        `파일 ${mb(blob.size)}`,
        peak ? `JS 힙 최대 ${mb(peak)}` : "메모리는 이 브라우저에서 잴 수 없음",
      ].join(" · "));
      try {
        await saveVideo({ gameId: storeKey, fileName: `gbo-${storeKey}.mp4`, blob, createdAt: Date.now(), renderMs });
        await refresh();
      } catch (e) {
        // 저장에 실패해도 결과물은 바로 받을 수 있게 한다
        download(blob, `gbo-${storeKey}.mp4`);
        setMessage(`임시 저장에 실패해 바로 내려받습니다(저장 공간을 확인하세요): ${errorText(e)}`);
      }
    } catch (e) {
      setMessage(abort.current.signal.aborted ? "렌더링을 취소했습니다." : `렌더링 실패: ${errorText(e)}`);
    } finally {
      window.clearInterval(sample);
      setProgress(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-lg font-bold">영상 제작 (기술 검증)</h1>
        <p className="mt-1 text-sm text-neutral-500">{WIDTH}×{HEIGHT}, 소리 없음. 렌더링 중에는 이 탭을 앞에 두세요(뒤로 보내면 느려집니다).</p>
      </div>

      {games.error && <p role="alert" className="text-sm text-red-700">{games.error}</p>}
      {games.data?.length === 0 && <p className="text-sm text-neutral-500">공개된 경기가 없습니다.</p>}
      {!!games.data?.length && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <select aria-label="경기" value={selected} disabled={rendering} onChange={(e) => { setGameId(e.target.value); setMeasure(""); setMessage(""); }} className="rounded border border-neutral-300 bg-white px-2 py-2">
            {games.data.map((g) => <option key={g.id} value={g.id}>{g.date} · {g.label}</option>)}
          </select>
          <select aria-label="영상 종류" value={kind} disabled={rendering} onChange={(e) => { setKind(e.target.value as "sample" | ClipKind); setMeasure(""); setMessage(""); }} className="rounded border border-neutral-300 bg-white px-2 py-2">
            <option value="sample">2D 샘플 (60초)</option>
            {clips.map((c) => <option key={c.kind} value={c.kind}>3D {CLIP_NAME[c.kind]} ({Math.round(videoFrames(c.kind) / 30)}초)</option>)}
          </select>
          <button onClick={render} disabled={!video || rendering} className="rounded bg-neutral-900 px-4 py-2 text-white disabled:opacity-50">렌더링</button>
          {rendering && (
            <>
              <progress value={progress} max={1} aria-label="렌더링 진행률" />
              <span className="tabular-nums">{Math.round(progress * 100)}%</span>
              <button onClick={() => abort.current?.abort()} className="underline">취소</button>
            </>
          )}
        </div>
      )}
      {kind !== "sample" && clip && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            선수 GLB
            <input type="file" accept=".glb" disabled={rendering} onChange={(e) => void chooseGlb(e.target.files?.[0])} className="rounded border border-neutral-300 bg-white px-2 py-1" />
          </label>
          {/* 파일 칸은 비어 보여도 저장한 모델을 쓴다 */}
          {glb && <span>저장됨: {glb.fileName}</span>}
          {glb && <button onClick={() => void removeGlb()} disabled={rendering} className="text-red-700 underline disabled:opacity-50">저장 해제</button>}
          {comparing && (
            <select aria-label="렌더링할 선수" value={useGlb ? "glb" : "current"} disabled={rendering} onChange={(e) => { setUseGlb(e.target.value === "glb"); setMeasure(""); }} className="rounded border border-neutral-300 bg-white px-2 py-2">
              <option value="current">도형 선수 렌더링</option>
              <option value="glb">GLB 선수 렌더링</option>
            </select>
          )}
          <span className="text-neutral-500">파일은 이 브라우저에만 저장하고 서버로 보내지 않습니다. 투수·포수·타자에 씁니다.{glb && missingMotions(glb).length > 0 && ` 저장된 파일에 ${missingMotions(glb).join("·")} 동작이 없어 그 동작이 필요한 부분은 도형 선수로 그립니다.`}</span>
        </div>
      )}
      {game.error && <p role="alert" className="text-sm text-red-700">{game.error}</p>}
      {kind !== "sample" && game.data?.result && !clip && <p className="text-sm text-neutral-500">이 경기에는 해당 장면이 없습니다. 다른 경기를 고르세요.</p>}
      {measure && <p role="status" className="text-sm font-medium">{measure}</p>}
      {message && <p role="alert" className="text-sm text-red-700">{message}</p>}

      {video && !rendering && (
        <section className={comparing ? "" : "max-w-3xl"}>
          <h2 className="mb-2 font-bold">미리보기</h2>
          <div className={comparing ? "grid gap-3 lg:grid-cols-2" : ""}>
            <div>
              {comparing && <p className="mb-1 text-sm">{renderGlb ? "GLB 선수" : "도형 선수"} (재생 조작)</p>}
              <Player ref={mainPlayer} key={`${selected}-${kind}`} component={video.component} inputProps={video.props} durationInFrames={video.frames} fps={FPS}
                compositionWidth={WIDTH} compositionHeight={HEIGHT} style={{ width: "100%" }} controls />
            </div>
            {comparing && GlbScene && (
              <div>
                <p className="mb-1 text-sm">{renderGlb ? "도형 선수" : "GLB 선수"} (같은 프레임)</p>
                <Player ref={otherPlayer} key={`${selected}-${kind}-other`} component={(renderGlb ? ShapeScene : GlbScene) as ComponentType<Record<string, unknown>>} inputProps={video.props} durationInFrames={video.frames} fps={FPS}
                  compositionWidth={WIDTH} compositionHeight={HEIGHT} style={{ width: "100%" }} />
              </div>
            )}
          </div>
        </section>
      )}

      <section className="max-w-3xl">
        <h2 className="font-bold">임시 저장본</h2>
        {usage && <p className="text-xs text-neutral-500">{usage}</p>}
        {stored.length === 0 && <p className="mt-2 text-sm text-neutral-500">없습니다.</p>}
        {stored.map((video) => (
          <StoredItem key={`${video.gameId}-${video.createdAt}`} video={video} onDelete={async () => {
            if (!window.confirm(`${video.fileName} 임시 저장본을 지울까요? 되돌릴 수 없습니다.`)) return;
            await deleteVideo(video.gameId);
            await refresh();
          }} />
        ))}
      </section>
    </div>
  );
}

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  // 바로 해제하면 일부 브라우저에서 다운로드가 끊긴다
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function StoredItem({ video, onDelete }: { video: StoredVideo; onDelete: () => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(video.blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [video]);

  return (
    <div className="mt-3 rounded border border-neutral-300 bg-white p-3">
      <p className="text-sm font-medium">{video.fileName}</p>
      <p className="text-xs text-neutral-500">
        {new Date(video.createdAt).toLocaleString("ko-KR")} · {mb(video.blob.size)} · 렌더링 {(video.renderMs / 1000).toFixed(1)}초
      </p>
      {url && <video src={url} controls className="mt-2 w-full" />}
      <div className="mt-2 flex gap-3 text-sm">
        <button onClick={() => download(video.blob, video.fileName)} className="rounded border border-neutral-300 px-3 py-1">다운로드</button>
        <button onClick={onDelete} className="rounded border border-neutral-300 px-3 py-1 text-red-700">삭제</button>
      </div>
    </div>
  );
}
