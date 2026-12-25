import type { z } from "zod";
import type { Agent } from "./agent.ts";
import type { Line, Options, Syntax } from "./options.ts";

/**
 * What can be done is described once, in a record: `artifact search` and the tool `search` of the MCP server are made
 * from the same one. It stands beside the code that does the work, in the folder of what it is about, whose commands.ts
 * lists it.
 */

/** A command as a person or a script runs it. */
export interface Command<O extends Options = Options, Least extends number = number, R = unknown>
  extends Syntax<O, Least> {
  /** Its lines in the help, as they are printed. */
  help: string;
  run(line: Line<O, Least>): Promise<R>;
  /** What a person reads of what came of it. A command without it prints by itself. */
  text?(result: R, line: Line<O, Least>): string | Uint8Array;
  /** What --json prints instead; the result itself, if not given. */
  json?(result: R): unknown;
  /** The text is written as it is, with no line end added. */
  raw?: true;
  /** Not all of it was done: the exit code says so. */
  failed?(result: R): boolean;
}

export type Zod = typeof z;
type Fields = Record<string, z.ZodType>;
type Input<F extends Fields> = z.output<z.ZodObject<F>>;

/** A tool of the MCP server, as an agent calls it. */
export interface Tool<F extends Fields = Fields> {
  name: string;
  title: string;
  /** What an agent goes by when it decides whether and how to call it. */
  description: string;
  annotations?: { readOnlyHint?: true; destructiveHint?: true };
  /** What it takes. zod is handed in, so that it is loaded for the MCP server and not for every command. */
  input(zod: Zod): F;
  /** Returns what the agent reads. */
  run(input: Input<F>, agent: Agent): Promise<string>;
}

/** These two give a record its types, and forget them: lists hold commands and tools of any kind. */
export const command = <O extends Options, Least extends number, R>(c: Command<O, Least, R>): Command => c;
export const tool = <F extends Fields>(t: Tool<F>): Tool => t;

type Say<I, R> = (result: R, input: I) => string;

/**
 * An operation that a command and a tool do alike. Only what they are given and how it is told differ; where more does,
 * there is a command() and a tool() instead.
 */
export function operation<F extends Fields, O extends Options, Least extends number, R>(o: {
  /** "vault create" is `artifact vault create` and the tool vault_create. */
  name: string;
  command: Omit<Command<O, Least>, "name" | "run" | "text" | "json" | "failed"> & {
    /** What the tool takes, read from a command line. */
    input(line: Line<O, Least>): Input<F>;
  };
  tool: Omit<Tool<F>, "name" | "run">;
  run(input: Input<F>): Promise<R>;
  text: Say<Input<F>, R> | { person: Say<Input<F>, R>; agent: Say<Input<F>, R> };
  /** What --json prints; the result itself, if not given. */
  json?(result: R): unknown;
}): { command: Command; tool: Tool; run(input: Input<F>): Promise<R> } {
  const { input, ...rest } = o.command;
  const say = typeof o.text === "function" ? { person: o.text, agent: o.text } : o.text;
  return {
    run: o.run,
    command: command({
      ...rest,
      name: o.name,
      run: async (line) => {
        const given = input(line);
        return { given, result: await o.run(given) };
      },
      text: ({ given, result }) => say.person(result, given),
      json: ({ result }) => (o.json ? o.json(result) : result),
    }),
    tool: tool({
      ...o.tool,
      name: o.name.replaceAll(" ", "_"),
      run: async (given) => say.agent(await o.run(given), given),
    }),
  };
}
