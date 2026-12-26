import type { Noted } from "@artifact/shared";

/** What several commands tell, in the same words. */

/** "1 comment", "2 comments" */
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * With what the site says besides, about the project. It is always the last line. What somebody wrote cannot stand there:
 * titles and labels have no lines of their own, and a page or an issue that is read ends with a line of ours.
 */
export const withNote = (text: string, { note }: Noted): string => (note ? `${text}\n${note}` : text);

/** "2027-01-31 09:30", as the site says it: in UTC. */
export const utcMinute = (at: string) => at.slice(0, 16).replace("T", " ");

/** The same in this computer's time zone, as issues tell it. */
export function localMinute(at: string): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}
