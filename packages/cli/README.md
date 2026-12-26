# Rolltop

The command for [Rolltop](https://github.com/Keyhole-Koro/SelfHostArtifacts), a place of your own for what you and your
coding agents make together: private pages, issues and secrets, on your Cloudflare account. It also is the MCP server for
Claude Code, Codex CLI and Gemini CLI.

```bash
npm i -g @keyhole-koro/rolltop
rolltop setup --host rolltop.example.com
```

`setup` pairs this computer with your site (you approve it in the browser), registers the MCP server with every agent it
finds, and installs the skills `rolltop-design` and `rolltop-publish`. Start your agents again, then ask one for a page.

```bash
rolltop publish ./report.html   # or a folder; prints the address
rolltop issue list              # what there is to do in this repository's project
rolltop vault push harbor-prod  # bring new values to where they belong
rolltop help                    # all commands
```

You need a site first: [how to deploy one](https://github.com/Keyhole-Koro/SelfHostArtifacts/blob/main/docs/deploy.md).
More on [the command and the tools](https://github.com/Keyhole-Koro/SelfHostArtifacts/blob/main/docs/command.md).

This was `@keyhole-koro/artifacts` up to 0.10. Take that away first (`npm rm -g @keyhole-koro/artifacts`), then run
`rolltop setup --skip-login`: the pairing stays, and so does the command `artifact`.

MIT
