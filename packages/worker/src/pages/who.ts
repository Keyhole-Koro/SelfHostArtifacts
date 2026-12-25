import { isBrowser, nameOfPerson, type VersionAuthor } from "./store.ts";
import { WHO } from "./viewer-words.tsx";

/** Who saved a version, in words: the person, or whose agent on which computer. */
export function authorLabel(a: Pick<VersionAuthor, "device_id" | "device_name" | "owner_name"> | undefined): string {
  const t = WHO;
  if (!a) return t.someone;
  if (a.device_id && isBrowser(a.device_id)) return a.owner_name ?? nameOfPerson(a.device_name ?? t.someone);
  if (a.device_name && a.owner_name) return t.agent(a.owner_name, a.device_name);
  return a.device_name ?? t.someone;
}
