// 선수 GLB(스윙·투구·달리기) 원본을 이 브라우저에만 보관한다(video-pipeline.md §8.3). 서버로 보내지 않는다.
// 영상 임시 보관(videoStore.ts)과 따로 지울 수 있게 데이터베이스를 나눈다.

const STORE = "models";
const KEY = "batter";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("gbo-models", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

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

/** 새로 저장하면 이전 파일을 대신한다 */
export const saveBatterFile = (file: File) => run("readwrite", (s) => s.put(file, KEY));
export const loadBatterFile = () => run("readonly", (s) => s.get(KEY) as IDBRequest<File | undefined>);
export const deleteBatterFile = () => run("readwrite", (s) => s.delete(KEY));
