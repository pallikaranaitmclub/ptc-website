/**
 * The agenda of a meeting booked on the website (spec "Meeting agenda from
 * booked roles", migration 20261217090000_meeting_agenda.sql): the club's
 * segment template (from the T360 agenda of Meeting #104), the admin's
 * changes for one meeting (meetings.agenda_plan), and the meeting's role
 * slots. Pure functions: names come in already chosen for the audience
 * (public: a name only with consent; admin: full names).
 */
import { formatInIndia } from "@/lib/datetime";
import { slotNameKey, type RoleDetails } from "./site-booking";

export type TemplateKey =
  | "meet_greet"
  | "call_to_order"
  | "presiding_address"
  | "tmod_opening"
  | "ge_opening"
  | "tag_team"
  | "educational"
  | "prepared_speeches"
  | "table_topics"
  | "evaluations"
  | "timer_report"
  | "ah_counter_report"
  | "grammarian_report"
  | "ge_feedback"
  | "tmod_closing"
  | "voting"
  | "awards";

export type TemplateSegment = { key: TemplateKey; title: string; description: string; minutes: number };

export const AGENDA_TEMPLATE: readonly TemplateSegment[] = [
  { key: "meet_greet", title: "Meet and Greet", description: "Members and guests arrive and get to know each other.", minutes: 15 },
  { key: "call_to_order", title: "Call to Order", description: "The Sergeant at Arms opens the meeting.", minutes: 5 },
  { key: "presiding_address", title: "Presiding Officer Address", description: "The Presiding Officer welcomes everyone.", minutes: 5 },
  { key: "tmod_opening", title: "Toastmaster of the Day", description: "The Toastmaster of the Day introduces the theme and hosts the meeting.", minutes: 5 },
  { key: "ge_opening", title: "General Evaluator opening", description: "The General Evaluator introduces the evaluation team.", minutes: 5 },
  { key: "tag_team", title: "Tag Team Introduction", description: "The Timer, Ah Counter and Grammarian explain their roles.", minutes: 5 },
  { key: "educational", title: "Educational / Keynote", description: "An educational session or keynote speech.", minutes: 10 },
  { key: "prepared_speeches", title: "Prepared Speeches", description: "Members deliver speeches from their Pathways projects.", minutes: 30 },
  { key: "table_topics", title: "Table Topics", description: "Impromptu speaking: members and guests answer a surprise question.", minutes: 20 },
  { key: "evaluations", title: "Speech Evaluation", description: "Each evaluator gives feedback on one prepared speech.", minutes: 15 },
  { key: "timer_report", title: "Timer Report", description: "How long each speaker spoke.", minutes: 2 },
  { key: "ah_counter_report", title: "Ah Counter Report", description: "Filler words and sounds counted during the meeting.", minutes: 2 },
  { key: "grammarian_report", title: "Grammarian Report", description: "Use of language and the word of the day.", minutes: 2 },
  { key: "ge_feedback", title: "General Evaluator Feedback", description: "Feedback on the meeting as a whole.", minutes: 5 },
  { key: "tmod_closing", title: "TMOD closing", description: "The Toastmaster of the Day closes the program.", minutes: 5 },
  { key: "voting", title: "Voting", description: "Everyone votes for the best of the day.", minutes: 10 },
  { key: "awards", title: "Awards", description: "The Presiding Officer announces the winners.", minutes: 10 },
];

const TEMPLATE_BY_KEY = new Map(AGENDA_TEMPLATE.map((s) => [s.key, s]));
export const isTemplateKey = (k: unknown): k is TemplateKey => typeof k === "string" && TEMPLATE_BY_KEY.has(k as TemplateKey);
export const templateSegment = (key: TemplateKey): TemplateSegment => TEMPLATE_BY_KEY.get(key)!;

export type PlanSegment =
  | { key: TemplateKey; minutes: number; hidden: boolean }
  | { key: "custom"; title: string; who: string | null; minutes: number; hidden: boolean };
export type Pairing = { speaker: string; evaluator: string };
/** meetings.agenda_plan. segments, when not empty, is the whole agenda in order. null is the template. */
export type AgendaPlan = { segments: PlanSegment[]; pairings: Pairing[] };

/** The database's limits (private.check_agenda_plan). */
export const AGENDA_LIMITS = { segments: 40, pairings: 30, minutesMin: 1, minutesMax: 120, title: 80, who: 80 } as const;

