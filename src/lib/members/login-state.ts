/** What the member login actions return to the page (useActionState): which step shows, and the email from step 1. */
export type MemberLoginState = {
  step: "email" | "code";
  status: "idle" | "ok" | "error";
  message: string;
  fieldErrors: Record<string, string>;
  email: string;
};

export const MEMBER_LOGIN_IDLE: MemberLoginState = { step: "email", status: "idle", message: "", fieldErrors: {}, email: "" };
