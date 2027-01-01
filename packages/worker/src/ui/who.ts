import type { Lang } from "./lang.ts";

/** Somebody who did something: a person, or an agent, which goes by the name of its computer and by whose it is. */
export interface Doer {
  name: string;
  /** Their id; null for an agent. */
  person?: string | null | undefined;
  /** For an agent: the name and the id of the person whose it is. */
  agentOf?: string | null | undefined;
  agentOfId?: string | null | undefined;
}

/** Who it was, as every screen says it to the reader. */
export function whoDid({ name, person, agentOf, agentOfId }: Doer, reader: string, lang: Lang): string {
  if (person && person === reader) return lang === "ja" ? "あなた" : "You";
  if (agentOfId && agentOfId === reader) return lang === "ja" ? `エージェント（${name}）` : `Your agent (${name})`;
  if (agentOf) return lang === "ja" ? `${agentOf}のエージェント（${name}）` : `${agentOf}’s agent (${name})`;
  return name;
}
