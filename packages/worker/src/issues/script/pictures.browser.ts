/** Pictures in a text: pasted, dropped or picked. A mark stands in the text until a picture has arrived. */
import { all, elementOf, find, make } from "../../ui/dom.browser.ts";
import { say } from "../../ui/frame/toast.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { ask } from "../../ui/reach.browser.ts";
import { leavePreview } from "./preview.browser.ts";
import { drawnSize, pictureLink, pictureName } from "./rules.ts";
import { WRITING_WORDS } from "./words.ts";

const t = WRITING_WORDS[document.documentElement.lang as Lang];

/** Those on their way into the text of each form. Each tells whether the site has it. */
const onTheirWay = new WeakMap<HTMLFormElement, Set<Promise<boolean>>>();
const into = (form: HTMLFormElement): Set<Promise<boolean>> => onTheirWay.get(form) ?? new Set();

export const isTaking = (form: HTMLFormElement): boolean => into(form).size > 0;
/** Tells when none is on its way any more, and whether all have arrived. */
export const picturesArrived = async (form: HTMLFormElement): Promise<boolean> =>
  (await Promise.all(into(form))).every(Boolean);

function takePictures(field: HTMLTextAreaElement, files: Iterable<File>): void {
  const form = field.form!;
  leavePreview(form);
  const coming = into(form);
  onTheirWay.set(form, coming);
  for (const file of files) {
    const taken = takePicture(field, file).finally(() => coming.delete(taken));
    coming.add(taken);
  }
}

let count = 0;

async function takePicture(field: HTMLTextAreaElement, file: File): Promise<boolean> {
  const name = pictureName(file.name);
  const mark = `![${t.uploading(name, ++count)}]()`;
  insertLine(field, mark);
  const link = await upload(file, name, field.dataset["upload"]!);
  replaceMark(field, mark, link);
  field.dispatchEvent(new Event("input", { bubbles: true })); // It is kept as a draft, and as high as its text.
  return !!link;
}

/** The picture's link; nothing when the site does not have it, and the reader knows why. */
async function upload(file: File, name: string, project: string): Promise<string> {
  const picture = await showable(file);
  if (!picture) {
    say(t.noPicture(file.name));
    return "";
  }
  const about = new URLSearchParams({ project, name: name.slice(0, 200) });
  const kept = await ask<{ path: string }>(`/issues/files?${about}`, picture, "application/octet-stream");
  return kept ? pictureLink(name, kept.path) : "";
}

/** The picture in a kind that all browsers show. What only this one can read, as HEIC on an iPad, becomes a JPEG. */
async function showable(file: File): Promise<Blob | null> {
  if (/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return file;
  try {
    const picture = await createImageBitmap(file);
    const canvas = make("canvas", drawnSize(picture));
    canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.9));
  } catch {
    return null;
  }
}

/** Puts a line of its own where one is writing, and lets them go on after it. */
function insertLine(field: HTMLTextAreaElement, line: string): void {
  const before = field.value.slice(0, field.selectionStart);
  const start = !before || before.endsWith("\n") ? before : `${before}\n`;
  field.value = `${start}${line}\n${field.value.slice(field.selectionEnd)}`;
  field.selectionStart = field.selectionEnd = start.length + line.length + 1;
}

/** Puts the link where the mark stands, or takes the mark's line away. The caret stays where it is in the text. */
function replaceMark(field: HTMLTextAreaElement, mark: string, link: string): void {
  const { value, selectionStart, selectionEnd } = field;
  const start = value.indexOf(mark);
  if (start < 0) return; // They have taken it out.
  let end = start + mark.length;
  if (!link && value[end] === "\n") end++;
  const moved = (caret: number) => (caret > start ? Math.max(start, caret + link.length - (end - start)) : caret);
  field.value = value.slice(0, start) + link + value.slice(end); // which moves the caret to the end
  field.setSelectionRange(moved(selectionStart), moved(selectionEnd));
}

export function pickPictures(picked: HTMLInputElement): void {
  takePictures(find("textarea[data-upload]", picked.form!), picked.files!);
  picked.value = ""; // so that the same file can be picked once more
}

export function pastePictures(field: HTMLTextAreaElement, event: ClipboardEvent): void {
  const pictures = [...(event.clipboardData?.files ?? [])].filter(({ type }) => type.startsWith("image/"));
  // An office program gives a picture of the text beside the text, which is what is wanted.
  if (!pictures.length || event.clipboardData?.getData("text/plain")) return;
  event.preventDefault();
  takePictures(field, pictures);
}

/** The field that files are held over. */
const fieldUnder = ({ dataTransfer, target }: DragEvent) =>
  dataTransfer?.types.includes("Files")
    ? elementOf(target)?.closest<HTMLTextAreaElement>("textarea[data-upload]")
    : undefined;

/** Shows into which field the pictures would fall. */
export function markField(under?: HTMLTextAreaElement | null): void {
  for (const field of all("textarea[data-upload]")) field.classList.toggle("drop", field === under);
}

export function holdPictures(event: DragEvent): void {
  const field = fieldUnder(event);
  markField(field);
  if (field) event.preventDefault();
}

export function dropPictures(event: DragEvent): void {
  const field = fieldUnder(event);
  if (!field) return;
  event.preventDefault();
  markField();
  takePictures(field, event.dataTransfer!.files);
}
