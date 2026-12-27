/** What opens under some of the tools: a field that finds pages, the link that one is in, and what can be put in. */
import type { EditorView } from "prosemirror-view";
import { all, find, isConverting, make } from "../../../ui/dom.browser.ts";
import { SCRIPT_WORDS } from "../../../ui/frame/words.ts";
import type { Lang } from "../../../ui/lang.ts";
import { type Answer, isSignedOut, reach } from "../../../ui/reach.browser.ts";
import { refusalWords } from "../../../ui/refusal-words.ts";
import { EDIT_WORDS } from "../words.ts";
import { linkAt, putMacro, setLink } from "./commands.ts";
import type { Files } from "./files.browser.ts";
import { typedAddress } from "./links.ts";

const lang = document.documentElement.lang as Lang;
const t = EDIT_WORDS[lang];

/** So long after the last key it is looked for. */
const PAUSE = 180;
/** An answer that takes no longer than this needs no words. */
const SHORT = 400;

/** Why the site has offered no pages. */
function whyNot(answer: Answer | undefined): string {
  if (!answer) return SCRIPT_WORDS[lang].unreachable;
  return isSignedOut(answer) ? t.signedOutHere : refusalWords(answer.status, answer.text, lang, answer.refused);
}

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
  /** The one that Enter takes. None, while nothing is written and the arrows have not led to one. */
  #chosen = -1;
  #waiting: ReturnType<typeof setTimeout> | undefined;
  /** What stands there was found for the words before these. */
  #isOld = false;
  /** Whoever has pressed Enter before the answer to their words has come gets the first of it. */
  #isAwaited = false;
  /** The answer takes long, or there was none: then why. */
  #isLate = false;
  #late: ReturnType<typeof setTimeout> | undefined;
  #failed: string | undefined;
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
      [this.#isOld, this.#isAwaited, this.#failed] = [true, false, undefined];
      this.#show(this.#found);
    });
    field.addEventListener("keydown", (event) => this.#pressed(event));
  }

  /** Begins anew, with the pages that have changed last. */
  open(): void {
    this.field.value = "";
    [this.#isOld, this.#isAwaited, this.#isLate, this.#failed] = [true, false, false, undefined];
    this.#show([]);
    void this.#look();
  }

  async #look(): Promise<void> {
    const asked = ++this.#asked;
    clearTimeout(this.#late);
    this.#late = setTimeout(() => {
      this.#isLate = true;
      this.#draw();
    }, SHORT);
    const answer = await reach(`${this.#ask}q=${encodeURIComponent(this.field.value.trim())}`);
    if (asked !== this.#asked) return;
    clearTimeout(this.#late);
    [this.#isOld, this.#isLate] = [false, false];
    if (!answer?.ok || isSignedOut(answer) || !answer.text.startsWith("{")) {
      [this.#failed, this.#isAwaited] = [whyNot(answer), false];
      return this.#show([]);
    }
    const { pages } = JSON.parse(answer.text) as { pages: (Pick<Goal, "title" | "project"> & { id: string })[] };
    this.#show(pages.map(({ id, title, project }) => ({ href: `/a/${id}`, title, project })));
    const [first] = this.#goals;
    if (this.#isAwaited && first && document.activeElement === this.field) this.#choose(first);
  }

  #show(found: Goal[]): void {
    this.#found = found;
    const title = this.field.value.trim();
    const href = this.#takesAddresses && typedAddress(title);
    this.#own = href ? { href, title } : undefined;
    // What fits their words best is taken by Enter. Without words nothing fits better than anything else.
    this.#chosen = title ? 0 : -1;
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
    // Why there is nothing to choose, or not yet.
    const isLooking = this.#isOld && (this.#isAwaited || (this.#isLate && !items.length));
    const isNone = !items.length && !this.#isOld && this.field.value.trim();
    const note = this.#failed ?? (isLooking ? t.looking : isNone ? t.noPages : undefined);
    if (note) items.push(make("li", { role: "option", ariaDisabled: "true", className: "soft" }, note));
    this.#list.replaceChildren(...items);
    this.field.ariaExpanded = String(items.length > 0);
    if (this.#goals[this.#chosen]) this.field.setAttribute("aria-activedescendant", `${id}-${this.#chosen}`);
    else this.field.removeAttribute("aria-activedescendant");
    this.#list.children[Math.max(this.#chosen, 0)]?.scrollIntoView({ block: "nearest" });
  }

  #pressed(event: KeyboardEvent): void {
    if (isConverting(event)) return;
    const { length } = this.#goals;
    const to = { ArrowDown: this.#chosen + 1, ArrowUp: (this.#chosen < 0 ? length : this.#chosen) - 1 }[event.key];
    if (to !== undefined && length) {
      this.#chosen = (to + length) % length;
      this.#draw();
    } else if (event.key === "Enter") {
      // It sends no form, also while there is nothing to choose.
      const goal = this.#goals[this.#chosen];
      if (this.#isOld && !this.#own && this.#chosen <= 0) this.#await();
      else if (goal) this.#choose(goal);
    } else return;
    event.preventDefault();
  }

  /** The words are theirs, and what the site finds for them first is taken. What stands there was found for others. */
  #await(): void {
    if (!this.field.value.trim()) return;
    this.#isAwaited = true;
    this.#show([]);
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
