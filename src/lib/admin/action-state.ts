/** What every admin form action returns to its page (useActionState). */
export type AdminActionState = {
  status: "idle" | "ok" | "error";
  message: string;
  fieldErrors: Record<string, string>;
  /** Guestbook: lets the admin undo the last approve or reject. */
  undo?: { id: string; status: "pending" | "approved" | "rejected"; label: string };
  /** Gallery and newsletters: where the browser sends one file (a signed upload URL into private-media). */
  upload?: { url: string; name: string };
};

export const IDLE: AdminActionState = { status: "idle", message: "", fieldErrors: {} };

export const failed = (message: string, fieldErrors: Record<string, string> = {}): AdminActionState => ({
  status: "error",
  message,
  fieldErrors,
});

export const done = (message: string, extra: Partial<AdminActionState> = {}): AdminActionState => ({
  status: "ok",
  message,
  fieldErrors: {},
  ...extra,
});
