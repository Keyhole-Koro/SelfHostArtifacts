/**
 * Where somebody writes in a page, in the frame of its project: nothing around it changes meanwhile. A page in Markdown
 * stands there as a field that can be saved as it is. The script puts it there as it looks (edit-text.ts, ../editor/).
 */
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { fromForm, fromScript, passkeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { forScript, Refusal } from "../../core/refusal.ts";
import { checked, formFields } from "../../core/request.ts";
import { around } from "../../fronts/around.ts";
import { asset } from "../../ui/assets.ts";
import { html } from "../../ui/html.ts";
import { inTheirWords } from "../../ui/refused.ts";
import { addressAfter, visitOf } from "../../ui/screen.ts";
import { readText } from "../blobs.ts";
import { pageToEdit, type Save, type Saved, saveEdit, saveSchema } from "../editing.ts";
import { hasWideEnds, withWideEnds } from "../editor/line-ends.ts";
import editScript from "../editor/text/edit.browser.ts?script";
import { EDIT_WORDS } from "../editor/words.ts";
import { PAGE_REFUSED } from "../page-words.ts";
import { pageToChange } from "../pages.ts";
import { keepPicture } from "../pictures.ts";
import { BEAT_SECONDS, beat, editing as editors, leave } from "../presence.ts";
import { lookAt } from "../reading.ts";
import { offerPages } from "../search.ts";
import { sourceEditor } from "./edit-source.tsx";
import { type Again, textEditor } from "./edit-text.ts";
import { pageFrame } from "./page-frame.ts";
import { stepsAbove } from "./page-view.ts";

export const EDIT_SCRIPT = asset("edit.js", editScript);

export const editScreen = new Hono<AppEnv>();
editScreen.onError(inTheirWords(PAGE_REFUSED));

editScreen.get("/a/:id/edit", passkeyed, (c) => editing(c, c.req.param("id")));

async function editing(c: Context<AppEnv>, id: string, again?: Again): Promise<Response> {
  const { work } = c.var;
  const look = await lookAt(work, id, { full: true });
  const { page, version, may } = look;
  if (!may.change) await pageToChange(work, id); // which says why not
  if (!version.entry.endsWith(".md")) {
    const edited = await pageToEdit(work, id);
    return sourceEditor(c, edited.page, edited.version);
  }
  const { project } = page;
  const [it, editor] = await Promise.all([
    project === null ? undefined : around(c, project),
    textEditor(work, page, version, again),
  ]);
  if (it instanceof Response) return it;
  const t = EDIT_WORDS[visitOf(c).lang];
  // The title stands where it does on the page. It is a part of the form in the centre, like the button that sends that.
  const title = html`<input name="title" form="edit" value="${again?.title ?? page.title}" aria-label="${t.title}" maxlength="200" autocomplete="off" required>`;
  return pageFrame(c, it, {
    page,
    title: t.editing(page.title),
    scripts: [EDIT_SCRIPT],
    queries: editor.queries,
    draw: (answers, { screen }) => ({
      trail: [...stepsAbove(look), { label: title }],
      tools: html`<a class="btn flat" href="/a/${id}" data-give-up>${t.giveUp}</a><button class="btn go" form="edit">${t.save}</button>`,
      centre: editor.draw(screen, answers),
      filled: true,
      writing: true,
    }),
  });
}

// --- What is saved ---

const isJson = ({ req }: Context) => !!req.header("content-type")?.startsWith("application/json");
/** The script sends JSON, and without it the form goes as it is. */
const fromEditor: MiddlewareHandler<AppEnv> = (c, next) => (isJson(c) ? fromScript : fromForm)(c, next);

editScreen.post("/a/:id/edit", passkeyed, fromEditor, async (c) => {
  const { work, viewer } = c.var;
  const edited = await pageToEdit(work, c.req.param("id"));
  const { page, version } = edited;
  /** The page, which says what became of it. */
  const pageAfter = (saved: Saved) => {
    const url = new URL(`/a/${page.id}`, c.req.url);
    if (saved.version === version.version) return url.pathname;
    return addressAfter({ url, viewer }, saved.merged ? "joined" : "saved");
  };
  if (isJson(c)) {
    const save = checked(saveSchema, await sentJson(c));
    const saved = await saveEdit(work, edited, save);
    // What somebody fills in where they read the page is saved by itself, and leads nowhere.
    return c.json(save.autosave ? saved : { ...saved, to: pageAfter(saved) });
  }
  const save = await sentForm(c, await readText(work.blobs, version.files[version.entry]!));
  try {
    return c.redirect(pageAfter(await saveEdit(work, edited, save)), 303);
  } catch (error) {
    const { merged, conflicts } = (error instanceof Refusal ? error.extra : {}) as {
      merged?: string;
      conflicts?: number;
    };
    if (merged === undefined) throw error;
    // They go on from there, with the marks around what both have changed.
    const says = EDIT_WORDS[visitOf(c).lang].marked(conflicts ?? 1);
    return editing(c, page.id, { title: save.title ?? page.title, markdown: merged, says });
  }
});

async function sentJson({ req }: Context): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new Refusal(400, "bad_request", "The request is not JSON.");
  }
}

/** `now`: the text of the page. Its lines go on ending as they do there. */
async function sentForm(c: Context, now = ""): Promise<Save> {
  const fields = await formFields(c);
  const [title, markdown = ""] = [fields.one("title"), fields.one("markdown")];
  return checked(saveSchema, {
    base_version: Number(fields.one("base_version")),
    ...(title !== fields.one("title_was") && { title }),
    markdown: hasWideEnds(now) ? withWideEnds(markdown) : markdown,
    merge: true,
  });
}

/** A picture that is put into the text. The page has it once the text that shows it is saved. */
editScreen.post("/a/:id/files", passkeyed, fromScript, async (c) => {
  const { work } = c.var;
  await pageToEdit(work, c.req.param("id"));
  const sha256 = await keepPicture(work, Number(c.req.header("content-length")), () => c.req.arrayBuffer());
  return c.json({ sha256 }, 201);
});

/** The pages that the words after ?q= can mean, for a link. With &show=1 only those whose text this one can show. */
editScreen.get("/a/:id/links", passkeyed, forScript, async (c) => {
  const { work } = c.var;
  const page = await pageToChange(work, c.req.param("id"));
  const asked = { query: c.req.query("q") ?? "", toShow: c.req.query("show") === "1" };
  const pages = await offerPages(work, page, asked);
  // Where a page is only counts when that is somewhere else.
  return c.json({ pages: pages.map((one) => (one.project === page.project ? { ...one, project: undefined } : one)) });
});

// --- Who else is there ---

/** An open editor says that it is still open. The answer says who else edits, and which version is the latest now. */
editScreen.post("/a/:id/presence", passkeyed, fromScript, async (c) => {
  const { work, viewer } = c.var;
  const page = await pageToChange(work, c.req.param("id"));
  await beat(work.db, page.id, viewer);
  const others = await editors(work.db, page.id, viewer.userId);
  return c.json({ version: page.current_version, editing: others, every: BEAT_SECONDS });
});

editScreen.delete("/a/:id/presence", passkeyed, fromScript, async (c) => {
  await leave(c.var.work.db, c.req.param("id"), c.var.viewer.userId);
  return c.json({ ok: true });
});
