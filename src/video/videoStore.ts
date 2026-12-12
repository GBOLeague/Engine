// 렌더 완료본의 임시 보관(video-pipeline.md §5). 브라우저 IndexedDB라 영구 보관이 아니며 다운로드 재시도에만 쓴다.

export interface StoredVideo {
  gameId: string;
  fileName: string;
  blob: Blob;
  createdAt: number;
  renderMs: number;
}

const STORE = "videos";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("gbo-video", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "gameId" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** 트랜잭션이 끝난 뒤에 돌려준다. 저장 공간 부족은 여기서 실패한다 */
async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error ?? new Error("저장이 중단되었습니다"));
    });
  } finally {
    db.close();
  }
}

export const saveVideo = (video: StoredVideo) => run("readwrite", (s) => s.put(video));
export const loadVideos = () => run("readonly", (s) => s.getAll() as IDBRequest<StoredVideo[]>);
export const deleteVideo = (gameId: string) => run("readwrite", (s) => s.delete(gameId));
