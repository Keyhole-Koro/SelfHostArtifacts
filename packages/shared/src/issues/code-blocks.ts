const FENCE = /^\s{0,3}(`{3,}|~{3,})[^`]*$/;

/** The lines of a Markdown text that stand in no code block, by their numbers from 0. */
export function linesOutsideCode(md: string): { line: number; text: string }[] {
  const lines: { line: number; text: string }[] = [];
  let open = "";
  md.split("\n").forEach((text, line) => {
    const fence = FENCE.exec(text)?.[1];
    if (!open) {
      if (fence) open = fence;
      else lines.push({ line, text });
    } else if (fence && fence[0] === open[0] && fence.length >= open.length && text.trim() === fence) open = "";
  });
  return lines;
}
