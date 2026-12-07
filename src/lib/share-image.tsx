import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cacheLife, cacheTag } from "next/cache";
import { CONTENT_TAGS } from "@/lib/content/cache";
import { ImageResponse } from "next/og";
import { connection } from "next/server";
import { getCelebration, getSiteSettings } from "@/lib/content";
import { formatCalendarDate } from "@/lib/datetime";
import { siteSettings } from "@/content/seed";
import { shareImageSize } from "@/lib/share-image-meta";

export { shareImageAlt, shareImageSize } from "@/lib/share-image-meta";

// The official colour logo, used as it is: scaled in proportion, on white, with clear space.
// Cached for good, so reading the file never makes an image route depend on the request.
async function logoDataUrl(): Promise<string> {
  "use cache";
  cacheLife("max");
  const buf = await readFile(join(process.cwd(), "public/brand/ToastmastersLogoColor.png"));
  return `data:image/png;base64,${buf.toString("base64")}`;
}

/**
 * The home share image is built once per deploy from the built-in settings: a
 * prerendered image route cannot be refreshed at run time (rendering it is
 * uncached IO), so admin changes to the day, time or area show on it after the
 * next deploy.
 */
export async function renderShareImage() {
  const logoSrc = await logoDataUrl();
  const settings = siteSettings;
  const { club, schedule, venue } = settings;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#FFFFFF" }}>
        <div style={{ flex: 1, display: "flex", alignItems: "center", padding: "0 96px", gap: 72 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse needs a plain img */}
          <img src={logoSrc} width={300} height={249} alt="" />
          <div style={{ width: 636, display: "flex", flexDirection: "column", color: "#004165" }}>
            <div style={{ fontSize: 60, fontWeight: 700, lineHeight: 1.15 }}>{club.name}</div>
            <div style={{ marginTop: 24, fontSize: 32, color: "#1F2933" }}>
              {`Every ${schedule.weekday}, ${schedule.startTime} to ${schedule.endTime}`}
            </div>
            <div style={{ marginTop: 8, fontSize: 32, color: "#1F2933" }}>{`${venue.locality}, ${venue.city}`}</div>
          </div>
        </div>
        <div style={{ height: 24, background: "#004165", display: "flex" }} />
      </div>
    ),
    shareImageSize,
  );
}

/**
 * The 100th Milestone Meeting share image: the official logo, unaltered, on
 * white with clear space, and the meeting name, date and club name as text.
 */
/** Title and date for the card; getCelebration reads the database, so this is cached like the page. */
async function celebrationCard(): Promise<{ title: string; date: string }> {
  "use cache";
  cacheLife("hours");
  cacheTag(CONTENT_TAGS.meetings);
  const { title, date } = await getCelebration();
  return { title, date };
}

/** Rendered per request: its date comes from the database and changes when an admin edits the meeting. */
export async function renderCelebrationImage() {
  await connection();
  const [logoSrc, settings, celebration] = await Promise.all([logoDataUrl(), getSiteSettings(), celebrationCard()]);
  const date = formatCalendarDate(celebration.date).replace(",", "");
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#FFFFFF" }}>
        <div style={{ flex: 1, display: "flex", alignItems: "center", padding: "0 96px", gap: 72 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse needs a plain img */}
          <img src={logoSrc} width={300} height={249} alt="" />
          <div style={{ width: 636, display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 66, fontWeight: 700, lineHeight: 1.1, color: "#004165" }}>{celebration.title}</div>
            <div style={{ marginTop: 28, fontSize: 38, color: "#772432" }}>{date}</div>
            <div style={{ marginTop: 12, fontSize: 32, color: "#1F2933" }}>{settings.club.name}</div>
          </div>
        </div>
        <div style={{ height: 24, display: "flex" }}>
          <div style={{ flex: 3, background: "#004165" }} />
          <div style={{ flex: 1, background: "#772432" }} />
        </div>
      </div>
    ),
    shareImageSize,
  );
}
