/** Loads libraries into the sandbox: each comes with the first diagram that needs it, and once. */
import { make } from "../../ui/dom.browser.ts";
import type { Library } from "../document.ts";

const loading = new Map<string, Promise<boolean>>();

/** Whether they are there now. They run in this order, whichever comes first. */
export async function load(...libraries: Library[]): Promise<boolean> {
  const loaded = await Promise.all(libraries.map(one));
  return loaded.every(Boolean);
}

function one({ url: src, integrity }: Library): Promise<boolean> {
  let known = loading.get(src);
  if (!known) {
    known = new Promise((done) => {
      const [onload, onerror] = [() => done(true), () => done(false)];
      document.head.append(make("script", { src, integrity, crossOrigin: "anonymous", async: false, onload, onerror }));
    });
    loading.set(src, known);
  }
  return known;
}
