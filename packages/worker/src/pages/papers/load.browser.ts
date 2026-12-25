/** Fills a paper with what it shows. */
import { tokenIn } from "../../render/frame/line.browser.ts";
import { pathOfPage } from "../../render/links.ts";
import { find, make } from "../../ui/dom.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { isSignedOut, reach } from "../../ui/reach.browser.ts";
import { keepOpen } from "../script/lease.browser.ts";
import type { Desk } from "./desk.browser.ts";
import type { PageItem, PdfItem } from "./items.ts";
import type { Paper } from "./state.ts";
import { PAPER_WORDS } from "./words.ts";

const t = PAPER_WORDS[document.documentElement.lang as Lang];

/** Done when it is known what the paper shows, and its title, or that there is nothing to show. */
export async function load(desk: Desk, paper: Paper): Promise<void> {
  if ("pdf" in paper.item) loadPdf(desk, paper, paper.item);
  else await loadPage(desk, paper, paper.item);
}

/** A PDF is shown by a screen of ours that is among the files of the page. */
function loadPdf(desk: Desk, paper: Paper, { pdf, source, page }: PdfItem): void {
  const { section, frame, over } = desk.viewOf(paper);
  const file = encodeURIComponent(pdf);
  const download = find<HTMLAnchorElement>(".pp-download", section);
  download.href = `/a/${source.id}/file?v=${source.version}&path=${file}`;
  download.download = paper.title;
  download.hidden = false;
  frame.src = `${source.base}!artifact/pdf.html#file=${file}${page ? `&page=${page}` : ""}`;
  keepOpen(frame, source.id, tokenIn(source.base), over.signal);
}

/** What the server answers for a page that is to be shown. */
interface Shown {
  src: string;
  title: string;
  version: number;
}
async function loadPage(desk: Desk, paper: Paper, item: PageItem): Promise<void> {
  const { section, frame, note, over } = desk.viewOf(paper);
  const say = (...what: (Node | string)[]) => {
    note.replaceChildren(...what);
    note.hidden = !what.length;
  };
  say(t.opening);
  const address = `/a/${item.page}/token?lease=1${item.version ? `&v=${item.version}` : ""}`;
  const answer = await reach(address, { headers: { accept: "application/json" } });
  if (over.signal.aborted) return;
  if (!answer?.ok || isSignedOut(answer)) {
    desk.papers.rename(paper, t.page);
    if (answer?.status === 404) return say(t.noSuchPage);
    const again = make("button", { type: "button", className: "btn" }, t.tryAgain);
    again.addEventListener("click", async () => {
      await loadPage(desk, paper, item);
      desk.drawSoon();
    });
    return say(make("p", {}, answer && isSignedOut(answer) ? t.signedOut : t.notOpened), again);
  }
  const { src, title, version } = JSON.parse(answer.text) as Shown;
  const token = tokenIn(src);
  desk.papers.rename(paper, title);
  paper.source = { id: item.page, version, base: `/c/${token}/` };
  const link = find<HTMLAnchorElement>(".pp-open", section);
  link.href = pathOfPage(item);
  link.hidden = false;
  say();
  frame.src = src + item.hash;
  keepOpen(frame, item.page, token, over.signal);
}
