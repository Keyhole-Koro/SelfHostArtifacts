/** What the editor shows in another way than the page: pictures from where they are now, what only the page can show, … */
import { DOMSerializer, type Node } from "prosemirror-model";
import { Plugin, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorProps, type EditorView, type NodeView } from "prosemirror-view";
import { includedId, macroAt } from "../../../render/macros.ts";
import { elementOf, make } from "../../../ui/dom.browser.ts";
import type { Lang } from "../../../ui/lang.ts";
import { EDIT_WORDS } from "../words.ts";
import type { Files } from "./files.browser.ts";
import { isAddresses } from "./look.ts";
import { schema } from "./schema.ts";

const t = EDIT_WORDS[document.documentElement.lang as Lang];
const { nodes } = schema;

// --- Pictures ---

class PictureView implements NodeView {
  readonly dom: HTMLElement = make("span");
  readonly #picture: HTMLImageElement = make("img");
  readonly #files: Files;
  #src: string | undefined;

  constructor(node: Node, files: Files) {
    this.#files = files;
    this.dom.dataset["picture"] = "";
    this.update(node);
  }

  update({ type, attrs }: Node): boolean {
    if (type !== nodes.picture) return false;
    const { src, alt, title } = attrs;
    Object.assign(this.#picture, { alt, title: title ?? "" });
    // With other words it is the same picture, which does not load once more.
    if (src !== this.#src) void this.#draw(src);
    return true;
  }

  async #draw(src: string): Promise<void> {
    this.#src = src;
    const url = await this.#files.pictureAt(src);
    if (src !== this.#src) return;
    if (!url) return this.#say(t.noSight, src);
    const picture = this.#picture;
    picture.onerror = async () => {
      picture.onerror = () => this.#say(t.gone, src);
      await this.#files.renew(url);
      picture.src = (await this.#files.pictureAt(src)) ?? url;
    };
    picture.src = url;
    this.dom.replaceChildren(picture);
  }

  #say(words: string, src: string): void {
    const address = src.startsWith("data:") ? "" : src;
    this.dom.replaceChildren(
      make(
        "span",
        { className: "no-sight" },
        signOf("[data-pick]"),
        make("span", {}, words, make("small", {}, address)),
      ),
    );
  }

  /** What it draws is its own affair. */
  ignoreMutation(): boolean {
    return true;
  }
}

/** The sign that a tool has for something. */
const signOf = (tool: string): Element =>
  (document.querySelector(`.tools ${tool} svg`)?.cloneNode(true) as Element | undefined) ?? make("span");

// --- What only the page can show ---

/** A table of contents, a list of pages, the text of another page: what it is stands in its place. */
function macroView({ attrs: { text } }: Node, titles: ReadonlyMap<string, string>): NodeView {
  const { name, arg = "" } = macroAt(text) ?? {};
  const [tool, words] = {
    toc: ['[data-does="toc"]', t.macros.toc],
    children: ['[data-does="children"]', t.macros.children],
    recent: ['[data-does="recent"]', t.macros.recent],
    label: ['[data-to="label"]', t.macros.label(arg)],
    include: ['[data-to="include"]', t.macros.include(titles.get(includedId(arg) ?? "") ?? "")],
  }[name ?? "toc"] as [string, string];
  const dom = make("div", {}, signOf(tool), make("span", {}, name ? words : text));
  dom.dataset["macro"] = text;
  return { dom };
}

// --- Tasks ---

/** An item of a list, as the schema draws it. The box of a task is called what stands beside it. */
class ItemView implements NodeView {
  readonly dom: HTMLElement;
  readonly contentDOM: HTMLElement;
  readonly #node: Node;

  constructor(node: Node) {
    const { dom, contentDOM } = DOMSerializer.renderSpec(document, nodes.item.spec.toDOM!(node));
    this.dom = dom as HTMLElement;
    this.contentDOM = contentDOM!;
    this.#node = node;
    this.update(node);
  }

  update(node: Node): boolean {
    if (!node.sameMarkup(this.#node)) return false;
    const box = this.dom.querySelector<HTMLInputElement>(":scope > input");
    if (!box) return true;
    box.ariaLabel = node.firstChild!.textContent;
    // The text is one stop for Tab. A box is ticked with a press, or with Ctrl+Enter where one writes.
    box.tabIndex = -1;
    return true;
  }
}

/** `titles`: those of the pages whose text this one shows. */
export const views = (files: Files, titles: ReadonlyMap<string, string>): NonNullable<EditorProps["nodeViews"]> => ({
  item: (node) => new ItemView(node),
  picture: (node) => new PictureView(node, files),
  macro: (node) => macroView(node, titles),
});

// --- What stands beside the text, and is no part of it ---

/** Says of HTML what it is, and in a text without words where one can begin. */
function notesOn(doc: Node): DecorationSet {
  const notes: Decoration[] = [];
  doc.descendants((node, at) => {
    if (node.type === nodes.source)
      notes.push(Decoration.node(at, at + node.nodeSize, { "data-called": isAddresses(node) ? t.addresses : "HTML" }));
    return !node.isTextblock;
  });
  const last = doc.lastChild!;
  const isNew = doc.childCount === 1 || (doc.childCount === 2 && doc.firstChild!.type === nodes.heading);
  if (isNew && last.type === nodes.paragraph && !last.content.size) {
    const at = doc.content.size - last.nodeSize;
    notes.push(Decoration.node(at, at + last.nodeSize, { "data-hint": t.begin }));
  }
  return DecorationSet.create(doc, notes);
}

export const notes = new Plugin<DecorationSet>({
  state: {
    init: (_, { doc }) => notesOn(doc),
    apply: (tr, before) => (tr.docChanged ? notesOn(tr.doc) : before),
  },
  props: {
    decorations(state) {
      return this.getState(state);
    },
  },
});

/** What is selected stays marked while one writes in a card of the tools: the browser marks only what has the focus. */
export const selected: Plugin<boolean> = new Plugin<boolean>({
  state: { init: () => false, apply: (tr, isLeft) => tr.getMeta(selected) ?? isLeft },
  props: {
    handleDOMEvents: {
      focus: (view) => view.dispatch(view.state.tr.setMeta(selected, false)),
      blur: (view) => view.dispatch(view.state.tr.setMeta(selected, true)),
    },
    decorations(state) {
      const { from, to, empty } = state.selection;
      if (empty || !this.getState(state) || !(state.selection instanceof TextSelection)) return null;
      return DecorationSet.create(state.doc, [Decoration.inline(from, to, { class: "asleep" })]);
    },
  },
});

// --- What one presses in the text ---

const boxAt = ({ target }: Event) => elementOf(target)?.closest<HTMLElement>('input[type="checkbox"]');

/** Ticks the box of a task, or takes the tick away. */
function tick(view: EditorView, box: HTMLElement): void {
  const $in = view.state.doc.resolve(view.posAtDOM(box.parentElement!, 0));
  const at = $in.before();
  const item = view.state.doc.nodeAt(at);
  if (item?.type === nodes.item) view.dispatch(view.state.tr.setNodeAttribute(at, "done", !item.attrs["done"]));
}

/** Goes to a new paragraph under the last block, if that is something else. Else one could not write there. */
function goBelow(view: EditorView): boolean {
  const { doc, tr } = view.state;
  if (doc.lastChild!.type === nodes.paragraph) return false;
  const end = doc.content.size;
  tr.insert(end, nodes.paragraph.create());
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView());
  return true;
}

/** `fill` lets them write in a field that they have pressed: as on the page, that is what it is there for. */
export const presses = (files: Files, fill: () => void): Plugin =>
  new Plugin({
    props: {
      handleDOMEvents: {
        // The words keep the focus.
        mousedown(_, event) {
          if (boxAt(event)) event.preventDefault();
          return !!boxAt(event);
        },
        click(view, event) {
          const box = boxAt(event);
          const link = elementOf(event.target)?.closest<HTMLElement>("a[data-href]");
          const isField = !!elementOf(event.target)?.closest("[data-field]");
          if (box) tick(view, box);
          else if (isField) fill();
          else if (link && (event.ctrlKey || event.metaKey)) {
            const url = files.linkTo(link.dataset["href"]!);
            if (url) open(url, "_blank", "noopener");
          } else return false;
          event.preventDefault();
          return true;
        },
      },
      // Below a block of code at the end there would be no way on.
      handleKeyDown(view, { key }) {
        const { $head, empty } = view.state.selection;
        const isLast = empty && $head.parent.type.spec.code && $head.after() === view.state.doc.content.size;
        return key === "ArrowDown" && !!isLast && view.endOfTextblock("down") && goBelow(view);
      },
      handleClick(view, _, event) {
        const last = view.dom.lastElementChild;
        const isBelow = event.target === view.dom && !!last && event.clientY > last.getBoundingClientRect().bottom;
        return isBelow && goBelow(view);
      },
    },
  });
