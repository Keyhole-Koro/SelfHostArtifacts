import type {
  IssueChangeResponse,
  IssueCommentEdit,
  IssueCommentInput,
  IssueCommentResponse,
  IssueQuestion,
} from "@codesk/shared";
import { session, signedJson } from "../client.ts";
import { badArgs, CommandError } from "../error.ts";
import { withNote } from "../format.ts";
import { command, tool } from "../operation.ts";
import { flag, value, values } from "../options.ts";
import { choicesOf, formatChange, gist, issueLine, USER } from "./format.ts";
import { answers, key, pictures } from "./input.ts";
import { issue, keyOf } from "./issue.ts";
import { BODY, given, issueAndText, textAfterIssue, usage } from "./line.ts";
import { uploadPictures, withPictures } from "./pictures.ts";

interface NewComment {
  body: string;
  reply_to?: string;
  /** A question, what one can pick from, which of it whoever asks would take, and whether only the owner can decide it. */
  ask?: boolean;
  choices?: string[];
  recommended?: string;
  for_owner?: boolean;
  /** Written by the person at this computer, not an agent; decides: it is the owner's answer to the question in reply_to, as it read then (as_of). */
  as_me?: boolean;
  decides?: boolean;
  as_of?: string;
  /** It tells what the owner decided elsewhere: of the question in reply_to, or of all that is asked. */
  settles?: boolean;
  pictures?: string[];
}

const illustrated = async (key: string, text: string, pictures: string[] | undefined) =>
  pictures?.length ? withPictures(text, await uploadPictures((await issue(key)).project, pictures)) : text;

async function commentOnIssue(key: string, input: NewComment): Promise<IssueCommentResponse> {
  const { pictures, ...rest } = input;
  const k = await keyOf(key);
  const body = await illustrated(k, rest.body, pictures);
  const said: IssueCommentInput = { ...rest, body };
  return signedJson(session(), "POST", `/api/v1/issues/${k}/comments`, said);
}

/** Changes what is given; the rest of the comment stays. */
async function editIssueComment(
  key: string,
  id: string,
  { body: text, pictures, choices, recommended, for_owner }: Partial<NewComment>,
): Promise<IssueChangeResponse> {
  if (pictures?.length && text === undefined)
    throw badArgs("Pictures stand in the text: give the whole text of the comment with them.");
  const k = await keyOf(key);
  const body = text === undefined ? undefined : await illustrated(k, text, pictures);
  const said: IssueCommentEdit = { body, choices, recommended, for_owner };
  return signedJson(session(), "PATCH", `/api/v1/issues/${k}/comments/${encodeURIComponent(id)}`, said);
}

export const comment = {
  command: command({
    name: "issue comment",
    help: `  codesk issue comment <key> <text…|--body-file …> [--reply-to <id>] [--picture <file>]… [--as-me | --settles]
                                    --settles: it tells what the owner decided elsewhere (of the question it replies to, or of all)
  codesk issue comment <key> --edit <id> [<text…>] [--choice <c>]… [--recommend <c>] [--owner]
                                    Give a comment that you wrote another text, and a question other choices. The rest stays`,
    words: [0, Infinity],
    options: {
      ...BODY,
      "reply-to": value,
      "as-me": flag,
      settles: flag,
      edit: value,
      choice: values,
      recommend: value,
      owner: flag,
      picture: values,
    },
    run: async (line): Promise<IssueCommentResponse | IssueChangeResponse> => {
      const o = line.options;
      if (o.edit !== undefined) {
        const [key] = line.words;
        if (key === undefined) throw usage("comment <key> --edit <id> [<text…>] [--choice <c>]… [--recommend <c>]");
        if (o["reply-to"] !== undefined || o["as-me"] || o.settles)
          throw badArgs("An edit only changes what the comment says: leave --reply-to, --as-me and --settles out.");
        const body = textAfterIssue("text", line);
        return editIssueComment(key, o.edit, {
          body,
          choices: o.choice,
          recommended: o.recommend,
          for_owner: o.owner,
          pictures: o.picture,
        });
      }
      const [key, body] = issueAndText("comment", "text", line);
      if (o.choice || o.recommend !== undefined || o.owner)
        throw badArgs("Choices are for a question: `codesk issue ask <key> <question…> [--choice <c>]…` asks one.");
      if (o["as-me"] && o.settles)
        throw badArgs(
          "What you decide yourself you say with `codesk issue answer`; --settles tells what somebody else heard.",
        );
      return commentOnIssue(
        key,
        given({ body, pictures: o.picture, reply_to: o["reply-to"], as_me: o["as-me"], settles: o.settles }),
      );
    },
    text: (r, { options: { settles } }) =>
      "url" in r
        ? withNote(`Commented: ${r.url}${settles ? `\n${issueLine(r.issue)}` : ""}`, r)
        : formatChange(r, "Changed the comment on"),
  }),

  tool: tool({
    name: "issue_comment",
    title: "Comment on an issue",
    description:
      "Write under an issue: what you found or did, or a question. With ask, it asks for a decision that only the user can make, or whoever receives the issue in their place: " +
      "the issue waits at the top of their list, with the choices as buttons. With settles, it records what the user decided in this conversation: the question in reply_to, or all that is asked, waits no more.",
    input: (z) => ({
      issue: key(z),
      body: z
        .string()
        .optional()
        .describe(
          "Markdown; only an edit can leave it out. For a question: what is to be decided, what it depends on, and what you would do and why",
        ),
      reply_to: z.string().optional().describe("The id of the comment it answers"),
      ask: z.boolean().optional(),
      ...answers(z),
      settles: z.boolean().optional(),
      edit: z
        .string()
        .optional()
        .describe(
          "The id of a comment you wrote: replaces its text (body) and, for a question, its choices or the recommended one. What you leave out stays",
        ),
      pictures: pictures(z),
    }),
    run: async ({ issue: named, edit, body, ...input }) => {
      if (edit) {
        if (input.ask || input.reply_to || input.settles)
          throw badArgs("An edit only changes what the comment says: leave ask, reply_to and settles out.");
        const changed = await editIssueComment(named, edit, { ...input, body });
        return formatChange(changed, "Changed the comment on", USER);
      }
      if (body === undefined) throw badArgs("A new comment needs its text: body.");
      const r = await commentOnIssue(named, { ...input, body });
      return withNote(`Commented: ${r.url}\n${issueLine(r.issue, USER)}`, r);
    },
  }),
};

