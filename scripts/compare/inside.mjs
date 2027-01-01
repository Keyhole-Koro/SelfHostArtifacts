// Loaded into each process of the command line before its own code (node --import). It has the clock and the chance of
// the session, waits without losing time, and reaches nothing but the session: commands.mjs answers what it asks for.

import { clock, shuffle } from "./fixed.mjs";

const waiting = new Map();
let asked = 0;

process.on("message", ({ id, now, seed, answer }) => {
  clock.now = now;
  if (seed) {
    shuffle(seed);
    process.send({ ready: true });
  }
  waiting.get(id)?.(answer);
  waiting.delete(id);
  if (!waiting.size) process.channel.unref();
});
process.channel.unref(); // a command ends when it has nothing more to do, and not when the session does

globalThis.fetch = async (input, init) => {
  const id = ++asked;
  const request = new Request(input, init);
  const { method, url } = request;
  const body = Buffer.from(await request.arrayBuffer()).toString("base64");
  const answer = await new Promise((done) => {
    waiting.set(id, done);
    process.channel.ref();
    process.send({ id, now: clock.now, method, url, headers: [...request.headers], body });
  });
  if (!answer) throw new TypeError("fetch failed");
  return new Response(answer.body ? Buffer.from(answer.body, "base64") : null, answer);
};

/** What setTimeout is in the bundle of the command line: the time passes at once. */
globalThis.waitNoTime = (then, ms = 0, ...given) => {
  clock.now += ms;
  return setImmediate(then, ...given);
};
