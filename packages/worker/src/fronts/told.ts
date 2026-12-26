import type { Fact, FrontBlock, Shape } from "@artifact/shared";
import type { FactsRow } from "./blocks/facts.ts";
import type { AnyRows, Filled, Rows } from "./blocks/index.ts";
import { pageIn } from "./blocks/page.ts";
import { blocksOf, differences, idsIn, placeOf, written } from "./shape.ts";

// A front in words, for agents: they see no screen.

/** What changed from one shape to another, one sentence for each part. */
export function tellChanges(before: Shape, after: Shape): string[] {
  return differences(before, after).map((part) => {
    const [what, name = ""] = part.split(":");
    if (what === "folded") return `Folded at first: ${after.folded?.join(" and ") ?? "nothing"}.`;
    if (what === "look") {
      const { sign = "its first letters", colour = "a colour of its own" } = after.look ?? {};
      return `The project is known by ${sign} in ${colour}.`;
    }
    if (what === "order") return `${name}: the order is ${idsIn(after, name as never).join(", ")}.`;

    const [was, is] = [placeOf(before, name), placeOf(after, name)];
    if (!is) return `${was!.region}: "${name}" is gone.`;
    if (!was) return `${is.region}: "${name}" is new, ${nameOf(is.block)}.`;
    const moved = was.region === is.region ? "" : ` moved here from ${was.region}`;
    const words = tellWords(was.block, is.block);
    return `${is.region}: "${name}"${[moved, words && ` now has ${words}`].filter(Boolean).join(" and")}.`;
  });
}

function tellWords(was: FrontBlock, is: FrontBlock): string {
  const [from, to] = [was as Record<string, unknown>, is as Record<string, unknown>];
  return [...new Set([...Object.keys(to), ...Object.keys(from)])]
    .filter((word) => written(from[word]) !== written(to[word]))
    .map((word) => (to[word] === undefined ? `no ${word}` : `${word} ${written(to[word])}`))
    .join(", ");
}

const nameOf = (block: FrontBlock): string =>
  "of" in block ? `a ${block.show} of ${block.of}` : `a block that shows ${block.show}`;

/** What each block shows now: `centre.work: 12 issues, the first 10 of them`. */
export function tellRows(shape: Shape, filled: Filled): string[] {
  return blocksOf(shape).map(({ region, block }) => {
    const rows = filled.get(block.id);
    return `${region}.${block.id}: ${rows ? tellBlock(block, rows) : "cannot be shown"}`;
  });
}

function tellBlock(block: FrontBlock, rows: AnyRows): string {
  switch (block.show) {
    case "ask":
      return many((rows as Rows["ask"])[0]?.total ?? 0, "question that waits", "questions that wait");
    case "list": {
      const all = block.as === "tree" ? rows.length : ((rows as { total: number }[])[0]?.total ?? 0);
      const some = rows.length < all ? `, the first ${rows.length} of them` : "";
      return many(all, block.of.slice(0, -1), block.of) + some;
    }
    case "pick":
      return many(rows.length, "value", "values");
    case "facts": {
      const [values = {}] = rows as Rows["facts"];
      return block.items.map((fact, i) => `${fact.label ?? fact.of} ${tellFact(fact, values[i])}`).join(", ");
    }
    case "page": {
      const page = pageIn(block, rows as Rows["page"]);
      return page ? `the page ${JSON.stringify(page.title)}` : "no page";
    }
    default:
      return "the pages before and after";
  }
}

function tellFact({ text, link, take }: Fact, value: FactsRow[string] | undefined): string {
  if (take !== "done") return String(text ?? link ?? value ?? "nothing");
  const [done, all] = JSON.parse(String(value)) as [number, number];
  return `${done} of ${all} done`;
}

const many = (n: number, one: string, more: string): string => (n === 1 ? `1 ${one}` : `${n || "no"} ${more}`);
