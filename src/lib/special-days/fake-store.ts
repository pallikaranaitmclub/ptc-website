import type { FakeSpecialDaysRow, FakeStore } from "@/lib/forms/backend/fake";
import { ALERT_EMAIL_KEY, addDays, entriesBetween, indiaDate, specialDaysFromColumns, specialDaysToColumns, type SpecialDays, type SpecialDaysPerson } from "./dates";
import type { SpecialDaysClaim, SpecialDaysStore } from "./job";

/** member_special_days and its doors on the fake store, for tests and local runs only. */

/** Insert, change or (both blank) delete one person's row, audited like the table's trigger. */
export function fakeSaveSpecialDays(store: FakeStore, personId: string, days: SpecialDays, actor: string, at: string): void {
  const rows = store.state.member_special_days;
  const old = rows.find((r) => r.person_id === personId);
  const next: FakeSpecialDaysRow = {
    id: old?.id ?? crypto.randomUUID(),
    person_id: personId,
    ...specialDaysToColumns(days),
  };
  const cols = ["birthday_month", "birthday_day", "anniversary_month", "anniversary_day"] as const;
  const audit = (action: "insert" | "update" | "delete", changed: string[]) =>
    store.state.audit_log.push({ actor, table_name: "member_special_days", row_id: next.id, action, changed_columns: changed, at });
  if (!days.birthday && !days.anniversary) {
    if (!old) return;
    rows.splice(rows.indexOf(old), 1);
    audit("delete", ["id", "person_id", ...cols.filter((c) => old[c] !== null)]);
  } else if (old) {
    const changed = cols.filter((c) => old[c] !== next[c]);
    if (changed.length === 0) return;
    Object.assign(old, next);
    audit("update", changed);
  } else {
    rows.push(next);
    audit("insert", ["id", "person_id", ...cols.filter((c) => next[c] !== null)]);
  }
  store.persist();
}

export class FakeSpecialDaysStore implements SpecialDaysStore {
  constructor(
    private readonly store: FakeStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async claim(): Promise<SpecialDaysClaim> {
    const s = this.store.state;
    const value = s.site_settings.find((r) => r.key === ALERT_EMAIL_KEY)?.value;
    const to = typeof value === "string" ? value.trim() : "";
    if (!to) return { status: "off" };
    const people: SpecialDaysPerson[] = s.people
      .filter((p) => (p.kind ?? "member") === "member")
      .map((p) => ({ fullName: p.full_name, phone: p.phone, ...specialDaysFromColumns(s.member_special_days.find((r) => r.person_id === p.id)) }));
    const date = indiaDate(this.now());
    const today = entriesBetween(people, date, 1);
    if (today.length === 0) return { status: "nothing_today" };
    const row = s.special_day_alerts.find((a) => a.alert_date === date);
    const stale = row?.status === "sending" && Date.parse(row.updated_at) < this.now().getTime() - 15 * 60_000;
    if (row && row.status !== "failed" && !stale) return { status: "already_sent" };
    const updated_at = this.now().toISOString();
    if (row) Object.assign(row, { status: "sending", error_code: null, updated_at });
    else s.special_day_alerts.push({ alert_date: date, status: "sending", error_code: null, updated_at });
    this.store.persist();
    return { status: "send", date, to, today, upcoming: entriesBetween(people, addDays(date, 1), 7).map((e) => ({ ...e, phone: null })) };
  }

  async mark(date: string, ok: boolean, code: string | null): Promise<void> {
    const row = this.store.state.special_day_alerts.find((a) => a.alert_date === date && a.status === "sending");
    if (!row) return;
    Object.assign(row, { status: ok ? "sent" : "failed", error_code: ok ? null : (code ?? "unknown"), updated_at: this.now().toISOString() });
    this.store.persist();
  }
}
