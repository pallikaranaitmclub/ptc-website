import { vi } from "vitest";

// next/cache works only inside a Next.js server with cacheComponents. Unit tests
// call the content getters and admin actions directly, so caching is a no-op
// here and the revalidation calls are recorded for the tests to check.
vi.mock("next/cache", () => ({
  cacheLife: () => {},
  cacheTag: () => {},
  updateTag: vi.fn(),
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));
