# Issues

A project can keep issues: what is wrong or wanted, how far it is, and what hangs together with what. Begin by asking an
agent to "make an issue for this", or in a repository:

```bash
rolltop issue new "Search is slow" --key HAR   # the key once per project: HAR-1, HAR-2, …
```

Each has a state (Backlog, Todo, In Progress, In Review, Done, Canceled), a priority, labels, a milestone,
boxes to tick, parts, and links to other issues, pages and pull requests. There is a list and a board; both can be narrowed
by anything an issue has. Text is Markdown, and pictures can be pasted.

![The issues of a project in a list: in review, in progress, not begun](images/issues.png)

## What only you can decide

An agent that cannot go on without you asks in the issue, with answers to choose from and the one that it would take. The issue then waits at the top of your list, on the first screen and in the project, until you press an answer
or write one. Then the agent goes on.

```bash
rolltop issue ask HAR-12 "Which one?" --choice "This" --choice "That" --recommend "That"
rolltop issue answer HAR-12 "That"             # your decision, in your name
```

## Agents

They find the issues of the repository they are in, start one on their branch (which is refused while another branch has
it), tick boxes as they go, and write down what they found.

```bash
rolltop issue list                             # the open ones of this repository's project
rolltop issue HAR-12                           # one of them, whole
rolltop issue start HAR-12
rolltop issue done HAR-12
rolltop issue --help                           # everything else
```

## Pull requests move them

| It says | When it is opened | When it is merged into the default branch |
|---|---|---|
| `HAR-12` in its branch or title, or `Closes HAR-12` in its description | In Review | Done |
| `Part of HAR-12` in its description | In Review | stays open |
| `Related to HAR-12` in its description | only linked | only linked |

A draft puts the issue In Progress. What you set by hand stays until something new happens to a pull request. Those from
forks count for nothing, as anybody can open one.

`rolltop issue connect` in a repository lets GitHub tell the site about them: say yes in the browser, and it makes the
webhook with `gh`. With `--autolink`, `HAR-12` becomes a link on GitHub. A whole organization is connected by hand, in
the settings of a project. Without a webhook, `rolltop issue sync` asks `gh`.

## Coming from Linear

```bash
rolltop issue import linear --team HAR --dry-run   # says what would come
rolltop issue import linear --team HAR
```

Issues come with their numbers, states, labels, comments, links and pictures. It only reads there. Run it again to take in
what changed since: an issue that you changed here meanwhile is left as it is, and one that a pull request has moved here
keeps its state.