/** A role slot as the agenda needs it. name: the name to show for this audience, null when booked but not to be named. */
export type AgendaSlot = { id: string; roleName: string; booked: boolean; name: string | null; details: RoleDetails };

export type AgendaPerson = { role: string | null; name: string };
export type AgendaNote = { label: string; text: string };
export type Speech = {
  speakerSlotId: string;
  speakerRole: string;
  speaker: string;
  title: string | null;
  path: string | null;
  level: number | null;
  project: string | null;
  minutesText: string | null;
  evaluatorSlotId: string | null;
  evaluatorRole: string | null;
  evaluator: string;
};
export type AgendaItem = {
  key: TemplateKey | "custom";
  title: string;
  description: string | null;
  minutes: number;
  /** ISO UTC. */
  startsAt: string;
  endsAt: string;
  people: AgendaPerson[];
  notes: AgendaNote[];
  /** Prepared Speeches and Speech Evaluation: each speech with its evaluator. */
  speeches: Speech[];
};
export type Agenda = { items: AgendaItem[]; speeches: Speech[] };

/** The segments in order: the plan's, then any template segment it lacks; the template when there is no plan. */
export function effectiveSegments(plan: AgendaPlan | null): PlanSegment[] {
  const fromTemplate = (key: TemplateKey): PlanSegment => ({ key, minutes: templateSegment(key).minutes, hidden: false });
  if (!plan || plan.segments.length === 0) return AGENDA_TEMPLATE.map((s) => fromTemplate(s.key));
  const have = new Set(plan.segments.map((s) => s.key));
  return [...plan.segments.map((s) => ({ ...s })), ...AGENDA_TEMPLATE.filter((s) => !have.has(s.key)).map((s) => fromTemplate(s.key))];
}

/**
 * What to store for this plan: null when it is the template and has no
 * pairings; segments [] when only the pairings differ from the template.
 */
export function storedPlan(plan: AgendaPlan): AgendaPlan | null {
  const sameAsTemplate = JSON.stringify(effectiveSegments(plan)) === JSON.stringify(effectiveSegments(null));
  if (sameAsTemplate && plan.pairings.length === 0) return null;
  return { segments: sameAsTemplate ? [] : plan.segments, pairings: plan.pairings };
}

const SPEAKER = /^(?:(prepared speaker)|ice ?breaker(?: speech)?)(?: (\d{1,2}))?$/;
const EVALUATOR = /^evaluator(?: (\d{1,2}))?$/;
const EDUCATIONAL = /^(educational speaker|keynote speakers?)(?: \d{1,2})?$/;

const numberOf = (m: RegExpExecArray, group: number) => Number(m[group] ?? 0);

/** Whether a segment shows on the agenda: not when hidden; Educational / Keynote only when one of its roles is booked. */
export function segmentShown(seg: PlanSegment, slots: readonly Pick<AgendaSlot, "roleName" | "booked">[]): boolean {
  if (seg.hidden) return false;
  return seg.key !== "educational" || slots.some((s) => s.booked && EDUCATIONAL.test(slotNameKey(s.roleName)));
}

/**
 * The clock times of each segment in this order (ISO UTC), or null for one
 * that does not show or has minutes outside 1 to 120 (it takes no time).
 */
export function segmentTimes(startsAt: string, segments: readonly PlanSegment[], slots: readonly Pick<AgendaSlot, "roleName" | "booked">[]): ({ startsAt: string; endsAt: string } | null)[] {
  const out: ({ startsAt: string; endsAt: string } | null)[] = [];
  let cursor = Date.parse(startsAt);
  for (const s of segments) {
    const ok = Number.isInteger(s.minutes) && s.minutes >= AGENDA_LIMITS.minutesMin && s.minutes <= AGENDA_LIMITS.minutesMax;
    if (!ok || !segmentShown(s, slots)) {
      out.push(null);
      continue;
    }
    out.push({ startsAt: new Date(cursor).toISOString(), endsAt: new Date(cursor + s.minutes * 60_000).toISOString() });
    cursor += s.minutes * 60_000;
  }
  return out;
}

