import type { Child } from "hono/jsx";
import { ISSUES } from "../words.tsx";

/** A text to write in Markdown: with pictures (pasted, dropped or picked) and a preview, which its script adds. */
export function Writer(props: {
  name: string;
  project: string;
  value?: string;
  placeholder?: string;
  label: string;
  draft?: string;
  rows?: number;
  required?: boolean;
  submit: Child;
  children?: Child;
}) {
  return (
    <>
      <textarea
        name={props.name}
        rows={props.rows ?? 3}
        placeholder={props.placeholder}
        aria-label={props.label}
        required={props.required}
        data-upload={props.project}
        data-draft={props.draft}
      >
        {/* A line break right after the tag is not a part of the text. */}
        {props.value ? `\n${props.value}` : ""}
      </textarea>
      <div class="preview md" data-preview hidden></div>
      {props.children}
      <div class="buttons">
        {props.submit}
        <button type="button" class="quiet" data-toggle-preview data-write={ISSUES.write} hidden>
          {ISSUES.preview}
        </button>
        <label class="pictures" hidden>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple data-pick />
          {ISSUES.picture}
        </label>
      </div>
    </>
  );
}
