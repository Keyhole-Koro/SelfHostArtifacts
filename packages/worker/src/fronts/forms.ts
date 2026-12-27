import { type Context, Hono } from "hono";
import { z } from "zod";
import { fromForm, once, onlyOwner } from "../accounts/session.ts";
import type { AppEnv } from "../core/app.ts";
import { safeNext } from "../core/internal-path.ts";
import { Refusal } from "../core/refusal.ts";
import { checked, type Fields, formFields } from "../core/request.ts";
import { shortened } from "../core/text.ts";
import type { Work } from "../core/work.ts";
import { projectAddress } from "../ui/frame.ts";
import type { Lang } from "../ui/lang.ts";
import { inTheirWords } from "../ui/refused.ts";
import { addressAfter, type Visit, visitOf } from "../ui/screen.ts";
import { keptTime } from "../ui/when.ts";
import { MOVES, stepsOf } from "./arranging.ts";
import type { Done } from "./done.ts";
import { needFront } from "./fronts.ts";
import { namesGone } from "./names.ts";
import {
  accept,
  arrange,
  explain,
  goBackTo,
  keep,
  refuse,
  remove,
  reopen,
  switchTo,
  type TakenBack,
  takeBack,
  takeBackMoves,
} from "./owner.ts";
import { FRONT_REFUSED } from "./refused.ts";
import { placeOf } from "./shape.ts";
import { STANDARDS } from "./standard.ts";
import { type ChangeRow, dayOf, deleteWish, insertWish } from "./store.ts";
import { FRONT_WORDS } from "./words.ts";

/** What the owner sends from the screen of a project, to change its front. */
export const frontForms = new Hono<AppEnv>();
frontForms.onError(inTheirWords(FRONT_REFUSED));

const FRONT = "/p/:project/front";
type C = Context<AppEnv>;

/** The screen that the form was on. */
function whence(c: C, fields: Fields): URL {
  const { origin } = c.var.config;
  const home = projectAddress(c.req.param("project")!);
  const back = new URL(safeNext(fields.one("back"), origin), origin);
  const isHere = back.pathname === home || back.pathname.startsWith(`${home}/`);
  return isHere ? back : new URL(home, origin);
}

/** Leads back there, and has it say what was done. */
const saying = (c: C, fields: Fields, ...did: Did): Response =>
  c.redirect(addressAfter({ url: whence(c, fields), viewer: c.var.viewer }, ...did), 303);

/** What was done, and about what: the number of the change with which it can be undone, or the parts that stay. */
type Did = [done: Done, about?: number | string];

/** What somebody has written for agents. */
function textIn(fields: Fields, name: string, max: number): string {
  const text = fields.one(name)?.trim();
  if (!text) throw new Refusal(400, "empty", "Write something first.");
  return checked(z.string().max(max), text);
}

// --- Sentences for the next agent ---

frontForms.post(`${FRONT}/wishes`, onlyOwner, fromForm, once, async (c) => {
  const { work } = c.var;
  const fields = await formFields(c);
  const { project } = await needFront(work, c.req.param("project"));
  await insertWish(work.db, project, textIn(fields, "text", 500), new Date().toISOString());
  return saying(c, fields, "wished");
});

frontForms.post(`${FRONT}/wishes/:id{[0-9]+}/delete`, onlyOwner, fromForm, async (c) => {
  const gone = await deleteWish(c.env.DB, c.req.param("project"), Number(c.req.param("id")));
  if (!gone) throw new Refusal(409, "no_wish", "This sentence does not wait for an agent any more.");
  return saying(c, await formFields(c), "unwished");
});

// --- A change ---

interface Asked extends Pick<Visit, "lang" | "clock"> {
  work: Work;
  project: string;
  n: number;
  fields: Fields;
}

/** A sentence of the history inside of another one. */
const inside = (what: string): string => shortened(what, 60);

/** With which words the history begins to say that a change was taken back, in whichever language that was done. */
const TAKEN_BACK = Object.values(FRONT_WORDS).map(({ deeds }) => deeds.undid(""));

/** What the history says of taking a change back. To take that back as well is to make the change again. */
function takingBack({ what }: ChangeRow, lang: Lang): string {
  const before = TAKEN_BACK.find((words) => what.startsWith(words));
  return before ? what.slice(before.length) : FRONT_WORDS[lang].deeds.undid(inside(what));
}

