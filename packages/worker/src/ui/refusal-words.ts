import { inLanguages, type Lang } from "./lang.ts";

const DID_NOT_WORK = inLanguages({
  en: (status: number) => `It did not work (${status}). Try again.`,
  ja: (status: number) => `うまくいきませんでした（${status}）。もう一度お試しください。`,
});

/**
 * What a person is told when the site refuses: its own words, but no page that something on the way has sent. `refused`
 * is the name that the site gives each of its refusals (ui/refused.ts), for whoever knows it: a failure without one is
 * not the site's, and says "Internal Server Error" in the words of whatever stands before it.
 */
export function refusalWords(status: number, answer: string, lang: Lang = "en", refused?: string | null): string {
  if (status >= 500 && refused === null) return DID_NOT_WORK[lang](status);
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
