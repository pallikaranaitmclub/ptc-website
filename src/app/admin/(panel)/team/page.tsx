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
  const rows = admins.map((a) => ({
    userId: a.userId,
    // The database does not let admins read other people's emails, so others show by user ID.
    label: a.userId === admin.userId ? `You (${admin.email ?? a.userId})` : `User ID ${a.userId}`,
    since: formatInIndia(a.createdAt, "shortDate"),
    isYou: a.userId === admin.userId,
  }));
  return (
    <div className="space-y-6">
      <PageHeading title="Team" intro="The people who can use these admin pages. There must always be at least one admin." />
      <p className="text-small">
        Your user ID: <span className="font-semibold break-all">{admin.userId}</span>
      </p>
      <TeamManager rows={rows} add={addAdmin} remove={removeAdmin} />
    </div>
  );
}
