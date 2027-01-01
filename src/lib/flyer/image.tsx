import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import QRCode from "qrcode";
import { flyerHeadline, headlineSize, type Flyer, type FlyerPerson } from "./flyer";

/** Portrait, the size WhatsApp and Instagram show whole. */
export const FLYER_SIZE = { width: 1080, height: 1350 };

export const BLUE = "#004165";
export const MAROON = "#772432";
export const YELLOW = "#F2DF74";
export const INK = "#1F2933";
export const SOFT = "#52606D";

const font = (file: string) => readFile(join(process.cwd(), "src/assets/fonts", file));

/** What every flyer picture needs: the official white logo, the QR code and the fonts from DESIGN.md. */
export async function flyerAssets(qrUrl: string) {
  const [logo, heading, body, bodyBold, qr] = await Promise.all([
    readFile(join(process.cwd(), "public/brand/ToastmastersLogoWhite.png")),
    font("montserrat-latin-700-normal.woff"),
    font("source-sans-3-latin-400-normal.woff"),
    font("source-sans-3-latin-600-normal.woff"),
    QRCode.toDataURL(qrUrl, { errorCorrectionLevel: "M", margin: 2, width: 440, color: { dark: "#000000", light: "#ffffff" } }),
  ]);
  return {
    logo: `data:image/png;base64,${logo.toString("base64")}`,
    qr,
    options: {
      ...FLYER_SIZE,
      fonts: [
        { name: "Heading", data: heading, weight: 700 as const, style: "normal" as const },
        { name: "Body", data: body, weight: 400 as const, style: "normal" as const },
        { name: "Body", data: bodyBold, weight: 600 as const, style: "normal" as const },
      ],
    },
  };
}

/** The flyer as a PNG: brand colours and fonts from DESIGN.md, the official white logo on blue, unaltered. */
export async function renderFlyer(f: Flyer): Promise<ImageResponse> {
  const { logo, qr, options } = await flyerAssets(f.visitUrl);
  const headline = flyerHeadline(f);
  // Six names in two columns, then the speakers across the page; the blue part takes the room that is left.
  const speakers = f.people.find((p) => p.role === "Speakers" || p.role === "Speaker");
  const people = f.people.filter((p) => p !== speakers).slice(0, 6);
  const peopleHeight = f.people.length === 0 ? 0 : 36 + Math.ceil(people.length / 2) * 86 + (speakers ? 126 : 0);
  // 360: the venue and QR part; 196: the date and the yellow line; 330: the logo row, the meeting number and the space around them.
  const headlineHeight = FLYER_SIZE.height - 360 - 196 - 330 - peopleHeight;
  const person = (p: FlyerPerson, width: number) => (
    <div key={`${p.role} ${p.name}`} style={{ width, display: "flex", flexDirection: "column", lineHeight: 1.25 }}>
      <div style={{ display: "flex", fontSize: 24, color: SOFT }}>{p.role}</div>
      <div style={{ display: "block", lineClamp: width > 500 ? 2 : 1, fontSize: 32, fontWeight: 600, color: INK }}>{p.name}</div>
    </div>
  );
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#FFFFFF", fontFamily: "Body", color: INK }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", background: BLUE, color: "#FFFFFF", padding: "56px 72px 40px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 40 }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse needs a plain img */}
            <img src={logo} width={164} height={136} alt="" />
            <div style={{ display: "flex", flexDirection: "column", flex: 1, fontFamily: "Heading", fontSize: 38, lineHeight: 1.2 }}>{f.clubName}</div>
          </div>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <div style={{ display: "flex", fontSize: 38, fontWeight: 600, color: YELLOW }}>{f.theme ? `Meeting #${f.number} theme` : `Meeting #${f.number}`}</div>
            <div style={{ display: "flex", marginTop: 16, fontFamily: "Heading", fontSize: headlineSize(headline, headlineHeight), lineHeight: 1.12 }}>{headline}</div>
          </div>
        </div>
        <div style={{ height: 176, display: "flex", flexDirection: "column", justifyContent: "center", background: MAROON, color: "#FFFFFF", padding: "0 72px" }}>
          <div style={{ display: "flex", fontFamily: "Heading", fontSize: 46 }}>{f.date}</div>
          <div style={{ display: "flex", marginTop: 8, fontSize: 40, fontWeight: 600 }}>{f.time}</div>
        </div>
        {f.people.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", columnGap: 36, rowGap: 16, padding: "36px 72px 0" }}>
            {people.map((p) => person(p, 450))}
            {speakers && person(speakers, 936)}
          </div>
        )}
        <div style={{ display: "flex", padding: "32px 72px", gap: 48 }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <div style={{ display: "flex", fontSize: 34, fontWeight: 600, color: BLUE, lineHeight: 1.25 }}>{f.venueName}</div>
            {f.address !== "" && <div style={{ display: "flex", marginTop: 4, fontSize: 26, color: SOFT, lineHeight: 1.3 }}>{f.address}</div>}
            {f.contact && <div style={{ display: "flex", marginTop: 24, fontSize: 28, fontWeight: 600, color: MAROON }}>{`Call ${f.contact.name}: ${f.contact.phone}`}</div>}
          </div>
          <div style={{ width: 300, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center" }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse needs a plain img */}
            <img src={qr} width={240} height={240} alt="" />
            <div style={{ display: "flex", marginTop: 8, fontFamily: "Heading", fontSize: 27, color: BLUE }}>Scan to register</div>
            <div style={{ display: "flex", marginTop: 4, fontSize: 25 }}>Guest visits are free.</div>
          </div>
        </div>
        <div style={{ height: 20, display: "flex", background: YELLOW }} />
      </div>
    ),
    options,
  );
}

/** The PNG's bytes, for the email's attachment. */
export const flyerPng = async (f: Flyer): Promise<Buffer> => Buffer.from(await (await renderFlyer(f)).arrayBuffer());
