/**
 * The files of a page in HTML, to write in them, and beside them the page as it becomes with that. One sees one file at a
 * time. The others keep what is written in them, their steps back, and the place where one was.
 */
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { indentOnInput } from "@codemirror/language";
import { EditorState, type Extension, type StateEffect, type TransactionSpec } from "@codemirror/state";
import { drawSelection, EditorView, keymap, lineNumbers, type ViewUpdate } from "@codemirror/view";
import type { Part } from "../../../core/merge.ts";
import type { Place, Pressed } from "../../../render/preview/pressed.ts";
import { pressedAt, writtenAt } from "../../../render/preview/written-at.ts";
import { find, make } from "../../../ui/dom.browser.ts";
import { say } from "../../../ui/frame/toast.browser.ts";
import { keep, kept } from "../../../ui/kept.browser.ts";
import type { Lang } from "../../../ui/lang.ts";
import { type Answer, isSignedOut, reach } from "../../../ui/reach.browser.ts";
import { drawSides } from "../clash.browser.ts";
import type { Draft } from "../drafts.browser.ts";
import type { Clash, Editor, Saved, Sheet } from "../editor.browser.ts";
import { withLater } from "../later.ts";
import { EDIT_WORDS } from "../words.ts";
import { OpenFiles, toSave, type Written, withBase, withText } from "./files.ts";
import { finding } from "./find.browser.ts";
import { Halves, type View } from "./halves.browser.ts";
import { lookOf } from "./look.ts";
import { Preview } from "./preview.browser.ts";
import { Tools } from "./tools.browser.ts";

const t = EDIT_WORDS[document.documentElement.lang as Lang];

/** Under this name the browser keeps that somebody knows what a press in the page does. */
const KNOWS = "editor:pressed";

interface Body {
  files: Record<string, Written>;
  /** The one that they saw last. */
  open: string;
}

export class CodeSheet implements Sheet<Body> {
  readonly #editor: Editor;
  readonly #form: HTMLFormElement;
  readonly #files: OpenFiles;
  readonly #code: HTMLElement;
  readonly #view: EditorView;
  readonly #tools: Tools;
  readonly #preview: Preview;
  readonly #halves: Halves;
  /** How far each file was scrolled when one left it. */
  readonly #places = new Map<string, StateEffect<unknown>>();
  /** The file that one sees, */
  #path: string;
  /** and the page beside it: the last one of them that was opened. */
  #page: string;
  /** The file that was asked for last. Only that is shown, whatever else comes. */
  #wanted: string;
  /** What went to the site last, and the version that it went back to. */
  #sent: { files: Record<string, Written>; base: number } = { files: {}, base: 0 };
  /** Both sides of what others have changed too, while somebody chooses. */
  #sides: HTMLElement | undefined;

