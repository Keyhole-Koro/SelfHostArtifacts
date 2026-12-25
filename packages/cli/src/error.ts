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

/** What to throw at a command line, or at what an agent gives a tool, that makes no sense. */
export const badArgs = (message: string) => new ArtifactError(message, "bad_args");

/**
 * What a command that failed prints on standard error, after what it said on its way: one line for a
 * mistake that can be expected, such as a file that cannot be read, and the stack for a fault in here.
 */
export function formatError(e: unknown): string {
  const { message, stack, syscall } = e as NodeJS.ErrnoException;
  return e instanceof ArtifactError || syscall !== undefined ? message : (stack ?? String(e));
}
