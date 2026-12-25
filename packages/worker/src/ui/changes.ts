import { commonLines } from "../core/merge.ts";
import { type Html, html, type Piece } from "./html.ts";
import { icon } from "./icons.ts";
import { inLanguages, type Lang } from "./lang.ts";

const WORDS = inLanguages({
  en: { unchanged: (n: number) => `${n} unchanged lines` },
  ja: { unchanged: (n: number) => `変更のない${n}行` },
});

/** So many lines that stay stand around those that changed. The others are folded, unless they are only a few. */
const AROUND = 2;
const FEW = 3;

/** What became of a text, line by line: of what an issue says, or from one version of a page to another. */
export function drawChanges(before: string, after: string, lang: Lang): Html {
  const runs = inRuns(before.split("\n"), after.split("\n"));
  return html`<div class="diff">${runs.map(({ stay, gone, come }, i) => {
    const start = i === 0 ? 0 : AROUND;
    const end = i === runs.length - 1 && !gone.length && !come.length ? stay.length : stay.length - AROUND;
    const isEdited = gone.length === come.length && gone.length <= MOST_EDITED;
    const marked = isEdited ? gone.map((line, n) => markedIn(line, come[n]!)) : [];
    return [
      end - start > FEW
        ? [
            text(stay.slice(0, start)),
            html`<details class="fold" data-key="${i}"><summary>${WORDS[lang].unchanged(end - start)}${icon("down", 16)}</summary>${text(stay.slice(start, end))}</details>`,
            text(stay.slice(end)),
          ]
        : text(stay),
      // Each has a sign, and not only a colour.
      gone.map((line, n) => html`<del>${marked[n]?.[0] ?? line}</del>`),
      come.map((line, n) => html`<ins>${marked[n]?.[1] ?? line}</ins>`),
    ];
  })}</div>`;
}

/** Without the end of the last line it would have no height if that one is empty. */
const text = (lines: readonly string[]): Piece => lines.length > 0 && html`<p>${`${lines.join("\n")}\n`}</p>`;

/** Lines that stay, and after them those that are gone, and what has come in their place. */
interface Run {
  stay: string[];
  gone: string[];
  come: string[];
}

function inRuns(before: string[], after: string[], most?: number): Run[] {
  const runs: Run[] = [];
  let stay: string[] = [];
  let [i, j] = [0, 0];
  for (const [x, y] of [...commonLines(before, after, most), [before.length, after.length] as const]) {
    if (x > i || y > j) {
      runs.push({ stay, gone: before.slice(i, x), come: after.slice(j, y) });
      stay = [];
    }
    if (x < before.length) stay.push(before[x]!);
    [i, j] = [x + 1, y + 1];
  }
  return stay.length ? [...runs, { stay, gone: [], come: [] }] : runs;
}

// --- In a line that was changed ---

/** Where more lines than this are gone, they were not edited one by one. To look closer at each takes time. */
const MOST_EDITED = 50;

/** Words where there are spaces between them, and else single characters. */
const UNITS = /[\p{Script=Latin}\p{Nd}]+|./gsu;
/** So many of them may be in only one of the two. Of lines that differ in more, only the ends are the same. */
const MOST_UNITS = 200;
/** Fewer characters that stay between two that change are so by chance. */
const SENSE = 4;

/** Two lines, with the parts marked in which they differ: those are hard to find in a long line. */
function markedIn(gone: string, come: string): [Piece, Piece] {
  const runs: Run[] = [];
  for (const run of inRuns(gone.match(UNITS) ?? [], come.match(UNITS) ?? [], MOST_UNITS)) {
    const before = runs.at(-1);
    const changes = run.gone.length + run.come.length > 0;
    if (before && changes && run.stay.join("").length < SENSE) {
      before.gone.push(...run.stay, ...run.gone);
      before.come.push(...run.stay, ...run.come);
    } else runs.push(run);
  }
  // It is another line altogether that stands there now.
  const stays = runs.reduce((sum, { stay }) => sum + stay.join("").length, 0);
  if (stays * 4 < Math.min(gone.length, come.length)) return [gone, come];
  const drawn = (side: "gone" | "come") =>
    runs.map((run) => [run.stay.join(""), run[side].length > 0 && html`<b>${run[side].join("")}</b>`]);
  return [drawn("gone"), drawn("come")];
}
