import type { FrontKind } from "@artifact/shared";
import { projectVisibleTo } from "../access/access.ts";
import { type Sql, sql } from "../core/sql.ts";
import type { Reader } from "../core/work.ts";
import { countOf } from "../fronts/kinds.ts";
import type { DockPlace, Place } from "../ui/frame.ts";
import type { Screen } from "../ui/screen.ts";
import { FRAME_WORDS, KIND_WORDS } from "../ui/words.ts";
import type { OfTheSite } from "./screen.ts";
import { SITE_WORDS } from "./words.ts";

/** What there is on the whole site for whoever looks: open issues, and pages. */
export interface ThereRow {
  /** Null: no project that they see has issues. */
  issues: number | null;
  pages: number;
}

export function thereQuery(reader: Reader): Sql {
  const all = { reader, project: undefined, picked: {} };
  const some = sql`exists (select 1 from issue_trackers k where ${projectVisibleTo(reader.actor, sql`k.project`)})`;
  return sql`select case when ${some} then ${countOf("issues", all)} end as issues, ${countOf("pages", all)} as pages`;
}

/** What the lists over all projects have around them: their name, and the ways from one to the other. */
export function aroundLists(
  screen: Screen,
  there: ThereRow,
  at: FrontKind | "activity",
): Pick<OfTheSite, "heading" | "places" | "dock"> {
  const { lang, viewer } = screen;
  const k = KIND_WORDS[lang];
  const places: Place[] = [
    ...(there.issues !== null || at === "issues"
      ? [{ href: "/issues", icon: "issues" as const, label: k.issues, n: there.issues ?? 0, current: at === "issues" }]
      : []),
    { href: "/pages", icon: "page", label: k.pages, n: there.pages, current: at === "pages" },
    { href: "/activity", icon: "log", label: SITE_WORDS[lang].activity, current: at === "activity" },
  ];
  const home: DockPlace = { href: "/", icon: "home", label: FRAME_WORDS[lang].home, waiting: viewer.deciding };
  return { heading: SITE_WORDS[lang].all, places, dock: [home, ...places] };
}
