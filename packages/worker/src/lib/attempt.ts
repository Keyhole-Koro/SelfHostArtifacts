/**
 * Runs what must not take the rest down with it: what follows a change that is stored already (the feed,
 * the watches), and each part of the daily cleanup. A failure goes to the Worker's log.
 */
export async function attempt(what: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (e) {
    console.error(what, String(e));
  }
}