/** Prepared Speaker slots by number, then Ice Breaker slots by number (open ones too). */
export function speakerSlots<T extends Pick<AgendaSlot, "roleName">>(slots: readonly T[]): T[] {
  return slots
    .flatMap((s) => {
      const m = SPEAKER.exec(slotNameKey(s.roleName));
      return m ? [{ s, order: [m[1] ? 0 : 1, numberOf(m, 2)] }] : [];
    })
    .sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1])
    .map((x) => x.s);
}

/** Evaluator slots by number (open ones too). */
export function evaluatorSlots<T extends Pick<AgendaSlot, "roleName">>(slots: readonly T[]): T[] {
  return slots
    .flatMap((s) => {
      const m = EVALUATOR.exec(slotNameKey(s.roleName));
      return m ? [{ s, n: numberOf(m, 1) }] : [];
    })
    .sort((a, b) => a.n - b.n)
    .map((x) => x.s);
}

const shown = (s: AgendaSlot | undefined) => (s && s.booked ? (s.name ?? "Member") : "Open");

function minutesText(d: RoleDetails): string | null {
  if (d.minutesMin !== null && d.minutesMax !== null) return d.minutesMin === d.minutesMax ? `${d.minutesMin} minutes` : `${d.minutesMin} to ${d.minutesMax} minutes`;
  const one = d.minutesMax ?? d.minutesMin;
  return one === null ? null : `${one} minutes`;
}

/** Booked speakers in order, each with an evaluator: the admin's pairings first, then the rest by order. */
function pairSpeeches(slots: readonly AgendaSlot[], pairings: readonly Pairing[]): Speech[] {
  const speakers = speakerSlots(slots).filter((s) => s.booked);
  const evaluators = evaluatorSlots(slots).filter((s) => s.booked);
  const paired = new Map<string, AgendaSlot>();
  const used = new Set<string>();
  for (const p of pairings) {
    const ev = evaluators.find((e) => e.id === p.evaluator);
    if (!ev || used.has(ev.id) || paired.has(p.speaker) || !speakers.some((s) => s.id === p.speaker)) continue;
    paired.set(p.speaker, ev);
    used.add(ev.id);
  }
  const free = evaluators.filter((e) => !used.has(e.id));
  for (const s of speakers) if (!paired.has(s.id) && free.length > 0) paired.set(s.id, free.shift()!);
  return speakers.map((s) => {
    const ev = paired.get(s.id);
    return {
      speakerSlotId: s.id,
      speakerRole: s.roleName,
      speaker: shown(s),
      title: s.details.speechTitle,
      path: s.details.pathwaysPath,
      level: s.details.pathwaysLevel,
      project: s.details.project,
      minutesText: minutesText(s.details),
      evaluatorSlotId: ev?.id ?? null,
      evaluatorRole: ev?.roleName ?? null,
      evaluator: shown(ev),
    };
  });
}

const ROLE_NAMES = {
  saa: { label: "Sergeant at Arms", keys: ["sergeant at arms", "saa"] },
  po: { label: "Presiding Officer", keys: ["presiding officer"] },
  tmod: { label: "Toastmaster of the Day", keys: ["toastmaster of the day", "tmod"] },
  ge: { label: "General Evaluator", keys: ["general evaluator"] },
  timer: { label: "Timer", keys: ["timer"] },
  ah: { label: "Ah Counter", keys: ["ah counter", "ah-counter"] },
  gram: { label: "Grammarian", keys: ["grammarian"] },
  ttm: { label: "Table Topics Master", keys: ["table topics master", "table topic master"] },
} as const;
type RoleRef = keyof typeof ROLE_NAMES;

const EVERYONE: AgendaPerson[] = [{ role: null, name: "Everyone" }];

/** Who each template segment shows. */
const WHO: Record<TemplateKey, RoleRef[] | "everyone" | "special"> = {
  meet_greet: "everyone",
  call_to_order: ["saa"],
  presiding_address: ["po"],
  tmod_opening: ["tmod"],
  ge_opening: ["ge"],
  tag_team: ["timer", "ah", "gram"],
  educational: "special",
  prepared_speeches: "special",
  table_topics: ["ttm"],
  evaluations: "special",
  timer_report: ["timer"],
  ah_counter_report: ["ah"],
  grammarian_report: ["gram"],
  ge_feedback: ["ge"],
  tmod_closing: ["tmod"],
  voting: "everyone",
  awards: ["po"],
};

