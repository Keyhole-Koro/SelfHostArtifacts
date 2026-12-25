import { app } from "../../src/index.ts";
import { type signedJson, signedRequest } from "./helpers.ts";
import { createExecutionContext, env, waitOnExecutionContext } from "./runtime.ts";

type Send = typeof signedJson;
type Happens = () => Promise<unknown>;

const WRITES = /\b(?:insert|update|delete)\b/;
/** What is written of every request of an agent, before it is looked at. */
const SIGNATURE = /\b(?:nonces|last_used_at)\b/;

/**
 * Sends a change that is overtaken: `first` happens after it has read what it needs, before it writes. Of a change that
 * writes several times, `at` tells which one is meant.
 */
export const overtakenBy = (first: Happens, at = WRITES): Send => meeting({ first }, at);

/** Sends a change at whose heels something follows: `next` happens as soon as it has written. */
export const followedBy = (next: Happens): Send => meeting({ next }, WRITES);

const meeting =
  (others: { first?: Happens; next?: Happens }, at: RegExp): Send =>
  async (by, method, path, body) => {
    let { first, next } = others;
    const writing = async <T>(write: () => Promise<T>): Promise<T> => {
      const [before, after] = [first, next];
      first = next = undefined;
      await before?.();
      const done = await write();
      await after?.();
      return done;
    };
    const writes = new Map<unknown, D1PreparedStatement>();
    const prepare = (sql: string) => {
      const statement = env.DB.prepare(sql);
      if (!at.test(sql) || SIGNATURE.test(sql)) return statement;
      return {
        bind(...values: unknown[]) {
          const bound = statement.bind(...values);
          const write = { run: () => writing(() => bound.run()), first: () => writing(() => bound.first()) };
          writes.set(write, bound);
          return write;
        },
      };
    };
    const batch = (list: unknown[]) => {
      const send = () => env.DB.batch(list.map((it) => writes.get(it) ?? (it as D1PreparedStatement)));
      return list.some((it) => writes.has(it)) ? writing(send) : send();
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
