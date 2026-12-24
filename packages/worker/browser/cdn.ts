import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import type { Route } from "playwright";

const KEPT = join(import.meta.dirname, "../node_modules/.cache/cdn");
const TYPES: Record<string, string> = { ".css": "text/css", ".wasm": "application/wasm" };

/**
 * Answers a page that asks a CDN for a library, such as an editor. The first time the file comes from there and is
 * kept, so later runs need no network. The browser compares the integrity hashes as always.
 */
export async function answerLikeCdn(route: Route): Promise<void> {
  const url = route.request().url();
  const file = join(KEPT, encodeURIComponent(url));
  await route.fulfill({
    body: kept(file) ?? (await fetched(url, file)),
    contentType: TYPES[extname(new URL(url).pathname)] ?? "text/javascript",
    headers: { "access-control-allow-origin": "*" },
  });
}

function kept(file: string): Buffer | undefined {
  try {
    return readFileSync(file);
  } catch {
    return undefined;
  }
}

async function fetched(url: string, file: string): Promise<Buffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}.`);
  const body = Buffer.from(await response.arrayBuffer());
  mkdirSync(KEPT, { recursive: true });
  // Other test files may ask for the same at this moment, and must not find half of it.
  writeFileSync(`${file}.${process.pid}`, body);
  renameSync(`${file}.${process.pid}`, file);
  return body;
}
