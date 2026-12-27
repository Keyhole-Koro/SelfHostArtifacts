import type { Viewer } from "../core/app.ts";
import { seal, unseal } from "../core/sealed.ts";
import type { Work } from "../core/work.ts";

/**
 * A link that works once (an invite, the link that signs a phone in) is shown to whoever made it, on a screen. The site
 * keeps only a hash of the link's token, so the screen could show it once and never again: a browser that loaded the
 * screen anew, or came back to it, found nothing. So the screen has an address of its own with the token in it, sealed
 * for the session that made the link. That session reads the link there again for as long as the link works. Nothing
 * more is kept than before, and the address alone is of no use: not to another person, not to another browser of the
 * same person, and not after signing out. Whoever has that session could make a new link anyway.
 */
export type Shown = "invite" | "phone";

const purpose = (kind: Shown, { sessionId }: Viewer): string => `shown\0${kind}\0${sessionId}`;

/** What stands for a token in the address of the screen that shows its link. */
export const sealedFor = (work: Work, viewer: Viewer, kind: Shown, token: string): Promise<string> =>
  seal(token, work.env.SESSION_SECRET, purpose(kind, viewer));

/** The token in such an address, if it was sealed for this session. Whether its link still works is asked elsewhere. */
export const tokenIn = (work: Work, viewer: Viewer, kind: Shown, sealed: string): Promise<string | undefined> =>
  unseal(sealed, work.env.SESSION_SECRET, purpose(kind, viewer));