export const ask = command({
  name: "issue ask",
  help: `  codesk issue ask <key> <question…|--body-file …> [--choice <c>]… [--recommend <c>] [--owner] [--reply-to <id>] [--picture <file>]…
                                    Ask whoever receives the issue, which is the owner unless they named somebody; --recommend: which
                                    choice you would take; --owner: only the owner can decide it (production, costs, secrets)`,
  words: [0, Infinity],
  options: { ...BODY, choice: values, recommend: value, owner: flag, "reply-to": value, picture: values },
  run: async (line) => {
    const [key, question] = issueAndText("ask", "question", line);
    const o = line.options;
    return commentOnIssue(
      key,
      given({
        body: question,
        ask: true,
        choices: o.choice,
        recommended: o.recommend,
        for_owner: o.owner,
        reply_to: o["reply-to"],
        pictures: o.picture,
      }),
    );
  },
  text: (r) => withNote(`Asked: ${r.url}\n${issueLine(r.issue)}`, r),
});

/**
 * The owner's decision. `question`: the id of the comment that asks it, and after an "@" the as_of of the text they read; without it,
 * the only thing that is asked. Also returns which one it was, unless as_of was given: then the caller knows it.
 */
async function answerIssue(
  key: string,
  body: string,
  question?: string,
  pictures?: string[],
): Promise<IssueCommentResponse & { question?: IssueQuestion }> {
  const say = (reply_to: string | undefined, as_of: string | undefined) =>
    commentOnIssue(key, given({ body, as_me: true, decides: true, reply_to, as_of, pictures }));
  const at = question?.indexOf("@") ?? -1;
  if (question && at > 0) return say(question.slice(0, at), question.slice(at + 1) || undefined);
  const d = await issue(key);
  if (!question && d.questions.length > 1) {
    const asked = d.questions.map(
      (q) => `  ${q.id}  ${gist(q.body)}${q.choices.length ? `  (${choicesOf(q).join(" / ")})` : ""}`,
    );
    throw new CommandError(
      `${d.key} asks ${d.questions.length} things. Say with --question which one this answers:\n${asked.join("\n")}`,
      "which_question",
    );
  }
  const q = question ? d.questions.find((x) => x.id === question) : d.questions[0];
  // Of one that is not open the site says what became of it.
  const r = await say(question ?? q?.id, q?.as_of);
  return q ? { ...r, question: q } : r;
}

export const answer = command({
  name: "issue answer",
  help: `  codesk issue answer <key> <decision…|--body-file …> [--question <id>] [--picture <file>]…
                                    The owner's decision, in your name; --question says of what, when several things are asked`,
  words: [0, Infinity],
  options: { ...BODY, question: value, picture: values },
  run: async (line) => {
    const [key, decision] = issueAndText("answer", "decision", line);
    return answerIssue(key, decision, line.options.question, line.options.picture);
  },
  text: (r) => `Decided${r.question ? ` — ${gist(r.question.body)}` : ""}: ${r.url}\n${issueLine(r.issue)}`,
  json: ({ question: _, ...r }) => r,
});
