import { inLanguages } from "./lang.ts";

/** What a tab says that was open when the site moved: the site says it to its scripts, or they say it. `host`: the new one. */
export const MOVED_WORDS = inLanguages({
  en: {
    hasMoved: (host: string) => `This site has moved to ${host}.`,
    unchanged: (host: string) => `This site has moved to ${host}, so nothing was changed.`,
    unsaved: (host: string) =>
      `This site has moved to ${host}, so nothing was saved. What you wrote is still here: copy it, open the new address, and put it in there.`,
    unsent: (host: string) =>
      `This site has moved to ${host}. What you wrote here is not saved: copy it, open the new address, and put it in there.`,
    open: "Open the new address",
  },
  ja: {
    hasMoved: (host) => `このサイトは ${host} に移りました。`,
    unchanged: (host) => `このサイトは ${host} に移ったため、何も変えていません。`,
    unsaved: (host) =>
      `このサイトは ${host} に移ったため、保存していません。書いたものは、ここに残っています。コピーして、新しいアドレスを開いて貼り付けてください。`,
    unsent: (host) =>
      `このサイトは ${host} に移りました。ここに書いたものは、保存されていません。コピーして、新しいアドレスを開いて貼り付けてください。`,
    open: "新しいアドレスを開く",
  },
});
