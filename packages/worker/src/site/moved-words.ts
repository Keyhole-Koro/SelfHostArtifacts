import { inLanguages } from "../ui/lang.ts";

/** The page that a form gets which was sent to an address where the site was before. `host` is where it is now. */
export const LOST_WORDS = inLanguages({
  en: {
    moved: "This site has moved",
    lost: (host: string) => `It is at ${host} now. What you sent was not saved. Copy it from here and put it in there.`,
    nothing: (host: string) => `It is at ${host} now. Nothing was changed.`,
    fields: {
      title: "Title",
      name: "Name",
      description: "Description",
      body: "Text",
      markdown: "Text",
      source: "Text",
      link: "Address",
      link_title: "Title of the link",
      other: "Issue",
    },
  },
  ja: {
    moved: "このサイトは移りました",
    lost: (host) =>
      `いまは ${host} にあります。送ったものは保存していません。ここからコピーして、新しいアドレスで貼り付けてください。`,
    nothing: (host) => `いまは ${host} にあります。何も変えていません。`,
    fields: {
      title: "タイトル",
      name: "名前",
      description: "説明",
      body: "本文",
      markdown: "本文",
      source: "本文",
      link: "アドレス",
      link_title: "リンクのタイトル",
      other: "課題",
    },
  },
});
