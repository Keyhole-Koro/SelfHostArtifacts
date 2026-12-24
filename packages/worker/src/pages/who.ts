import { BROWSER_DEVICE_PREFIX, type VersionAuthor } from "./store.ts";
import { WHO } from "./viewer-words.tsx";

/** Who saved a version, in words: the person, or whose agent on which computer. */
export function authorLabel(a: Pick<VersionAuthor, "device_id" | "device_name" | "owner_name"> | undefined): string {
  const t = WHO;
  if (!a) return t.someone;
  if (a.device_id?.startsWith(BROWSER_DEVICE_PREFIX))
    return a.owner_name ?? (a.device_name ?? t.someone).replace(/ \(browser\)$/, "");
  if (a.device_name && a.owner_name) return t.agent(a.owner_name, a.device_name);
  return a.device_name ?? t.someone;
}

/** Who did something in a feed or a comment: the person, or whose agent. */
export function actorLabel(r: { actor_name: string; actor_device: string | null; agent_of: string | null }): string {
  return r.actor_device && r.agent_of ? WHO.agent(r.agent_of, r.actor_name) : r.actor_name;
}
