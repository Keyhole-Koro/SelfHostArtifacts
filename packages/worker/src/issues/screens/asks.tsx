import type { IssueQuestion, IssueSummary } from "@artifact/shared";
import type { Child } from "hono/jsx";
import { Time } from "../../ui/layout.tsx";
import { AnswerForm } from "../ui.tsx";
import { ISSUES } from "../words.tsx";
import type { Names } from "./page.tsx";

const t = ISSUES;

/** What an issue asks its owner, each question with an answer of its own; without any, that somebody put it on top. */
export function Asks(props: {
  issue: IssueSummary;
  otherwise: Child;
  render: Names["render"];
  csrf: string | false;
  back?: string;
  children?: Child;
}) {
  const i = props.issue;
  const one = (who: Child, says: Child, question?: IssueQuestion) => (
    <div class="full" data-part={question && `ask-${question.id}`}>
      <p class="who">
        {who}
        {props.children}
      </p>
      {says}
      {props.csrf && <AnswerForm issueKey={i.key} question={question} csrf={props.csrf} back={props.back} />}
    </div>
  );
  if (!i.questions.length) return one(t.waitingSince(<Time iso={i.decision_since!} />), props.otherwise);
  return (
    <>
      {i.questions.map((q) =>
        one(t.asked(q.author, <Time iso={q.asked_at} />), <div class="md">{props.render(q.body)}</div>, q),
      )}
    </>
  );
}
