# Changing the code

Bug reports and pull requests are welcome. For something larger, open an issue first and say what you would like to do
with it: that is quicker than finding out afterwards that it does not fit.

## Begin

Node 22.20 or newer.

```bash
pnpm install
pnpm test                    # the light tests, in about a minute
pnpm test issues --watch     # those with "issues" in their path, again after every change
pnpm typecheck
pnpm check                   # lint, format and the order of imports; `pnpm format` puts most of it right

cd packages/worker
cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply artifacts --local
pnpm dev                     # http://localhost:8787, where you are the owner without signing in
cd ../cli
node src/cli.ts login --host localhost:8787
```

## Where things are

| | |
|---|---|
| `packages/worker` | The site: a Cloudflare Worker, with its database's migrations and what runs in the browser |
| `packages/cli` | The command, which is the MCP server too |
| `packages/shared` | What both have to agree on: the forms of requests and answers, and the cryptography |
| `packages/testing` | The `expect` of the tests |
| `skills` | What agents read about making and publishing pages |
| `docs` | For users, but for two: [code.md](docs/code.md), how the code is laid out and the rules that it follows, and [design.md](docs/design.md), what is built and why (Japanese) |

Please read `docs/code.md` before the first change. It is short.

## Tests

| | |
|---|---|
| `pnpm test` | On Node, with stand-ins for D1 and R2 that keep Cloudflare's limits |
| `pnpm test:runtime` | On the real Workers runtime: the database, the files, and how many rows each screen reads |
| `pnpm test:browser` | The site in Chromium. Once before: `npx playwright install chromium` |
| `pnpm test:browser --webkit` | The same in Safari's engine, with Docker or Podman |
| `pnpm compare` | What the site and the command answer in another way than before your change |

A word after any of them picks the tests with that word in their path. To see what a change does to how the site looks,
have every screen drawn at each size, in both languages, in light and in dark:

```bash
LOOK_AT=test-results/look pnpm test:browser every-screen
LOOK_AT=test-results/look LOOK_ONLY="board|idea" pnpm test:browser every-screen --webkit
```

In a browser test nothing glides: every window asks for reduced motion, and a thing is at once where it goes. A test of
what moves opens its window with `MOVING`, and `moves()` tells it where each thing began and ended, and how long it
took (`packages/worker/browser/motion.test.ts`).

`pnpm screenshots` takes the pictures of the README again, from a throw-away site with the pages in `examples/`.

## A pull request

- One thing each, with a test that fails without it.
- What people read is in English and in Japanese, in the `words.ts` beside it. If you do not write one of them, say so.
- A title in the form `fix(cli): say why a file is refused`.
- Made-up names in tests and examples: a harbour, Alex, Sam, Robin.
- If somebody has to do something when they update, say it in [CHANGELOG.md](CHANGELOG.md).

A problem of security goes [another way](SECURITY.md).
