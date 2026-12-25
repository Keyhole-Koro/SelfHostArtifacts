import type { Command, Tool } from "../operation.ts";
import { create, grant, list, revoke, rotate } from "./collection-commands.ts";
import { addTarget, importValue, listTargets, push, removeTarget, status, targetTool } from "./delivery-commands.ts";
import { devices, init, key, recover } from "./key-commands.ts";
import { destroy, ledger, put, show, use } from "./value-commands.ts";

/** In the order of the help. */
export const VAULT_COMMANDS: readonly Command[] = [
  init,
  key,
  devices.command,
  create.command,
  list.command,
  show,
  put.command,
  use.command,
  ledger,
  grant.command,
  revoke,
  rotate,
  destroy.command,
  recover,
  addTarget,
  removeTarget,
  listTargets,
  status.command,
  push.command,
  importValue,
];

/** In the order that agents see them in. */
export const VAULT_TOOLS: readonly Tool[] = [
  list.tool,
  create.tool,
  put.tool,
  use.tool,
  devices.tool,
  grant.tool,
  destroy.tool,
  status.tool,
  targetTool,
  push.tool,
];
