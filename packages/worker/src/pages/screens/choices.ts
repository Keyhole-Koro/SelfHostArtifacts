import { childrenOf, type TreeRow } from "../tree.ts";

/** The pages that a page can go under, indented by depth: all of its project but itself and those below it. */
export function parentChoices(tree: TreeRow[], id?: string): { id: string; label: string }[] {
  const children = childrenOf(tree);
  const under = (parent: string | null, depth: number): { id: string; label: string }[] =>
    (children.get(parent) ?? [])
      .filter((page) => page.id !== id)
      .flatMap((page) => [
        { id: page.id, label: `${"\u00a0\u00a0\u00a0".repeat(depth)}${page.title}` },
        ...under(page.id, depth + 1),
      ]);
  return under(null, 0);
}
