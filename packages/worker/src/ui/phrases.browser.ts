/**
 * Japanese lines break between phrases, never inside a word. Chromium finds the phrases by itself, with
 * `word-break: auto-phrase`. For the others (Safari, Firefox) this script marks them with <wbr>, as BudouX finds them, which
 * is also what Chromium has inside, and style/base.css keeps the rest together.
 */
import { jaModel, Parser } from "budoux";
import { all } from "./dom.browser.ts";

/** A shorter title has nothing worth marking. */
const SHORT = 9;

if (!CSS.supports("word-break", "auto-phrase")) {
  const phrases = new Parser(jaModel);
  const mark = () => {
    for (const title of all(".w:lang(ja)")) {
      const [text] = title.childNodes;
      if (title.childNodes.length !== 1 || !(text instanceof Text) || text.length < SHORT) continue;
      const [first, ...others] = phrases.parse(text.data);
      if (others.length)
        title.replaceChildren(first!, ...others.flatMap((one) => [document.createElement("wbr"), one]));
    }
  };
  // Another screen has come, or a line that a script says (frame/toast.browser.ts).
  for (const came of ["turned", "said"]) document.addEventListener(came, mark);
  mark();
}
