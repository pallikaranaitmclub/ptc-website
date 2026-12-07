import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { notFound } from "next/navigation";
import { TableTopicsView, tableTopicsMetadata } from "@/components/table-topics/TableTopicsView";
import { TABLE_TOPICS } from "@/content/table-topics";
import { getSiteSettings } from "@/lib/content";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { TOPIC_CACHE_LIFE, randomTopicNumber, topicNumberFrom } from "@/lib/table-topics/practice";

/**
 * /table-topics/<n>: topic n, for visitors without JavaScript, whose "Give me a
 * topic" is a plain link here. All 50 are prerendered; any other number gets a
 * real 404 from src/proxy.ts.
 */
export const ensureStatic = "navigation";

export const metadata: Metadata = tableTopicsMetadata;

export function generateStaticParams(): { topic: string }[] {
  return TABLE_TOPICS.map((_, i) => ({ topic: String(i + 1) }));
}

/** This topic and a random next one, picked again at most every minute. */
async function TopicPage({ topic }: { topic: number }) {
  "use cache";
  cacheLife(TOPIC_CACHE_LIFE);
  cacheTag(CONTENT_TAGS.settings);
  const settings = await getSiteSettings();
  return <TableTopicsView settings={settings} topic={topic} next={randomTopicNumber(TABLE_TOPICS.length, topic)} />;
}

export default async function TableTopicPage({ params }: PageProps<"/table-topics/[topic]">) {
  const topic = topicNumberFrom((await params).topic, TABLE_TOPICS.length);
  if (topic === null) notFound();
  return <TopicPage topic={topic} />;
}
