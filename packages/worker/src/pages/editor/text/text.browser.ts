/**
 * The text of a page, to write in: as the page shows it, or as Markdown in a field. What nobody touches stays as it was
 * written, letter by letter (write.ts).
 */

import { MAX_FILE_BYTES } from "@rolltop/shared/pages";
import { closeHistory } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { type Command, EditorState, type Plugin, TextSelection, type Transaction } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import type { Part } from "../../../core/merge.ts";
import { pictureLink, pictureName, withoutKind } from "../../../core/pictures.ts";
import type { Place } from "../../../render/preview/pressed.ts";
import { find, make } from "../../../ui/dom.browser.ts";
import { say } from "../../../ui/frame/toast.browser.ts";
import { isJapanese, type Lang } from "../../../ui/lang.ts";
import { picturesIn } from "../../../ui/pictures.browser.ts";
import type { Answer } from "../../../ui/reach.browser.ts";
import { drawSides } from "../clash.browser.ts";
import type { Draft } from "../drafts.browser.ts";
import type { Clash, Editor, Saved, Sheet } from "../editor.browser.ts";
import { withLater } from "../later.ts";
import { withWideEnds } from "../line-ends.ts";
import { EDIT_WORDS } from "../words.ts";
import { AsWritten } from "./as-written.ts";
import { putPictures, takeOver } from "./commands.ts";
import { Files } from "./files.browser.ts";
import { pasting, pastingBlocks } from "./paste.browser.ts";
import { pathsPutIn } from "./picture-paths.ts";
import { Pictures } from "./pictures.browser.ts";
import { placeInMarkdown, placeInText, placeOf, placeToBegin, wordsAt } from "./place.ts";
import { read } from "./read.ts";
import { schema } from "./schema.ts";
import { Tools } from "./tools.browser.ts";
import { TYPING, tabStays } from "./typing.ts";
import { notes, presses, selected, views } from "./views.browser.ts";
import { write } from "./write.ts";

const t = EDIT_WORDS[document.documentElement.lang as Lang];
const { nodes } = schema;

const hasMouse = matchMedia("(pointer: fine)");

/** So far from an edge of what is seen the caret stays. */
const SCROLL_MARGIN = 24;

interface Body {
  markdown: string;
}

export class TextSheet implements Sheet<Body> {
  readonly #editor: Editor;
  readonly #form: HTMLFormElement;
  /** Here the text stands as Markdown: until this script has come, and for whoever wants it so. */
  readonly #field: HTMLTextAreaElement;
  readonly #toggle: HTMLButtonElement;
  readonly #view: EditorView;
  readonly #tools: Tools;
  readonly #asWritten = new AsWritten();
  readonly #pictures: Pictures;
  /** The text as the site has it, and its version. */
  #came: { markdown: string; base: number };
  /** The text as it went to the site last. */
  #sent = "";
  /** Both sides of what others have changed too, while somebody chooses. */
  #sides: HTMLElement | undefined;

