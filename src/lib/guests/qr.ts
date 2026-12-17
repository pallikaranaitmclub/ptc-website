import "server-only";
import QRCode from "qrcode";

/**
 * A QR code as an SVG string, made on the server with the qrcode package
 * (MIT, https://github.com/soldair/node-qrcode): the one dependency this
 * slice adds, because nothing in the repo made QR codes. Medium error
 * correction, a quiet zone of 2 modules, black on white for any printer.
 * The SVG gets role="img" and a <title> so screen readers name it.
 */
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function qrSvg(text: string, title: string): Promise<string> {
  const svg = await QRCode.toString(text, { type: "svg", errorCorrectionLevel: "M", margin: 2, color: { dark: "#000000", light: "#ffffff" } });
  return svg.replace(/^<svg /, `<svg role="img" aria-label="${escape(title)}" `).replace(/(<svg[^>]*>)/, `$1<title>${escape(title)}</title>`);
}
