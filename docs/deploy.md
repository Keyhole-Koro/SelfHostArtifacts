# Deploying

You need a Cloudflare account that has the domain, Node 22.20 or newer, and pnpm.

```bash
git clone https://github.com/Keyhole-Koro/SelfHostArtifacts.git
cd SelfHostArtifacts && pnpm install
cd packages/worker
npx wrangler login
pnpm run deploy
```

It asks for the hostname, how many versions of a page to keep and for how many days the trash. Then it makes a D1 database,
an R2 bucket and a Vectorize index, deploys the Worker with new secrets, and prints a link that works once, for a day: open
it and make a passkey, and you are the owner. Your answers are in `wrangler.local.toml`, which git ignores.

The Worker, the database and the bucket are called `artifacts`, `artifacts` and `artifacts-blobs`, as the project was once.
Leave the names in `wrangler.toml` as they are on a site that has data: under others, the next deploy would make a second,
empty site.

## Next

- **People**: Settings → People → Create an invite link. Each works once.
- **Your other devices**: Settings → Account adds a passkey, or shows a QR code that signs in your phone. Passkeys that
  iCloud Keychain or Google Password Manager keeps are on your devices already.
- **Computers with agents**: `rolltop setup --host <hostname>` on each, see [command.md](command.md).

## Updating

`git pull`, `pnpm install`, and `pnpm run deploy` again. It keeps your answers and secrets and brings the database up to
date first. [CHANGELOG.md](../CHANGELOG.md) says what else there is to do.

## From GitHub Actions

After the first deploy a push to the branch `publish` can release:

```bash
git push origin main:publish
```

`deploy-worker.yml` runs the tests, brings the database up to date, deploys, and looks whether the site answers. In your
fork, set under Settings → Secrets and variables → Actions:

| Kind | Name | Value |
|---|---|---|
| Secret | `CLOUDFLARE_API_TOKEN` | A token from the template "Edit Cloudflare Workers", with **D1: Edit** added |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | Your account's id (`npx wrangler whoami`) |
| Variable | `APP_HOST` | Your hostname |
| Variable | `D1_DATABASE_ID` | `database_id` from `wrangler.local.toml` |
| Variable | `KEEP_VERSIONS`, `TRASH_DAYS` | Only where you do not want `0` (all) and `30` |

Without `APP_HOST` nothing is deployed. `publish-cli.yml` publishes the command to npm when its version is not there yet,
by trusted publishing: npm has to know the workflow as the package's publisher, and no token is stored.

## Getting back in

Lost every passkey? `pnpm run deploy --owner-link` prints a new link for the owner. `rolltop open` signs a browser in
with the computer's key, but only to look: it cannot change people, passkeys or computers.
