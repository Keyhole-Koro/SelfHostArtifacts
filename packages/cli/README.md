# @keyhole-koro/artifacts

Publish private HTML pages from Codex CLI, Gemini CLI and Claude Code to your own
[SelfHostArtifacts](https://github.com/Keyhole-Koro/SelfHostArtifacts) deployment on Cloudflare.

```bash
npm i -g @keyhole-koro/artifacts
artifact setup --host artifacts.example.com
```

`setup` pairs this computer with the deployment (you approve it in the browser), registers the
`artifact` MCP server with every agent it finds, and installs the `selfhost-artifact-design` and
`selfhost-artifact-publish` skills. Restart your agents, then ask one for a page.

## MCP tools

| Tool | What it does |
|---|---|
| `publish` | Publish a local `.html` file, or a folder with `index.html`; the same file again updates the same URL |
| `design` | Your own design instructions (Markdown pages labeled `design-instructions`): what an agent reads before it writes a page |
| `read` | Read a published page or one of its files |
| `list` | Recent pages |
| `delete` | Move a page to the trash (restorable for 30 days) |
| `issue_list`, `issue_read`, `issue_create`, `issue_update`, `issue_comment`, `issue_milestone` | The issues of your projects (`HAR-12`): find, make, start and finish them, and ask you for decisions |
| `front_read`, `front_change` | What a project shows first, and what you wished for there: read it, and change it when you want that |
| `secret_share`, `secret_request`, … | Hand somebody a password or a key, which only their browser can read |
| `vault_list`, `vault_put`, `vault_use`, … | Keep API keys and passwords encrypted, and pipe them into `gcloud`, `gh`, `wrangler` or `circleci` without the agent seeing them |

There are more, for finding, moving, labelling and commenting on pages: the
[repository](https://github.com/Keyhole-Koro/SelfHostArtifacts#mcp-tools) lists all of them.

## CLI

```bash
artifact publish ./report.html     # or a folder; prints the URL
artifact design                    # your own design instructions, as agents get them
artifact list
artifact read <url> [path]
artifact delete <url>
artifact status
artifact open [url]                # open a view-only browser session with this computer's key
artifact issue list                # the open issues of this repository's project; artifact issue --help
artifact front read                # what this repository's project shows first; artifact front --help
artifact uninstall                 # remove the MCP registrations and skills
artifact help                      # all commands
```

You need a deployment first; see the [repository](https://github.com/Keyhole-Koro/SelfHostArtifacts#deploy).

MIT
