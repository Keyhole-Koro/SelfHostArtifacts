# The command and the tools

`rolltop` is the command on your computer. It also is the MCP server through which agents use the site.

```bash
npm i -g @keyhole-koro/rolltop
rolltop setup --host rolltop.example.com
```

`setup` pairs the computer (approve it in the browser as the owner), registers the MCP server `rolltop` with Codex,
Gemini CLI and Claude Code where it finds them, and installs two skills, `rolltop-design` (how to make a good page) and
`rolltop-publish` (when and how to publish), into `~/.agents/skills` and `~/.claude/skills`. Start the agents again
afterwards. `rolltop uninstall` takes both away.

## Commands

`rolltop help` has all of them, `rolltop help issue` those on issues.

| | |
|---|---|
| `rolltop publish <file or folder>` | Publish; the same one again updates the same address ([pages.md](pages.md)) |
| `rolltop list`, `search`, `read`, `activity`, `projects` | Find pages, read them, see what changed |
| `rolltop comments`, `comment`, `labels`, `move`, `delete` | Work with a page |
| `rolltop issue …` | Issues ([issues.md](issues.md)) |
| `rolltop front read`, `front change` | What a project shows first ([projects.md](projects.md)) |
| `rolltop design` | Your design instructions, as agents get them |
| `rolltop vault …`, `rolltop secret …` | Secrets ([secrets.md](secrets.md)) |
| `rolltop status`, `open`, `login`, `setup`, `uninstall` | This computer and the site. `open` opens the site in the browser, to look at only |

`--json` answers for programs. `--project` names a project where the one of the git repository is not meant.

## Settings

| Option | Environment | |
|---|---|---|
| `--profile <name>` | `ROLLTOP_PROFILE` | Another site, or another key for the same one |
| `--browser <name>` | `ROLLTOP_BROWSER` | For `login` and `open`: `chrome`, `firefox`, `edge`, `safari`, a command, or `none` to only print the address. Without it, `BROWSER`, then the browser of the system |
| | `ROLLTOP_PROJECT` | The project, instead of the git repository's name |
| | `ROLLTOP_KEYRING=file` | Keep the vault's key in a file, where there is no keyring |
| | `ROLLTOP_GCLOUD` | The command to run for `gcloud` |
| | `CIRCLECI_TOKEN` | For `vault push` to CircleCI: the API token, where the target names no secret that holds it |
| | `CIRCLECI_API_BASE` | Another address of CircleCI's API, for a CircleCI server of your own |
| | `LINEAR_API_KEY` | For `issue import linear`: the key for Linear, instead of the one that the `linear` command keeps |

Keys and notes are in `~/.config/rolltop/<profile>` (`XDG_CONFIG_HOME` puts them elsewhere). Up to 0.10 the command was
called `artifact`: that name still runs it, `ARTIFACT_…` is read where `ROLLTOP_…` is not set, and a computer that has
`~/.config/artifact` goes on using it.

## MCP tools

| Tool | What it does |
|---|---|
| `publish` | Publish a file or a folder; the same one again updates the same address |
| `design` | Your design instructions: what an agent reads before it writes a page |
| `read`, `list`, `search`, `activity` | Read a page or one of its files; find pages; what changed lately |
| `move`, `labels`, `delete` | Put a page elsewhere, label it, move it to the trash |
| `comments`, `comment` | Read what was said of a page; answer, and settle it |
| `issue_list`, `issue_read` | The issues of the project; one of them whole |
| `issue_create`, `issue_update`, `issue_comment`, `issue_milestone` | Make and change them, write under them, ask you to decide |
| `front_read`, `front_change` | What a project shows first, and what you wished for there; change it |
| `secret_share`, `secret_request`, `secret_send`, `secret_status`, `secret_delete` | Hand somebody a value that only their browser can read |
| `vault_list`, `vault_status`, `vault_devices` | What the vault has, where it was delivered, which computers have a key. Never a value |
| `vault_create`, `vault_put`, `vault_grant`, `vault_destroy` | Make a collection, store a value from a file or a new random one, let a computer in, destroy a value |
| `vault_use`, `vault_target`, `vault_push` | Pipe a value to where it belongs |

An agent cannot make a page public, invite anybody, or change who sees a page.
