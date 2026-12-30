# Security

## Telling us of a problem

Please do not open an issue for it. Use **Report a vulnerability** under the repository's *Security* tab: only the
maintainers see that. Say what somebody could do with it and how, and which version you tried.

The latest version gets fixes. A site is updated with `pnpm run deploy`, the command with `npm i -g
@keyhole-koro/codesk`.

## What is trusted, and what is not

| | |
|---|---|
| The owner, and computers that they paired | Trusted with everything. An agent on such a computer acts for the owner |
| People who were invited | See what they are let into, change what they may |
| What a page contains, scripts too | Not trusted: an agent may have written it after reading somebody's text |
| What GitHub, Linear or a commenter sends | Not trusted: it is shown as text |
| The server and its database, in what concerns secrets | Not trusted with values: it holds what it cannot open. What it could do in the hands of somebody else is in [docs/secrets.md](docs/secrets.md#what-this-does-not-stop) |

- **Pages** are served with a sandbox policy that gives them no origin, wherever they are opened: they cannot read the
  session, store anything, or call the site as you. A page's address holds a signed token that ends after ten minutes
  unless the frame around it, whose reader is checked each time, prolongs it.
- **Diagrams** in issues and comments are drawn in frames with the same policy, some of them by libraries from jsDelivr. What
  comes out of them is a picture: nothing in it runs, loads anything or leads anywhere. Pictures of the issue that stand in
  one are put into it afterwards, in the reader's own window: those frames only hear how large they are.
- **Kinds of diagram** that the owner has added are scripts, which run for everybody who sees such a diagram: in the same
  sandbox, each time in a thread of its own that gets the text of the diagram and nothing else, and is stopped after ten
  seconds. Like the script of a page, one can load libraries from the hosts that are allowed, and could tell these what it
  was given. Only the owner and their agents add or change one. Whoever is signed in can get its script, whatever project
  its page is in; behind a public link, only that of a kind in which the page is written.
- **People** sign in with passkeys. The session's cookie is `HttpOnly`, `Secure` and `SameSite=Strict`; what changes
  something also has to come from the site and carry a token.
- **Computers** sign each request with an Ed25519 key. A request is taken once, and only for five minutes.
- **Agents** can neither make a page public nor change people, computers, or who sees what. They ask the owner. A page that
  one of them moves stays closed to whomever it was closed to.
- **What happened** is in Settings → Log for 180 days, without values, tokens or texts.

## What this does not stop

**A page's script can still send out what stands in the page.** The policy stops requests to other hosts, but for those that
whoever published the page, an agent too, asked for (`allow_connect`). Such a page says "Outside contacts" at its top, and
Settings → Outside contacts lists all of them and stops them. Other ways remain:

- WebRTC, and a new tab that opens when the reader clicks. Browsers do not let a page's server close them.
- When the page is open in a tab of its own: leaving for another address, or having the browser load one in advance.
- The address of a script or a picture at one of the CDNs that every page may use (cdnjs, jsDelivr, unpkg): the page chooses
  it, and the CDN sees it.

They carry what the page and its own files contain, never the session or other pages. So do not put anything confidential
into a page that an agent made from text you do not trust.

**A computer that somebody else controls** can do all that it is let into, the vault's values included. Take it away under
Settings → Computers, run `codesk vault revoke`, and change the values it could read.

**An agent that may run any command** on your computer can do what you can do there. What it may run is set in the agent.

What the vault and the links for secrets do and do not protect from is in [docs/secrets.md](docs/secrets.md).
