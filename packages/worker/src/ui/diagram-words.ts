import { inLanguages } from "./lang.ts";

/** What one hears of a diagram, and what stands under its code when it cannot be drawn. `why` is what the library says. */
export const DIAGRAM_WORDS = inLanguages({
  en: {
    diagram: (name: string) => (name ? `Diagram: ${name}` : "Diagram"),
    wrong: (why: string, line: number) =>
      line ? `No diagram can be drawn from this. Line ${line}: ${why}` : `No diagram can be drawn from this: ${why}`,
  },
  ja: {
    diagram: (name) => (name ? `図：${name}` : "図"),
    wrong: (why, line) =>
      line ? `このままでは図にできません。${line}行目：${why}` : `このままでは図にできません：${why}`,
  },
});
