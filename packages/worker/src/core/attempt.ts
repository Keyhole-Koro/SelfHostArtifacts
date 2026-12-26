/**
 * Runs what must not take the rest down with it: what follows a change that is stored already (the feed,
 * the watches), and each part of the daily cleanup. A failure goes to the Worker's log, and gives undefined.
 */
export async function attempt<T>(what: string, run: () => Promise<T>): Promise<T | undefined> {
  try {
    return await run();
  } catch (e) {
    console.error(what, String(e));
    return undefined;
  }
}
