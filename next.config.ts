import type { NextConfig } from "next";
import { imagesConfig } from "./src/lib/media/image-config";

// The browser tests run the admin server (port 3104) from its own copy of the
// build, so the pages it refreshes after admin saves never reach the other test
// servers, which share .next and its page cache. Unset everywhere else.
const e2eDistDir = process.env.PTC_E2E_DIST_DIR?.trim();
if (e2eDistDir && !/^\.next-e2e-[a-z]+$/.test(e2eDistDir)) throw new Error("PTC_E2E_DIST_DIR must look like .next-e2e-admin");

const nextConfig: NextConfig = {
  ...(e2eDistDir ? { distDir: e2eDistDir } : {}),
  cacheComponents: true,
  // Gallery and newsletter covers from Supabase public-media only (src/lib/media/image-config.ts).
  images: imagesConfig(process.env),
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
