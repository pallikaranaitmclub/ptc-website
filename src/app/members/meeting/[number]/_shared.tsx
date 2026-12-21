import Link from "next/link";
import { redirect } from "next/navigation";
import { Notice, linkClass } from "@/components/admin/ui";
import { ROOM_MESSAGES } from "@/lib/feedback/messages";
import { daySession } from "@/lib/meeting-day/runtime";
import type { DaySessionDoors } from "@/lib/meeting-day/types";

/** The meeting number from the path, or NaN. */
export function meetingNumber(raw: string): number {
  return /^\d{1,6}$/.test(raw) && Number(raw) >= 1 ? Number(raw) : NaN;
}

/** The signed-in login's doors; a signed-out visitor goes to the sign-in page. */
export async function signedInDoors(): Promise<DaySessionDoors | null> {
  const s = await daySession();
  if (s.state === "signed_out" || s.state === "not_configured") redirect("/members/login");
  return s.state === "signed_in" ? s.doors : null;
}

export function Refused({ title, message }: { title: string; message: string }) {
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">{title}</h1>
      <div className="mt-6 space-y-4">
        <Notice tone="error">{message}</Notice>
        <Link href="/members" className={`${linkClass} inline-flex min-h-11 items-center`}>
          Back to My profile
        </Link>
      </div>
    </>
  );
}

export const UNAVAILABLE = ROOM_MESSAGES.unavailable;
export const NOT_FOUND = ROOM_MESSAGES.meetingNotFound;
