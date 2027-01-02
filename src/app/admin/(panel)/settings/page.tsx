import type { Metadata } from "next";
import { SettingsForm } from "@/components/admin/SettingsForm";
import { PageHeading } from "@/components/admin/ui";
import { siteSettings } from "@/content/seed";
import { SETTING_KEYS } from "@/lib/content/settings";
import { saveSettings } from "../../_actions/settings";
import { saveWeeklySwitch } from "../../_actions/weekly";
import { WeeklySwitchForm } from "@/components/admin/WeeklyForms";
import { saveGuestSwitch } from "../../_actions/guests";
import { GuestSwitchForm } from "@/components/admin/GuestForms";
import { RequireTwoStepForm } from "@/components/admin/TwoStepForms";
import { requireTwoStep } from "../../_actions/two-step";
import { adminPageData } from "../../_lib";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const admin = await adminPageData();
  if (!admin) return null;
  const rows = await admin.data.listSettings();
  // Two-step sign-in: the switch, and how many admins have it. A failure here never breaks the screen; null hides the card.
  const twoStep = await Promise.all([admin.data.secondStepState(), admin.data.listAdmins()])
    .then(([step, admins]) => (step ? { required: step.required, viewerConfirmed: step.confirmed, confirmed: admins.filter((a) => a.secondStep === "confirmed").length, admins: admins.length } : null))
    .catch(() => null);
  // Keys not saved yet show what the website shows today (the built-in values).
  const settings = SETTING_KEYS.map((k) => {
    const row = rows.find((r) => r.key === k.key);
    return {
      key: k.key,
      label: k.label,
      hint: k.hint,
      kind: k.kind,
      group: k.group,
      optional: k.optional,
      hasPublicSwitch: k.hasPublicSwitch,
      value: row && typeof row.value === "string" ? row.value : k.seed(siteSettings),
      checked: row?.value === true,
      isPublic: row ? row.isPublic : true,
    };
  });
  return (
    <div className="space-y-6">
      <PageHeading
        title="Settings"
        intro="The details every page of the website shows: when and where we meet, who guests can contact, and the President's message. Changes show on the website as soon as you save."
      />
      <SettingsForm settings={settings} action={saveSettings} />
      <div id="weekly">
        <WeeklySwitchForm on={rows.find((r) => r.key === "weekly.emails_on")?.value === true} action={saveWeeklySwitch} />
      </div>
      <div id="guest-emails">
        <GuestSwitchForm on={rows.find((r) => r.key === "guest.emails_on")?.value === true} action={saveGuestSwitch} />
      </div>
      {twoStep && (
        <div id="two-step">
          <RequireTwoStepForm required={twoStep.required} confirmed={twoStep.confirmed} admins={twoStep.admins} viewerConfirmed={twoStep.viewerConfirmed} action={requireTwoStep} />
        </div>
      )}
    </div>
  );
}
