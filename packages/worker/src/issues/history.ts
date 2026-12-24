import type { Work } from "../core/work.ts";

/**
 * Whom the history names: a person, an agent by its computer, a person who writes through their computer (both), or
 * somebody on GitHub, of whom this site knows no more than a name.
 */
export interface Author {
  userId: string | null;
  deviceId: string | null;
  name: string;
}

export function authorOf({ actor }: Pick<Work, "actor">): Author {
  if (actor.type === "user") return { userId: actor.id, deviceId: null, name: actor.name };
  if (actor.type === "device") return { userId: null, deviceId: actor.id, name: actor.name };
  throw new Error(`No issue is changed by ${actor.type}.`);
}