/**
 * The agenda: visible segments in order with clock times from the start
 * (India time is only for display), who does each, and the speeches with
 * their evaluators. The Educational / Keynote segment shows only when one
 * of its roles is booked. An open or missing role shows "Open"; a booked
 * person with no name for this audience shows "Member".
 */
export function buildAgenda(args: { startsAt: string; theme?: string | null; slots: readonly AgendaSlot[]; plan: AgendaPlan | null }): Agenda {
  const { slots } = args;
  const byRole = (ref: RoleRef) => {
    const keys: readonly string[] = ROLE_NAMES[ref].keys;
    return slots.find((s) => keys.includes(slotNameKey(s.roleName)));
  };
  const person = (ref: RoleRef): AgendaPerson => ({ role: ROLE_NAMES[ref].label, name: shown(byRole(ref)) });
  const speeches = pairSpeeches(slots, args.plan?.pairings ?? []);
  const educational = slots.filter((s) => s.booked && EDUCATIONAL.test(slotNameKey(s.roleName))).sort((a, b) => slotNameKey(a.roleName).localeCompare(slotNameKey(b.roleName)));

  let cursor = Date.parse(args.startsAt);
  const items: AgendaItem[] = [];
  for (const seg of effectiveSegments(args.plan)) {
    const minutesOk = Number.isInteger(seg.minutes) && seg.minutes >= AGENDA_LIMITS.minutesMin && seg.minutes <= AGENDA_LIMITS.minutesMax;
    if (!minutesOk || !segmentShown(seg, slots)) continue;
    let people: AgendaPerson[] = [];
    let notes: AgendaNote[] = [];
    let segSpeeches: Speech[] = [];
    if (seg.key === "custom") {
      people = seg.who ? [{ role: null, name: seg.who }] : [];
    } else {
      const who = WHO[seg.key];
      if (who === "everyone") people = EVERYONE;
      else if (Array.isArray(who)) people = who.map(person);
      if (seg.key === "tmod_opening") {
        const theme = byRole("tmod")?.details.theme ?? args.theme ?? null;
        if (theme) notes = [{ label: "Theme", text: theme }];
      }
      if (seg.key === "tag_team") {
        const g = byRole("gram")?.details;
        notes = [
          { label: "Word of the day", text: g?.word ?? "" },
          { label: "Idiom", text: g?.idiom ?? "" },
          { label: "Quote", text: g?.quote ?? "" },
        ].filter((n) => n.text !== "");
      }
      if (seg.key === "educational") {
        people = educational.map((s) => ({ role: s.roleName, name: shown(s) }));
        notes = educational.filter((s) => s.details.speechTitle).map((s) => ({ label: `${s.roleName}'s title`, text: s.details.speechTitle! }));
      }
      if (seg.key === "prepared_speeches" || seg.key === "evaluations") {
        segSpeeches = speeches;
        if (speeches.length === 0) people = [{ role: seg.key === "evaluations" ? "Evaluators" : "Speakers", name: "Open" }];
      }
    }
    const start = cursor;
    cursor += seg.minutes * 60_000;
    items.push({
      key: seg.key,
      title: seg.key === "custom" ? seg.title : templateSegment(seg.key).title,
      description: seg.key === "custom" ? null : templateSegment(seg.key).description,
      minutes: seg.minutes,
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(cursor).toISOString(),
      people,
      notes,
      speeches: segSpeeches,
    });
  }
  return { items, speeches };
}

/** "4:00 PM to 4:05 PM" in India time. */
export const agendaTimeText = (item: Pick<AgendaItem, "startsAt" | "endsAt">) => formatInIndia(item.startsAt, "time", item.endsAt);

// Checking a plan ------------------------------------------------------------------

// The database refuses these in any text: control characters and the format
// characters that hide or reorder text.
const BAD_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/;
const SLOT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type PlanResult = { ok: true; plan: AgendaPlan | null } | { ok: false; part: "plan" | "segments" | "pairings" };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const onlyKeys = (o: Record<string, unknown>, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k));

/** Spaces and line breaks collapsed, trimmed; undefined when not a string or with a hidden character. */
function cleanText(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.replace(/[ \t\r\n]+/g, " ").trim();
  return BAD_CHARS.test(t) ? undefined : t;
}

/**
 * A stored or submitted plan, checked as the database checks it
 * (private.check_agenda_plan), with custom texts cleaned. Whether a pairing's
 * slots belong to the meeting is left to the database and the agenda.
 */
