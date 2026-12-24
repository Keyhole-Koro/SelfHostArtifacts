import type { Child } from "hono/jsx";
import { ISSUES } from "../words.tsx";

const t = ISSUES;

export function LabelPick(props: { labels: string[]; chosen: string[]; submit?: Child }) {
  const labels = [...new Set([...props.labels, ...props.chosen])];
  return (
    <details class="pick">
      <summary>{t.labels}…</summary>
      <div class="stack">
        {labels.length > 0 && (
          <div class="checks">
            {labels.map((l) => (
              <label>
                <input type="checkbox" name="labels" value={l} checked={props.chosen.includes(l)} /> {l}
              </label>
            ))}
          </div>
        )}
        <input type="text" name="labels" maxlength={40} placeholder={t.newLabel} aria-label={t.newLabel} />
        {props.submit}
      </div>
    </details>
  );
}
