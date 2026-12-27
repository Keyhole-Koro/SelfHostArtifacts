import type { Command, Tool } from "../operation.ts";
import { remove } from "./delete.ts";
import { request } from "./request.ts";
import { send } from "./send.ts";
import { share } from "./share.ts";
import { status } from "./status.ts";

const SECRETS = [share, request, status, send, remove];
export const SECRET_COMMANDS: readonly Command[] = SECRETS.map((o) => o.command);
export const SECRET_TOOLS: readonly Tool[] = SECRETS.map((o) => o.tool);
