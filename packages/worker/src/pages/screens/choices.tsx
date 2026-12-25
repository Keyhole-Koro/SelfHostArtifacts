import type { MarkdownPage } from "../lists.ts";
import { BUILT_IN_TEMPLATES } from "../templates.ts";
import { childrenOf, type TreeRow } from "../tree.ts";
import { PANELS } from "../viewer-words.tsx";

/** The pages that a page can go under, indented by depth: all of its project but itself and those below it. */
export function parentChoices(tree: TreeRow[], id?: string): { id: string; label: string }[] {
  const children = childrenOf(tree);
  const under = (parent: string | null, depth: number): { id: string; label: string }[] =>
    (children.get(parent) ?? [])
      .filter((page) => page.id !== id)
      .flatMap((page) => [{ id: page.id, label: `${"   ".repeat(depth)}${page.title}` }, ...under(page.id, depth + 1)]);
  return under(null, 0);
}

/** Which template a new page starts from: the project's template pages, then the built-in ones. */
export function TemplateChoice(props: { pages: MarkdownPage[] }) {
  const t = PANELS;
  return (
    <select name="template" aria-label={t.template} title={t.template}>
      {BUILT_IN_TEMPLATES.en.map((x) => (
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
