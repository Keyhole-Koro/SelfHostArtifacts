/**
 * Where the browser keeps the pictures of a draft until its text is saved: in a database, as localStorage has room for
 * little, and its other store for files forgets them with each page in a private window of Safari.
 */

/** The name of the draft, and the path that its text has for the picture. */
type Key = [draft: string, path: string];

const NAME = "pictures";

let opened: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  opened ??= new Promise((done, failed) => {
    const asked = indexedDB.open("write", 1);
    asked.onupgradeneeded = () => asked.result.createObjectStore(NAME);
    asked.onsuccess = () => done(asked.result);
    asked.onerror = () => failed(asked.error);
  });
  return opened;
}

/** Asks it for something, and waits until that is written. Fails when there is no room, or nothing can be kept at all. */
async function ask<T>(what: (all: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const doing = (await open()).transaction(NAME, "readwrite");
  const asked = what(doing.objectStore(NAME));
  return new Promise((done, failed) => {
    doing.oncomplete = () => done(asked.result);
    doing.onabort = () => failed(doing.error);
  });
}

/** Not every browser can keep the file itself. */
interface Kept {
  type: string;
  bytes: ArrayBuffer;
}

export async function keepPicture(key: Key, file: Blob): Promise<void> {
  const kept: Kept = { type: file.type, bytes: await file.arrayBuffer() };
  await ask((all) => all.put(kept, key));
}

export async function keptPicture(key: Key): Promise<Blob | undefined> {
  const kept = await ask<Kept | undefined>((all) => all.get(key));
  return kept && new Blob([kept.bytes], { type: kept.type });
}

/** Throws away those of all drafts but these. */
export async function forgetPictures(drafts: readonly string[]): Promise<void> {
  const keys = (await ask((all) => all.getAllKeys())) as Key[];
  for (const key of keys) if (!drafts.includes(key[0])) await ask((all) => all.delete(key));
}
