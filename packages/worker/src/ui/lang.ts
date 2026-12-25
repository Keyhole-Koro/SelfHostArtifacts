/** The languages that the site speaks. What people and agents write stays in theirs. */
export type Lang = "en" | "ja";

/** The words of a screen in every language: `ja` must have all that `en` has. */
export const inLanguages = <Words>(words: { en: Words; ja: NoInfer<Words> }): Record<Lang, Words> => words;

/** Whether a text that somebody wrote is Japanese: no other language has these letters. */
export const isJapanese = (text: string): boolean => /[ぁ-ヿ]/.test(text);

/** Which of our languages a browser would rather have: "ja,en-US;q=0.9,en;q=0.8" is `ja`. English, if it names none. */
export function langOf(accepts: string | undefined): Lang {
  let best: { lang: Lang; much: number } = { lang: "en", much: 0 };
  for (const one of (accepts ?? "").split(",")) {
    const [tag = "", q = "1"] = one
      .trim()
      .toLowerCase()
      .split(/\s*;\s*q=/);
    const lang = tag.split("-")[0];
    if ((lang === "en" || lang === "ja") && Number(q) > best.much) best = { lang, much: Number(q) };
  }
  return best.lang;
}
