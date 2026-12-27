# Secrets

Two things for passwords and API keys: the **vault** keeps those that your computers and agents use again and again; a
**link** hands one to somebody else, once. In both, values are encrypted on your computer, and an agent works with them
without seeing them. The server holds what it cannot open.

## The vault

```bash
rolltop vault init                     # once: this computer's key, the owner's key, and a recovery key to write down
rolltop vault create harbor-prod       # a collection: one for each project and environment
rolltop vault put harbor-prod MAIL_API_KEY --from ./mail.key --used-by "Cloud Run harbor-web"
rolltop vault put harbor-prod SESSION_SECRET --generate     # a random value that nobody ever sees
```

The recovery key is shown once. With it a new computer can open everything (`rolltop vault recover`); without it, and
without any computer that is let in, nobody can.

### Using a value

```bash
rolltop vault use harbor-prod MAIL_API_KEY --run -- gcloud secrets versions add mail-api-key --data-file=-
rolltop vault use harbor-prod MAIL_API_KEY --out /tmp/mail.key    # a file that only you can read
```

`--run` pipes the value into one of four commands that store it, and into nothing else: `gcloud secrets versions add`,
`gh secret set`, `wrangler secret put`, `circleci context store-secret`. Output that contains the value is withheld. That
is also all that an agent can do with a value through its tools; files and showing a value are for people at a terminal.

### Keeping the places up to date

Say once where a value belongs, and from then on `push` brings each new version to all of them:

```bash
rolltop vault target add harbor-prod MAIL_API_KEY gcp://harbor-123456/harbor-mail-api-key
rolltop vault status harbor-prod       # which have the current version, and which are behind
rolltop vault push harbor-prod --dry-run
rolltop vault push harbor-prod
```

| Place | Address |
|---|---|
| Google Secret Manager | `gcp://<project>/<secret>` |
| GitHub Actions | `github://<owner>/<repo>/<NAME>[?environment=…]` |
| A Cloudflare Worker | `wrangler://<worker>/<NAME>` |
| A CircleCI context | `circleci://gh/<organization>/<context>/<NAME>[?token=<collection>/<name>]` |
| A file on this computer | `envfile:///path/.env#NAME`, only added at a terminal, as the value stands there readable |

`rolltop vault import` takes a value from Secret Manager into the vault.

### Other computers

```bash
rolltop vault grant harbor-prod my-laptop     # after comparing its fingerprint (rolltop vault key there)
rolltop vault revoke harbor-prod old-laptop   # take it away, and replace the collection's key
```

Change the values that a lost computer could read: what it has read, it may have kept.

## Handing something over

| | `rolltop secret share` | `rolltop secret request`, then `send` |
|---|---|---|
| How | The values are encrypted now. The link carries the key behind its `#`, which browsers never send | The recipient's browser makes a key first. You compare its fingerprint, then send |
| For | Most cases: one message, one press | When you want to be sure who opened it before anything is sent |

```bash
rolltop secret share ./mail.env --label "Mail passwords" --key SMTP_PASSWORD=notify@example.com
rolltop secret status <id>             # whether, when and from where it was opened
```

The first browser that opens the link and presses **Show** reads the values; no other can after that, even with the link.
Whoever is faster than the recipient would be the one to read them: `status` and **Settings → Secrets** show who that was.
The recipient needs no account. The link ends after 72 hours, or as long as `--hours` says, up to 168. What the server holds
is deleted when they are done, or within a day after the link has ended.

## What this does not stop

- A computer that somebody else controls: it opens what it is let into.
- An agent that may run any command at your terminal can do what you can do there. What it may run is set in the agent.
- A server that somebody else has taken over holds nothing that it can open, but it can lie:
  - It could name a key of its own for the owner or for one of your computers. Each computer notes the keys that it has
    used, and gives nothing to another one that the server names later. `create`, `grant`, `rotate` and `revoke` show
    the fingerprints, and say which ones this computer sees for the first time: `rolltop vault key` shows that of a
    computer, and `rolltop vault devices` on another one that of the owner. Compare them.
  - It could name a key of its own for a collection. Then it can open what you put in from then on, not what is there.
  - It could add a place to which your next `push` delivers. That has to be one that your computer's own logins may write
    to, and a file on it is asked about first. `--dry-run` shows the places.
  - It could serve a false page to the recipient of a link. Compare fingerprints where that matters (`secret request`).

How the keys are nested, and which algorithms are used, is in [design.md](design.md#金庫vault) (Japanese).
