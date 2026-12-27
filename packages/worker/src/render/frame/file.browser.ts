/**
 * In the frame: the text of one of the page's files. It throws when the site does not give it, as with a link to the files
 * that is too old. What comes in its place is no text of the page, and an editor would save it as if it were.
 */
export async function textOf(file: string): Promise<string> {
  const answer = await fetch(file);
  if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
  return answer.text();
}
