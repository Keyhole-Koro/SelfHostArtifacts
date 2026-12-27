/** Task boxes in the description of an issue: "- [ ] Paint the boat". */
import { linesOutsideCode } from "./code-blocks.ts";

/** A box without words behind it is one too: the editor leaves "- [ ]" where a task is still to be written. */
const BOX = /^(\s*(?:[-*+]|\d{1,9}[.)])\s+\[)([ xX])(\](?:\s+|$))(.*)$/s;

interface TaskBox {
  /** Its line in the text, from 0. */
  line: number;
  text: string;
  done: boolean;
}

export function taskBoxes(md: string): TaskBox[] {
  return linesOutsideCode(md).flatMap(({ line, text }) => {
    const box = BOX.exec(text);
    return box ? [{ line, text: box[4]!.trim(), done: box[2] !== " " }] : [];
  });
}

/** A line with its task box ticked or cleared. */
export function withBox(line: string, done: boolean): string {
  const box = BOX.exec(line);
  return box ? `${box[1]}${done ? "x" : " "}${box[3]}${box[4]}` : line;
}

/** How texts are compared: without their marks, in small letters. */
const plain = (text: string): string =>
  text
    .replace(/[*_`~\\]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Ticks (or clears) the boxes that have these texts, or a part of one. What fits no box, or several, is told. */
export function setBoxes(md: string, wanted: string[], done: boolean): { md: string; problems: string[] } {
  const lines = md.split("\n");
  const boxes = taskBoxes(md).map((box) => ({ ...box, plain: plain(box.text) }));
  const problems: string[] = [];
  for (const text of wanted) {
    const words = plain(text);
    const same = boxes.filter((box) => box.plain === words);
    const fit = same.length ? same : boxes.filter((box) => box.plain.includes(words));
    const [first] = fit;
    if (first && fit.length === 1) lines[first.line] = withBox(lines[first.line]!, done);
    else if (first) problems.push(`"${text}" fits ${fit.length} task boxes; write more of the one you mean`);
    else {
      const all = boxes.map((box) => box.text).join(" / ");
      const there = boxes.length ? `; there are: ${all.slice(0, 600)}` : ", and the description has none";
      problems.push(`no task box says "${text}"${there}`);
    }
  }
  return { md: lines.join("\n"), problems };
}
