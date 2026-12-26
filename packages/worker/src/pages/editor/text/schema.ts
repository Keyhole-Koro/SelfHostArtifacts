/**
 * What a text in the editor is made of: the parts that Markdown knows, with what the page shows for them. Attributes that
 * nobody sees tell how a part was written, so that a part that has changed is written like that again (write.ts).
 */
import { type DOMOutputSpec, type Mark, type MarkSpec, type Node, type NodeSpec, Schema } from "prosemirror-model";
import { tableNodes } from "prosemirror-tables";
import { urlToOpen } from "./links.ts";

/** What stands between a block and the one before it: line breaks. Nothing is known of a block that is new. */
const gap = { gap: { default: null } };

const block = (spec: NodeSpec): NodeSpec => ({ group: "block", ...spec, attrs: { ...gap, ...spec.attrs } });

const HEADINGS = [1, 2, 3, 4, 5, 6];

/** One that stands in the text as a single thing. What it says is copied of it. */
const thing = (name: string, says: (node: Node) => string): Pick<NodeSpec, "toDOM" | "leafText"> => ({
  toDOM: (node): DOMOutputSpec => ["span", { [`data-${name}`]: node.attrs["text"] }, says(node)],
  leafText: says,
});

const nodes = {
  doc: {
    content: "block+",
    attrs: {
      /** The empty lines before the text, and all that comes after it. Without that, a line ends as lines do. */
      start: { default: "" },
      end: { default: null },
      /** The version of the page that the text goes back to. It goes along with the text when a change is undone. */
      base: { default: 0 },
    },
  },
  paragraph: block({ content: "inline*", parseDOM: [{ tag: "p" }], toDOM: () => ["p", 0] }),
  heading: block({
    content: "inline*",
    attrs: { level: { default: 1 }, /** The line under it: === or ---. */ under: { default: null } },
    defining: true,
    parseDOM: HEADINGS.map((level) => ({ tag: `h${level}`, attrs: { level } })),
    toDOM: ({ attrs }) => [`h${attrs["level"]}`, 0],
  }),
  quote: block({
    content: "block+",
    defining: true,
    parseDOM: [{ tag: "blockquote" }],
    toDOM: () => ["blockquote", 0],
  }),
  /** Lists. There are empty lines between the items of a loose one. */
  bullets: block({
    content: "item+",
    attrs: { loose: { default: false } },
    parseDOM: [{ tag: "ul" }],
    toDOM: () => ["ul", 0],
  }),
  numbers: block({
    content: "item+",
    attrs: {
      loose: { default: false },
      start: { default: 1 },
      /** Each item has the first one's number. */ same: { default: false },
    },
    parseDOM: [{ tag: "ol", getAttrs: (list) => ({ start: Number(list.getAttribute("start") ?? 1) }) }],
    toDOM: ({ attrs }) => ["ol", attrs["start"] === 1 ? {} : { start: attrs["start"] }, 0],
  }),
  item: {
    content: "block+",
    attrs: {
      ...gap,
      /** What stands before its text: "- ", " 1. ". */
      marker: { default: null },
      /** A task: whether it is done. */
      done: { default: null },
    },
    defining: true,
    parseDOM: [
      {
        tag: "li",
        getAttrs: (item) => {
          const box = item.querySelector(
            ":scope > input[type=checkbox], :scope > p:first-child > input[type=checkbox]",
          );
          return { done: box ? box.hasAttribute("checked") : null };
        },
      },
    ],
    toDOM: ({ attrs: { done } }): DOMOutputSpec =>
      done === null ? ["li", 0] : ["li", ["input", { type: "checkbox", ...(done ? { checked: "" } : {}) }], ["div", 0]],
  },
  /** A block of code. */
  pre: block({
    content: "text*",
    marks: "",
    code: true,
    defining: true,
    attrs: {
      /** What stands behind the first ```, above all the language. */ info: { default: "" },
      fence: { default: "```" },
    },
    parseDOM: [{ tag: "pre", preserveWhitespace: "full" }],
    toDOM: () => ["pre", ["code", 0]],
  }),
  rule: block({ attrs: { text: { default: "---" } }, parseDOM: [{ tag: "hr" }], toDOM: () => ["hr"] }),
  /** What the editor has no view of, as it is written: HTML, and the addresses of links that stand elsewhere. */
  source: block({
    content: "text*",
    marks: "",
    code: true,
    defining: true,
    parseDOM: [{ tag: "pre[data-source]", preserveWhitespace: "full", priority: 60 }],
    toDOM: () => ["pre", { "data-source": "" }, 0],
  }),
  macro: block({
    atom: true,
    attrs: { text: { default: "" } },
    parseDOM: [{ tag: "div[data-macro]", getAttrs: (macro) => ({ text: macro.dataset["macro"] }) }],
    toDOM: ({ attrs }) => ["div", { "data-macro": attrs["text"] }, attrs["text"]],
  }),
  ...tableNodes({
    tableGroup: "block",
    cellContent: "inline*",
    cellAttributes: {
      align: {
        default: null,
        getFromDOM: (cell) => cell.getAttribute("align"),
        setDOMAttr: (align, attrs) => {
          if (align) attrs["align"] = align;
        },
      },
    },
  }),

  text: { group: "inline" },
  break: {
    inline: true,
    group: "inline",
    selectable: false,
    linebreakReplacement: true,
    attrs: { text: { default: "\\\n" } },
    parseDOM: [{ tag: "br" }],
    toDOM: () => ["br"],
    leafText: () => "\n",
  },
  picture: {
    inline: true,
    group: "inline",
    draggable: true,
    attrs: { src: {}, alt: { default: "" }, title: { default: null }, text: { default: null } },
    // One of another page has nothing to do with the files of this one.
    parseDOM: [
      {
        tag: "img[data-src]",
        getAttrs: (img) => ({
          src: img.dataset["src"],
          alt: img.getAttribute("alt") ?? "",
          title: img.getAttribute("title"),
        }),
      },
    ],
    toDOM: ({ attrs: { src, alt, title } }) => ["img", { "data-src": src, alt, title }],
    leafText: ({ attrs }) => attrs["alt"],
  },
  /** What is filled in where the page is read: {{field}}. */
  field: {
    inline: true,
    group: "inline",
    atom: true,
    attrs: { text: { default: "{{field}}" }, value: { default: "" } },
    parseDOM: [{ tag: "span[data-field]", getAttrs: (field) => ({ text: field.dataset["field"] }) }],
    ...thing("field", ({ attrs }) => attrs["value"]),
  },
  /** A tag of HTML in a line, or a comment. */
  tag: {
    inline: true,
    group: "inline",
    atom: true,
    attrs: { text: {} },
    parseDOM: [{ tag: "span[data-tag]", getAttrs: (tag) => ({ text: tag.dataset["tag"] }) }],
    ...thing("tag", ({ attrs }) => attrs["text"]),
  },
} satisfies Record<string, NodeSpec>;

