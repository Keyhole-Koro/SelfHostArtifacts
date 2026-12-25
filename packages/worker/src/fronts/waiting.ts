import type { Fact, FrontBlock, Shape, Where } from "@artifact/shared";
import { isOwner } from "../access/access.ts";
import type { Actor } from "../core/work.ts";
import type { Look } from "./kinds.ts";

// Only the owner can answer what is asked. So nobody else learns that something waits for an answer: for them there is no
// field "waiting", whatever a front or an address says about it.

/** What is picked in the address, for whoever opens it. */
export function pickedFor(actor: Actor, { issues, ...others }: Look["picked"]): Look["picked"] {
  const where = isOwner(actor) ? issues : issues && withoutWaiting(issues);
  return where && Object.keys(where).length ? { ...others, issues: where } : others;
}

/** The blocks of a front that there are for whoever looks. */
export function shapeFor(actor: Actor, shape: Shape): Shape {
  const frame = Object.entries(shape.frame).map(([region, blocks]) => [
    region,
    blocks.flatMap((block) => blockFor(actor, block) ?? []),
  ]);
  return { ...shape, frame: Object.fromEntries(frame) };
}

export function blockFor(actor: Actor, block: FrontBlock): FrontBlock | undefined {
  if (isOwner(actor)) return block;
  switch (block.show) {
    case "ask":
      return undefined;
    case "pick":
      return block.field === "waiting" ? undefined : block;
    case "facts": {
      const items = block.items.filter((fact) => !isAboutWaiting(fact)).map(freed);
      return items.length ? { ...block, items } : undefined;
    }
    case "list": {
      if (isAboutWaiting(block)) return undefined;
      const { fields, group, ...list } = freed(block);
      return {
        ...list,
        ...(fields && { fields: fields.filter((field) => field !== "waiting") }),
        ...(group && group !== "waiting" && { group }),
      };
    }
    default:
      return block;
  }
}

type Narrowed = Pick<Fact, "where">;

const isAboutWaiting = ({ where }: Narrowed): boolean => [where?.["waiting"]].flat().includes(true);
/** The same rows with those that wait among them. */
const freed = <Rows extends Narrowed>(rows: Rows): Rows =>
  rows.where ? { ...rows, where: withoutWaiting(rows.where) } : rows;

function withoutWaiting({ waiting: _, ...others }: Where): Where {
  return others;
}
