import { SANDBOX_FLAGS } from "../../render/content.ts";
import { type Html, html } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import type { Lang } from "../../ui/lang.ts";
import { PAPER_WORDS } from "./words.ts";

/** What the script takes for every paper that opens (desk.browser.ts). It says there where the paper is, and what it is of. */
export function paperTemplate(lang: Lang): Html {
  const t = PAPER_WORDS[lang];
  return html`<template data-paper><section class="pp pp-new" aria-label="${t.paper}" tabindex="-1"><div class="pp-bar">
<span class="tile">${icon("page", 14)}</span>
<span class="pp-way" dir="auto"><span class="pp-parent"></span><span class="pp-sep" aria-hidden="true">/</span><b class="pp-title"></b></span>
<a class="tool text pp-open" title="${t.openThat}" hidden>${icon("out", 18)}<span class="pp-word">${t.open}</span></a>
<a class="tool text pp-download" title="${t.downloadThat}" download hidden>${icon("download", 18)}<span class="pp-word">${t.download}</span></a>
<button type="button" class="tool text pp-float" title="${t.floatThat}">${icon("float", 18)}<span class="pp-word">${t.float}</span></button>
<button type="button" class="tool text pp-float pp-back" title="${t.putThatBack}">${icon("dock", 18)}<span class="pp-word">${t.putBack}</span></button>
<button type="button" class="tool pp-close" aria-label="${t.close}" title="${t.close}">${icon("close", 18)}</button>
</div><iframe class="pp-frame" sandbox="${SANDBOX_FLAGS}" title="${t.paper}"></iframe><div class="pp-note" role="status" hidden></div></section></template>`;
}
