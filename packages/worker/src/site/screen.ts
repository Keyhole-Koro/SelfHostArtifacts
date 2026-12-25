import type { Context } from "hono";
import type { AppEnv } from "../core/app.ts";
import { allOf, type Sql } from "../core/sql.ts";
import { type PulseRow, pulseOf, sitePulseQuery } from "../fronts/pulse.ts";
import { type RailRow, railProjects, railQuery } from "../projects/rail.ts";
import { type DockPlace, dockOf, type Frame, frame, type Panes, panes, type RailProject } from "../ui/frame.ts";
import { type Screen, screenOf } from "../ui/screen.ts";

/** What stands beside the rail on a screen that is about no project. */
export interface OfTheSite extends Omit<Panes, "project" | "heading">, Pick<Frame, "at" | "toast" | "scripts"> {
  heading: string;
  /** What it is called, if the heading is that of several screens. */
  title?: string;
  /** What a phone has at the lower edge, if that is not the places of the rail. Null: a bar of the screen stands there. */
  dock?: readonly DockPlace[] | null;
  /** It does not follow what changes while it stays open, as to look again costs too much. */
  still?: boolean;
  /** By what else it notices that something is new, than by that of the site, and where it asks for it. */
  pulse?(now: string): Frame["pulse"];
}

/**
 * Such a screen: `queries` go to the database together with what stands around it, and `draw` gets the answers. It may
 * also find that there is something else to answer.
 */
export async function siteScreen<Rows extends object[]>(
  c: Context<AppEnv>,
  queries: { readonly [I in keyof Rows]: Sql },
  draw: (
    answers: { [I in keyof Rows]: Rows[I][] },
    screen: Screen,
    projects: RailProject[],
  ) => OfTheSite | Response | Promise<Response>,
): Promise<Response> {
  const { work } = c.var;
  const [[pulse], rail, ...answers] = await allOf<[PulseRow, RailRow, ...object[]]>(work.db, [
    // First: what changes from here on is noticed the next time.
    sitePulseQuery(work),
    railQuery(work),
    ...(queries as readonly Sql[]),
  ]);
  const screen = screenOf(c);
  const projects = railProjects(rail);
  const drawn = await draw(answers as unknown as { [I in keyof Rows]: Rows[I][] }, screen, projects);
  if (drawn instanceof Response) return drawn;
  const { title = drawn.heading, dock, still, at, toast, scripts, pulse: more, ...inPanes } = drawn;
  const now = pulseOf(pulse);
  return c.html(
    frame(screen, {
      title: `${title} – ${screen.url.host}`,
      at,
      projects,
      body: panes(screen, inPanes),
      dock: drawn.writing ? null : dock && dockOf(screen, dock),
      toast,
      scripts,
      pulse: still || drawn.writing ? undefined : (more?.(now) ?? { now, at: "/pulse" }),
    }),
  );
}
