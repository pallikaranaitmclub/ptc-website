// Design option B for the home page, for the club to compare with A. Delete this route once the choice is made.
import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { HomeView } from "@/components/home/HomeView";
import { loadHomeData } from "@/components/home/load";

export const ensureStatic = "navigation";

export const metadata: Metadata = {
  title: "Home design option B",
  robots: { index: false, follow: false },
};

export default async function HomePreviewB() {
  "use cache";
  cacheLife("hours");
  const data = await loadHomeData();
  return <HomeView data={data} variant="b" />;
}
