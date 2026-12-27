import { SANDBOX_FLAGS } from "../../render/content.ts";
import { attributes, type Html, html } from "../../ui/html.ts";

interface Staged {
  /** The address of its screen, below which it is opened for longer. */
  at: string;
  page: { id: string; title: string };
  version: number;
  /** An address of its files, for whoever reads it and for a while. */
  src: string;
  /** What else the script of the screen has to know. */
  more?: Parameters<typeof attributes>[0];
}

/**
 * Where the script opens a page in a frame, which no answer of ours touches again. What the frame is for stands at its
 * place, so that the script notices when that changes, as when somebody else saves the page (pages/script/).
 */
export function stage({ at, page, version, src, more = {} }: Staged): Html {
  const about = attributes({
    "data-own": true,
    "data-at": at,
    "data-page": page.id,
    "data-title": page.title,
    "data-src": src,
    "data-sandbox": SANDBOX_FLAGS,
    "data-version": version,
    ...more,
  });
  const frame = html`<iframe src="${src}" sandbox="${SANDBOX_FLAGS}" title="${page.title}"></iframe>`;
  return html`<div class="stage"${about}></div><noscript>${frame}</noscript>`;
}
