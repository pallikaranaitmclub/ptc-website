/**
 * Runs once when the server starts. Checks the form settings: a missing
 * value is logged by name (forms then fail closed), and the test-only fake
 * backend, the test clock (PTC_TEST_NOW) or the fake admin sign-in in production
 * stops the server from starting.
 * https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { checkFormsAtStartup } = await import("@/lib/forms/runtime");
    const { readTestClock } = await import("@/lib/test-clock");
    const { readAdminAuthConfig } = await import("@/lib/admin/auth-config");
    readTestClock(process.env); // the browser-test clock is refused in production, like the fake backend
    readAdminAuthConfig(process.env); // so is the fake admin sign-in
    checkFormsAtStartup();
  }
}