  constructor(editor: Editor) {
    const { box, page, name, over } = editor;
    this.#editor = editor;
    this.#form = box.closest("form")!;
    this.#field = find<HTMLTextAreaElement>("textarea[name=markdown]", this.#form);
    this.#field.classList.remove("late");
    this.#toggle = find<HTMLButtonElement>("[data-markdown]", this.#form);
    this.#came = { markdown: this.#field.defaultValue, base: Number(box.dataset["version"]) };
    this.#pictures = new Pictures(page, name);
    const files = new Files(box.dataset, this.#pictures);
    const titles = new Map(Object.entries(JSON.parse(box.dataset["titles"]!) as Record<string, string>));
    const takePictures = (all: File[]) => void this.#takePictures(all);
    this.#view = new EditorView(box, {
      state: this.#begin([
        pasting({ asWritten: this.#asWritten, takePictures }),
        presses(files, () => this.#tools.open("kinds")),
        keymap({ "Mod-k": this.#toTools("link"), "Alt-F10": this.#toTools(), Escape: () => this.#tools.shut() }),
        notes,
        selected,
        ...TYPING,
        tabStays((hasStayed) => this.#editor.say("hint", hasStayed ? { words: t.tabStays } : undefined)),
        pastingBlocks,
      ]),
      nodeViews: views(files, titles),
      // The page shows its text like that (render/doc.ts).
      attributes: {
        class: "md doc",
        lang: isJapanese(this.#came.markdown) ? "ja" : "en",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": t.text,
      },
      scrollMargin: SCROLL_MARGIN,
      scrollThreshold: SCROLL_MARGIN,
      dispatchTransaction: (tr) => this.#change(tr),
    });
    this.#field.value = this.#came.markdown;
    const turn = () => this.#turn();
    this.#tools = new Tools(
      find(".tools", this.#form),
      { view: this.#view, files, page, titles, takePictures, turn },
      over,
    );
    this.#listen(over);
  }

  #begin(plugins: Plugin[]): EditorState {
    const state = EditorState.create({ schema, plugins });
    const { tr } = state;
    const isNew = this.#take(tr, this.#came.markdown, this.#came.base);
    // A page of which there is only the first version was just begun, from a template or by an agent.
    const isBegun = this.#came.base === 1;
    const at = isNew ? TextSelection.atEnd(tr.doc) : isBegun ? placeToBegin(tr.doc) : TextSelection.atStart(tr.doc);
    tr.setSelection(typeof at === "number" ? TextSelection.create(tr.doc, at) : at);
    // What is written behind “**Attendees:**” is not bold too.
    return state.apply(tr.setStoredMarks([]).setMeta("addToHistory", false));
  }

  /** Puts another text in the place of this one. Whether there is only a title in it: then one goes on below that. */
  #take(tr: Transaction, markdown: string, base = this.base): boolean {
    const { doc } = takeOver(tr, markdown, this.#asWritten).setDocAttribute("base", base);
    const isNew = doc.childCount === 1 && doc.firstChild!.type === nodes.heading;
    if (isNew) tr.insert(doc.content.size, nodes.paragraph.create());
    return isNew;
  }

  /** Opens one of their cards, or goes to where one was in their line. */
  #toTools(card?: string): Command {
    return () => {
      if (card) this.#tools.open(card);
      else this.#tools.focus();
      return true;
    };
  }

  #listen(signal: AbortSignal): void {
    // A tablet that is turned, or a window that gets lower, leaves the line in which one writes below its edge.
    const toCaret = () => {
      const field = this.#field;
      if (signal.aborted) return;
      if (this.#view.hasFocus()) this.#view.dispatch(this.#view.state.tr.scrollIntoView());
      if (document.activeElement !== field) return;
      const at = heightAt(field, field.selectionStart);
      if (
        at < field.scrollTop ||
        at > field.scrollTop + field.clientHeight - 2 * parseFloat(getComputedStyle(field).lineHeight)
      )
        field.scrollTop = at - field.clientHeight / 3;
    };
    // Once the screen has the height that is left of it (keyboard.browser.ts).
    const resized = () => requestAnimationFrame(toCaret);
    for (const sized of [window, window.visualViewport]) sized?.addEventListener("resize", resized, { signal });
    this.#field.addEventListener("input", () => this.#editor.changed(), { signal });
    // What is in sight is another part of it: that is where one is, when the caret is not.
    for (const scrolled of [this.#editor.box, this.#field])
      scrolled.addEventListener("scroll", () => this.#editor.moved(), { signal, passive: true });
    this.#field.addEventListener("select", () => this.#editor.moved(), { signal });
    this.#field.addEventListener(
      "paste",
      (event) => {
        const pictures = picturesIn(event.clipboardData);
        if (pictures.length) event.preventDefault();
        void this.#takePictures(pictures);
      },
      { signal },
    );
    // Beside the text, too: else the browser would open the file in place of this screen.
    this.#form.addEventListener("dragover", (event) => hasFiles(event) && event.preventDefault(), { signal });
    this.#form.addEventListener(
      "drop",
      (event) => {
        if (event.defaultPrevented || !hasFiles(event)) return;
        event.preventDefault();
        void this.#takePictures(picturesIn(event.dataTransfer));
      },
      { signal },
    );
  }

  #change(tr: Transaction): void {
    const { box } = this.#editor;
    const top = box.scrollTop;
    this.#view.updateState(this.#view.state.apply(tr));
    // A text that goes back to another version is drawn anew as a whole, and WebKit shows it from its top then.
    if (!tr.doc.sameMarkup(tr.before) && !tr.scrolledIntoView) box.scrollTop = top;
    this.#tools.update();
    if (tr.docChanged) this.#editor.changed();
    else if (tr.selectionSet) this.#editor.moved();
  }

  // --- Where one is in it ---

  /** The words at the caret, or, when that is out of sight, the first ones that are seen. */
  place(): Place | undefined {
    const { box } = this.#editor;
    if (!box.isConnected || this.#sides) return undefined;
    const field = this.#field;
    if (this.#isMarkdown) {
      const at = field.selectionStart;
      const words = wordsAt(read(field.value), placeInText(field.value, at));
      return words && { ...words, above: Math.round(heightAt(field, at) - field.scrollTop) };
    }
    const view = this.#view;
    const { top, left, height, width } = box.getBoundingClientRect();
    const { head } = view.state.selection;
    const caret = view.coordsAtPos(head);
    const first = view.posAtCoords({ left: left + width / 2, top: top + 8 })?.pos;
    const isInSight = caret.top >= top && caret.bottom <= top + height;
    const at = isInSight || first === undefined ? head : first;
    const words = wordsAt(view.state.doc, at);
    return words && { ...words, above: Math.round((at === head ? caret : view.coordsAtPos(at)).top - top) };
  }

  /** Goes to where these words are, and shows them as far below the upper edge as they were. */
  goTo(place: Place): void {
    const view = this.#view;
    const { box } = this.#editor;
    const at = this.#isMarkdown ? undefined : placeOf(view.state.doc, place);
    if (at === undefined) return;
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at))));
    const above = Math.min(place.above, box.clientHeight - 2 * SCROLL_MARGIN);
    box.scrollTop += view.coordsAtPos(at).top - box.getBoundingClientRect().top - above;
  }

