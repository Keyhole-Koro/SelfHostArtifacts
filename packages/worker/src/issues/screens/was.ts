import { Hono } from "hono";
import { projectChangeableBy } from "../../access/access.ts";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { commonLines } from "../../core/merge.ts";
import { sql } from "../../core/sql.ts";
import { around } from "../../fronts/around.ts";
import { inside } from "../../fronts/inside.ts";
import { projectAddress } from "../../ui/frame.ts";
import { type Html, html } from "../../ui/html.ts";
import { form, time } from "../../ui/parts.ts";
import { KIND_WORDS } from "../../ui/words.ts";
import { rewriteOf } from "../history.ts";
import { whoActed } from "../pieces.ts";
import { keyOf } from "../rows.ts";
import { ISSUE_WORDS } from "./issue-words.ts";
import { KEY, mayWrite, theIssue } from "./request.ts";

export const wasScreen = new Hono<AppEnv>();

/** What the description of an issue said before one rewrite, against what it said after. */
wasScreen.get(`${KEY}/was/:event`, signedIn, async (c) => {
  const { work } = c.var;
  const issue = await theIssue(c);
  if (!issue) return c.notFound();
  const { project } = issue;
  const [rewrite, it] = await Promise.all([rewriteOf(work.db, issue, c.req.param("event")), around(c, project)]);
  if (!rewrite) return c.notFound();
  if (it instanceof Response) return it;

  const { screen } = it;
  const t = ISSUE_WORDS[screen.lang];
  const key = keyOf(issue);
  const { event, before, after } = rewrite;
  const putBack = form(
    screen,
    `/issues/${key}`,
    {},
    html`<textarea name="body" hidden>${`\n${before}`}</textarea><textarea name="base" hidden>${`\n${issue.body}`}</textarea><button class="btn">${t.putBack}</button>`,
  );
  const draw = (may: boolean): Html =>
    html`<section class="block issue"><h2>${t.before}</h2><p class="soft">${t.rewrote(whoActed(event, screen))} ${time(event.at, screen.clock)}</p><div class="diff">${changedLines(before.split("\n"), after.split("\n"))}</div>${may && before !== issue.body && putBack}</section>`;
  return c.html(
    await inside(it, {
      at: "issues",
      view: `${key}/was`,
      title: `${key} ${t.before}`,
      trail: [
        { label: KIND_WORDS[screen.lang].issues, href: `${projectAddress(project)}/issues` },
        { label: key, href: `/issues/${key}` },
        { label: t.before },
      ],
      tools: false,
      queries: [sql`select ${projectChangeableBy(work.actor, sql`${project}`)} as may`],
      draw: ([may]) => ({ centre: draw(mayWrite(c) && !!(may as { may: number }[] | undefined)?.[0]?.may) }),
    }),
  );
});

/** Each line with what became of it, as a sign and not only as a colour. */
function changedLines(before: string[], after: string[]): Html[] {
  const lines: Html[] = [];
  const end: [number, number] = [before.length, after.length];
  let [i, j] = [0, 0];
  for (const [x, y] of [...(commonLines(before, after) ?? []), end]) {
    while (i < x) lines.push(html`<del>${before[i++]}</del>`);
    while (j < y) lines.push(html`<ins>${after[j++]}</ins>`);
    if (x < before.length) lines.push(html`<p>${before[x] || " "}</p>`);
    [i, j] = [x + 1, y + 1];
  }
  return lines;
}
