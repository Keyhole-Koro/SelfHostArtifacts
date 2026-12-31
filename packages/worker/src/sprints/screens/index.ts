import { Hono } from "hono";
import type { AppEnv } from "../../core/app.ts";
import { inTheirWords } from "../../ui/refused.ts";
import { SPRINT_REFUSED } from "../words.ts";
import { sprintForms } from "./forms.ts";
import { planScreen } from "./plan.ts";
import { runScreen } from "./run.ts";

/** What a project does now and next, at /p/<name>/sprint and /plan. */
export const sprintScreens = new Hono<AppEnv>();
for (const part of [runScreen, planScreen, sprintForms]) sprintScreens.route("/", part);

sprintScreens.onError(inTheirWords(SPRINT_REFUSED, ({ issue }) => issue && `/issues/${issue}`));
