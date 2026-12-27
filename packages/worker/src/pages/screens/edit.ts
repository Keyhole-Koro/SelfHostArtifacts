/**
 * Where somebody writes in a page, in the frame of its project: nothing around it changes meanwhile. It is the text of a
 * page in Markdown (edit-text.ts), or one of the files of a page in HTML (edit-code.ts). Each stands there in a field that
 * can be saved as it is, until a script puts something better in its place (../editor/).
 */
import type { VersionFile } from "@rolltop/shared";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { fromForm, fromScript, passkeyed, stillPasskeyed } from "../../accounts/session.ts";
import type { AppEnv } from "../../core/app.ts";
import { forScript, Refusal } from "../../core/refusal.ts";
import { checked, formFields } from "../../core/request.ts";
import { around } from "../../fronts/around.ts";
import { asset } from "../../ui/assets.ts";
import { pagesAddress } from "../../ui/frame.ts";
import { attributes, html } from "../../ui/html.ts";
import { inTheirWords } from "../../ui/refused.ts";
import { addressAfter, visitOf } from "../../ui/screen.ts";
import { readText, readToChange } from "../blobs.ts";
import {
  canBeEdited,
  filesToEdit,
  notEditable,
  pageToEdit,
  type Save,
  type Saved,
  saveEdit,
  saveSchema,
} from "../editing.ts";
import codeScript from "../editor/code/edit.browser.ts?script";
import { hasWideEnds, withWideEnds } from "../editor/line-ends.ts";
import editScript from "../editor/text/edit.browser.ts?script";
import { EDIT_WORDS } from "../editor/words.ts";
import { PAGE_REFUSED } from "../page-words.ts";
import { pageToChange, versionToSee } from "../pages.ts";
import { keepPicture } from "../pictures.ts";
import { BEAT_SECONDS, beat, editing as editors, leave } from "../presence.ts";
import { lookAt } from "../reading.ts";
import { offerPages } from "../search.ts";
import { madeInBrowserBy, type VersionRow } from "../store.ts";
import { codeEditor } from "./edit-code.ts";
import type { Again, Writing } from "./edit-parts.ts";
import { textEditor } from "./edit-text.ts";
import { pageFrame } from "./page-frame.ts";
import { trashedHere, trashedScreen } from "./page-trashed.ts";
import { stepsAbove } from "./page-view.ts";

export const EDIT_SCRIPT = asset("edit.js", editScript);
export const CODE_SCRIPT = asset("code.js", codeScript);

export const editScreen = new Hono<AppEnv>();
editScreen.onError(inTheirWords(PAGE_REFUSED));

editScreen.get("/a/:id/edit", passkeyed, async (c) => {
  try {
    return await editing(c, c.req.param("id"), c.req.query("file"));
  } catch (error) {
    // Forward leads here after Cancel in a page that was just begun, and Back after the page was deleted: whoever can
    // bring it back reads that it is in the trash, as at the address of the page itself.
    const trashed = error instanceof Refusal && error.status === 404 && (await trashedHere(c));
    if (!trashed) throw error;
    return trashedScreen(c, trashed);
  }
});

/** `file`: one of a page in HTML, if it is not the first one. */
async function editing(c: Context<AppEnv>, id: string, file?: string, again?: Again): Promise<Response> {
  const { work, viewer } = c.var;
  const look = await lookAt(work, id, { full: true });
  const { page, version, may } = look;
  if (!may.change) await pageToChange(work, id); // which says why not
  if (!canBeEdited(version)) throw notEditable();
  const { project } = page;
  const isText = version.entry.endsWith(".md");
  const written: Promise<Writing> = isText
    ? textEditor(work, page, version, again)
    : codeEditor(work, page, version, file, again);
  const [it, editor] = await Promise.all([project === null ? undefined : around(c, project), written]);
  if (it instanceof Response) return it;
  const t = EDIT_WORDS[visitOf(c).lang];
  // The title stands where it does on the page. It is a part of the form in the centre, like the button that sends that.
  const title = html`<input name="title" form="edit" value="${again?.title ?? page.title}" aria-label="${t.title}" maxlength="200" autocomplete="off" required>`;
  // Whoever has begun the page just now, and gives it up, has not wanted it: the script takes it away again, to the list
  // of the pages, if they may do that (../editor/begun.browser.ts).
  const isBegun = wasJustBegun(version, viewer.userId, visitOf(c).clock.now);
  const begun = attributes({
    "data-fresh": isBegun && pagesAddress(project),
    "data-may-remove": isBegun && viewer.role === "root",
  });
  return pageFrame(c, it, {
    page,
    title: t.editing(page.title),
    scripts: [isText ? EDIT_SCRIPT : CODE_SCRIPT],
    queries: editor.queries,
    draw: (answers, { screen }) => ({
      trail: [...stepsAbove(look), { label: title }],
      tools: html`<a class="btn flat" href="/a/${id}" data-give-up${begun}>${t.giveUp}</a><button class="btn go" form="edit" title="${t.saveLeaves}">${t.save}</button>`,
      centre: editor.draw(screen, answers),
      filled: true,
      writing: true,
    }),
  });
}