  constructor(editor: Editor) {
    const { box, over } = editor;
    const { file, entry, version } = box.dataset as { file: string; entry: string; version: string };
    this.#editor = editor;
    this.#form = box.closest("form")!;
    const field = find<HTMLTextAreaElement>("textarea[name=source]", this.#form);
    field.classList.remove("late");
    this.#files = new OpenFiles(Number(version), (path, text) => this.#extensions(path, text));
    this.#files.came(file, field.defaultValue, "wideEnds" in box.dataset);
    this.#path = this.#wanted = file;
    this.#page = isPage(file) ? file : entry;

    this.#view = new EditorView({ state: this.#files.state(file)! });
    this.#code = make("div", { className: "source" }, this.#view.dom);
    const pressed = (where: Pressed) => void this.#goTo(where);
    this.#preview = new Preview(box, { look: () => this.#look(), pressed }, over);
    box.append(this.#code, this.#preview.element);
    const line = find(".tools", this.#form);
    this.#tools = new Tools(
      line,
      {
        view: this.#view,
        open: (path) => void this.#open(path),
        isChanged: (path) => this.#files.isChanged(path),
        turn: (view) => this.#halves.turn(view),
        showCode: () => this.#showCode(),
      },
      over,
    );
    this.#halves = new Halves(box, line, (view) => this.#turned(view), over);
    if (this.#page !== file) void this.#ask(this.#page);
  }

  #extensions(path: string, text: string): Extension {
    const toTools = () => {
      this.#tools.focus();
      return true;
    };
    return [
      lineNumbers(),
      history(),
      // What is selected stays in sight while the focus is somewhere else.
      drawSelection(),
      indentOnInput(),
      EditorView.lineWrapping,
      EditorState.tabSize.of(2),
      EditorState.phrases.of(t.phrases),
      lookOf(path, text),
      keymap.of([
        { key: "Escape", run: () => this.#tools.shut() },
        { key: "Alt-F10", run: toTools },
      ]),
      finding(find<HTMLTemplateElement>("[data-finding]", this.#form)),
      keymap.of([...historyKeymap, ...defaultKeymap, indentWithTab]),
      EditorView.contentAttributes.of({ "aria-label": t.textOf(path) }),
      EditorView.updateListener.of((update) => this.#updated(update)),
    ];
  }

  #updated({ state, docChanged, selectionSet }: ViewUpdate): void {
    this.#files.note(this.#path, state);
    this.#tools.update();
    if (docChanged) this.#changed();
    else if (selectionSet) this.#editor.moved();
  }
  /** Something in the files is another one now. */
  #changed(): void {
    this.#editor.changed();
    this.#preview.changed();
  }

  // --- Which file ---

  async #open(path: string): Promise<void> {
    this.#wanted = path;
    const isThere = !!this.#files.state(path) || (await this.#ask(path));
    if (this.#wanted !== path || this.#editor.over.aborted) return;
    const again = { says: t.again, does: () => this.#open(path) };
    this.#editor.say("files", isThere ? undefined : { words: t.notOpened(path), act: again });
    if (!isThere) return;
    this.#show(path);
    // Whoever looks at the page alone goes on to look at another one. Of all else there is only the code.
    if (!isPage(path)) this.#showCode();
  }

  /** Asks the site for a file, as it was when the page was opened. */
  async #ask(path: string): Promise<boolean> {
    const query = new URLSearchParams({ v: String(this.#files.version), path });
    const answer = await reach(`/a/${this.#editor.page}/files?${query}`, {});
    if (!answer?.ok || isSignedOut(answer)) return false;
    this.#files.came(path, (JSON.parse(answer.text) as { text: string }).text);
    this.#tools.update();
    if (path === this.#page) this.#preview.changed(true);
    return true;
  }

  #show(path: string): void {
    if (!this.#code.hidden) this.#places.set(this.#path, this.#view.scrollSnapshot());
    this.#path = this.#wanted = path;
    if (isPage(path)) this.#page = path;
    this.#view.setState(this.#files.state(path)!);
    const place = this.#places.get(path);
    if (place) this.#view.dispatch({ effects: place });
    this.#tools.name(path);
    this.#tools.update();
    this.#preview.changed(true);
    // Whoever loads the screen again, or comes back to it, sees the same file.
    const { entry } = this.#editor.box.dataset;
    const address = path === entry ? location.pathname : `?${new URLSearchParams({ file: path })}`;
    window.history.replaceState(window.history.state, "", address);
  }

  // --- The code, and the page beside it ---

  /** The page as it is with all that is written. It begins with one file, and takes others that have been changed. */
  #look() {
    const page = this.#files.state(this.#page)?.doc.toString();
    if (page === undefined) return undefined;
    const changed = Object.entries(this.#files.written).map(([path, { text }]) => [path, text]);
    return { page: this.#page, texts: { ...Object.fromEntries(changed), [this.#page]: page } };
  }

  #turned(view: View): void {
    // While one says what stays, neither is there.
    if (this.#sides) return;
    this.#code.hidden = view === "page";
    this.#preview.show(view !== "code");
    this.#editor.say("hint", view === "code" || kept(KNOWS) ? undefined : { words: t.pressThere });
  }
  #showCode(): void {
    if (this.#halves.view === "page") this.#halves.turn("both");
  }

  /** Leads to where the words are written that somebody has pressed in the page. */
  #goTo(pressed: Pressed): void {
    const path = this.#page;
    const place = writtenAt(this.#files.state(path)!.doc.toString(), pressed);
    if (!place) {
      say(t.notWritten);
      return;
    }
    keep(KNOWS, "yes");
    this.#editor.say("hint");
    if (path !== this.#path) this.#show(path);
    this.#showCode();
    this.#view.dispatch({
      selection: { anchor: place.from, head: place.to },
      effects: EditorView.scrollIntoView(place.at, { y: "center" }),
    });
    // Elsewhere that would bring up the keyboard, while one still looks where that is.
    if (matchMedia("(pointer: fine)").matches) this.#view.focus();
  }

  focus(): void {
    if (this.#sides) this.#sides.focus();
    else this.#view.focus();
  }

  // --- Where one is in it ---

  /** The words that the page shows of what is written at the caret. Other files than the page have none of its words. */
  place(): Place | undefined {
    if (!this.#code.isConnected || this.#code.hidden || this.#sides || this.#path !== this.#page) return undefined;
    const { head } = this.#view.state.selection.main;
    const words = pressedAt(this.#view.state.doc.toString(), head);
    const { top, height } = this.#view.scrollDOM.getBoundingClientRect();
    const caret = this.#view.coordsAtPos(head);
    const isInSight = caret && caret.top >= top && caret.bottom <= top + height;
    return words && { ...words, above: Math.round(isInSight ? caret.top - top : height / 3) };
  }

  /** Goes to where these words are written, and shows them as far below the upper edge as they were. */
  goTo(place: Place): void {
    const at = this.#path === this.#page ? writtenAt(this.#view.state.doc.toString(), place)?.at : undefined;
    if (at === undefined) return;
    const yMargin = Math.max(0, Math.min(place.above, this.#view.scrollDOM.clientHeight / 2));
    this.#view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "start", yMargin }) });
  }

  // --- What is written ---

  get base(): number {
    return this.#files.base;
  }
  get written(): Body | undefined {
    const files = this.#files.written;
    return Object.keys(files).length ? { files, open: this.#path } : undefined;
  }

  takeUp({ body }: Draft<Body>): void {
    // A page can have been one in Markdown then.
    if (!body?.files) return;
    for (const [path, written] of Object.entries(body.files)) {
      this.#files.takeUp(path, written);
      // What the page has there says whether that is still another one.
      if (!this.#files.isKnown(path)) void this.#ask(path);
    }
    this.#show(this.#path);
    // An address can ask for a file. Else they go on in the one that they saw last.
    if (!location.search && this.#tools.paths.includes(body.open)) void this.#open(body.open);
  }

  drop(): () => void {
    const path = this.#path;
    const undo = this.#files.drop();
    // What the page has of a file from before may not be known yet. What the screen came with is.
    this.#show(this.#files.state(path) ? path : this.#editor.box.dataset["file"]!);
    this.#editor.say("files");
    return () => {
      undo();
      this.#show(path);
    };
  }

  /** Puts another text into a file, which goes back to another version with that. One can undo it. */
  #put(path: string, text: string, base: number): void {
    this.#step(path, withText(this.#files.state(path)!, text, base));
    this.#changed();
  }
  #step(path: string, step: TransactionSpec): void {
    if (path === this.#path) this.#view.dispatch(step);
    else this.#files.note(path, this.#files.state(path)!.update(step).state);
  }

  // --- Saving ---

  save(about: object): Promise<Answer | undefined> {
    const { base, written } = this;
    this.#sent = { files: written?.files ?? {}, base };
    return this.#editor.send({ ...about, ...(written && toSave(written.files, base)) });
  }

  saved({ version, merged, files = {} }: Saved): void {
    for (const about of ["clash", "files"] as const) this.#editor.say(about);
    for (const [path, sent] of Object.entries(this.#sent.files)) {
      const text = (files[path] ?? sent.text).replace(/\r\n?/g, "\n");
      const stands = this.#files.state(path)!.doc.toString();
      const now = withLater(sent.text, stands, text);
      // What was written while it was on its way is in the lines that others have changed: the next save lets one choose.
      if (now === undefined) continue;
      if (now !== stands) this.#put(path, now, version);
      // The text is the same, so there is no step to take back: whoever goes back from here saves what stands there then.
      else this.#step(path, withBase(version));
      this.#files.saved(path, text, version);
    }
    if (!merged) for (const path of this.#files.movedOn(this.#sent.base, version)) this.#step(path, withBase(version));
    this.#tools.update();
  }

  hasGoneOn(): boolean {
    return JSON.stringify(this.#files.written) !== JSON.stringify(this.#sent.files);
  }

  // --- Others have changed the same ---

  clash({ parts, merged_files, conflicts = 1, current_version: base, by }: Clash): boolean {
    if (!parts || !merged_files) return false;
    const merged = merged_files as Record<string, string>;
    const texts = Object.entries(parts as Record<string, Part[]>).map(([path, all]) => ({ path, parts: all }));
    this.#sides = drawSides(texts, t.clash(conflicts, base, by), by, (chosen) => {
      this.#sides?.remove();
      this.#sides = undefined;
      const settled = texts.map(({ path }, i): [string, string] => [path, chosen[i]!]);
      for (const [path, text] of Object.entries({ ...merged, ...Object.fromEntries(settled) }))
        this.#put(path, text, base);
      if (!texts.some(({ path }) => path === this.#path)) this.#show(texts[0]!.path);
      this.#turned(this.#halves.view);
      this.#editor.say("clash", { words: t.taken });
      this.focus();
    });
    this.#code.hidden = true;
    this.#preview.show(false);
    this.#editor.say("hint");
    this.#editor.box.append(this.#sides);
    this.focus();
    return true;
  }
  isChoosing(): boolean {
    if (!this.#sides) return false;
    find<HTMLButtonElement>(":scope > .btn", this.#sides).click();
    return true;
  }

  end(): void {
    this.#view.destroy();
  }
}

const isPage = (path: string): boolean => /\.html?$/i.test(path);
