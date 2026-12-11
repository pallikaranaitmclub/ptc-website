import { cardClass, h2Class } from "@/components/club/styles";
import { buttonClasses } from "@/components/ui/Button";
import { Section } from "@/components/ui/Section";
import { roleStatus, type RoleBoardView } from "@/lib/roles/board";

export type RoleBoardProps = {
  board: RoleBoardView;
  /** "From T360, updated 8:00 AM" (syncedText). */
  synced: string;
  /** The "Share open roles on WhatsApp" link (rolesShareUrl). */
  shareUrl: string;
  tone?: "white" | "fair";
};

/**
 * The role board on an upcoming meeting's page: which roles are open and
 * which are booked, copied from T360, by group. A booked role shows the
 * member's site name only when the read door sent one (consent), else
 * "Booked". Role and name text come from T360 and are rendered as text only.
 * The page decides whether to show it (roleBoard in src/lib/roles/board.ts).
 */
export function RoleBoard({ board, synced, shareUrl, tone = "fair" }: RoleBoardProps) {
  return (
    <Section labelledBy="roles-title" tone={tone}>
      <div data-testid="role-board">
        <h2 id="roles-title" className={h2Class}>
          Roles
        </h2>
        <p className="mt-2 text-ink-soft" data-testid="roles-synced">
          {board.lastSyncedAt ? <time dateTime={board.lastSyncedAt}>{synced}</time> : synced}
        </p>
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          {board.groups.map((g) => (
            <div key={g.group} className={`${cardClass} min-w-0`}>
              <h3 id={`roles-${g.group}`} className="font-heading text-h3 font-semibold text-loyal-blue md:text-h3-lg">
                {g.label}
              </h3>
              <ul aria-labelledby={`roles-${g.group}`} className="mt-3 divide-y divide-cool-gray">
                {g.roles.map((role, i) => {
                  const status = roleStatus(role);
                  return (
                    <li key={`${role.role_name}-${i}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
                      <span className="min-w-0 font-semibold break-words">{role.role_name}</span>
                      <span className="sr-only">: </span>
                      {status.kind === "open" ? (
                        <span className="rounded-button bg-happy-yellow px-2 py-0.5 font-heading text-small font-semibold text-loyal-blue">{status.text}</span>
                      ) : (
                        <span className={`min-w-0 break-words ${status.kind === "named" ? "text-ink" : "text-ink-soft"}`}>{status.text}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          {board.agendaUrl && (
            <a href={board.agendaUrl} target="_blank" rel="noopener noreferrer" className={buttonClasses("primary")}>
              Book a role in T360<span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
          <a href={shareUrl} className={buttonClasses("secondary")}>
            Share open roles on WhatsApp
          </a>
        </div>
      </div>
    </Section>
  );
}
