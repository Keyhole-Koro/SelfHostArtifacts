import { app } from "../../src/index.ts";
import { type signedJson, signedRequest } from "./helpers.ts";
import { createExecutionContext, env, waitOnExecutionContext } from "./runtime.ts";

const WRITES = /\b(?:insert|update|delete)\b/;
/** What is written of every request of an agent, before it is looked at. */
const SIGNATURE = /\b(?:nonces|last_used_at)\b/;

/** Sends a change that is overtaken: `first` happens after it has read what it needs, before it writes. */
export const overtakenBy =
  (first: () => Promise<unknown>): typeof signedJson =>
  async (by, method, path, body) => {
    let overtaken = false;
    const letPass = async () => {
      if (overtaken) return;
      overtaken = true;
      await first();
    };
    const writes = new Map<unknown, D1PreparedStatement>();
    const prepare = (sql: string) => {
      const statement = env.DB.prepare(sql);
      if (!WRITES.test(sql) || SIGNATURE.test(sql)) return statement;
      return {
        bind(...values: unknown[]) {
          const bound = statement.bind(...values);
          const write = {
            run: () => letPass().then(() => bound.run()),
            first: () => letPass().then(() => bound.first()),
          };
          writes.set(write, bound);
          return write;
        },
      };
    };
    const batch = async (list: unknown[]) => {
      if (list.some((it) => writes.has(it))) await letPass();
      return env.DB.batch(list.map((it) => writes.get(it) ?? (it as D1PreparedStatement)));
    };
    const ctx = createExecutionContext();
    const res = await app.fetch(
      await signedRequest(by, method, path, { body: JSON.stringify(body) }),
      { ...env, DB: { prepare, batch } as unknown as D1Database },
      ctx,
    );
    await waitOnExecutionContext(ctx);
    return res;
  };
