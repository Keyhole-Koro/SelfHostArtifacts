import type { Command } from "../operation.ts";
import { login } from "./login.ts";
import { open } from "./open.ts";
import { setup, uninstall } from "./setup.ts";
import { skills } from "./skills.ts";
import { status } from "./status.ts";

/** In the order of the help. */
export const SETUP_COMMANDS: readonly Command[] = [setup, login, status, open, skills, uninstall];
