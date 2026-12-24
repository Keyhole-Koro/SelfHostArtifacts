import { Hono } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { Refusal, refuse } from "../../core/refusal.ts";
import { ISSUES } from "../words.tsx";
import { issueAnswers } from "./answers.ts";
import { issueScreen } from "./issue.tsx";
import { listScreen } from "./list.tsx";
import { newScreen } from "./new.tsx";
import { settingsScreen } from "./settings.tsx";
import { wasScreen } from "./was.tsx";
import { writerAnswers } from "./writer.tsx";

/** The issues, at /issues. */
export const issuePages = new Hono<AppEnv>();
for (const part of [listScreen, newScreen, settingsScreen, issueScreen, wasScreen, issueAnswers, writerAnswers])
  issuePages.route("/", part);

issuePages.onError((e, c) => {
  if (!(e instanceof Refusal)) throw e;
  // What agents are told to do next is not for people: some refusals have words of their own here.
  return refuse(c, new Refusal(e.status, e.code, ISSUES.problems[e.code] ?? e.message, e.extra));
});
