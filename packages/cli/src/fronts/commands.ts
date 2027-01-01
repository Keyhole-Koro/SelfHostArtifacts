import type { Command, Tool } from "../operation.ts";
import { change } from "./change.ts";
import { read } from "./read.ts";

export const FRONT_COMMANDS: readonly Command[] = [read.command, change.command];

export const FRONT_TOOLS: readonly Tool[] = [read.tool, change.tool];
