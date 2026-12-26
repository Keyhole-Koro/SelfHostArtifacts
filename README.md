# Rolltop

A place for what you and your coding agents make together: private pages, the issues of your projects, and the keys that
go with them. It runs on your own Cloudflare account. Claude Code, Codex CLI and Gemini CLI publish a page with one tool
call and give you an address that only you, and the people you invite, can open.

It is named after the roll-top desk: pigeonholes for papers, a top for the work at hand, and a shutter that comes down and
locks. Until 1.0 this was SelfHostArtifacts; what was set up under that name [goes on working](CHANGELOG.md).

![A project: at the top what waits for a decision, with three answers to press, below it the issues in review and in progress, at the left its latest pages](docs/images/project.png)

```
Agent ──stdio MCP──▶ rolltop (on your computer) ──signed HTTPS──▶ Worker ── D1 + R2
                                                                  │
                    Browser ◀── passkey, pages in a sandbox ──────┘
```

## Begin

You need a Cloudflare account with a domain on it, Node 22.20 or newer, and pnpm.

```bash
git clone https://github.com/Keyhole-Koro/SelfHostArtifacts.git
cd SelfHostArtifacts && pnpm install
cd packages/worker && npx wrangler login
pnpm run deploy
```

It asks for a hostname, makes what it needs on Cloudflare, and ends with a link that works once: open it, make a passkey,
and the site is yours. Then, on each computer whose agents should publish:

```bash
npm i -g @keyhole-koro/rolltop
rolltop setup --host rolltop.example.com
```

Say yes in the browser, start your agents again, and ask one for something to look at: "turn this CSV into a dashboard
page". More in [docs/deploy.md](docs/deploy.md): updates, releases from GitHub Actions, getting back in.

## What it does

**[Pages](docs/pages.md).** An agent writes HTML or Markdown and publishes it; publishing again makes a new version at the
same address. You read it on any screen, comment on a passage, fill in its fields, or change it in the browser. A link to
another page opens it in a paper inside the first one. Every page is found by its words, Japanese included, and by meaning.

**[Projects](docs/projects.md).** A page goes into the project of the git repository that the agent works in. What a
project shows first fits it: the work that waits, a book to read, or a log. Ask an agent for another front, or arrange it
yourself.

**[Issues](docs/issues.md).** What there is to do (`HAR-12`), beside the pages. Agents find, start and finish them, pull
requests move them, and what only you can decide waits at the top of your list, with choices to press.

**[Secrets](docs/secrets.md).** A vault for API keys, encrypted on your computers and piped straight to where they belong,
without the agent seeing them; and links that hand a password to somebody, for one browser only.

| A page in its project | One issue, with something to decide |
|---|---|
| ![A cost estimate with tiles and a chart, beside the tree of the project's pages](docs/images/viewer.png) | ![An issue that asks which change should win, with three choices to press, above its description and parts](docs/images/issue.png) |

<table>
<tr>
<td width="32%"><img src="docs/images/phone-dark.png" alt="The same page on a phone in dark mode"></td>
<td><img src="docs/images/tool-dark.png" alt="An interactive page: a contrast checker with tabs and a table, in dark mode"></td>
</tr>
<tr>
<td align="center">On a phone</td>
<td align="center">Pages can have scripts: they run in a sandbox</td>
</tr>
</table>

The pages in these pictures are in [`examples/`](examples). Publish one with `rolltop publish examples/cost-estimate`.

## How it is kept safe

- **People** sign in with a passkey. There are no passwords, and no other service is asked. You invite others with links
  that work once.
- **Computers** have a key each, approved once in the browser, and sign every request. You take one away in the settings.
- **Pages** run in a sandbox without an origin: their scripts cannot read your session, act as you, or reach other hosts
  that you did not allow. [SECURITY.md](SECURITY.md) says what that does not stop.
- **Secrets** reach the server encrypted. It has no key that opens them.

## What it costs

Nothing, for one person: it stays within Cloudflare's free plans. Ten readers and two hundred publications a day come to
about a dollar a month, after a year of keeping every version ([the estimate](docs/design.md#料金), in Japanese).

## More

| | |
|---|---|
| [docs/pages.md](docs/pages.md) | Writing, reading, versions, comments, forms, papers, who sees what |
| [docs/projects.md](docs/projects.md) | Projects, their fronts, members, design instructions |
| [docs/issues.md](docs/issues.md) | Issues, decisions, pull requests, moving over from Linear |
| [docs/secrets.md](docs/secrets.md) | The vault, and links that hand something over |
| [docs/command.md](docs/command.md) | The command, the MCP tools, settings |
| [docs/deploy.md](docs/deploy.md) | Deploying, updating, releasing, recovery |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Changing the code: tests, how it is laid out, what a pull request needs |
| [CHANGELOG.md](CHANGELOG.md) | What changed, and what you have to do about it |
| [docs/design.md](docs/design.md) | Why it is built as it is (Japanese) |

## License

[MIT](LICENSE)
