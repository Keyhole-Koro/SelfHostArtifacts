/** Fills a paper with what it shows, and keeps a page's files within reach for as long as it is open. */

import { pathOfPage } from "../../render/links.ts";
import { find } from "../dom.browser.ts";
import { viewOf } from "./draw.browser.ts";
import type { PageItem, PdfItem } from "./items.ts";
import type { Paper } from "./state.ts";
import { area, papers } from "./viewer.browser.ts";

/** Done when it is known what the paper shows, and its title, or that there is nothing to show. */
export async function load(paper: Paper): Promise<void> {
  if ("pdf" in paper.item) loadPdf(paper, paper.item);
  else await loadPage(paper, paper.item);
}

/** A PDF is shown by a screen of ours that is among the files of the page. */
function loadPdf(paper: Paper, { pdf, source, page }: PdfItem): void {
  const { section, frame } = viewOf(paper);
  const file = encodeURIComponent(pdf);
  const download = find<HTMLAnchorElement>(".pp-download", section);
  download.href = `/a/${source.id}/file?v=${source.version}&path=${file}`;
  download.download = paper.title;
  download.hidden = false;
  frame.src = `${source.base}!artifact/pdf.html#file=${file}${page ? `&page=${page}` : ""}`;
}

/** What the server answers for a page that is to be shown. */
interface Shown {
  src: string;
  title: string;
  version: number;
  exp: number;
}
async function loadPage(paper: Paper, item: PageItem): Promise<void> {
  const { section, frame, note } = viewOf(paper);
  note.textContent = "Opening…";
  note.hidden = false;
  const version = item.version ? `&v=${item.version}` : "";
  const answer = await fetch(`/a/${item.page}/token?lease=1${version}`).catch(() => undefined);
  const shown: Shown | undefined = answer?.ok ? await answer.json().catch(() => undefined) : undefined;
  if (!papers.has(paper)) return;
  // Nothing but an address of the pages' files gets into a frame.
  const token = /^\/c\/([^/]+)\//.exec(shown?.src ?? "")?.[1];
  if (!shown || !token) {
    papers.rename(paper, "Page");
    note.textContent =
      answer?.status === 404
        ? "This page does not exist, or you cannot see it."
        : "This page could not be opened. Try again.";
    return;
  }
  papers.rename(paper, shown.title);
  paper.source = { id: item.page, version: shown.version, base: `/c/${token}/` };
  leases.set(paper, { url: `/a/${item.page}/lease`, token, exp: shown.exp, asking: false });
  const link = find<HTMLAnchorElement>(".pp-open", section);
  link.href = pathOfPage(item);
  link.hidden = false;
  note.hidden = true;
  frame.src = shown.src + item.hash;
}

/** The address of a page's files runs out (at `exp`, in seconds) unless the server hears that the page is still open. */
const leases = new WeakMap<Paper, { url: string; token: string; exp: number; asking: boolean }>();
async function renewLeases(): Promise<void> {
  for (const paper of papers.all) {
    const lease = leases.get(paper);
    // One can have closed while the server was asked about another.
    if (!lease || lease.asking || !papers.has(paper) || Date.now() / 1000 < lease.exp - 120) continue;
    lease.asking = true;
    try {
      const answer = await fetch(lease.url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf": area.dataset.csrf ?? "" },
        body: JSON.stringify({ token: lease.token }),
      });
      if (answer.ok) lease.exp = ((await answer.json()) as Pick<Shown, "exp">).exp;
    } catch {} // The next minute, or the reader's return, brings another try.
    lease.asking = false;
  }
}
// A window in the background gets few timers or none, and what has run out meanwhile is asked for when the reader is back.
setInterval(renewLeases, 60_000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") void renewLeases();
});
window.addEventListener("focus", () => void renewLeases());
