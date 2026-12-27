import { inLanguages } from "../ui/lang.ts";

/** What the site says at an address where it was before. `host` is where it is now. */
export const MOVED_WORDS = inLanguages({
  en: {
    unchanged: (host: string) => `This site has moved to ${host}, so nothing was changed.`,
    unsaved: (host: string) =>
      `This site has moved to ${host}, so nothing was saved. What you wrote is still here: copy it, open the new address, and put it in there.`,
    moved: "This site has moved",
    lost: (host: string) => `It is at ${host} now. What you sent was not saved. Copy it from here and put it in there.`,
    nothing: (host: string) => `It is at ${host} now. Nothing was changed.`,
    open: "Open the new address",
    inFrame: (host: string) => `This site has moved to ${host}.`,
    openFile: "Open this there",
    fields: { title: "Title", name: "Name", description: "Description", body: "Text" },
  },
  ja: {
    unchanged: (host) => `このサイトは ${host} に移ったため、何も変えていません。`,
    unsaved: (host) =>
      `このサイトは ${host} に移ったため、保存していません。書いたものは、ここに残っています。コピーして、新しいアドレスを開いて貼り付けてください。`,
    moved: "このサイトは移りました",
    lost: (host) =>
      `いまは ${host} にあります。送ったものは保存していません。ここからコピーして、新しいアドレスで貼り付けてください。`,
    nothing: (host) => `いまは ${host} にあります。何も変えていません。`,
    open: "新しいアドレスを開く",
    inFrame: (host) => `このサイトは ${host} に移りました。`,
    openFile: "新しいアドレスで開く",
    fields: { title: "タイトル", name: "名前", description: "説明", body: "本文" },
  },
});
