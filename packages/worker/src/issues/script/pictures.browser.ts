/** Pictures in a text: pasted, dropped or picked. A mark stands in the text until a picture has arrived. */
import { all, elementOf, find, make } from "../../ui/dom.browser.ts";
import { leavePreview } from "./preview.browser.ts";
import { drawnSize, pictureLink, pictureMark, pictureName } from "./rules.ts";
import { ask } from "./site.browser.ts";
import { toast } from "./toast.browser.ts";

const onTheirWay = new Set<Promise<void>>();

/** Resolves when the pictures that are on their way have arrived, or will not. */
export const picturesArrived = (): Promise<unknown> => Promise.all(onTheirWay);

function takePictures(field: HTMLTextAreaElement, files: Iterable<File>): void {
  leavePreview(field.form!);
  for (const file of files) {
    const taken = takePicture(field, file).finally(() => onTheirWay.delete(taken));
    onTheirWay.add(taken);
  }
}

let count = 0;

async function takePicture(field: HTMLTextAreaElement, file: File): Promise<void> {
  const name = pictureName(file.name);
  const mark = pictureMark(name, ++count);
  insertLine(field, mark);
  addUploading(field, 1);
  replaceMark(field, mark, await upload(file, name, field.dataset["upload"]!));
  addUploading(field, -1);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

/** The picture's link; nothing when the site does not have it, and the person knows why. */
async function upload(file: File, name: string, project: string): Promise<string> {
  const picture = await showable(file);
  if (!picture) {
    toast(`${file.name || "This file"} is not a picture that can be shown here. Use PNG, JPEG, WebP or GIF.`);
    return "";
  }
  const kept = await ask<{ path: string }>(
    `/issues/files?project=${encodeURIComponent(project)}&name=${encodeURIComponent(name.slice(0, 200))}`,
    "application/octet-stream",
    picture,
    "The picture did not arrive. Try again.",
  );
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

/** Puts a line of its own where the person is writing, and lets them go on after it. */
function insertLine(field: HTMLTextAreaElement, line: string): void {
  const before = field.value.slice(0, field.selectionStart);
  const start = !before || before.endsWith("\n") ? before : `${before}\n`;
  field.value = `${start}${line}\n${field.value.slice(field.selectionEnd)}`;
  field.selectionStart = field.selectionEnd = start.length + line.length + 1;
}

/** Puts the link where the mark stands, or takes the mark's line away. The person goes on where they are. */
function replaceMark(field: HTMLTextAreaElement, mark: string, link: string): void {
  const { value, selectionStart, selectionEnd } = field;
  const start = value.indexOf(mark);
  if (start < 0) return; // they have taken it out
  let end = start + mark.length;
  if (!link && value[end] === "\n") end++;
  const moved = (caret: number) => (caret > start ? Math.max(start, caret + link.length - (end - start)) : caret);
  field.value = value.slice(0, start) + link + value.slice(end); // which moves the caret to the end
  field.setSelectionRange(moved(selectionStart), moved(selectionEnd));
}

/** While pictures are on their way into a field, its part of the page is not replaced (parts.browser.ts). */
function addUploading(field: HTMLTextAreaElement, one: 1 | -1): void {
  const uploading = Number(field.dataset["uploading"] ?? 0) + one;
  if (uploading) field.dataset["uploading"] = String(uploading);
  else delete field.dataset["uploading"];
}

export function pickPictures(picked: HTMLInputElement): void {
  takePictures(find("textarea[data-upload]", picked.form!), picked.files!);
  picked.value = ""; // so that the same file can be picked once more
}

export function pastePictures(field: HTMLTextAreaElement, e: ClipboardEvent): void {
  const pictures = [...(e.clipboardData?.files ?? [])].filter(({ type }) => type.startsWith("image/"));
  // An office program gives a picture of the text beside the text, which is what is wanted.
  if (!pictures.length || e.clipboardData?.getData("text/plain")) return;
  e.preventDefault();
  takePictures(field, pictures);
}

/** The field that files are held over. */
const fieldUnder = ({ dataTransfer, target }: DragEvent) =>
  dataTransfer?.types.includes("Files")
    ? elementOf(target)?.closest<HTMLTextAreaElement>("textarea[data-upload]")
    : undefined;

/** Shows into which field the pictures would fall. */
export function markField(under?: HTMLTextAreaElement | null): void {
  for (const field of all("textarea")) field.classList.toggle("drop", field === under);
}

export function holdPictures(e: DragEvent): void {
  const field = fieldUnder(e);
  markField(field);
  if (field) e.preventDefault();
}

export function dropPictures(e: DragEvent): void {
  const field = fieldUnder(e);
  if (!field) return;
  e.preventDefault();
  markField();
  takePictures(field, e.dataTransfer!.files);
}