// Rows and cells have no gap, and a table knows the line under its first row.
nodes.table = block({ ...nodes.table, attrs: { rule: { default: null } } });
// A cell holds words like a paragraph, so the place between two cells would pass for one where one can begin to write.
nodes.table_row = { ...nodes.table_row, allowGapCursor: false };

/** How deep it stood among other marks on the same words: **[in bold](and a link)**. */
const depth = { depth: { default: 0 } };

const marks = {
  link: {
    attrs: {
      href: {},
      title: { default: null },
      /** What follows [its words] when it is not (the address): [the name of one that stands elsewhere]. */
      after: { default: null },
      /** Its words are its address, as they are ("") or in angle brackets ("<"). */
      auto: { default: null },
      ...depth,
    },
    inclusive: false,
    parseDOM: [
      {
        tag: "a[href]",
        getAttrs: (link) => {
          const href = link.dataset["href"] ?? link.getAttribute("href") ?? "";
          return urlToOpen(href) ? { href, title: link.getAttribute("title") } : false;
        },
      },
    ],
    toDOM: ({ attrs: { href, title } }) => ["a", { href: urlToOpen(href) ?? "#", "data-href": href, title }, 0],
  },
  strong: {
    attrs: { by: { default: "**" }, ...depth },
    parseDOM: [
      { tag: "strong" },
      { tag: "b" },
      // Some programs have everything in a <b> that is none.
      ...["400", "normal"].map((weight) => ({
        style: `font-weight=${weight}`,
        clearMark: ({ type }: Mark) => type.name === "strong",
      })),
      { style: "font-weight", getAttrs: (weight) => /^(bold(er)?|[5-9]\d\d)$/.test(weight) && null },
    ],
    toDOM: () => ["strong", 0],
  },
  em: {
    attrs: { by: { default: "*" }, ...depth },
    parseDOM: [{ tag: "em" }, { tag: "i" }, { style: "font-style=italic" }],
    toDOM: () => ["em", 0],
  },
  strike: {
    attrs: { by: { default: "~~" }, ...depth },
    parseDOM: [{ tag: "del" }, { tag: "s" }, { style: "text-decoration=line-through" }],
    toDOM: () => ["del", 0],
  },
  code: { attrs: depth, code: true, parseDOM: [{ tag: "code" }], toDOM: () => ["code", 0] },
  /** Letters that are written in another way than they look: a line break that shows as a space, \*, &copy;. */
  as: { attrs: { text: {}, for: {} }, inclusive: false, toDOM: () => ["span", 0] },
} satisfies Record<string, MarkSpec>;

export const schema = new Schema({ nodes, marks });
