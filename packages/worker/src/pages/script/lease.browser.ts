/**
 * The address of a page's files opens them for ten minutes. While a page is open here that is made longer, so that what
 * is in a frame goes on working, and is never loaded anew.
 */
import { startAgain } from "../../render/frame/start.browser.ts";
import { arrived } from "../../render/messages.ts";
import { post } from "../../ui/reach.browser.ts";

/** By the clock of this device, for that is the one which goes on while it sleeps. */
const LONGER_AFTER = 8 * 60_000;
const LOOK_EVERY = 60_000;

interface Lease {
  at: string;
  since: number;
  /** So many frames here show files of the page. */
  frames: number;
}
/** By the token in the address. */
const held = new Map<string, Lease>();

/**
 * Keeps the address with this token open until `over`, for a frame that shows what is there. Below `at`, where the page
 * itself is, the site does that. If it has run out before that could come, it is opened once more, at the place that
 * `hash` says.
 */
export function keepOpen(
  frame: HTMLIFrameElement,
  at: string,
  token: string,
  over: AbortSignal,
  hash = () => new URL(frame.src).hash,
): void {
  const lease = held.get(token) ?? { at, since: Date.now(), frames: 0 };
  lease.frames++;
  held.set(token, lease);
  over.addEventListener("abort", () => {
    lease.frames--;
    if (!lease.frames) held.delete(token);
  });

  let isRenewed = false;
  const heard = async ({ data, source }: MessageEvent) => {
    if (isRenewed || source !== frame.contentWindow || arrived(data)?.type !== "artifact:ran-out") return;
    isRenewed = true;
    if ((await renew(token, lease)) && !over.aborted) startAgain(frame, hash());
  };
  addEventListener("message", heard, { signal: over });
}

/** Opens the address for longer, also when it has run out. Tells whether it is open. */
async function renew(token: string, lease: Lease): Promise<boolean> {
  const { at, since } = lease;
  lease.since = Date.now(); // Nobody else asks for it meanwhile.
  const answer = await post(`${at}/lease`, (csrf) => ({
    headers: { "x-csrf": csrf, "content-type": "application/json" },
    body: JSON.stringify({ token }),
  }));
  if (answer?.ok) return true;
  lease.since = since;
  return false;
}

function look(): void {
  if (document.hidden) return;
  for (const [token, lease] of held) if (Date.now() - lease.since > LONGER_AFTER) void renew(token, lease);
}
setInterval(look, LOOK_EVERY);
document.addEventListener("visibilitychange", look);
addEventListener("focus", look);
