import type { Command, Tool } from "../operation.ts";
import { answer, ask, comment } from "./comment.ts";
import { connect } from "./connect.ts";
import { CHANGES, done, edit, start } from "./edit.ts";
import { unknownVerb, type Verb, verbNamed, verbOf } from "./line.ts";
import { importIssues } from "./linear/import.ts";
import { list } from "./list.ts";
import { milestone } from "./milestone.ts";
import { create } from "./new.ts";
import { next, takes } from "./next.ts";
import { projects, pulse } from "./projects.ts";
import { show } from "./show.ts";
import { sync } from "./sync.ts";
import { deck, work } from "./work.ts";

/** In the order of the help. */
const COMMANDS: Record<Verb, Command> = {
  list: list.command,
  show: show.command,
  new: create.command,
  edit: edit.command,
  start,
  done,
  next: next.command,
  comment: comment.command,
  ask,
  answer,
  projects,
  pulse,
  milestone: milestone.command,
  connect,
  sync,
  import: importIssues,
  // For programs, not for agents: last, so that nobody takes `work` for the way to begin with an issue.
  work,
  deck,
  takes,
};
export const ISSUE_COMMANDS: readonly Command[] = Object.values(COMMANDS);

/** In the order that agents see them in. */
export const ISSUE_TOOLS: readonly Tool[] = [
  list.tool,
  show.tool,
  next.tool,
  create.tool,
  edit.tool,
  comment.tool,
  milestone.tool,
];

/**
 * The command that the words after `codesk issue` name, with the words after its name. An issue alone is shown, and no
 * word at all lists them. `instead` says what does what was probably meant with an option that the command does not take.
 */
export function issueCommandOf(words: string[]): {
  command: Command;
  words: string[];
  instead(option: string): string | undefined;
} {
  const [first = "list", ...after] = words;
  const verb = verbOf(first);
  if (!verb) throw unknownVerb(first);
  const rest = verbNamed(first) ? after : words;
  const instead = (option: string) => {
    if (verb === "show" && option in CHANGES)
      return `\`codesk issue edit ${rest[0] ?? "<key>"} --${option} …\` changes it`;
    if (option === "reviewed") return "only the owner says so, on the page of the issue";
    if (option === "accepted") return "whoever receives the issue says so, on the site";
    if (option === "receiver") return "only the owner names one, on the page of the issue";
    if (option === "label") return "--add-label adds one, --labels a,b sets them all";
    if (verb === "comment" && option === "ask")
      return "`codesk issue ask <key> <question…> [--choice <c>]…` asks the owner";
    if (verb === "answer" && option === "reply-to") return "--question says which question it answers";
    return undefined;
  };
  return { command: COMMANDS[verb], words: rest, instead };
}
