import { Hono } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { IssueProblem } from "../store.ts";
import { ISSUES } from "../words.tsx";
import { issueAnswers } from "./answers.ts";
import { issueScreen } from "./issue.tsx";
import { listScreen } from "./list.tsx";
import { newScreen } from "./new.tsx";
import { settingsScreen } from "./settings.tsx";

/** The issues, at /issues. */
export const issuePages = new Hono<AppEnv>();
for (const part of [listScreen, newScreen, settingsScreen, issueScreen, issueAnswers]) issuePages.route("/", part);

issuePages.onError((e, c) => {
  if (e instanceof IssueProblem) return c.text(ISSUES.problems[e.code] ?? e.message, e.status);
  throw e;
});
