/** The files of a page in HTML, to write in them, with the page beside them as it becomes. What they do is in ../editor/. */
import { Refusal } from "../../core/refusal.ts";
import { personOf, type Work } from "../../core/work.ts";
import { mintContentToken, SANDBOX_FLAGS } from "../../render/content.ts";
import { folderOf } from "../../render/links.ts";
import { type Html, html } from "../../ui/html.ts";
import { type Icon, icon } from "../../ui/icons.ts";
import type { Screen } from "../../ui/screen.ts";
import { readToChange } from "../blobs.ts";
import { filesToEdit, notEditable } from "../editing.ts";
import { hasWideEnds } from "../editor/line-ends.ts";
import { EDIT_WORDS } from "../editor/words.ts";
import type { ArtifactRow, VersionRow } from "../store.ts";
import { type Again, card, editForm, named, RULE, tool, toolLine } from "./edit-parts.ts";

/** `asked`: the file to begin with. */
export async function codeEditor(
  work: Work,
  page: ArtifactRow,
  version: VersionRow,
  asked: string | undefined,
  again?: Again,
) {
  const paths = await filesToEdit(work.db, { page, version });
  const path = paths.find((one) => one === asked) ?? paths[0];
  const reader = personOf(work.actor) ?? undefined;
  const { CONTENT_TOKEN_SECRET } = work.env;
  const [now, { token }] = await Promise.all([
    path === undefined ? undefined : readToChange(work.blobs, version.files[path]!),
    // While the screen is open, it asks for more time.
    mintContentToken(CONTENT_TOKEN_SECRET, page.id, version.version, undefined, reader, true),
  ]);
  return {
    queries: [],
    draw(screen: Screen): Html {
      if (path === undefined) throw notEditable();
      // To write over a text that could not be read would lose it.
      if (now === undefined) throw new Refusal(410, "text_gone", `The text of ${path} could not be read.`);
      const t = EDIT_WORDS[screen.lang];
      return editForm(screen, {
        page,
        version,
        writes: "code",
        about: {
          "data-token": token,
          "data-sandbox": SANDBOX_FLAGS,
          "data-entry": version.entry,
          "data-file": path,
          "data-wide-ends": hasWideEnds(now),
        },
        tools: html`${tools(t, paths, path)}${finding(t)}`,
        field: {
          name: "source",
          label: t.textOf(path),
          text: again?.text ?? now,
          more: { spellcheck: "false", autocapitalize: "off", autocomplete: "off" },
        },
        sent: { file: path },
        again,
      });
    },
  };
}

type Words = (typeof EDIT_WORDS)["en"];

const VIEWS = [
  ["code", "code"],
  ["both", "dock"],
  ["page", "page"],
] as const;

function tools(t: Words, paths: readonly string[], path: string): Html {
  // On a small screen there is only room for their signs.
  const views = VIEWS.map(
    ([view, sign]) =>
      html`<button type="button" data-view="${view}" aria-pressed="false" aria-label="${t.views[view]}">${icon(sign, 18)}<span>${t.views[view]}</span></button>`,
  );
  const files =
    paths.length > 1 &&
    card(
      "files",
      html`<summary class="tool text" title="${t.files}"><span>${path}</span>${icon("down", 16)}</summary>`,
      paths.map((one) => fileRow(one, one === path)),
    );
  return toolLine(t.tools, [
    files,
    files && RULE,
    tool("undo", "undo", t.deeds.undo, "Ctrl+Z"),
    tool("redo", "redo", t.deeds.redo, "Ctrl+Y"),
    RULE,
    tool("find", "find", t.find, "Ctrl+F"),
    html`<div class="seg" role="group" aria-label="${t.shown}">${views}</div>`,
  ]);
}

/** What one looks for in the file, and what comes in its place. The script puts that above the code. */
function finding(t: Words): Html {
  const line = (says: string, mark: string) =>
    html`<input ${mark} aria-label="${says}" placeholder="${says}" autocomplete="off" autocapitalize="off" spellcheck="false">`;
  const sign = (does: string, one: Icon, says: string, keys?: string) =>
    html`<button type="button" class="tool" data-find="${does}"${named(says, keys)}>${icon(one, 18)}</button>`;
  const words = (does: string, says: string) =>
    html`<button type="button" class="tool text" data-find="${does}">${says}</button>`;
  return html`<template data-finding><div class="finding" role="search"><div class="sought">${line(t.findWords, "main-field=true")}<output></output></div>${sign("previous", "up", t.previous, "Shift+F3")}${sign("next", "down", t.next, "F3")}${sign("close", "close", t.close)}<div class="sought">${line(t.replaceWith, "data-instead")}</div>${words("replace", t.replace)}${words("all", t.replaceAll)}</div></template>`;
}

/** Its name comes first: of a long path that is what one looks for. */
function fileRow(path: string, isOpen: boolean): Html {
  const folder = folderOf(path);
  return html`<a class="row" href="?file=${encodeURIComponent(path)}" data-file="${path}"${isOpen && html` aria-current="true"`}><span class="t">${path.slice(folder.length)}${folder && html` <small>${folder}</small>`}</span></a>`;
}
