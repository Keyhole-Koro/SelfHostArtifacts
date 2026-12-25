/** What is to be read in the place of a page's file that is not to be had, by whoever has opened it. */
import type { Refusal } from "../core/refusal.ts";
import { html, raw } from "../ui/html.ts";
import { inLanguages, type Lang } from "../ui/lang.ts";
import { title } from "../ui/parts.ts";
import type { Refused } from "../ui/refused.ts";
import { frameDocument } from "./document.ts";
import style from "./refused.css?style";

/** What serve.ts says beside the words of a refusal: the file that was asked for, or where the page itself is. */
interface About {
  file?: string;
  page?: string;
}

/** By the codes of serve.ts */
const WORDS = inLanguages<Refused<About>>({
  en: {
    ran_out: "This address was good for ten minutes.",
    link_ended: "This public link was turned off or has expired.",
    page_gone: "This page was deleted.",
    version_gone: "This version no longer exists.",
    no_file: ({ file }) => `This page has no file ${file}.`,
    bad_path: "This page has no such file.",
    bytes_missing: "The site has lost this file.",
  },
  ja: {
    ran_out: "このアドレスで開けるのは 10 分間だけです。",
    link_ended: "この公開リンクは、オフにされたか、期限が切れています。",
    page_gone: "このページは削除されました。",
    version_gone: "この版はもうありません。",
    no_file: ({ file }) => `このページに ${file} というファイルはありません。`,
    bad_path: "このページに、そのファイルはありません。",
    bytes_missing: "このファイルは、サイトから失われています。",
  },
});
const OPEN = inLanguages({ en: { again: "Open the page again" }, ja: { again: "ページを開き直す" } });

export function refusedHtml({ code, message, extra }: Refusal, lang: Lang, isInFrame: boolean): string {
  const about = extra as About;
  const known = WORDS[lang][code] ?? message;
  const says = typeof known === "string" ? known : known(about);
  // The screen around the frame knows the address that is good now, and opens it at once.
  const isLate = isInFrame && code === "ran_out";
  const again = !isInFrame && about.page && html`<br><a href="${about.page}">${OPEN[lang].again}</a>`;
  return frameDocument({
    lang,
    title: says,
    head: html`<style>${raw(style)}</style>`,
    body: html`<p${isLate && raw(' class="late"')}>${title(says)}${again}</p>${
      isLate && html`<script>parent.postMessage({ type: "artifact:ran-out" }, "*");</script>`
    }`,
  });
}
