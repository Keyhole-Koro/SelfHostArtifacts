// Each command with --help. A version may do what the command does instead of telling of it, so all this happens with a
// site and on a computer that are thrown away.

import { commandsIn, Terminal } from "../commands.mjs";
import { PUBLIC } from "../site.mjs";

export default async function help(open, version) {
  const site = open(PUBLIC);
  const at = new Terminal(site, version, "new-laptop");
  await at.pair(await site.owner("Alex Kim"));
  at.repository("harbor");
  const { out } = await at.run("help");
  for (const command of commandsIn(out)) {
    version.notes.there.add(command);
    await at.run(`${command.replace("artifact ", "")} --help`);
  }
  await site.noteTables("at the end");
}
