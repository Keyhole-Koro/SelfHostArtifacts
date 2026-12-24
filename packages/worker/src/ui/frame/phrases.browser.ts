/**
 * Japanese lines break between phrases, never inside a word. Where the browser has no `word-break: auto-phrase` (Safari),
 * the places are marked with <wbr>, and style/base.css keeps the rest together.
 */
const words =
  CSS.supports("word-break", "auto-phrase") || typeof Intl.Segmenter !== "function"
    ? undefined
    : new Intl.Segmenter("ja", { granularity: "word" });

/** A shorter text has nothing worth marking. */
const SHORT = 9;

export function phrases(root: ParentNode): void {
  if (!words) return;
  for (const element of root.querySelectorAll(".w")) {
    const [text] = element.childNodes;
    if (element.childNodes.length !== 1 || !(text instanceof Text) || text.length < SHORT) continue;
    const parts = phrasesOf(text.data);
    if (parts.length > 1)
      element.replaceChildren(...parts.flatMap((part, i) => (i ? [document.createElement("wbr"), part] : [part])));
  }
}

const KANA = /^[ぁ-ゖ]+$/;
/** What never begins a line: closing brackets, marks, small signs, and a unit after its number. */
const CLINGS = /^[、。，．」』）】？！…・ー々%＋+①②③ \u00a0]/;
const OPENS = /[「『（【#\u00a0]$/;
/** After one of these something new begins, */
const PARTICLES = new Set("をはがにでともへの");
/** except for these, which say nothing by themselves. */
const LEANS =
  /^(?:くださ|でし|まし|ませ|なが|くら|ぐら|ばか|とこ|とい|なけ|なか|られ|させ|でき|とき|ため|こと|もの|よう)/;

function phrasesOf(text: string): string[] {
  const parts: string[] = [];
  let before = "";
  for (const { segment: word } of words!.segment(text)) {
    const last = parts.at(-1) ?? "";
    const begins = PARTICLES.has(before) && word.length > 2 && !LEANS.test(word);
    // An ending belongs to the word before it, a unit to its number, and so do the words of one name.
    const joins =
      OPENS.test(last) ||
      CLINGS.test(word) ||
      (KANA.test(word) && !begins) ||
      (/\d$/.test(last) && !/^[ぁ-ゖ]/.test(word)) ||
      (/ $/.test(last) && /^[#\dA-Za-z]/.test(word)) ||
      (/^[ァ-ヶ]/.test(word) && /[ァ-ヶー]$/.test(last)) ||
      (/^[一-龠々]/.test(word) && /[一-龠々]$/.test(last) && last.length < 6);
    if (joins && parts.length) parts[parts.length - 1] += word;
    else parts.push(word);
    before = word;
  }
  return parts;
}
