import { inLanguages } from "../ui/lang.ts";

/** What the screen of the search says. */
export const SEARCH_WORDS = inLanguages({
  en: {
    field: "Find pages and issues",
    lately: "Opened last",
    allIssues: "All issues with these words",
    meaning: "Close in meaning",
    nothing: "Nothing has all of these words. Try fewer, or others.",
  },
  ja: {
    field: "ページと課題を検索",
    lately: "最近開いたページ",
    allIssues: "この言葉がある課題をすべて見る",
    meaning: "内容が近い",
    nothing: "見つかりませんでした。言葉を減らすか、ほかの言葉で試してください。",
  },
});
