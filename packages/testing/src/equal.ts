import { inspect } from "node:util";
import { parting, show } from "./show.ts";

/** Stands in an expected value for all that passes its check: expect.any(String), expect.stringContaining("x"), … */
export class Like {
  readonly words: string;
  readonly fits: (value: unknown) => boolean;

  constructor(words: string, fits: (value: unknown) => boolean) {
    this.words = words;
    this.fits = fits;
  }

  [inspect.custom](): string {
    return this.words;
  }
}

/** Whether two values are equal the way `toEqual` means it. */
export function equal(actual: unknown, expected: unknown): boolean {
  return differences(actual, expected).next().done === true;
}

/**
 * Every difference between two values, each as one line that begins with the path to it (`.labels[1].name: …`).
 *
 * This is the equality of Jest and Vitest's `toEqual`: it goes by content, not by class, and a property that is
 * undefined is as good as none. With `part` it is that of `toMatchObject`: an object may have more properties than
 * expected, at any depth, but a list must have exactly the expected entries.
 */
export function* differences(actual: unknown, expected: unknown, part = false, path = ""): Generator<string> {
  if (expected instanceof Like) {
    if (!expected.fits(actual)) yield told(path, expected, actual);
    return;
  }
  if (Object.is(actual, expected)) return;
  const kind = kindOf(expected);
  if (typeof expected !== "object" || kindOf(actual) !== kind) {
    yield told(path, expected, actual);
    return;
  }
  // From here on both are objects of the same kind.
  const [a, e] = [actual as object, expected as object];
  if (kind === "Object") yield* inObjects(a as Record<string, unknown>, e as Record<string, unknown>, part, path);
  else if (kind === "Array") yield* inLists(a as unknown[], e as unknown[], part, path);
  else if (ArrayBuffer.isView(a) && ArrayBuffer.isView(e)) yield* inLists(bytesOf(a), bytesOf(e), part, path);
  else if (kind === "ArrayBuffer") yield* inLists(bytesOf(a as ArrayBuffer), bytesOf(e as ArrayBuffer), part, path);
  else if (kind === "Set" || kind === "Map")
    yield* inCollections([...(a as Iterable<unknown>)], [...(e as Iterable<unknown>)], path);
  else if (kind === "Date" || kind === "RegExp" || kind === "Error") {
    const same = kind === "Date" ? Object.is(Number(a), Number(e)) : String(a) === String(e);
    if (!same) yield told(path, expected, actual);
  } else yield `${prefix(path)}two ${kind} objects are equal only when they are the same one`;
}

function* inObjects(
  actual: Record<string, unknown>,
  expected: Record<string, unknown>,
  part: boolean,
  path: string,
): Generator<string> {
  for (const key of new Set([...Object.keys(expected), ...(part ? [] : Object.keys(actual))])) {
    const at = `${path}${/^[A-Za-z_$][\w$]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`}`;
    if (part && !(key in actual)) yield `${at}: expected ${show(expected[key], 200)}, but it is not there`;
    else yield* differences(actual[key], expected[key], part, at);
  }
}

function* inLists(
  actual: ArrayLike<unknown>,
  expected: ArrayLike<unknown>,
  part: boolean,
  path: string,
): Generator<string> {
  for (let i = 0; i < Math.max(actual.length, expected.length); i++) {
    if (i >= actual.length) yield `${path}[${i}]: expected ${show(expected[i], 200)}, but the list ends before`;
    else if (i >= expected.length) yield `${path}[${i}]: ${show(actual[i], 200)} is too much`;
    else yield* differences(actual[i], expected[i], part, `${path}[${i}]`);
  }
}

/** Sets, and maps as their pairs: the order does not count. */
function* inCollections(actual: unknown[], expected: unknown[], path: string): Generator<string> {
  for (const e of expected) if (!actual.some((a) => equal(a, e))) yield `${prefix(path)}${show(e, 200)} is missing`;
  for (const a of actual) if (!expected.some((e) => equal(a, e))) yield `${prefix(path)}${show(a, 200)} is too much`;
}

/** One value is not the other. Of two long texts only the place where they part is shown. */
function told(path: string, expected: unknown, actual: unknown): string {
  if (typeof expected === "string" && typeof actual === "string" && expected.length + actual.length > 150) {
    return `${prefix(path)}the texts part\n${parting(actual, expected)}`;
  }
  return `${prefix(path)}expected ${show(expected, 200)}, got ${show(actual, 200)}`;
}

const prefix = (path: string) => (path ? `${path}: ` : "");

/** "Object", "Array", "Date", "Uint8Array", …: of any class, by what it is inside. */
function kindOf(value: unknown): string {
  return Object.prototype.toString.call(value).slice(8, -1);
}

function bytesOf(value: ArrayBuffer | ArrayBufferView): Uint8Array {
  return ArrayBuffer.isView(value)
    ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    : new Uint8Array(value);
}
