/** What opens under some of the tools: a field that finds pages, the link that one is in, and what can be put in. */
import type { EditorView } from "prosemirror-view";
import { all, find, isConverting, make } from "../../../ui/dom.browser.ts";
import type { Lang } from "../../../ui/lang.ts";
import { reach } from "../../../ui/reach.browser.ts";
import { EDIT_WORDS } from "../words.ts";
import { linkAt, putMacro, setLink } from "./commands.ts";
import type { Files } from "./files.browser.ts";
import { typedAddress } from "./links.ts";

const t = EDIT_WORDS[document.documentElement.lang as Lang];

/** So long after the last key it is looked for. */
const PAUSE = 180;

/** What a link can lead to. */
interface Goal {
  href: string;
  /** What it is called, in the list and in the text. */
  title: string;
  /** Where it is, when that is somewhere else than this page. */
  project?: string | null | undefined;
}

/** A field that finds pages by their names. The list under it is gone through with the keys, too. */
class Finder {
  readonly field: HTMLInputElement;
  readonly #list: HTMLElement;
  readonly #ask: string;
  readonly #choose: (goal: Goal) => void;
  readonly #takesAddresses: boolean;
  /** The address that they have written themselves, and the pages that fit their words. */
  #own: Goal | undefined;
  #found: Goal[] = [];
  #chosen = 0;
  #waiting: ReturnType<typeof setTimeout> | undefined;
  /** What stands there was found for the words before these. */
  #isOld = false;
  /** Whoever has pressed Enter before the answer to their words has come gets the first of it. */
  #isAwaited = false;
  /** Of two answers, the one to the older question may come later. */
  #asked = 0;

  constructor(field: HTMLInputElement, ask: string, choose: (goal: Goal) => void, takesAddresses: boolean) {
    this.field = field;
    this.#list = document.getElementById(field.getAttribute("aria-controls")!)!;
    this.#ask = ask;
    this.#choose = choose;
    this.#takesAddresses = takesAddresses;
    field.addEventListener("input", () => {
      clearTimeout(this.#waiting);
      this.#waiting = setTimeout(() => this.#look(), PAUSE);
      this.#asked++; // An answer that is on its way is none to these words.
      [this.#isOld, this.#isAwaited] = [true, false];
      this.#show(this.#found);
    });
    field.addEventListener("keydown", (event) => this.#pressed(event));
  }

  /** Begins anew, with the pages that have changed last. */
  open(): void {
    this.field.value = "";
    [this.#isOld, this.#isAwaited] = [true, false];
    this.#show([]);
    void this.#look();
  }

  async #look(): Promise<void> {
    const asked = ++this.#asked;
    const answer = await reach(`${this.#ask}q=${encodeURIComponent(this.field.value.trim())}`);
    if (asked !== this.#asked || !answer?.ok || !answer.text.startsWith("{")) return;
    const { pages } = JSON.parse(answer.text) as { pages: (Pick<Goal, "title" | "project"> & { id: string })[] };
    this.#isOld = false;
    this.#show(pages.map(({ id, title, project }) => ({ href: `/a/${id}`, title, project })));
    const [first] = this.#goals;
    if (this.#isAwaited && first && document.activeElement === this.field) this.#choose(first);
  }

  #show(found: Goal[]): void {
    this.#found = found;
    const title = this.field.value.trim();
    const href = this.#takesAddresses && typedAddress(title);
    this.#own = href ? { href, title } : undefined;
    this.#chosen = 0;
    this.#draw();
  }
  get #goals(): Goal[] {
    return this.#own ? [this.#own, ...this.#found] : this.#found;
  }

  #draw(): void {
    const { id } = this.#list;
    const items = this.#goals.map((goal, i) => {
      const { title, project } = goal;
      const item = make("li", { id: `${id}-${i}`, role: "option", ariaSelected: String(i === this.#chosen) }, title);
      if (project) item.append(make("small", {}, project));
      item.addEventListener("click", () => this.#choose(goal));
      return item;
    });
    if (!items.length && !this.#isOld && this.field.value.trim())
      items.push(make("li", { role: "option", ariaDisabled: "true", className: "soft" }, t.noPages));
    this.#list.replaceChildren(...items);
    this.field.ariaExpanded = String(items.length > 0);
    if (this.#goals.length) this.field.setAttribute("aria-activedescendant", `${id}-${this.#chosen}`);
    else this.field.removeAttribute("aria-activedescendant");
    this.#list.children[this.#chosen]?.scrollIntoView({ block: "nearest" });
  }

  #pressed(event: KeyboardEvent): void {
    if (isConverting(event)) return;
    const { length } = this.#goals;
    const by = { ArrowDown: 1, ArrowUp: length - 1 }[event.key];
    if (by && length) {
      this.#chosen = (this.#chosen + by) % length;
      this.#draw();
    } else if (event.key === "Enter") {
      // It sends no form, also while there is nothing to choose.
      const goal = this.#goals[this.#chosen];
      if (this.#isOld && !this.#own && !this.#chosen) this.#isAwaited = true;
      else if (goal) this.#choose(goal);
    } else return;
    event.preventDefault();
  }
}

export interface Cards {
  view: EditorView;
  files: Files;
  page: string;
  /** What the pages are called whose text this one shows. */
  titles: Map<string, string>;
  /** Closes the card, and goes on in the text. */
  close(): void;
}

/** The link that one is in, and the field for a new one. */
export function linkCard(card: HTMLElement, { view, files, page, close }: Cards): () => void {
  const now = find(".in-link", card);
  const finder = new Finder(
    find<HTMLInputElement>("#link-to", card),
    `/a/${page}/links?`,
    ({ href, title }) => {
      setLink(href, title)(view.state, view.dispatch);
      close();
    },
    true,
  );
  return () => {
    const link = linkAt(view.state)?.mark.attrs;
    now.hidden = !link;
    if (link) {
      find("p", now).textContent = link["href"];
      const [open, url] = [find<HTMLAnchorElement>("a", now), files.linkTo(link["href"])];
      open.hidden = !url;
      open.href = url ?? "";
    }
    finder.open();
    finder.field.focus();
  };
}

/** What can be put in, step by step: some of it asks which one. */
export function thingsCard(card: HTMLElement, { view, page, titles, close }: Cards): (step?: string) => void {
  const finder = new Finder(
    find<HTMLInputElement>("#include-page", card),
    `/a/${page}/links?show=1&`,
    ({ href, title }) => {
      titles.set(href.slice("/a/".length), title);
      putMacro(`{{include ${href}}}`)(view.state, view.dispatch);
      close();
    },
    false,
  );
  return (step = "first") => {
    for (const one of all("[data-step]", card)) one.hidden = one.dataset["step"] !== step;
    if (step === "include") {
      finder.open();
      finder.field.focus();
    }
  };
}
