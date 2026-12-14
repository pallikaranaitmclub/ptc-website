import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Notice } from "@/components/admin/ui";
import { ProfileForm } from "@/components/members/ProfileForm";
import { buttonClasses } from "@/components/ui/Button";
import { getMemberContext } from "@/lib/members/auth";
import { MEMBER_MESSAGES } from "@/lib/members/messages";
import { saveProfileAction, signOutMemberAction } from "./actions";

export const metadata: Metadata = { title: "My profile" };

function SignOut() {
  return (
    <form action={signOutMemberAction} className="mt-10">
      <button type="submit" className={buttonClasses("secondary", "w-full sm:w-auto")}>
        Sign out
      </button>
    </form>
  );
}

/** My profile: the signed-in member's own row only (the proxy also sends signed-out visitors to the login page). */
export default async function MyProfilePage() {
  const ctx = await getMemberContext();
  if (ctx.state === "signed_out" || ctx.state === "not_configured") redirect("/members/login");
  return (
    <>
      <h1 className="text-h1 font-bold text-loyal-blue md:text-h1-lg">My profile</h1>
      {ctx.state === "member" ? (
        <>
          <p className="mt-4 text-ink-soft">Choose what the club website shows about you. Saved changes are on the website at once.</p>
          <div className="mt-8">
            <ProfileForm profile={ctx.profile} action={saveProfileAction} />
          </div>
        </>
      ) : (
        <div className="mt-8">
          <Notice tone={ctx.state === "not_linked" ? "info" : "error"}>
            {ctx.state === "not_linked" ? MEMBER_MESSAGES.notLinked : MEMBER_MESSAGES.unavailable}
          </Notice>
        </div>
      )}
      <SignOut />
    </>
  );
}
