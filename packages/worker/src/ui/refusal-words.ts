import { inLanguages, type Lang } from "./lang.ts";

const DID_NOT_WORK = inLanguages({
  en: (status: number) => `It did not work (${status}). Try again.`,
  ja: (status: number) => `うまくいきませんでした（${status}）。もう一度お試しください。`,
});

/** What a person is told when the site refuses: its own words, but no page that something on the way has sent. */
export function refusalWords(status: number, answer: string, lang: Lang = "en"): string {
  let words = answer;
  if (answer.startsWith("{")) {
    try {
      words = JSON.parse(answer).error || answer;
    } catch {
      // It only looks like JSON.
    }
  }
  if (words && words.length < 600 && !words.startsWith("<")) return words;
  return DID_NOT_WORK[lang](status);
}