  // --- What is written ---

  get #isMarkdown(): boolean {
    return this.#toggle.ariaPressed === "true";
  }
  get #markdown(): string {
    return this.#isMarkdown ? this.#field.value : write(this.#view.state.doc, this.#asWritten);
  }
  get base(): number {
    return this.#view.state.doc.attrs["base"];
  }
  get written(): Body | undefined {
    const markdown = this.#markdown;
    return markdown === this.#came.markdown && this.base === this.#came.base ? undefined : { markdown };
  }

  /** `isStep`: one can go back to what stood there before. */
  #putIn(markdown: string, base?: number, isStep = true): void {
    // It is a step of its own, however soon it comes after the last letter.
    const tr = closeHistory(this.#view.state.tr);
    this.#take(tr, markdown, base);
    this.#view.dispatch(tr.setMeta("addToHistory", isStep));
    this.#fill(markdown);
  }
  /** Whoever writes in the field stays where they are in it. */
  #fill(markdown: string): void {
    const field = this.#field;
    if (field.value === markdown) return;
    const { selectionStart, selectionEnd, scrollTop } = field;
    field.value = markdown;
    if (!this.#isMarkdown) return;
    field.setSelectionRange(selectionStart, selectionEnd);
    field.scrollTop = scrollTop;
  }

  takeUp({ base, body }: Draft<Body>): void {
    // A page can have been one in HTML then. And what the site has by now is nothing to go on with: its answer to a
    // save did not arrive before the window was closed or loaded anew.
    if (body?.markdown === undefined || body.markdown === this.#came.markdown) return;
    const paths = pathsPutIn(body.markdown).filter((path) => !this.#came.markdown.includes(path));
    // The text shows them, so it has to know first that they are coming.
    void this.#pictures.takeUp(paths).then((isWhole) => {
      if (!isWhole) this.#editor.say("files", { words: t.lostPictures });
    });
    this.#putIn(body.markdown, base, false);
  }

  drop(): () => void {
    const { markdown, base } = { markdown: this.#markdown, base: this.base };
    this.#putIn(this.#came.markdown, this.#came.base);
    this.#editor.say("files");
    return () => this.#putIn(markdown, base);
  }

  // --- As the page shows it, or as Markdown ---

  /** Goes from one to the other, and stays where one was. */
  #turn(): void {
    const field = this.#field;
    const isHere = this.#form.contains(document.activeElement);
    if (this.#isMarkdown) {
      const place = placeInText(field.value, field.selectionStart);
      this.#show(false);
      this.#putIn(field.value);
      const { doc, tr } = this.#view.state;
      const $at = doc.resolve(Math.min(place, doc.content.size));
      this.#view.dispatch(tr.setSelection(TextSelection.near($at)).scrollIntoView());
    } else {
      const { doc, selection } = this.#view.state;
      field.value = this.#markdown;
      const place = placeInMarkdown(doc, selection.from, this.#asWritten);
      const isTop = !this.#editor.box.scrollTop;
      this.#show(true);
      field.setSelectionRange(place, place);
      field.scrollTop = isTop ? 0 : heightAt(field, place) - field.clientHeight / 3;
    }
    if (isHere || hasMouse.matches) this.focus();
  }
  #show(isMarkdown: boolean): void {
    this.#toggle.ariaPressed = String(isMarkdown);
    this.#view.dom.hidden = isMarkdown;
  }

  focus(): void {
    if (this.#sides) this.#sides.focus();
    else if (this.#isMarkdown) this.#field.focus({ preventScroll: true });
    else this.#view.focus();
  }

  // --- Pictures ---

  async #takePictures(files: File[]): Promise<void> {
    const taken: { src: string; alt: string }[] = [];
    for (const file of files) {
      const src = file.size > MAX_FILE_BYTES ? undefined : await this.#pictures.take(file);
      if (src) taken.push({ src, alt: withoutKind(pictureName(file.name)) });
      else say(file.size > MAX_FILE_BYTES ? t.largePicture(file.name) : t.noPicture(file.name));
    }
    if (!taken.length || this.#editor.over.aborted) return;
    if (this.#isMarkdown) this.#type(taken.map(({ src, alt }) => pictureLink(alt, src)).join("\n\n"));
    else putPictures(taken)(this.#view.state, this.#view.dispatch);
    const areKept = await Promise.all(taken.map(({ src }) => this.#pictures.keep(src)));
    if (!areKept.every(Boolean)) this.#editor.say("files", { words: t.notKept });
  }

  /** Types into the field, so that the browser can take that back like all else that was typed there. */
  #type(words: string): void {
    this.#field.focus();
    if (!document.execCommand("insertText", false, words)) this.#field.setRangeText(words);
  }

  // --- Saving ---

  async save(about: object): Promise<Answer | undefined> {
    const markdown = this.written?.markdown;
    this.#sent = markdown ?? this.#came.markdown;
    if (markdown === undefined) return this.#editor.send(about);
    const isWide = "wideEnds" in this.#editor.box.dataset;
    for (let isAgain = false; ; isAgain = true) {
      const sent = await this.#pictures.send(markdown);
      if ("refused" in sent) return sent.refused;
      const text = isWide ? withWideEnds(markdown) : markdown;
      const answer = await this.#editor.send({ ...about, ...sent, markdown: text });
      if (isAgain || answer?.refused !== "missing_blobs") return answer;
      this.#pictures.sendAnew();
    }
  }

  saved({ version, merged, markdown }: Saved): void {
    for (const about of ["clash", "files"] as const) this.#editor.say(about);
    // Nothing but the title was sent, and others have changed the text: what stands here is still from before that.
    if (merged && markdown === undefined) return;
    // A field has one sign for the end of a line, and so has the editor.
    const text = markdown?.replace(/\r\n?/g, "\n") ?? this.#sent;
    const now = withLater(this.#sent, this.#markdown, text);
    // What was written while it was on its way is in the lines that others have changed: the next save lets one choose.
    if (now === undefined) return;
    this.#came = { markdown: text, base: version };
    if (now !== this.#markdown) this.#putIn(now, version);
    // The text is the same, so there is no step to take back: whoever goes back from here saves what stands there then.
    // What is written next is a step of its own, so that one can go back to what is saved.
    else
      this.#view.dispatch(
        closeHistory(this.#view.state.tr).setDocAttribute("base", version).setMeta("addToHistory", false),
      );
  }

  hasGoneOn(): boolean {
    return this.#markdown !== this.#sent;
  }

  // --- Others have changed the same ---

  clash({ parts, conflicts = 1, current_version: base, by }: Clash): boolean {
    if (!Array.isArray(parts)) return false;
    this.#sides = drawSides([{ parts: parts as Part[] }], t.clash(conflicts, base, by), by, ([markdown]) => {
      this.#sides?.remove();
      this.#sides = undefined;
      this.#show(this.#isMarkdown);
      this.#putIn(markdown!, base);
      this.#editor.say("clash", { words: t.taken });
      this.focus();
    });
    this.#view.dom.hidden = true;
    this.#editor.box.append(this.#sides);
    this.#editor.box.scrollTop = 0;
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

const hasFiles = ({ dataTransfer }: DragEvent): boolean => !!dataTransfer?.types.includes("Files");

/** How far below its top a place in the text of a field is: as in a box of its width with the text before that place. */
function heightAt(field: HTMLTextAreaElement, at: number): number {
  const { width, padding, font, lineHeight, tabSize } = getComputedStyle(field);
  const copy = make("div", {}, field.value.slice(0, at), make("span", {}, "|"));
  Object.assign(copy.style, { width, padding, font, lineHeight, tabSize });
  Object.assign(copy.style, { position: "absolute", visibility: "hidden", boxSizing: "border-box" });
  Object.assign(copy.style, { whiteSpace: "pre-wrap", overflowWrap: "break-word" });
  field.after(copy);
  const { offsetTop } = find("span", copy);
  copy.remove();
  return offsetTop;
}
