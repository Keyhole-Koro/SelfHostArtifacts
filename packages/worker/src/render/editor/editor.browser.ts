/**
 * Where a Markdown page is written (editor.html, which ../editor.ts makes): Toast UI's editor, or a plain text box when
 * that does not load. The screen around it asks for the text to save it, and puts links and other things in.
 */
import { elementOf, find, make } from "../../ui/dom.browser.ts";
import { textOf } from "../frame/file.browser.ts";
import { openLine } from "../frame/line.browser.ts";

/** What one writes in. */
interface Editor {
  read(): string;
  /** Shows another text, `asMarkdown` when it has marks that have to be seen as they are. */
  write(md: string, asMarkdown: boolean): void;
  insert(words: string): void;
  link(href: string, words: string): void;
}

/** The import map in editor.html says where the library is. */
const LIBRARY = "@toast-ui/editor";

/** What we use of it. */
interface Library {
  default: new (
    options: object,
  ) => {
    getMarkdown(): string;
    setMarkdown(md: string, cursorToEnd: boolean): void;
    insertText(text: string): void;
    exec(command: "addLink", link: { linkUrl: string; linkText: string }): void;
    isWysiwygMode(): boolean;
    changeMode(mode: "markdown", withoutFocus: boolean): void;
  };
}

void start();

async function start(): Promise<void> {
  const place = find("#ed");
  const file = place.dataset["src"] ?? "";
  let md: string;
  try {
    md = await textOf(file);
  } catch {
    place.textContent = "This page could not be loaded."; // and there is nothing that could be saved
    return;
  }
  // From here on a path in the text counts from the file that it is in: so the pictures are found that are beside it. The
  // links to a section, which this breaks, lead nowhere here anyway (keepOpen).
  document.head.append(make("base", { href: file }));
  let editor: Editor;
  try {
    editor = await richEditor(place, md);
  } catch (error) {
    console.warn("The editor did not start, so the page is edited as text:", error);
    editor = plainEditor(place, md);
  }

  // The editor writes Markdown in its own way, and without the last line break. So a text that nobody has changed goes
  // back as it came, and a changed one with that line break: a merge would take it for a change at the end.
  let came = md;
  let shown = editor.read();
  function written(): string {
    const now = editor.read();
    if (now === shown) return came;
    return came.endsWith("\n") && !now.endsWith("\n") ? `${now}\n` : now;
  }

  const line = openLine();
  line.hear(({ type, text, href, markdown, mode }) => {
    if (type === "artifact:get") line.tell({ type: "artifact:markdown", markdown: written() });
    if (type === "artifact:insert" && typeof text === "string") editor.insert(text);
    if (type === "artifact:link" && typeof href === "string" && typeof text === "string") editor.link(href, text);
    if (type === "artifact:set" && typeof markdown === "string") {
      editor.write(markdown, mode === "markdown");
      came = markdown;
      shown = editor.read();
    }
  });
}

async function richEditor(place: HTMLElement, md: string): Promise<Editor> {
  const tooLate = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 15_000));
  const { default: ToastEditor }: Library = await Promise.race([import(LIBRARY), tooLate]);
  const editor = new ToastEditor({
    el: place,
    height: "100%",
    initialEditType: "wysiwyg",
    previewStyle: "vertical",
    initialValue: md,
    usageStatistics: false,
    autofocus: false,
    theme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
  });
  keepOpen(place);
  return {
    read: () => editor.getMarkdown(),
    write(md, asMarkdown) {
      if (asMarkdown && editor.isWysiwygMode()) editor.changeMode("markdown", true);
      editor.setMarkdown(md, false);
    },
    insert: (words) => editor.insertText(words),
    // "[title](url)" put in as text would not be a link where the page is written as it looks.
    link: (href, words) => editor.exec("addLink", { linkUrl: href, linkText: words }),
  };
}

/**
 * A link in the preview opens in a tab: here it would take the place of the editor, and the text with it. One to a
 * section of this text does nothing: a tab would open a second editor, which saves nothing, and with another step in the
 * history here, Back would open this one again with the text that it began with.
 */
function keepOpen(place: HTMLElement): void {
  const attend = (e: MouseEvent) => {
    const link = elementOf(e.target)?.closest(".toastui-editor-md-preview a[href]");
    if (link?.getAttribute("href")?.startsWith("#")) e.preventDefault();
    else link?.setAttribute("target", "_blank");
  };
  place.addEventListener("click", attend, { capture: true });
}

function plainEditor(place: HTMLElement, md: string): Editor {
  const box = make("textarea", { id: "plain", value: md, spellcheck: true });
  place.replaceWith(box);
  function insert(words: string): void {
    box.setRangeText(words, box.selectionStart, box.selectionEnd, "end");
    box.focus();
  }
  return {
    read: () => box.value,
    write: (other) => {
      box.value = other;
    },
    insert,
    link: (href, words) => insert(`[${words.replace(/[[\]]/g, "")}](${href})`),
  };
}
