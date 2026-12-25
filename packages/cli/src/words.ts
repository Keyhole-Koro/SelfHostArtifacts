/** What others wrote, in the text that a command prints and that an agent reads. */

/**
 * Who wrote something: Alex (owner), laptop (agent of Alex), "Robin" (invited). People call themselves what they like,
 * also "Alex (owner)", so the name of an invited person is in quotation marks, and what is outside of them is ours. A
 * site from before `by_owner` does not say who the owner is.
 */
export const writtenBy = (c: {
  author: string;
  by_agent: boolean;
  by_owner?: boolean;
  agent_of?: string | null;
}): string => {
  if (c.by_agent) return `${c.author} (agent${c.agent_of ? ` of ${c.agent_of}` : ""})`;
  if (c.by_owner === undefined) return c.author;
  return c.by_owner ? `${c.author} (owner)` : `${JSON.stringify(c.author)} (invited)`;
};

/** Without control characters, which a terminal obeys: they move over what is printed, or hide it. */
export const printable = (text: string): string => text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
