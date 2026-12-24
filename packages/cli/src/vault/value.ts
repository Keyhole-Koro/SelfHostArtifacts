import { textOf } from "../bytes.ts";
import { ArtifactError } from "../error.ts";

/** A value for something that takes only text, where other bytes would arrive changed. */
export function valueAsText(value: Uint8Array, taker: string): string {
  const text = textOf(value);
  if (text === undefined) {
    throw new ArtifactError(
      `This value is not UTF-8 text, and ${taker} takes only text. \`artifact vault use <collection> <name> --out <file>\` writes it as it is.`,
      "not_text",
    );
  }
  return text;
}
