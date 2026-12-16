import Link from "next/link";
import { cardClass, h2Class, linkClass } from "@/components/club/styles";
import { buttonClasses } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { bookRoleAction, saveRoleDetailsAction, withdrawRoleAction } from "@/app/members/actions";
import { getMemberContext } from "@/lib/members/auth";
import type { MyRole } from "@/lib/members/types";
import { roleStatus } from "@/lib/roles/board";
import type { BoardGroup } from "@/lib/roles/roles";
import { blockedByOneRole, slotAction, slotKind, type SlotDoorRow } from "@/lib/roles/site-booking";
import { serverNow } from "@/lib/test-clock";
import { RoleDetailsForm, SlotButton } from "./SlotControls";

/**
 * Who is looking at the board: still being read (the static shell shows no
 * buttons), a visitor who is not signed in, a login with no member profile,
 * or a member with their own roles in this meeting.
 */
export type BoardViewer = { kind: "pending" } | { kind: "visitor" } | { kind: "not_member" } | { kind: "member"; mine: MyRole[]; now: Date };

type Props = {
  groups: BoardGroup<SlotDoorRow>[];
  meetingNumber: number;
  startsAt: string;
  /** "Share open roles on WhatsApp" (rolesShareUrl with bookOn "site"). */
  shareUrl: string;
  /** The meeting's agenda page, built from these slots (/meetings/<n>/agenda). */
  agendaHref: string;
  viewer: BoardViewer;
  tone?: "white" | "fair";
};

/**
 * The role board of a meeting booked on the website (20261216090000_site_role_booking.sql).
 * Everyone sees which roles are open and who booked (a name only with consent,
 * "Guest" for a guest). A signed-in member books open roles, and withdraws or
 * edits the details of their own; within 24 hours of the start Withdraw becomes
 * "Ask the VPE". The database checks every rule again.
 */
export function SiteRoleBoard({ groups, startsAt, shareUrl, agendaHref, viewer, tone = "fair" }: Props) {
  const mine = viewer.kind === "member" ? viewer.mine : [];
  const held = mine.map((r) => r.roleName);
  return (
    <Section labelledBy="roles-title" tone={tone}>
      <div data-testid="role-board">
        <h2 id="roles-title" className={h2Class}>
          Roles
        </h2>
        <p className="mt-2 text-ink-soft" data-testid="roles-synced">
          Members book roles here on the club website.
        </p>
        {viewer.kind === "visitor" && (
          <p className="mt-4">
            <Link href="/members/login" className={`${linkClass} inline-flex min-h-11 items-center`}>
              Member login to book
            </Link>
          </p>
        )}
        {viewer.kind === "not_member" && <p className="mt-4 text-ink-soft">Your login isn&rsquo;t linked to a member profile yet. Ask ExCom.</p>}
        {viewer.kind === "member" && (
          <p className="mt-4 text-ink-soft">
            One role per meeting, plus one Table Topics Speaker slot. You can withdraw until 24 hours before the meeting; after that, ask the VPE.
          </p>
        )}
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          {groups.map((g) => (
            <div key={g.group} className={`${cardClass} min-w-0`}>
              <h3 id={`roles-${g.group}`} className="font-heading text-h3 font-semibold text-loyal-blue md:text-h3-lg">
                {g.label}
              </h3>
              <ul aria-labelledby={`roles-${g.group}`} className="mt-3 divide-y divide-cool-gray">
                {g.roles.map((role) => {
                  const own = mine.find((r) => r.slotId === role.slot_id);
                  const status = roleStatus(role);
                  const action =
                    viewer.kind === "member"
                      ? slotAction({ status: role.status, mine: own !== undefined, signedIn: true, member: true, blocked: blockedByOneRole(role.role_name, held), startsAt, now: viewer.now })
                      : "none";
                  const kind = slotKind(role.role_name);
                  const started = viewer.kind === "member" && viewer.now.getTime() >= Date.parse(startsAt);
                  return (
                    <li key={role.slot_id} className="py-3" data-testid="slot-row" data-slot={role.role_name}>
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                        <span className="min-w-0 font-semibold break-words">{role.role_name}</span>
                        <span className="sr-only">: </span>
                        {status.kind === "open" ? (
                          <span className="rounded-button bg-happy-yellow px-2 py-0.5 font-heading text-small font-semibold text-loyal-blue">{status.text}</span>
                        ) : (
                          <span className={`min-w-0 break-words ${status.kind === "named" ? "text-ink" : "text-ink-soft"}`}>
                            {status.text}
                            {own && " (you)"}
                          </span>
                        )}
                      </div>
                      {action === "book" && (
                        <div className="mt-2">
                          <SlotButton key="book" action={bookRoleAction} slotId={role.slot_id} roleName={role.role_name} label="Book" variant="primary" />
                        </div>
                      )}
                      {action === "withdraw" && (
                        <div className="mt-2">
                          <SlotButton key="withdraw" action={withdrawRoleAction} slotId={role.slot_id} roleName={role.role_name} label="Withdraw" variant="secondary" />
                        </div>
                      )}
                      {action === "ask_vpe" && <p className="mt-2 font-semibold text-true-maroon">Ask the VPE</p>}
                      {own && kind !== null && kind !== "table_topics" && !started && (
                        <details className="mt-2">
                          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-loyal-blue">
                            Edit details<span className="sr-only"> for {role.role_name}</span>
                          </summary>
                          <RoleDetailsForm action={saveRoleDetailsAction} slotId={role.slot_id} roleName={role.role_name} kind={kind} details={own.details} />
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <Link href={agendaHref} className={buttonClasses("primary")}>
            See the agenda
          </Link>
          <a href={shareUrl} className={buttonClasses("secondary")}>
            Share open roles on WhatsApp
          </a>
          {viewer.kind === "member" && (
            <Link href="/members" className={`${linkClass} inline-flex min-h-11 items-center`}>
              My upcoming roles
            </Link>
          )}
        </div>
      </div>
    </Section>
  );
}

/** The board for whoever is looking: reads the member's session and own roles on every request (never cached). */
export async function SiteRoleBoardLive(props: Omit<Props, "viewer">) {
  const ctx = await getMemberContext();
  let viewer: BoardViewer;
  if (ctx.state === "member") {
    const mine = await ctx.data.myRoles().catch(() => []);
    viewer = { kind: "member", mine: mine.filter((r) => r.meetingNumber === props.meetingNumber), now: serverNow() };
  } else if (ctx.state === "not_linked") {
    viewer = { kind: "not_member" };
  } else {
    viewer = { kind: "visitor" };
  }
  return <SiteRoleBoard {...props} viewer={viewer} />;
}
