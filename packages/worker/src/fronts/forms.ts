import { REGIONS, type Region } from "@artifact/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { fromForm, onlyOwner } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { safeNext } from "../core/internal-path.ts";
import { Refusal } from "../core/refusal.ts";
import { checked, type Fields, formFields } from "../core/request.ts";
import type { Work } from "../core/work.ts";
import { projectAddress } from "../ui/frame.ts";
import { type Lang, langOf } from "../ui/lang.ts";
import { refuse } from "../ui/refused.ts";
import { addressWith, DID } from "../ui/screen.ts";
import { type Move, stepsOf } from "./arranging.ts";
import type { Done } from "./done.ts";
import { arrange, decide, goBackTo, needFront, reopen, takeBack } from "./fronts.ts";
import { type ChangeRow, deleteWish, insertWish, keepMarked } from "./store.ts";
import { FRONT_WORDS } from "./words.ts";

/** What the owner sends from the screen of a project, to change its front. */
export const frontForms = new Hono<AppEnv>();

const FRONT = "/p/:project/front";
type C = Context<AppEnv>;

const langIn = (c: C): Lang => langOf(c.req.header("accept-language"));

/** Back to the screen that the form was on, with these words of its address changed. */
function back(c: C, fields: Fields, changes: Record<string, string | null> = {}): Response {
  const { origin } = c.var.config;
  const home = projectAddress(c.req.param("project")!);
  const next = new URL(safeNext(fields.one("back"), origin), origin);
  const isHere = next.pathname === home || next.pathname.startsWith(`${home}/`);
  return c.redirect(addressWith(isHere ? next : new URL(home, origin), changes), 303);
}

/** Has the screen say what was done, and offer to undo it when that is a change with a number. */
const did = (what: Done, about?: number) => ({ [DID]: about === undefined ? what : `${what}.${about}` });

// Whoever sent a form is a person: what is refused for a reason that they can meet, they read in their own words.
frontForms.onError((error, c) => {
  if (!(error instanceof Refusal)) throw error;
  const { problems } = FRONT_WORDS[langIn(c)];
  const say = Object.hasOwn(problems, error.code) ? problems[error.code]! : error.message;
  return refuse(c, new Refusal(error.status, error.code, say));
});

// --- Sentences for the next agent ---

const wish = z.string().trim().min(1).max(500);

frontForms.post(`${FRONT}/wishes`, onlyOwner, fromForm, async (c) => {
  const { work } = c.var;
  const fields = await formFields(c);
  const { project } = await needFront(work, c.req.param("project"));
  await insertWish(work.db, project, checked(wish, fields.one("text")), new Date().toISOString());
  return back(c, fields, did("wished"));
});

frontForms.post(`${FRONT}/wishes/:id{[0-9]+}/delete`, onlyOwner, fromForm, async (c) => {
  await deleteWish(c.env.DB, c.req.param("project"), Number(c.req.param("id")));
  return back(c, await formFields(c), did("unwished"));
});

// --- A change ---

interface Asked {
  work: Work;
  project: string;
  n: number;
  fields: Fields;
  lang: Lang;
}

/** A sentence of the history inside of another one. */
const inside = (what: string): string => {
  const letters = [...what];
  return letters.length > 60 ? `${letters.slice(0, 59).join("")}…` : what;
};

/** What the owner can do with a change, by the last word of the address. Each gives what the screen says afterwards. */
const DEEDS: Record<string, (asked: Asked) => Promise<[Done, number?]>> = {
  accept: async ({ work, project, n }) => {
    await decide(work, project, n, { yes: true, answer: null });
    return ["changed", n];
  },
  refuse: async ({ work, project, n, fields }) => {
    await decide(work, project, n, { yes: false, answer: fields.one("answer")?.trim().slice(0, 300) || null });
    return ["refused", n];
  },
  reopen: async ({ work, project, n }) => {
    await reopen(work, project, n);
    return ["undone"];
  },
  keep: async ({ work, project, n }) => {
    await keepMarked(work.db, project, n);
    return ["kept"];
  },
  remove: async ({ work, project, n, lang }) => {
    const { undid } = FRONT_WORDS[lang].deeds;
    return ["took", await takeBack(work, project, n, { what: ({ what }) => undid(inside(what)), unwanted: null })];
  },
  undo: async ({ work, project, n, lang }) => {
    const { undid } = FRONT_WORDS[lang].deeds;
    await takeBack(work, project, n, { what: ({ what }) => undid(inside(what)) });
    return ["undone"];
  },
  return: async ({ work, project, n, lang }) => {
    const { returned, began } = FRONT_WORDS[lang].deeds;
    const what = (change?: ChangeRow) => (change ? returned(inside(change.what)) : began);
    return ["returned", await goBackTo(work, project, n, what)];
  },
};

frontForms.post(`${FRONT}/changes/:n{[0-9]+}/:deed`, onlyOwner, fromForm, async (c) => {
  const { project, n, deed } = c.req.param();
  if (!Object.hasOwn(DEEDS, deed)) return c.notFound();
  const fields = await formFields(c);
  const asked = { work: c.var.work, project, n: Number(n), fields, lang: langIn(c) };
  return back(c, fields, did(...(await DEEDS[deed]!(asked))));
});

// --- Moving a block ---

frontForms.post(`${FRONT}/arrange`, onlyOwner, fromForm, async (c) => {
  const fields = await formFields(c);
  const [block, move] = [fields.one("block"), moveIn(fields)];
  if (!block || !move) throw new Refusal(400, "bad_request", "Say which block goes where.");
  await arrange(c.var.work, c.req.param("project"), {
    base: Number(fields.one("base")) || 0,
    steps: (read) => stepsOf(read, block, move),
    what: FRONT_WORDS[langIn(c)].deeds.arranged,
  });
  return back(c, fields, { block: "off" in move ? null : block });
});

function moveIn(fields: Fields): Move | undefined {
  if (fields.one("off")) return { off: true };
  if (fields.one("by")) return { by: fields.one("by") === "-1" ? -1 : 1 };
  const to = REGIONS.find((region: Region) => region === fields.one("to"));
  if (!to) return undefined;
  const after = fields.one("after");
  return after === undefined ? { to } : { to, after: after || null };
}
