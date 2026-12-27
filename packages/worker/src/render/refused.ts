/** What is to be read in the place of a page's file that is not to be had, by whoever has opened it. */
import type { Refusal } from "../core/refusal.ts";
import { MOVED_WORDS } from "../site/moved-words.ts";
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
    ran_out: "このアドレスで開けるのは10分間だけです。",
    link_ended: "この公開リンクは、オフにされたか、期限が切れています。",
    page_gone: "このページは削除されました。",
    version_gone: "この版はもうありません。",
    no_file: ({ file }) => `このページに${file}というファイルはありません。`,
    bad_path: "このページに、そのファイルはありません。",
    bytes_missing: "このファイルは、サイトから失われています。",
  },
});
/** What helps when the address has run out: in a tab of its own, and in the frame of a screen that got no other address. */
const RAN_OUT = inLanguages({
  en: { again: "Open the page again", inFrame: "The page could not be opened. Reload the screen to try again." },
  ja: { again: "ページを開き直す", inFrame: "ページを開けませんでした。画面を読み込み直してください。" },
});

export function refusedHtml({ code, message, extra }: Refusal, lang: Lang, isInFrame: boolean): string {
  const about = extra as About;
  const t = RAN_OUT[lang];
  // The screen around the frame asks for an address that is good, and opens it at once.
  const isLate = isInFrame && code === "ran_out";
  const known = isLate ? t.inFrame : (WORDS[lang][code] ?? message);
  const says = typeof known === "string" ? known : known(about);
  const again = !isInFrame && about.page && html`<br><a href="${about.page}">${t.again}</a>`;
  return frameDocument({
    lang,
    title: says,
    head: html`<style>${raw(style)}</style>`,
    body: html`<p${isLate && raw(' class="late"')}>${title(says)}${again}</p>${
      isLate && html`<script>parent.postMessage({ type: "artifact:ran-out" }, "*");</script>`
    }`,
  });
}

/** In a frame of a tab that was open when the site moved, for what the frame asks now. `there` is the same at the new address. */
export const movedInFrame = (lang: Lang, host: string, there: string): string =>
  frameDocument({
    lang,
    title: MOVED_WORDS[lang].inFrame(host),
    head: html`<style>${raw(style)}</style>`,
    body: html`<p>${title(MOVED_WORDS[lang].inFrame(host))}<br><a href="${there}" target="_blank" rel="noopener">${MOVED_WORDS[lang].openFile}</a></p>`,
  });
