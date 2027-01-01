import "server-only";
import { ImageResponse } from "next/og";
import { BLUE, INK, MAROON, SOFT, YELLOW, flyerAssets } from "./image";
import { winnersHeadline, type WinnersFlyer } from "./winners";

/** The winners flyer as a PNG, in the meeting flyer's look. Up to five winners in one column, more in two. */
export async function renderWinners(f: WinnersFlyer): Promise<ImageResponse> {
  const { logo, qr, options } = await flyerAssets(f.visitUrl);
  const big = f.winners.length <= 5;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#FFFFFF", fontFamily: "Body", color: INK }}>
        <div style={{ display: "flex", flexDirection: "column", background: BLUE, color: "#FFFFFF", padding: "44px 72px 32px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 40 }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse needs a plain img */}
            <img src={logo} width={164} height={136} alt="" />
            <div style={{ display: "flex", flex: 1, fontFamily: "Heading", fontSize: 38, lineHeight: 1.2 }}>{f.clubName}</div>
          </div>
          <div style={{ display: "flex", marginTop: 28, fontFamily: "Heading", fontSize: 66, lineHeight: 1.12, color: YELLOW }}>{winnersHeadline(f)}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", background: MAROON, color: "#FFFFFF", padding: "22px 72px 26px" }}>
          <div style={{ display: "flex", fontFamily: "Heading", fontSize: 36 }}>{`Meeting #${f.number}`}</div>
          <div style={{ display: "flex", marginTop: 4, fontSize: 32, fontWeight: 600 }}>{f.date}</div>
        </div>
        <div style={{ flex: 1, display: "flex", flexWrap: "wrap", alignContent: "center", columnGap: 36, rowGap: big ? 18 : 14, padding: "20px 72px" }}>
          {f.winners.map((w, i) => (
            <div key={i} style={{ width: big ? 936 : 450, display: "flex", flexDirection: "column", lineHeight: 1.2 }}>
              <div style={{ display: "block", lineClamp: big ? 1 : 2, fontSize: big ? 28 : 22, color: SOFT }}>{w.title}</div>
              <div style={{ display: "block", lineClamp: 1, fontFamily: "Heading", fontSize: big ? 42 : 24, color: BLUE }}>{w.name}</div>
            </div>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 40, margin: "0 72px", padding: "24px 0", borderTop: `2px solid ${YELLOW}` }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontFamily: "Heading", fontSize: 32, color: MAROON }}>Join us next time</div>
            <div style={{ display: "flex", marginTop: 6, fontSize: 30, fontWeight: 600 }}>Guest visits are free.</div>
            <div style={{ display: "flex", marginTop: 6, fontSize: 26, color: SOFT, lineHeight: 1.25 }}>{f.venueName}</div>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse needs a plain img */}
          <img src={qr} width={180} height={180} alt="" />
        </div>
        <div style={{ height: 20, display: "flex", background: YELLOW }} />
      </div>
    ),
    options,
  );
}
