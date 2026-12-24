/** An error whose message is meant for the agent (or person) as is. */
export class ArtifactError extends Error {
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(message: string, code = "error", details: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

/**
 * What a command that failed prints on standard error, after what it said on its way: one line for a
 * mistake that can be expected, such as a file that cannot be read, and the stack for a fault in here.
 * With `json`, one line of {"error": {"code", "message"}} for both.
 */
export function formatError(e: unknown, json: boolean): string {
  const { code, message, stack, syscall } = e as NodeJS.ErrnoException;
  const expected = e instanceof ArtifactError || syscall !== undefined;
  if (json) return JSON.stringify({ error: { code: expected && code ? code : "unexpected", message: message ?? String(e) } });
  return expected ? message : (stack ?? String(e));
}
