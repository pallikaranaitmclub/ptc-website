import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Notice, cardClass, linkClass } from "@/components/admin/ui";
import { AddQuestionForm, RemoveQuestionForm } from "@/components/members/TopicQuestionForms";
import { formatInIndia } from "@/lib/datetime";
import { getMemberContext } from "@/lib/members/auth";
import { MEMBER_MESSAGES } from "@/lib/members/messages";
import type { MemberData } from "@/lib/members/types";
import { groupByDate } from "@/lib/table-topics/saved";
import { addQuestionAction, removeQuestionAction } from "../actions";

export const metadata: Metadata = { title: "Table Topics questions" };

async function QuestionList({ data }: { data: MemberData }) {
  const questions = await data.tableTopicsQuestions().catch(() => null);
  if (questions === null) return <Notice tone="error">{MEMBER_MESSAGES.unavailable}</Notice>;
  if (questions.length === 0) return <p className="text-ink-soft">No questions saved yet. Add the first one above.</p>;
  return groupByDate(questions).map((g) => (
    <section key={g.askedOn} aria-labelledby={`date-${g.askedOn}`} className={`${cardClass} space-y-2`} data-testid="question-group">
      <h2 id={`date-${g.askedOn}`} className="text-h3 font-semibold text-loyal-blue">
        {formatInIndia(`${g.askedOn}T06:00:00Z`, "shortDate")}
      </h2>
      <ul className="divide-y divide-cool-gray">
        {g.items.map((q) => (
          <li key={q.id} className="flex items-center justify-between gap-3 py-3">
            <span className="min-w-0 break-words">{q.question}</span>
            {q.canRemove && <RemoveQuestionForm id={q.id} question={q.question} action={removeQuestionAction} />}
          </li>
        ))}
      </ul>
    </section>
  ));
}

/** The club's saved Table Topics questions, for signed-in members (member_table_topics_questions). */
export default async function SavedQuestionsPage() {
  const ctx = await getMemberContext();
  if (ctx.state === "signed_out" || ctx.state === "not_configured") redirect("/members/login");
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">Table Topics questions</h1>
      <p className="mt-4 text-ink-soft">Questions asked at past meetings. Table Topics Master this week? Check what was asked before, and save yours here.</p>
      <div className="mt-8 space-y-8">
        {ctx.state === "member" ? (
          <>
            <AddQuestionForm action={addQuestionAction} />
            <QuestionList data={ctx.data} />
          </>
        ) : (
          <Notice tone={ctx.state === "not_linked" ? "info" : "error"}>{ctx.state === "not_linked" ? MEMBER_MESSAGES.notLinked : MEMBER_MESSAGES.unavailable}</Notice>
        )}
      </div>
      <p className="mt-10">
        <Link href="/members" className={`${linkClass} inline-flex min-h-11 items-center`}>
          Back to My profile
        </Link>
      </p>
    </>
  );
}
