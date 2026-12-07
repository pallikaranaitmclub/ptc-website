/**
 * next/image settings (node_modules/next/dist/docs/01-app/03-api-reference/02-components/image.md):
 * - remotePatterns: only the Supabase project's public-media bucket, built
 *   from NEXT_PUBLIC_SUPABASE_URL. Private files are never optimized (admin
 *   previews use short-lived signed links in a plain img).
 * - minimumCacheTTL: optimized images are kept "the larger of minimumCacheTTL
 *   or the upstream Cache-Control" and cannot be purged, so both are short
 *   (MEDIA_LIMITS.publicCacheSeconds): a photo whose consent is withdrawn
 *   stops being served within minutes.
 * Imported by next.config.ts, so plain TypeScript with relative imports only.
 */
import { MEDIA_LIMITS } from "./files";

type Env = Record<string, string | undefined>;

export function imageRemotePatterns(env: Env): URL[] {
  const raw = env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "");
  if (!raw) return [];
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return [];
  }
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.username) return [];
  return [new URL(`${url.origin}/storage/v1/object/public/public-media/**`)];
}

export function imagesConfig(env: Env) {
  return {
    remotePatterns: imageRemotePatterns(env),
    minimumCacheTTL: MEDIA_LIMITS.publicCacheSeconds,
    qualities: [75],
    formats: ["image/webp" as const],
  };
}
