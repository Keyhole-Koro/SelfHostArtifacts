# The command and the tools

`codesk` is the command on your computer. It also is the MCP server through which agents use the site.

```bash
npm i -g @keyhole-koro/codesk
codesk setup --host codesk.example.com
```

`setup` pairs the computer (approve it in the browser as the owner), registers the MCP server `codesk` with Codex,
Gemini CLI and Claude Code where it finds them, and installs two skills, `codesk-design` (how to make a good page) and
`codesk-publish` (when and how to publish), into `~/.agents/skills` and `~/.claude/skills`. Start the agents again
afterwards. `codesk uninstall` takes both away.

## Commands

`codesk help` has all of them, `codesk help issue` those on issues.

| | |
|---|---|
| `codesk publish <file or folder>` | Publish; the same one again updates the same address ([pages.md](pages.md)) |
| `codesk list`, `search`, `read`, `activity`, `projects` | Find pages, read them, see what changed |
| `codesk comments`, `comment`, `labels`, `move`, `delete` | Work with a page |
| `codesk issue …` | Issues ([issues.md](issues.md)) |
| `codesk sprint`, `sprint add`, `sprint goal` | What a project does now, and what you propose for the next time ([issues.md](issues.md#sprints)) |
| `codesk front read`, `front change` | What a project shows first ([projects.md](projects.md)) |
| `codesk design` | Your design instructions, as agents get them, and the kinds of diagram that you have added |
| `codesk vault …`, `codesk secret …` | Secrets ([secrets.md](secrets.md)) |
| `codesk status`, `open`, `login`, `setup`, `uninstall` | This computer and the site. `open` opens the site in the browser, to look at only |

`--json` answers for programs. `--project` names a project where the one of the git repository is not meant.

## Settings

| Option | Environment | |
|---|---|---|
| `--profile <name>` | `CODESK_PROFILE` | Another site, or another key for the same one |
| `--browser <name>` | `CODESK_BROWSER` | For `login` and `open`: `chrome`, `firefox`, `edge`, `safari`, a command, or `none` to only print the address. Without it, `BROWSER`, then the browser of the system |
| | `CODESK_PROJECT` | The project, instead of the git repository's name |
| | `CODESK_KEYRING=file` | Keep the vault's key in a file, where there is no keyring |
| | `CODESK_GCLOUD` | The command to run for `gcloud` |
| | `CIRCLECI_TOKEN` | For `vault push` to CircleCI: the API token, where the target names no secret that holds it |
| | `CIRCLECI_API_BASE` | Another address of CircleCI's API, for a CircleCI server of your own |
| | `LINEAR_API_KEY` | For `issue import linear`: the key for Linear, instead of the one that the `linear` command keeps |

Keys and notes are in `~/.config/codesk/<profile>` (`XDG_CONFIG_HOME` puts them elsewhere). Up to 0.10 the command was
called `artifact`: that name still runs it, `ARTIFACT_…` is read where `CODESK_…` is not set, and a computer that has
`~/.config/artifact` goes on using it.

There are other programs called `codesk`. Where one of them is found first on your `PATH`, type `artifact`, and run
`artifact setup --skip-login` once: your agents then start this command by that name, too.

## When the site has moved

A site that has [moved to another address](deploy.md#moving-to-another-address) tells the command so, whatever you run next. The
command asks the new address with the key of this computer, and when it is let in, goes on there and says so once, on
standard error:

```
The site has moved to https://codesk.example.com. This computer goes on there with the same key.
```

It stays the same device, so it opens the same secrets. Addresses of pages work with the old host and with the new one.
`codesk setup --host <new host>` does the same at once. When the old address is gone, nothing but you can say that the new one
is the same site: it asks in the terminal, and sends nothing there before your "yes", as it would be signed with the key of this
computer. Do not use `codesk login` for it: that pairs the computer as a new device, which can open nothing in the vault until
another one lets it in.

`codesk issue connect` leaves a webhook and a link that name the old address as they are, and says where on GitHub they can
be changed. When the site has given that address up, it makes a new webhook, and tells you to delete the old one.

Versions up to 0.10 do not notice a move. They go on at the old address as long as it leads to the new one, but refuse pages by
their new address, and their `setup --host <new host>` pairs the computer as a new device. So update the command first, and
every copy of it on a computer at the same time.

## MCP tools

| Tool | What it does |
|---|---|
| `publish` | Publish a file or a folder; the same one again updates the same address |
| `design` | Your design instructions: what an agent reads before it writes a page |
| `read`, `list`, `search`, `activity` | Read a page or one of its files; find pages; what changed lately |
| `move`, `labels`, `delete` | Put a page elsewhere, label it, move it to the trash |
| `comments`, `comment` | Read what was said of a page; answer, and settle it |
| `issue_list`, `issue_read` | The issues of the project; one of them whole |
| `issue_next` | Take up the next issue that you have reviewed, when you told it to work through them |
| `issue_create`, `issue_update`, `issue_comment`, `issue_milestone` | Make and change them, hand over what was made and what only you can try of it, write under them, ask you to decide |
| `sprint_read`, `sprint_plan` | What a project does now and what is planned next; propose the goal and the issues of that |
| `front_read`, `front_change` | What a project shows first, and what you wished for there; change it |
| `secret_share`, `secret_request`, `secret_send`, `secret_status`, `secret_delete` | Hand somebody a value that only their browser can read |
| `vault_list`, `vault_status`, `vault_devices` | What the vault has, where it was delivered, which computers have a key. Never a value |
| `vault_create`, `vault_put`, `vault_grant`, `vault_destroy` | Make a collection, store a value from a file or a new random one, let a computer in, destroy a value |
| `vault_use`, `vault_target`, `vault_push` | Pipe a value to where it belongs |

An agent cannot make a page public, invite anybody, or change who sees a page. Nor can it review an issue, start a sprint,
or receive what was made.
