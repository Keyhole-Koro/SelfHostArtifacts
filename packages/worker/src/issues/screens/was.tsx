import { Hono } from "hono";
import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import { signedIn } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { commonLines } from "../../core/merge.ts";
import { DIFF_STYLES } from "../../ui/diff.ts";
import { CsrfField, Time } from "../../ui/layout.tsx";
import { rewriteOf } from "../history.ts";
import { keyOf } from "../rows.ts";
import { ISSUES } from "../words.tsx";
import { IssuePage, send } from "./page.tsx";
import { canChange, KEY, theIssue } from "./request.ts";

export const wasScreen = new Hono<AppEnv>();

const t = ISSUES;

/** What the description said before one rewrite, against what it said after. */
wasScreen.get(`${KEY}/was/:event`, signedIn, async (c) => {
  const issue = await theIssue(c);
  const rewrite = issue && (await rewriteOf(c.var.work.db, issue, c.req.param("event")));
  if (!rewrite) return c.notFound();
  const { by, at, before, after } = rewrite;
  const key = keyOf(issue);
  return send(
    c,
    <IssuePage c={c} title={`${key} · ${t.before}`}>
      <style>{raw(DIFF_STYLES)}</style>
      <p class="crumbs">
        <a href={`/issues/${key}`}>← {`${key} ${issue.title}`}</a>
      </p>
      <h1>{t.description}</h1>
      <p class="lead muted small">
        {by} rewrote it <Time iso={at} />.
      </p>
      <div class="diff">{changedLines(before.split("\n"), after.split("\n"))}</div>
      {(await canChange(c, issue.project)) && before !== issue.body && (
        <form method="post" action={`/issues/${key}`} style="margin-top:var(--space-4)">
          <CsrfField token={c.var.viewer.csrf} />
          <textarea name="body" hidden>{`\n${before}`}</textarea>
          <textarea name="base" hidden>{`\n${issue.body}`}</textarea>
          <button type="submit">Put back what it said before</button>
        </form>
      )}
    </IssuePage>,
  );
});

function changedLines(before: string[], after: string[]): Child[] {
  const lines: Child[] = [];
  const end: [number, number] = [before.length, after.length];
  let [i, j] = [0, 0];
  for (const [x, y] of [...(commonLines(before, after) ?? []), end]) {
    while (i < x) lines.push(<div class="del">{before[i++]}</div>);
    while (j < y) lines.push(<div class="add">{after[j++]}</div>);
    if (x < before.length) lines.push(<div class="same">{before[x] || " "}</div>);
    [i, j] = [x + 1, y + 1];
  }
  return lines;
}
