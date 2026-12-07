import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { TableTopicsView, tableTopicsMetadata } from "@/components/table-topics/TableTopicsView";
import { TABLE_TOPICS } from "@/content/table-topics";
import { getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { TOPIC_CACHE_LIFE, randomTopicNumber } from "@/lib/table-topics/practice";

// Static, like the other pages: the topic below is picked again at most every minute.
export const ensureStatic = "navigation";

export const metadata: Metadata = tableTopicsMetadata;

/** One random topic for everyone for up to a minute; "Give me a topic" picks a new one in the browser, or opens another topic's page. */
export default async function TableTopicsPage() {
  "use cache";
  cacheLife(TOPIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.settings);
  const settings = await getSiteSettings();
  const topic = randomTopicNumber(TABLE_TOPICS.length, null);
  return <TableTopicsView settings={settings} topic={topic} next={randomTopicNumber(TABLE_TOPICS.length, topic)} />;
}
