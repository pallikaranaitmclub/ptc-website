import { Section } from "@/components/ui/Section";

const STEPS = [
  {
    title: "Prepared speeches",
    body: "Members give speeches they have prepared at home, each one a step in their own learning path.",
  },
  {
    title: "Table Topics",
    body: "Impromptu speaking. A speaker hears a question for the first time and answers it on the spot, in a minute or two.",
  },
  {
    title: "Evaluations",
    body: "Each speech gets spoken feedback from another member: what worked well and one or two things to try next time.",
  },
];

export function MeetingSteps() {
  return (
    <Section labelledBy="steps-title" tone="fair">
      <h2 id="steps-title" className="text-h2 font-semibold text-loyal-blue md:text-h2-lg">
        What happens at a meeting
      </h2>
      <p className="mt-4 max-w-2xl text-ink-soft">Each two hour meeting has three main parts.</p>
      <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-12">
        {STEPS.map((step, index) => (
          <li key={step.title} className="border-t-4 border-loyal-blue pt-6">
            <span aria-hidden="true" className="font-heading text-h2 font-bold text-true-maroon md:text-h2-lg">
              {index + 1}
            </span>
            <h3 className="mt-2 text-h3 font-semibold text-loyal-blue md:text-h3-lg">{step.title}</h3>
            <p className="mt-3">{step.body}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}
