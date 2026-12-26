# SelfHostArtifacts

Private HTML pages for coding agents, on your own Cloudflare account. Codex CLI, Gemini CLI and
Claude Code publish a page with one MCP tool call and get back a URL that only you (and the
viewers you add) can open — like Claude's Artifacts, but self-hosted and for any agent.

![An artifact open in the viewer: a cost estimate with stat tiles and a chart](docs/images/viewer.png)

```
Agent ──stdio MCP──▶ artifact (CLI on your computer) ──signed HTTPS──▶ Worker ── D1 + R2
                                                                        │
                       Browser ◀── passkey sign-in, sandboxed viewer ───┘
```

- **One hostname**, e.g. `artifacts.example.com`: `/` shows what waits for you, your projects and
  the latest pages, `/p/<project>` one project, `/a/<id>` a page. `/settings` is for people,
  computers and all the rest.
- **People** sign in with a passkey (fingerprint, face or screen lock). No OAuth app, no
  passwords. The owner invites viewers with single-use links, and a QR code on the account page
  signs in your phone.
- **Agents** never hold a password: each computer gets its own Ed25519 key, approved once in the
  browser (`artifact login`), and signs every request.
- **Pages are isolated**: they run in a CSP sandbox with an opaque origin, so a page's scripts
  cannot read your session, call the API as you, or reach other hosts unless you allow it.
