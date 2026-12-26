/** What becomes of what somebody has written while a save was on its way. */
import { merge3 } from "../../core/merge.ts";

/**
 * What stands there once `sent` is saved as `saved`, which can have changes of others in it: `now` with those too.
 * Undefined when both have changed the same lines since.
 */
export function withLater(sent: string, now: string, saved: string): string | undefined {
  if (now === sent) return saved;
  if (saved === sent) return now;
  const { text, conflicts } = merge3(sent, now, saved, { mine: "", theirs: "" });
  return conflicts ? undefined : text;
}
