import type { Command, Tool } from "../operation.ts";
import { statusOfPage } from "../setup/status.ts";
import { activity } from "./activity.ts";
import { comment, comments } from "./comments.ts";
import { remove } from "./delete.ts";
import { design } from "./design.ts";
import { labels } from "./labels.ts";
import { list } from "./list.ts";
import { move } from "./move.ts";
import { projects } from "./projects.ts";
import { publish } from "./publish.ts";
import { read } from "./read.ts";
import { reindex } from "./reindex.ts";
import { search } from "./search.ts";

/** In the order of the help. */
export const PAGE_COMMANDS: readonly Command[] = [
  publish.command,
  design.command,
  list.command,
  labels.command,
  projects,
  comments.command,
  comment.command,
  activity.command,
  reindex,
  search.command,
  move.command,
  statusOfPage,
  read.command,
  remove.command,
];

/** In the order that agents see them in. */
export const PAGE_TOOLS: readonly Tool[] = [
  design.tool,
  publish.tool,
  read.tool,
  list.tool,
  labels.tool,
  activity.tool,
  comments.tool,
  comment.tool,
  search.tool,
  move.tool,
  remove.tool,
];