const undone = ({ n, stays }: TakenBack): Did => [n ? "undone" : "nothing", stays.join()];

/** What the history says of the new `change`, or else why there is none. */
const made = (change: number | undefined, otherwise: Done): Did => (change ? ["made", change] : [otherwise]);

/** What the owner can do with a change, by the last word of the address. Each gives what the screen says afterwards. */
const DEEDS: Record<string, (asked: Asked) => Promise<Did>> = {
  accept: async ({ work, project, n }) => {
    await accept(work, project, n);
    return ["changed", n];
  },
  refuse: async ({ work, project, n }) => {
    await refuse(work, project, n);
    return ["refused", n];
  },
  explain: async ({ work, project, n, fields }) => {
    await explain(work, project, n, textIn(fields, "answer", 300));
    return ["explained", n];
  },
  reopen: async ({ work, project, n }) => {
    await reopen(work, project, n);
    return ["undone"];
  },
  keep: async ({ work, project, n }) => {
    await keep(work, project, n);
    return ["kept"];
  },
  remove: async ({ work, project, n, lang }) => {
    const { removed } = FRONT_WORDS[lang].deeds;
    return made(await remove(work, project, n, (...shapes) => removed(namesGone(...shapes, lang))), "gone");
  },
  undo: async ({ work, project, n, lang }) =>
    undone(await takeBack(work, project, n, (change) => takingBack(change, lang))),
  /** All that they moved by hand since change `n`. */
  unarrange: async ({ work, project, n, lang }) => {
    const { deeds } = FRONT_WORDS[lang];
    return undone(await takeBackMoves(work, project, n, deeds.undid(deeds.arranged)));
  },
  return: async ({ work, project, n, lang, clock }) => {
    const { returned, began } = FRONT_WORDS[lang].deeds;
    const change = await goBackTo(work, project, n, (to) => (to ? returned(keptTime(dayOf(to), clock)) : began));
    return made(change, "same");
  },
};

frontForms.post(`${FRONT}/changes/:n{[0-9]+}/:deed`, onlyOwner, fromForm, async (c) => {
  const { project, n, deed } = c.req.param();
  if (!Object.hasOwn(DEEDS, deed)) return c.notFound();
  const fields = await formFields(c);
  const { lang, clock } = visitOf(c);
  const did = await DEEDS[deed]!({ work: c.var.work, project, n: Number(n), fields, lang, clock });
  return saying(c, fields, ...did);
});

// --- The other fronts that a project can begin with ---

frontForms.post(`${FRONT}/standard`, onlyOwner, fromForm, async (c) => {
  const fields = await formFields(c);
  const to = checked(z.enum(STANDARDS), fields.one("to"));
  const { switched } = FRONT_WORDS[visitOf(c).lang].deeds;
  const change = await switchTo(c.var.work, c.req.param("project"), to, switched[to]);
  return saying(c, fields, ...made(change, "same"));
});

// --- Moving a block ---

frontForms.post(`${FRONT}/arrange`, onlyOwner, fromForm, async (c) => {
  const fields = await formFields(c);
  const [block, after] = [fields.one("block"), fields.one("after")];
  const to = MOVES.find((one) => one === fields.one("to"));
  if (!block || !to) throw new Refusal(400, "bad_request", "Say which block goes where.");
  const { lang } = visitOf(c);
  const { arranged, removed } = FRONT_WORDS[lang].deeds;
  const isRemoval = to === "off";
  const change = await arrange(c.var.work, c.req.param("project"), {
    base: Number(fields.one("base")) || 0,
    steps: (read) => stepsOf(read, block, to, after),
    what: (...shapes) => (isRemoval ? removed(namesGone(...shapes, lang)) : arranged),
  });
  const did: Did = change ? (isRemoval ? ["made", change] : ["placed", to]) : [await whyNot()];
  // The block stays the chosen one, also for when its removal is undone.
  return c.redirect(addressAfter({ url: whence(c, fields), viewer: c.var.viewer }, ...did, { block }), 303);

  /** Nothing had to be done: an agent has taken the block off meanwhile, or it stands there already. */
  async function whyNot(): Promise<Done> {
    const { shape } = await needFront(c.var.work, c.req.param("project"));
    return placeOf(shape, block!) ? "same" : "gone";
  }
});
