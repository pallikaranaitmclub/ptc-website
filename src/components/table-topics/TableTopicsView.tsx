import { PageHero } from "@/components/club/PageHero";
import { VisitInvite } from "@/components/club/VisitInvite";
import { h2Class } from "@/components/club/styles";
import { Section } from "@/components/ui/Section";
import type { SiteSettings } from "@/lib/content/types";
import { pageMetadata } from "@/lib/page-metadata";
import { TableTopicsPractice } from "./TableTopicsPractice";

export const TABLE_TOPICS_TITLE = "Table Topics practice";

/** Both /table-topics and each /table-topics/<n> point search engines at /table-topics. */
export const tableTopicsMetadata = pageMetadata({
  title: TABLE_TOPICS_TITLE,
  description:
    "Practise Table Topics, the impromptu speaking part of a Toastmasters meeting: get a random question and answer it for 1 to 2 minutes with a timer.",
  path: "/table-topics",
});

/** /table-topics and /table-topics/<n>: what Table Topics is, then a topic and a timer. */
export function TableTopicsView({ settings, topic, next }: { settings: SiteSettings; topic: number; next: number }) {
  return (
    <>
      <PageHero id="table-topics-title" eyebrow="Practise at home" title={TABLE_TOPICS_TITLE}>
        <p>Get a question you have not seen, then answer it out loud while the timer runs, just as you would at a club meeting.</p>
      </PageHero>

      <Section labelledBy="what-title">
        <h2 id="what-title" className={h2Class}>
          What is Table Topics?
        </h2>
        <div className="mt-6 max-w-3xl space-y-4">
          <p>
            Table Topics is the impromptu speaking part of a Toastmasters meeting. The Table Topics Master asks a question you have not seen
            before, and you answer it on the spot, speaking for 1 to 2 minutes.
          </p>
          <p>A timer shows a green card at 1 minute, an amber card at 1 minute 30 seconds and a red card at 2 minutes. Aim to finish after the green card and before the red one.</p>
        </div>
      </Section>

      <Section labelledBy="practice-title" tone="fair">
        <h2 id="practice-title" className={h2Class}>
          Practise now
        </h2>
        <p className="mt-4 max-w-3xl">Tap Give me a topic. The timer starts with the topic, so take a breath and begin.</p>
        <TableTopicsPractice initialTopic={topic} initialNext={next} />
      </Section>

      <VisitInvite settings={settings} id="table-topics-invite-title" />
    </>
  );
}
