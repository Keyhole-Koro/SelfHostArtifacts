import type { MarkdownPage } from "../lists.ts";
import { BUILT_IN_TEMPLATES } from "../templates.ts";
import { subtreeOf, type TreeRow } from "../tree.ts";
import { PANELS } from "../viewer-words.tsx";

/** The pages a page can go under: everything in its project but itself and the pages below it, indented by depth. */
export function parentChoices(tree: TreeRow[], id: string): { id: string; label: string }[] {
  const below = subtreeOf(tree, id),
    out: { id: string; label: string }[] = [];
  const walk = (rows: TreeRow[], depth: number) => {
    for (const r of rows) {
      if (below.has(r.id)) continue;
      out.push({ id: r.id, label: `${"   ".repeat(depth)}${r.title}` });
      walk(
        tree.filter((x) => x.parent === r.id),
        depth + 1,
      );
    }
  };
  const ids = new Set(tree.map((r) => r.id));
  walk(
    tree.filter((r) => !r.parent || !ids.has(r.parent)),
    0,
  );
  return out;
}

/** Which template a new page starts from: the project's template pages, then the built-in ones. */
export function TemplateChoice(props: { pages: MarkdownPage[] }) {
  const t = PANELS;
  return (
    <select name="template" aria-label={t.template} title={t.template}>
      {BUILT_IN_TEMPLATES.map((x) => (
        <option value={x.id}>{x.name}</option>
      ))}
      {props.pages.length > 0 && (
        <optgroup label={t.projectTemplates}>
          {props.pages.map((p) => (
            <option value={`page:${p.id}`}>{p.title}</option>
          ))}
        </optgroup>
      )}
    </select>
  );
}