export function parseAgendaPlan(value: unknown): PlanResult {
  if (value === null || value === undefined) return { ok: true, plan: null };
  if (!isObject(value) || !onlyKeys(value, ["segments", "pairings"]) || !Array.isArray(value.segments) || !Array.isArray(value.pairings)) {
    return { ok: false, part: "plan" };
  }
  if (value.segments.length > AGENDA_LIMITS.segments) return { ok: false, part: "segments" };
  const segments: PlanSegment[] = [];
  const seen = new Set<string>();
  for (const raw of value.segments) {
    if (!isObject(raw) || !onlyKeys(raw, ["key", "minutes", "hidden", "title", "who"])) return { ok: false, part: "segments" };
    const { key, minutes, hidden } = raw;
    if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < AGENDA_LIMITS.minutesMin || minutes > AGENDA_LIMITS.minutesMax || typeof hidden !== "boolean") {
      return { ok: false, part: "segments" };
    }
    if (key === "custom") {
      const title = cleanText(raw.title);
      const who = raw.who === undefined || raw.who === null ? "" : cleanText(raw.who);
      if (!title || [...title].length > AGENDA_LIMITS.title || who === undefined || [...who].length > AGENDA_LIMITS.who) return { ok: false, part: "segments" };
      segments.push({ key, title, who: who === "" ? null : who, minutes, hidden });
    } else {
      if (!isTemplateKey(key) || seen.has(key) || "title" in raw || "who" in raw) return { ok: false, part: "segments" };
      seen.add(key);
      segments.push({ key, minutes, hidden });
    }
  }
  if (value.pairings.length > AGENDA_LIMITS.pairings) return { ok: false, part: "pairings" };
  const pairings: Pairing[] = [];
  for (const raw of value.pairings) {
    if (!isObject(raw) || !onlyKeys(raw, ["speaker", "evaluator"])) return { ok: false, part: "pairings" };
    const { speaker, evaluator } = raw;
    if (typeof speaker !== "string" || typeof evaluator !== "string" || !SLOT_ID.test(speaker) || !SLOT_ID.test(evaluator)) return { ok: false, part: "pairings" };
    if (pairings.some((p) => p.speaker === speaker || p.evaluator === evaluator)) return { ok: false, part: "pairings" };
    pairings.push({ speaker, evaluator });
  }
  return { ok: true, plan: { segments, pairings } };
}

// Announcement text ------------------------------------------------------------------

function speechLine(s: Speech): string {
  const parts = [s.title, s.path && (s.level ? `${s.path}, Level ${s.level}` : s.path), s.project, s.minutesText].filter(Boolean).join(", ");
  return `${s.speaker} (${s.speakerRole})${parts ? `: ${parts}` : ""}. Evaluator: ${s.evaluator}`;
}

/**
 * The agenda as text to paste: "whatsapp" (bold with *, for the member group;
 * the admin passes full names), "linkedin" (plain; the admin passes only
 * public names) or "email" (plain, for the members-only weekly email; full
 * names). Never more than the agenda passed in.
 */
export function agendaShareText(args: { meetingNumber: number; startsAt: string; theme?: string | null; agenda: Agenda; pageUrl: string; format: "whatsapp" | "linkedin" | "email" }): string {
  const bold = (t: string) => (args.format === "whatsapp" ? `*${t}*` : t);
  const lines = [bold(`Agenda for Meeting #${args.meetingNumber}`), `${formatInIndia(args.startsAt, "date")}, ${formatInIndia(args.startsAt, "time")} (India time)`];
  if (args.theme) lines.push(`Theme: ${args.theme}`);
  for (const item of args.agenda.items) {
    lines.push("", `${agendaTimeText(item)} ${bold(item.title)}`);
    if (item.key === "prepared_speeches") lines.push(...item.speeches.map((s) => `- ${speechLine(s)}`));
    else if (item.key === "evaluations") lines.push(...item.speeches.map((s) => `- ${s.evaluator} evaluates ${s.speaker}`));
    const people = item.people.map((p) => (p.role ? `${p.role}: ${p.name}` : p.name));
    if (people.length > 0) lines.push(people.join(", "));
    for (const n of item.notes) lines.push(`${n.label}: ${n.text}`);
  }
  lines.push("", `See the agenda: ${args.pageUrl}`);
  return lines.join("\n");
}
