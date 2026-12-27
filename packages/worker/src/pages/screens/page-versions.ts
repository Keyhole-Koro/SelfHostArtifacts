import { type Html, html } from "../../ui/html.ts";
import { more, row, time } from "../../ui/parts.ts";
import { addressWith } from "../../ui/screen.ts";
import { PAGE_WORDS } from "../page-words.ts";
import type { VersionAuthor } from "../store.ts";
import { whoSaved } from "../who.ts";
import type { PageShown } from "./page-shown.ts";

/** How many versions stand under each other. To draw many more takes longer than the free plan gives to a request. */
export const MANY_VERSIONS = 60;

/** The versions of a page, the newest first: each opens it as it was then. `rows` may be one more than are shown. */
export function drawVersions({ screen, page, version: shown }: PageShown, rows: readonly VersionAuthor[]): Html {
  const t = PAGE_WORDS[screen.lang];
  const lines = rows.slice(0, MANY_VERSIONS).map((one, i) => {
    const isLatest = one.version === page.current_version;
    const before = rows[i + 1]?.version;
    const alone = `/a/${page.id}${isLatest ? "" : `/v/${one.version}`}`;
    return row({
      href: `${alone}?versions=1`,
      // Another one is no further step. On a phone the list covers the page, and goes with the choice.
      data: { "data-swap": true, "data-alone": alone },
      title: t.version(one.version),
      under: [time(one.created_at, screen.clock), whoSaved(one, screen)],
      also: before !== undefined && { href: `/a/${page.id}/diff?from=${before}&to=${one.version}`, says: t.changes },
      end: isLatest && t.latest,
      current: one.version === shown.version,
    });
  });
  const next = rows[MANY_VERSIONS - 1]?.version;
  return html`<div class="rows">${lines}</div>${
    rows.length > MANY_VERSIONS && more(addressWith(screen.url, { before: next }), t.olderOnes)
  }`;
}
