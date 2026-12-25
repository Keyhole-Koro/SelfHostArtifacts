/**
 * Where the source of an HTML page is changed (source.html, which ../source.ts makes): one of its files at a time, and
 * a preview of the page beside it. The screen around it chooses the file, and asks for the changed ones to save them.
 */
import { find, make } from "../../ui/dom.browser.ts";
import { openLine } from "../frame/line.browser.ts";
import { inAddress } from "../links.ts";
import { changedIn, previewOf, type SourceFile } from "./files.ts";

void start();

async function start(): Promise<void> {
  const { files: paths = "[]", entry = "" } = document.body.dataset;
  // Where the page's files are: /c/<token>/. That address runs out, and the screen sends a newer one now and then.
  let root = new URL("../", location.href).href;
  // Every file is read once, now. What is written stays here.
  const read = await Promise.all((JSON.parse(paths) as string[]).map((path) => readFile(root, path)));
  const files = new Map(read.map((file) => [file.path, file]));
  let current = ""; // the path of the file that is shown
  let timer = 0;
  const show = window.CodeMirror ? inCodeMirror(window.CodeMirror, changed) : inTextBox(changed);

  function open(path: string): void {
    const file = files.get(path);
    if (!file) return;
    current = path;
    show(file);
    const note = find("#note");
    note.hidden = !file.failed;
    note.textContent = file.failed ? `${path} could not be read; it stays as it is.` : "";
    previewSoon();
  }

  function changed(text: string): void {
    const file = files.get(current);
    if (file) file.text = text;
    previewSoon();
  }

  function previewSoon(): void {
    clearTimeout(timer);
    timer = window.setTimeout(preview, 400);
  }

  /** The preview is of the page that is being changed, or of the first one while another kind of file is. */
  function preview(): void {
    if (find("#panes").dataset["preview"] !== "on") return;
    const page = /\.html?$/i.test(current) ? current : entry;
    find<HTMLIFrameElement>("#preview").srcdoc = previewOf(page, [...files.values()], root);
  }

  /** Takes files that the site has put together with somebody else's changes, and opens one that has marks of both. */
  function takeOver(merged: object): void {
    let marked = "";
    for (const [path, text] of Object.entries(merged)) {
      const file = files.get(path);
      if (!file || typeof text !== "string") continue;
      files.set(path, { ...file, text, merged: true });
      if (/^<<<<<<< /m.test(text)) marked ||= path;
    }
    open(marked || current);
    if (marked) line.tell({ type: "artifact:opened", path: marked });
  }

  const line = openLine();
  line.hear(({ type, path, on, root: newer, files: merged }) => {
    if (type === "artifact:open" && typeof path === "string") open(path);
    if (type === "artifact:preview") {
      find("#panes").dataset["preview"] = on ? "on" : "off";
      preview();
    }
    if (type === "artifact:root" && typeof newer === "string" && newer.startsWith(`${location.origin}/c/`))
      root = newer;
    if (type === "artifact:get-files") line.tell({ type: "artifact:files", files: changedIn(files.values()) });
    if (type === "artifact:set-files" && typeof merged === "object" && merged) takeOver(merged);
  });
  open(files.has(entry) ? entry : (read[0]?.path ?? ""));
}

/** The very bytes of a file, without the script that comes with a page in the viewer. */
async function readFile(root: string, path: string): Promise<SourceFile> {
  try {
    const response = await fetch(`${root}!artifact/raw/${inAddress(path)}`);
    if (!response.ok) throw new Error(String(response.status));
    const read = await response.text();
    return { path, read, text: read };
  } catch {
    return { path, read: "", text: "", failed: true };
  }
}

/** Shows a file to change it. */
type Show = (file: SourceFile) => void;

type Mode = string | { name: string; json: true } | null;
/** What we use of CodeMirror 5. */
interface CodeMirror {
  (
    place: HTMLElement,
    options: object,
  ): Doc & {
    on(event: "change", heard: () => void): void;
    swapDoc(doc: Doc): void;
    setOption(name: "readOnly", value: boolean): void;
  };
  Doc(text: string, mode: Mode): Doc;
}
interface Doc {
  getValue(): string;
}
declare global {
  interface Window {
    CodeMirror?: CodeMirror;
  }
}

function inCodeMirror(library: CodeMirror, changed: (text: string) => void): Show {
  const editor = library(find("#code"), {
    lineNumbers: true,
    lineWrapping: true,
    indentUnit: 2,
    tabSize: 2,
    autofocus: true,
    theme: matchMedia("(prefers-color-scheme: dark)").matches ? "material-darker" : "default",
  });
  editor.on("change", () => changed(editor.getValue()));
  const docs = new WeakMap<SourceFile, Doc>(); // each with its own steps to undo
  return (file) => {
    const doc = docs.get(file) ?? library.Doc(file.text, modeOf(file.path));
    docs.set(file, doc);
    editor.swapDoc(doc);
    editor.setOption("readOnly", !!file.failed);
  };
}

/** The language of a file, for its colours. */
function modeOf(path: string): Mode {
  if (/\.(html?|svg|xml)$/i.test(path)) return "htmlmixed";
  if (/\.css$/i.test(path)) return "css";
  if (/\.json$/i.test(path)) return { name: "javascript", json: true };
  if (/\.m?js$/i.test(path)) return "javascript";
  return null;
}

/** When CodeMirror has not loaded. */
function inTextBox(changed: (text: string) => void): Show {
  const box = make("textarea", { className: "plain", spellcheck: false });
  box.addEventListener("input", () => changed(box.value));
  find("#code").append(box);
  return (file) => {
    box.value = file.text;
    box.readOnly = !!file.failed;
  };
}
