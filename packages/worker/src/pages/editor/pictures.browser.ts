/**
 * The pictures that somebody puts into a text. They stay in this browser, with the draft that shows them, and go to the
 * site only when the text is saved.
 */
import { sha256Hex } from "../../core/encoding.ts";
import { PICTURE_TYPES } from "../../core/pictures.ts";
import { showable } from "../../ui/pictures.browser.ts";
import { type Answer, isSignedOut, post } from "../../ui/reach.browser.ts";
import { allDrafts } from "./drafts.browser.ts";
import { pathForPicture } from "./picture-paths.ts";

/** Where the browser keeps them, each under the name of its draft and its path. */
const STORE = "write";

/** Gives nothing where the browser keeps no files: in a private window, or on a site without encryption. */
async function store(): Promise<Cache | undefined> {
  try {
    return await caches.open(STORE);
  } catch {
    return undefined;
  }
}
const addressOf = (draft: string, path: string) => `/${STORE}/${encodeURIComponent(draft)}/${path}`;

export interface Picture {
  blob: Blob;
  /** As the page can show it at once. */
  url: string;
  sha256: string;
}

export class Pictures {
  readonly #page: string;
  readonly #draft: string;
  readonly #all = new Map<string, Picture>();
  /** Those that the site has already. */
  readonly #sent = new Set<string>();
  /** Until those of the draft are here. */
  #coming: Promise<unknown> = Promise.resolve();

  constructor(page: string, draft: string) {
    this.#page = page;
    this.#draft = draft;
    void this.#forgetOthers();
  }

  async at(path: string): Promise<Picture | undefined> {
    if (!this.#all.has(path)) await this.#coming;
    return this.#all.get(path);
  }

  /** Takes a file, and gives the path that the text has for it. Undefined if it is no picture. */
  async take(file: File): Promise<string | undefined> {
    const blob = await showable(file);
    if (!blob) return undefined;
    const picture = await pictureOf(blob);
    const kind = Object.entries(PICTURE_TYPES).find(([, type]) => type === blob.type)?.[0];
    const path = pathForPicture(file.name, picture.sha256, kind!);
    this.#all.set(path, picture);
    return path;
  }

  /** Whether the browser keeps this one for the draft. */
  async keep(path: string): Promise<boolean> {
    try {
      const all = await store();
      await all!.put(addressOf(this.#draft, path), new Response(this.#all.get(path)!.blob));
      return true;
    } catch {
      return false; // There is no room, or nothing can be kept.
    }
  }

  /** Those that a draft from before shows. Whether all are still there. */
  async takeUp(paths: readonly string[]): Promise<boolean> {
    const coming = this.#takeUp(paths);
    this.#coming = coming.catch(() => {});
    return coming.catch(() => false);
  }
  async #takeUp(paths: readonly string[]): Promise<boolean> {
    const all = await store();
    const found = await Promise.all(
      paths.map(async (path) => {
        const kept = await all?.match(addressOf(this.#draft, path));
        if (!kept) return false;
        this.#all.set(path, await pictureOf(await kept.blob()));
        return true;
      }),
    );
    return found.every(Boolean);
  }

  /**
   * Sends those that the text shows, and gives what the save says of them. If the site does not take one, it gives its
   * answer to that.
   */
  async send(markdown: string): Promise<{ added: Record<string, string> } | { refused: Answer | undefined }> {
    const shown = [...this.#all].filter(([path]) => markdown.includes(path));
    for (const [, { blob, sha256 }] of shown) {
      if (this.#sent.has(sha256)) continue;
      const answer = await post(`/a/${this.#page}/files`, (token) => ({
        headers: { "x-csrf": token, "content-type": "application/octet-stream" },
        body: blob,
      }));
      if (!answer?.ok || isSignedOut(answer)) return { refused: answer };
      this.#sent.add(sha256);
    }
    return { added: Object.fromEntries(shown.map(([path, { sha256 }]) => [path, sha256])) };
  }
  /** The site does not have them any more: it throws away what no page shows. */
  sendAnew(): void {
    this.#sent.clear();
  }

  /** Those whose draft is saved or dropped by now. */
  async #forgetOthers(): Promise<void> {
    const drafts = [this.#draft, ...allDrafts()].map((draft) => addressOf(draft, ""));
    const all = await store();
    for (const { url } of (await all?.keys()) ?? [])
      if (!drafts.some((draft) => new URL(url).pathname.startsWith(draft))) await all!.delete(url);
  }
}

async function pictureOf(blob: Blob): Promise<Picture> {
  const sha256 = await sha256Hex(new Uint8Array(await blob.arrayBuffer()));
  const url = await new Promise<string>((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => failed(reader.error);
    reader.readAsDataURL(blob);
  });
  return { blob, sha256, url };
}
