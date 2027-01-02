import type { Metadata } from "next";
import { TeamManager } from "@/components/admin/TeamManager";
import { PageHeading } from "@/components/admin/ui";
import { formatInIndia } from "@/lib/datetime";
import type { AdminRow } from "@/lib/admin/types";
import { addAdmin, removeAdmin } from "../../_actions/team";
import { confirmTwoStep } from "../../_actions/two-step";
import { adminPageData } from "../../_lib";

export const metadata: Metadata = { title: "Team" };

/** An admin's two-step sign-in in words, with when their authenticator app was set up (India time). */
function twoStepText(a: AdminRow): string | null {
  if (a.secondStep === null) return null;
  if (a.secondStep === "none") return "Two-step sign-in: not set up";
  const when = a.secondStepSetUpAt ? ` ${formatInIndia(a.secondStepSetUpAt, "shortDate")}, ${formatInIndia(a.secondStepSetUpAt, "time")}` : "";
  return a.secondStep === "confirmed" ? `Two-step sign-in: set up${when}` : `Two-step sign-in: set up${when}, waiting for an admin to confirm`;
}

export default async function TeamPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const admins = await admin.data.listAdmins();
  const rows = admins.map((a) => {
    const isYou = a.userId === admin.userId;
    const name = a.email ?? "A login without an email";
    return {
      userId: a.userId,
      label: isYou ? `You (${name})` : name,
      since: a.addedByEmail
        ? `${formatInIndia(a.createdAt, "shortDate")}, added by ${a.addedByEmail}`
        : formatInIndia(a.createdAt, "shortDate"),
      isYou,
      email: name,
      twoStep: twoStepText(a),
      // another admin confirms it, never the admin themselves
      canConfirmTwoStep: a.secondStep === "waiting" && !isYou,
      canSetUpTwoStep: a.secondStep === "none" && isYou,
    };
  });
  return (
    <div className="space-y-6">
      <PageHeading title="Team" intro="The people who can use these admin pages. There must always be at least one admin." />
      <TeamManager rows={rows} add={addAdmin} remove={removeAdmin} confirmTwoStep={confirmTwoStep} />
    </div>
  );
}
