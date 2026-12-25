import { Hono } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { inTheirWords } from "../../ui/refused.ts";
import { ISSUE_REFUSED } from "../refused.ts";
import { issueForms } from "./forms.ts";
import { issueScreen } from "./issue.ts";
import { listScreen } from "./list.tsx";
import { newScreen } from "./new.ts";
import { wasScreen } from "./was.ts";
import { writerRequests } from "./writer.ts";

/** The issues, at /issues. */
export const issuePages = new Hono<AppEnv>();
for (const part of [listScreen, newScreen, issueScreen, wasScreen, issueForms, writerRequests])
  issuePages.route("/", part);

issuePages.onError(inTheirWords(ISSUE_REFUSED));
