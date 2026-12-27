import { inLanguages } from "../ui/lang.ts";

/** What the screen says on which a page begins. */
export const START_WORDS = inLanguages({
  en: {
    newPage: "New page",
    called: "Title",
    under: "Where it goes",
    top: (project: string) => `Top of ${project}`,
    topOfNone: "At the top",
    from: "Start from",
    begin: "Start writing",
  },
  ja: {
    newPage: "新しいページ",
    called: "タイトル",
    under: "入れる場所",
    top: (project: string) => `${project}のいちばん上`,
    topOfNone: "いちばん上",
    from: "ひな形",
    begin: "書き始める",
  },
});