- **Papers in papers**: a link to another page, or to one of a page's PDFs (with find and zoom,
  PDF.js in the same sandbox), opens it in a paper inside the page, and a link in that paper opens
  a paper inside it. Drag a paper's bar to move it (before or after a page's own content, in the
  simple arrangement), float it over the others, or drag a link (or a page in the side list) out to
  open it where you let go. The papers you leave open come back when you reload the page (kept in
  this browser, for that page). In a page's **Details**, under **How papers open**, pick **Simple**
  (each keeps the size you give it) or **Paper in paper**
  ([paper-in-paper](https://github.com/Keyhole-Koro/paper-in-paper): the papers you use get more
  room, and the others fold into tabs).
- **Issues** (`HAR-12`) for what there is to do, beside the pages: agents find, start and finish them, pull
  requests move them, and what only you can decide waits at the top of your list ([Issues](#issues)).
- **A vault** for API keys and passwords: values are encrypted on your computers (device keys in the
  OS keyring, plus a recovery key), opened only there, and piped straight into `gcloud`, `gh`,
  `wrangler` or `circleci`, so they never enter an agent's conversation or the server in plain text.
- **Costs**: within Cloudflare's free tiers for personal use (estimate in [docs/design.md](docs/design.md)).

## What it looks like

You ask an agent for a page; it writes the HTML following the bundled design skill and publishes it.
Roughly, in Claude Code:

```text
> Make a page comparing our Cloudflare costs for personal and heavier use.

● selfhost-artifact-design (skill)
● Write examples/cost-estimate/index.html
● artifact.publish({ file_path: ".../cost-estimate/index.html" })
  ⎿ Published: https://artifacts.example.com/a/kfrxazsjwefc1xnf (version 1, private)

The page is at https://artifacts.example.com/a/kfrxazsjwefc1xnf
```

Ask for a change and it republishes to the same URL as version 2; older versions stay under
**Versions**.

<table>
<tr>
<td width="32%"><img src="docs/images/phone-dark.png" alt="The same page on a phone in dark mode"></td>
<td><img src="docs/images/tool-dark.png" alt="An interactive page: a contrast checker with tabs and a table, in dark mode"></td>
</tr>
<tr>
<td align="center">Phone, dark mode</td>
<td align="center">Interactive pages work too (scripts run in the sandbox)</td>
</tr>
</table>

| Your pages | Settings |
|---|---|
| ![The list of published artifacts with titles, descriptions, versions and search](docs/images/list.png) | ![Settings: people with their passkeys, invite links and devices](docs/images/settings.png) |

The sample pages are in [`examples/`](examples); publish one yourself with
`artifact publish examples/cost-estimate`.

## Issues

A project can keep issues: what is wrong or wanted, how far it is, and what hangs together with what.

| What there is to do | One issue, with something to decide |
|---|---|
| ![The issues of a project: two that need a decision on top, then those in progress, in review and to do](docs/images/issues.png) | ![An issue that asks which change should win, with three choices as buttons, above its description and parts](docs/images/issue.png) |

- **Agents work with them.** The MCP tools and `artifact issue` find the issues of the git repository you are in, start one
  on a branch (refused while another branch has it), tick its boxes and write down what they found.
- **What only you can decide is asked there**, with choices to pick from and the one that the agent would take. The issue
  waits at the top of your list, and a badge shows it on every page, until you answer.
- **Pull requests move them.** One whose branch or title names an issue puts it In Review when it is opened, and Done when it
  is merged into the default branch. `Part of HAR-12` in its description leaves the issue open, `Related to HAR-12` only
  links it. Run `artifact issue connect` in the repository and say yes in the browser: it sets up the webhook with `gh`,
  and with `--autolink`, `HAR-12` becomes a link on GitHub. A whole organization is connected by hand in the settings of
  a project. Without a webhook, `artifact issue sync` asks `gh`.
- **They come over from Linear** with their numbers, states, labels, comments, links and pictures:
  `artifact issue import linear --team HAR --dry-run` says what would come, and without `--dry-run` it does. It only reads
  there. Run it again to take in what changed since; an issue that you changed here meanwhile is left as it is, and one
  that a pull request has moved here stays in its state.

To begin, ask an agent to "make an issue for this", or run `artifact issue new "Search is slow" --key HAR` in a repository
(the key is named once per project). There is a list, a board and a page for each issue at `/issues`; everything is in
Markdown, and pictures can be pasted.

## Deploy

You need a Cloudflare account with a zone (domain) for the hostname, Node 22.20+ and pnpm.

```bash
git clone https://github.com/Keyhole-Koro/SelfHostArtifacts.git
cd SelfHostArtifacts && pnpm install
cd packages/worker
npx wrangler login
pnpm run deploy
```

The script asks for the hostname, creates the D1 database and the R2 bucket, applies migrations,
deploys and generates the secrets. Nothing outside Cloudflare is needed. At the end it prints a
**one-time owner link**: open it and create a passkey, and you own the deployment.

```
Open this link to create the owner's passkey (works once, for 1 day):

  https://artifacts.example.com/invite/…
```

Then, in **Settings → People → Create an invite link**, invite viewers. Each link works once; the
person opening it creates their own passkey. Add a passkey for each of your devices under
**Settings → Account** (passkeys synced by iCloud Keychain or Google Password Manager follow you
anyway).

Pages are grouped by **project**: a new page goes into the project named after the git
repository the agent works in, and the projects stand at the side of every screen. Inside a
project, pages form a tree: publish a page with `parent` to put it under another, and move it in
its **Details** or with `artifact move`. In a project's settings you say what it is about, which
agents read, and choose who sees it: every viewer, or only the members you add (editors among
them may also rearrange its pages).

What a project **shows first** fits it by itself: what waits for you and the work in hand, or,
without issues, its pages to read. To have something else there, ask an agent for it, move the
blocks yourself, or write what you wish under **Change this screen**: the next agent that does
something in the project hears of it. What you asked for is there at once. An agent's own idea waits
for your yes, unless it is one small addition: that is marked as new, and one button takes it away.

Every page is searchable by its text, Japanese included, and by meaning: a page that says the
same thing in other words is found too (Workers AI and Vectorize, within their free plans for a
personal site). Use **Search**, or `search` from an agent. Pages published before search
existed get their text with `artifact reindex`, and **Settings → Search** adds them to what is found
by meaning. The CLI reads a page's text and links when it publishes, so a page shows which pages
link to it (**Details → Linked from**), a link to another page opens it in the viewer, and
**Versions → Changes** shows what changed in the text.

People write pages too: **New page** in a project's list of pages (or **Details → New page under
this one**) opens an editor in the browser, in Markdown or as you see it. Anyone who can see a page
can **comment** on it, on the whole page or on a passage they select; threads take replies and can
be resolved. Agents read them with `comments` and answer with `comment`, so "fix what the comments
say" works.

To hear about new pages, changes and comments, turn on **Tell me what changes** in a page's
**Details**, or **Notify me** in a project's **Activity**; name someone with `@` in a comment to tell
them. **Notifications** counts what you have not read, and **Activity** shows what changed lately
(`activity` for agents).

**Labels** group pages across projects ("decision", "draft"): add them when publishing
(`--labels`), with `artifact labels`, or in a page's **Details**; click one to see its pages,
or search with `label:decision`.

A page written in the browser can start from a **template** (meeting notes, a decision record,
a how-to, or any page of the project labeled `template`), and Markdown pages can hold
**macros**, each on a line of its own: `{{toc}}`, `{{children}}`, `{{recent}}`,
`{{label decision}}` and `{{include <page url>}}`. The editor's Insert menu adds them.

Markdown pages can be **forms** too: `{{field}}` in a sentence or a table cell, and task boxes
(`- [ ]`). The people who may edit the page fill them in right where they read it, without
opening the editor, and it **saves by itself** a moment after they stop typing. Each save is a
new version, merged with what others saved meanwhile; the feed and the bell tell one person's
sitting once. The values go into the text (`{{field: Sam Lee}}`, `- [x]`), so agents `read` them.

A page can be **restricted**: only some people edit it, or only some people see it. The
restriction holds for the pages under it too, and every list, search, feed and notification
leaves out what a person may not see. The owner (and so every agent) sees everything.

Agents make pages by a design skill that comes with the CLI. To have them **your way**, write
**design instructions** (**Settings → How pages look**, or a project's settings): a Markdown
page in your own words, about language and tone, colours, what to draw, what to leave out. One
counts for every page, and a project can have its own, which go before those. Agents get them with
`design` before they write a page. It is an ordinary page with the label `design-instructions`, so
you change it in the editor and find older versions in its history; only you can change it, and one
that someone else saved last is not followed.

When two people edit the same page, each sees that the other is editing, and a page open in
the browser says when a newer version is saved. Saving after someone else merges the two:
changes to different lines are kept together, and lines both changed are marked to settle.

Pages an agent wrote in HTML can be changed in the browser too: **Details → Edit the HTML** opens
their text files in a code editor with a live preview, and saving makes a new version.

To show a page to someone without an account, open it and choose **Details → Public link**:
anyone with that link can view the latest version, without signing in, for 30 days. You can extend
it, replace it with a new link or turn it off; agents cannot make pages public.

To hand someone a password or an API key, an agent can make a **share link** (`secret_share`):
it encrypts the values on your computer and puts the key after the `#` of the link, which browsers
never send to the server. The first browser that opens the link and presses Show reads them; from
then on no other browser can, even with the link. If you want to compare key fingerprints before
anything is sent, use a **secret request** instead (`secret_request`, then `secret_send` once the
recipient has opened it). Either way the Worker only ever stores ciphertext, which is deleted when
the recipient is done or the link expires (72 hours by default). **Settings → Secrets** shows who
opened each link.

Lost every passkey? Run `pnpm run deploy --owner-link` for a new owner link. `artifact open`
creates a view-only browser session and cannot change passkeys, people or devices.

Run `pnpm run deploy` again to update. It reuses `wrangler.local.toml` (git-ignored) and only sets
secrets that are missing. All Cloudflare resources are declared in `wrangler.toml`.


### Deploy from GitHub Actions

After the first deploy, pushing the `publish` branch releases from GitHub Actions:
`deploy-worker.yml` deploys the Worker (tests first, then migrations, deploy and a health check),
and `publish-cli.yml` publishes the CLI to npm when `packages/cli/package.json` has a version that
is not on npm yet. `main` only runs the tests. To release, push `main` into `publish`:

```bash
git push origin main:publish
```

In your fork, add under Settings → Secrets and variables → Actions:

| Kind | Name | Value |
|---|---|---|
| Secret | `CLOUDFLARE_API_TOKEN` | API token from the "Edit Cloudflare Workers" template, plus **D1: Edit** |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | Your account id (`npx wrangler whoami`) |
| Variable | `APP_HOST` | Your hostname |
| Variable | `D1_DATABASE_ID` | `database_id` from `wrangler.local.toml` |

Without `APP_HOST` the deploy job is skipped, so forks do not try to deploy. The CLI is published
with npm trusted publishing, so no npm token is stored; register `publish-cli.yml` as the
package's trusted publisher on npmjs.com.

## Use it from your agents

On each computer:

```bash
npm i -g @keyhole-koro/artifacts
artifact setup --host artifacts.example.com
```

`setup` pairs the computer (approve it in the browser as the owner), registers the MCP server with
every agent it finds (`codex mcp add`, `gemini mcp add --scope user`, `claude mcp add --scope user`)
and installs two skills, `selfhost-artifact-design` (how to write a good page) and `selfhost-artifact-publish` (when
and how to publish), into `~/.agents/skills` and `~/.claude/skills`. Restart the agents afterwards.

Then ask an agent for a page — "turn this CSV into a dashboard page" — and it writes the HTML,
calls `publish` and gives you the link. Ask for a change and it republishes to the same URL.

### MCP tools

| Tool | What it does |
|---|---|
| `publish` | Publish a local `.html` file, or a folder with `index.html`; the same file again updates the same URL |
| `design` | Your own design instructions, for every page and for the project: what an agent reads before it writes a page |
| `read` | Read a published page or one of its files |
| `list` | Recent pages, optionally of one project |
| `move` | Move a page to another project, under another page, or to another place among its siblings |
| `search` | Find pages by words in their title, description or text |
| `activity` | What changed lately: new pages, changes and comments |
| `labels` | Read a page's labels, or add and remove some |
| `comments` | Read a page's comment threads |
| `comment` | Comment on a page, or reply in a thread and resolve it |
| `delete` | Move a page to the trash (restorable in Settings for 30 days) |
| `issue_list`, `issue_read` | The issues of the project (by state, label, milestone or words); one issue whole, with its comments |
| `issue_create`, `issue_update` | Make an issue; change its state, branch, description, boxes, labels, parts and links |
| `issue_comment` | Write under an issue, or ask you to decide something, with choices and the one that the agent would take |
| `issue_milestone` | Make or change a milestone: an aim that several issues lead to |
| `front_read`, `front_change` | What a project shows first, why, and what you wished for there; change it, when you want that |
| `secret_share` | Encrypt values from a local file and make a link that only the first browser to open it can read |
| `secret_request` | Make a link for handing a secret to someone |
| `secret_status` | Whether the link was opened (when, from where) and the recipient's key fingerprint |
| `secret_send` | Encrypt values from a local `.env`, JSON or text file for the recipient's browser |
| `secret_delete` | End a secret request and delete its ciphertext |
| `vault_list` | The vault's collections, or the secrets of one (names and the ledger, never values) |
| `vault_put` | Encrypt a value from a local file (or one generated on the spot) and store it as a new version |
| `vault_use` | Open a value on this computer and pipe it into `gcloud secrets versions add`, `gh secret set`, `wrangler secret put` or `circleci context store-secret`, and nothing else; output that contains the value is withheld. It writes no files: people use `artifact vault use --out` |
| `vault_create`, `vault_grant`, `vault_devices` | Make a collection; let another computer read it (after comparing key fingerprints); list computers with a vault key |
| `vault_destroy` | Destroy one version's value, or delete a secret, when the user asks |
| `vault_target`, `vault_status` | Where a value must go (`gcp://`, `circleci://`, `github://`, `wrangler://`; an `envfile://` only from a terminal), and whether the current version arrived there |
| `vault_push` | Deliver stale values to their targets (plan only, unless `apply: true`); each delivery is recorded |

### CLI

```bash
artifact publish ./report.html            # or a folder; prints the URL
artifact publish ./site --allow-connect api.example.com
artifact design [--project Harbor]        # your own design instructions, as agents get them
artifact list [--project Harbor]          # pages are grouped by project
artifact projects                         # projects and how many pages each has
artifact search 要求の列 ring                # pages with every word, Japanese included
artifact reindex                          # send older pages' text, so search finds them
artifact comments https://artifacts.example.com/a/<id>   # open comment threads
artifact comment https://artifacts.example.com/a/<id> "Done" --reply-to <thread> --resolve
artifact move https://artifacts.example.com/a/<id> Harbor
artifact publish ./setup.html --parent https://artifacts.example.com/a/<id>   # a page under another
artifact publish ./build/atlas --url https://artifacts.example.com/a/<id>   # a folder with artifact-set.json: a set of pages
                                          # (the result ends with what the pages' bars say they were made from)
artifact publish ./build/atlas --prune     # and move the set's pages the build no longer makes to the trash
artifact move https://artifacts.example.com/a/<id> --parent top --position 1
artifact read https://artifacts.example.com/a/<id> data.json
artifact delete https://artifacts.example.com/a/<id>
artifact status
artifact status https://artifacts.example.com/a/<id>   # a page's version, and what its bar says it was made from
artifact open [url]                       # open a view-only browser session with this computer's key
artifact issue list                       # the open issues of this repository's project (--everywhere: of all)
artifact issue HAR-12                     # one issue with its comments
artifact issue new "Search is slow" --label Bug --body-file ./notes.md   # --key HAR for a project's first one
artifact issue start HAR-12               # In Progress, on the branch you are on
artifact issue ask HAR-12 "Which one?" --choice "This" --choice "That" --recommend "That"   # it waits for your decision
artifact issue answer HAR-12 "That"       # your decision, in your name
artifact issue connect                    # from now on this repository's pull requests move the issues they name
artifact issue sync                       # take in what gh says of the latest pull requests
artifact issue --help                     # everything else about issues
artifact front read                       # what this repository's project shows first, and what you wished for there
artifact front change --help              # how an agent changes that from a shell
artifact secret share ./mail.env --label "Mail passwords" --key SMTP_PASSWORD=notify@example.com
                                                         # prints the link, with its key after #
artifact secret request --label "Mail passwords"        # prints the recipient's link
artifact secret status <id>                              # opened? key fingerprint
artifact secret send <id> ./mail.env --key SMTP_PASSWORD=notify@example.com
artifact vault init                       # this computer's key and the owner key; prints the recovery key once
artifact vault create harbor-prod         # a collection: one per project and environment
artifact vault put harbor-prod MAIL_API_KEY --from ./mail.key --used-by "Cloud Run harbor-web"
artifact vault put harbor-prod SESSION_SECRET --generate   # a new random value, never shown
artifact vault use harbor-prod MAIL_API_KEY --run -- gcloud secrets versions add mail-api-key --data-file=-
                                          # --run takes only commands that store a secret: gcloud secrets versions add,
                                          # gh secret set, wrangler secret put, circleci context store-secret
artifact vault use harbor-prod MAIL_API_KEY --out /tmp/mail.key   # a 0600 file
artifact vault grant harbor-prod my-laptop   # after comparing `artifact vault key` fingerprints
artifact vault revoke harbor-prod old-laptop # take it away and replace the collection key
artifact vault recover --recovery-key-file ./recovery.txt   # a new computer, with the recovery key
artifact vault target add harbor-prod MAIL_API_KEY gcp://harbor-123456/harbor-mail-api-key
artifact vault target add harbor-prod MAIL_API_KEY "circleci://<organization id>/harbor-prod/MAIL_API_KEY_PROD?token=tools/CIRCLECI_API_TOKEN"
artifact vault status harbor-prod         # which targets have the current version, which are stale
artifact vault push harbor-prod --dry-run && artifact vault push harbor-prod   # deliver what is stale
artifact vault import harbor-prod PAYMENTS_KEY gcp://harbor-123456/harbor-payments-key   # take an existing value in
artifact uninstall                        # remove the MCP registrations and skills
```

`--profile <name>` keeps a separate deployment or key; `--json` gives machine-readable output;
`--browser chrome` (or `ARTIFACT_BROWSER=chrome`) picks the browser for `login` and `open`, Flatpak
browsers included; `ARTIFACT_BROWSER=none` only prints the link.

## Development

Needs Node 22.20 or newer.

```bash
pnpm install
pnpm test                    # the light tests, in about a minute
pnpm test issues --watch     # those with "issues" in their path, again after every change
pnpm test:runtime            # D1, R2 and some of the tests on the real Workers runtime
pnpm test:browser            # the site in Chromium (once: npx playwright install chromium)
pnpm test:browser --webkit   # the same in WebKit, Safari's engine (with Docker or Podman)
pnpm compare                 # what the site and the command line answer in another way than before your changes
pnpm typecheck
pnpm check                   # lint, format and the order of imports, with Biome
pnpm format                  # writes what Biome can put right by itself

cd packages/worker
cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply artifacts --local
pnpm dev           # http://localhost:8787, DEV_LOGIN signs you in as the owner

cd ../cli
node src/cli.ts login --host localhost:8787
```

`DEV_LOGIN` skips sign-in (you become the owner) and is refused unless `APP_HOST` is localhost.

Node's own test runner runs the tests, bundled by `scripts/test.mjs`; `packages/testing` has the
`expect` they use. The Worker's tests run on Node too, with stand-ins for D1 and R2 that keep
Cloudflare's limits (`packages/worker/test/support`).

To see what a change does to how the site looks, have the test of every screen draw them all, at each
size, in both languages, in light and in dark. `LOOK_ONLY` picks some by the names they have in that test:

```bash
LOOK_AT=test-results/look pnpm test:browser every-screen
LOOK_AT=test-results/look LOOK_ONLY="board|idea" pnpm test:browser every-screen --webkit
```

`pnpm compare` is there for the rebuild that leads to 1.0, which touches nearly all of the code and
must not change an answer by accident; after that it will be made smaller.

To retake the screenshots in this README after changing the UI:

```bash
npx playwright install chromium   # once
pnpm screenshots                  # or: pnpm screenshots list settings
```

It starts a throwaway local deployment, adds sample people, publishes the pages in `examples/`
through the real CLI and writes `docs/images/*.png`. The shots are listed at the top of
`scripts/screenshots.mjs`.

How the code is laid out, with the rules that it follows, is in [docs/code.md](docs/code.md); the design (in Japanese) is
in [docs/design.md](docs/design.md).

## License

MIT
