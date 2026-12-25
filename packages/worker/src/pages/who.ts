import type { Screen } from "../ui/screen.ts";
import { whoDid } from "../ui/who.ts";
import type { ListedComment } from "./comments.ts";
import { PAGE_WORDS } from "./page-words.ts";
import { isBrowser, nameOfPerson, type VersionAuthor } from "./store.ts";

/** Who saved a version, as the reader knows them. */
export function whoSaved(author: VersionAuthor | undefined, { viewer, lang }: Screen): string {
  const { device_id, device_name, owner_name, owner_id } = author ?? {};
  const name = device_name ?? PAGE_WORDS[lang].someone;
  if (device_id && isBrowser(device_id))
    return whoDid({ name: owner_name ?? nameOfPerson(name), person: owner_id }, viewer.userId, lang);
  return whoDid({ name, agentOf: owner_name, agentOfId: owner_id }, viewer.userId, lang);
}

/** Who wrote a comment. */
export const whoSaid = (comment: ListedComment, { viewer, lang }: Screen): string =>
  whoDid(
    {
      name: comment.author_name,
      person: comment.author_user,
      agentOf: comment.author_device && comment.agent_of,
      agentOfId: comment.author_device && comment.agent_of_id,
    },
    viewer.userId,
    lang,
  );
