import type { Metadata } from "next";
import { TeamManager } from "@/components/admin/TeamManager";
import { PageHeading } from "@/components/admin/ui";
import { formatInIndia } from "@/lib/datetime";
import { addAdmin, removeAdmin } from "../../_actions/team";
import { adminPageData } from "../../_lib";

export const metadata: Metadata = { title: "Team" };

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
    };
  });
  return (
    <div className="space-y-6">
      <PageHeading title="Team" intro="The people who can use these admin pages. There must always be at least one admin." />
      <TeamManager rows={rows} add={addAdmin} remove={removeAdmin} />
    </div>
  );
}
