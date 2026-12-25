/** What somebody wrote, to stand inside of a sentence: in one line, and cut when it has more letters than `most`. */
export function shortened(text: string, most: number): string {
  const letters = [...text.replace(/\s+/g, " ").trim()];
  return letters.length > most ? `${letters.slice(0, most - 1).join("")}…` : letters.join("");
}
