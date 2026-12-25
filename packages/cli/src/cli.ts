#!/usr/bin/env node
import { runCommand } from "./commands.ts";
import { formatError } from "./error.ts";

runCommand(process.argv.slice(2)).catch((e: unknown) => {
  console.error(formatError(e));
  process.exit(1);
});