/** So long after a page was begun, the editor that opens is the one that beginning it has led to. */
const JUST = 60_000;

/** Whether this is the page as somebody began it in the browser a moment ago: its first version, which is theirs. */
const wasJustBegun = (version: VersionRow, user: string, now: number): boolean =>
  version.version === 1 && madeInBrowserBy(version, user) && Date.parse(version.created_at) > now - JUST;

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
  const { file, save } = await sentForm(c, version.files, version.entry);
  try {
    return c.redirect(pageAfter(await saveEdit(work, edited, save)), 303);
  } catch (error) {
    const { merged, merged_files, conflicts } = (error instanceof Refusal ? error.extra : {}) as {
      merged?: string;
      merged_files?: Record<string, string>;
      conflicts?: number;
    };
    const text = file === undefined ? merged : merged_files?.[file];
    if (text === undefined) throw error;
    // They go on from there, with the marks around what both have changed.
    const says = EDIT_WORDS[visitOf(c).lang].marked(conflicts ?? 1);
    return editing(c, page.id, file, { title: save.title ?? page.title, text, says });
  }
});

async function sentJson({ req }: Context): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new Refusal(400, "bad_request", "The request is not JSON.");
  }
}

/** What the form sends: the text of a page in Markdown, or one `file`. Its lines go on ending as they do in the page. */
async function sentForm(
  c: Context<AppEnv>,
  files: Record<string, VersionFile>,
  entry: string,
): Promise<{ file: string | undefined; save: Save }> {
  const fields = await formFields(c);
  const [title, file] = [fields.one("title"), fields.one("file")];
  const now = new Map(Object.entries(files)).get(file ?? entry);
  const sent = fields.one(file === undefined ? "markdown" : "source") ?? "";
  const isWide = now && hasWideEnds((await readText(c.var.work.blobs, now)) ?? "");
  const text = isWide ? withWideEnds(sent) : sent;
  const save = checked(saveSchema, {
    base_version: Number(fields.one("base_version")),
    ...(title !== fields.one("title_was") && { title }),
    ...(file === undefined ? { markdown: text } : { files: { [file]: text } }),
    merge: true,
  });
  return { file, save };
}

/** The text of one more file of a page, as a version has it. */
editScreen.get("/a/:id/files", stillPasskeyed, forScript, async (c) => {
  const { work } = c.var;
  const page = await pageToChange(work, c.req.param("id"));
  const { version } = await versionToSee(work, page.id, c.req.query("v"));
  const path = c.req.query("path") ?? "";
  const isOpen = (await filesToEdit(work.db, { page, version })).includes(path);
  const text = isOpen ? await readToChange(work.blobs, version.files[path]!) : undefined;
  if (text === undefined) throw new Refusal(410, "text_gone", `The text of ${path} could not be read.`);
  return c.json({ text });
});

/** A picture that is put into the text. The page has it once the text that shows it is saved. */
editScreen.post("/a/:id/files", stillPasskeyed, fromScript, async (c) => {
  const { work } = c.var;
  await pageToEdit(work, c.req.param("id"));
  const sha256 = await keepPicture(work, Number(c.req.header("content-length")), () => c.req.arrayBuffer());
  return c.json({ sha256 }, 201);
});

/** The pages that the words after ?q= can mean, for a link. With &show=1 only those whose text this one can show. */
editScreen.get("/a/:id/links", stillPasskeyed, forScript, async (c) => {
  const { work } = c.var;
  const page = await pageToChange(work, c.req.param("id"));
  const asked = { query: c.req.query("q") ?? "", toShow: c.req.query("show") === "1" };
  const pages = await offerPages(work, page, asked);
  // Where a page is only counts when that is somewhere else.
  return c.json({ pages: pages.map((one) => (one.project === page.project ? { ...one, project: undefined } : one)) });
});

// --- Who else is there ---

/** An open editor says that it is still open. The answer says who else edits, and which version is the latest now. */
editScreen.post("/a/:id/presence", stillPasskeyed, fromScript, async (c) => {
  const { work, viewer } = c.var;
  const page = await pageToChange(work, c.req.param("id"));
  await beat(work.db, page.id, viewer);
  const others = await editors(work.db, page.id, viewer.userId);
  return c.json({ version: page.current_version, editing: others, every: BEAT_SECONDS });
});

editScreen.delete("/a/:id/presence", stillPasskeyed, fromScript, async (c) => {
  await leave(c.var.work.db, c.req.param("id"), c.var.viewer.userId);
  return c.json({ ok: true });
});
