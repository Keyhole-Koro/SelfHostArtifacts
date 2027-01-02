# Deploying

You need a Cloudflare account that has the domain, Node 22.20 or newer, and pnpm.

```bash
git clone https://github.com/Keyhole-Koro/codesk.git
cd codesk && pnpm install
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
- **Computers with agents**: `codesk setup --host <hostname>` on each, see [command.md](command.md).

## What pull requests change

The site shows you what the pull requests of an issue change ([issues.md](issues.md#what-a-pull-request-changes)). For that it
reads on GitHub, with a token that can do nothing else. Without one everything else works as it does.

1. On GitHub: Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token. Under
   "Repository access" choose the repositories, and under "Permissions" only **Pull requests: Read-only**.
2. In `packages/worker`: `npx wrangler secret put GITHUB_READ_TOKEN -c wrangler.local.toml`, and paste it there.

Public repositories need not be chosen. The token ends on the day that you choose; from then on the site says that it needs
a new one. Put that in its place with the same command.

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
| Variable | `FORMER_HOSTS` | Only when the site [has moved](#moving-to-another-address): its former hostnames, with commas between them |
| Variable | `KEEP_VERSIONS`, `TRASH_DAYS` | Only where you do not want `0` (all) and `30` |

Without `APP_HOST` nothing is deployed. `publish-cli.yml` publishes the command to npm when its version is not there yet,
by trusted publishing: npm has to know the workflow as the package's publisher, and no token is stored.

## Moving to another address

`pnpm run deploy` with another hostname than the last time moves the site. It asks whether the old one is to go on leading to
the new one. Say yes, and all that names the old address goes on working:

- **Links** lead to the same page, issue or file at the new address. In pages, comments and issues the old address counts as
  the site's own; the texts stay as they are.
- **Passkeys** made at the old address sign you in at the new one, there or by way of the old address. Signing in has one
  button, wherever a passkey was made: the site looks for those that this browser is likely to have. If it finds none, the
  same screen has the buttons for the other addresses.
- **Computers** that are paired go along by themselves, without a new pairing ([command.md](command.md#when-the-site-has-moved)).
- **GitHub's webhooks** and links are answered at both addresses.

What a browser keeps for the old address stays there: that you are signed in, drafts that were not sent, folded panes and the
like. You see it again only if you move back. The key of a [secret link](secrets.md) that somebody has opened stays there too, and
`/secret/…` goes on working at the old address for that reason.

### Step by step

1. Bring the site up to date at its old address first, and look at it for a few days. Then update the command on your computers.
2. Look in Cloudflare's dashboard whether the new name is free: it must have no DNS record. Do not try it in a browser: that
   there is no such name may be remembered for a while.
3. Send what you are writing, and close open editors. A tab that is still open after the move says that the site has moved and
   leaves what you wrote on the screen, for you to copy.
4. `pnpm run deploy --dry-run`, with the new hostname, shows the settings: `FORMER_HOSTS` and two `[[routes]]`.
5. `pnpm run deploy`, from a terminal. It deploys twice. First the new address leads to the old one (`NEXT_HOST`), and nobody
   sees any difference; once it answers, the two change places. If it does not answer in five minutes, nothing has moved: run
   the same again later, or call it off with `pnpm run deploy --give-up codesk.example.com`.
6. If you also deploy [from GitHub](#from-github-actions), set `APP_HOST` and `FORMER_HOSTS` as the script says at its end,
   before the next push to `publish`. Until they are right, the workflow stops and says what to set.
7. Open an old link, and sign in, in each browser that you use. Then press "Sign out there" for the other browsers in
   Settings → Account: a session of the old address would be good again if you moved back. Nobody has to make a new passkey
   as long as the old address is kept. One that you add there is of the new address, and this browser is asked for it from
   then on.
8. Run `codesk search harbor` or any other command that asks the site, on each computer. (`codesk status` does not ask it.)
9. When you like, change the address of the webhooks and links on GitHub. `codesk issue connect --autolink` says where.

Move **from a terminal**. If the new name belongs to another Worker or has a DNS record, wrangler asks there before it takes it
over; in GitHub Actions it does not ask. So the workflow never changes an address of the site. It stops before the deploy when
`APP_HOST` is not where the site is, when `FORMER_HOSTS` leaves out an address that leads to it or names one that does not, and
when nothing answers at `APP_HOST` although the database has people in it.

A new clone of the repository does not know where the site was. Copy `wrangler.local.toml` into it first.

### Moving back

Run `pnpm run deploy` with the old hostname again, and say yes for the new one. The two change places, passkeys and computers go
along as before, and what the browsers kept for the old address is there again. No browser keeps for good that an address
leads elsewhere. If you deploy from GitHub too, set the variables as the script says at its end.

### Giving the old address up

Links to it in chats, mails and documents end with it, and nothing brings them back. So keep it, if you can. If you do not
want to:

1. See that everybody has a passkey of the new address: Settings → Account says "Made at …" beside each of the others.
2. Run a command on every computer, and change the webhooks on GitHub. One that is left there goes on sending your
   repository's events to whoever has the name next. `codesk issue connect` names those that it finds.
3. `pnpm run deploy --give-up pages.example.com`. It says how many people have no other passkey, and asks once more.
4. If you deploy from GitHub too, set the variables as the script says at its end.

wrangler gives Cloudflare the whole list of addresses at each deploy. It does not say when one is missing from it, and
Cloudflare's documents do not say what happens then. Expect that the address is taken off, and look in the dashboard, under the
Worker's domains. (We have not tried it.) Its certificate is not deleted with it. Keep the name itself: whoever gets it receives
what still goes to the old address, and could ask people for the passkeys that were made there.

A computer that was not told in time: run `codesk setup --host <new host>` on it, in a terminal. As the old address does not
answer any more, it asks you whether the site has moved there, and keeps its pairing.

## Getting back in

Lost every passkey? `pnpm run deploy --owner-link` prints a new link for the owner. `codesk open` signs a browser in
with the computer's key, but only to look: it cannot change people, passkeys or computers.
