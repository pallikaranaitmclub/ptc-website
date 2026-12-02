import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { getSiteSettings } from "@/lib/content";

export const shareImageSize = { width: 1200, height: 630 };
export const shareImageAlt = "Pallikaranai Toastmasters Club, meeting every Sunday in Pallikaranai, Chennai";

// The official colour logo, used as it is: scaled in proportion, on white, with clear space.
const logo = readFile(join(process.cwd(), "public/brand/ToastmastersLogoColor.png")).then(
  (buf) => `data:image/png;base64,${buf.toString("base64")}`,
);

export async function renderShareImage() {
  const [logoSrc, settings] = await Promise.all([logo, getSiteSettings()]);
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
