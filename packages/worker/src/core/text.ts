/**
 * What somebody wrote, to stand inside of a sentence or in a list: in one line, and cut when it has more letters than
 * `most`. A letter is what one sees as one, and a number is not cut in its middle.
 */
export function shortened(text: string, most: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= most) return line;
  let [letters, end] = [0, 0];
  for (const { index } of new Intl.Segmenter().segment(line)) {
    if (letters === most - 1) end = index;
    if (letters++ < most) continue;
    const start = line.slice(0, end);
    const whole = /^[.,]?\d/.test(line.slice(end)) ? start.replace(/\d[\d.,]*$/, "") : start;
    return `${whole || start}…`;
  }
  return line;
}
