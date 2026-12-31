import { inLanguages } from "../ui/lang.ts";

export const ALARM_WORDS = inLanguages({
  en: {
    since: ["Since ", ""],
    notBegun: "Nobody has begun with it yet.",
    goesOn: "It is being worked on. There is nothing for you to do now.",
    toReceive: "What was made waits for you to look at it.",
    answer: "Answer",
    look: "Look at it",
  },
  ja: {
    since: ["", "から"],
    notBegun: "まだ、だれも始めていません。",
    goesOn: "進めています。いま、あなたがすることはありません。",
    toReceive: "できたものが、あなたの確認を待っています。",
    answer: "答える",
    look: "確認する",
  },
});
