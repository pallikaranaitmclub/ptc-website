import Link from "next/link";
import { EmptyState, Notice, cardClass } from "@/components/admin/ui";
import type { VisitorCount, VisitorStats } from "@/lib/admin/types";
import { VISITOR_RANGES, conversionRate, countryLabel, deviceLabel, sourceLabel, totalConversions, type VisitorRange } from "@/lib/admin/visitors";
import { VisitorChart } from "./VisitorChart";

const number = new Intl.NumberFormat("en-IN");

function CountTable({ id, title, keyHeading, rows, label }: { id: string; title: string; keyHeading: string; rows: VisitorCount[]; label: (key: string) => string }) {
  return (
    <section aria-labelledby={id} className={cardClass} data-testid={id}>
      <h2 id={id} className="text-h3 font-semibold text-loyal-blue md:text-h3-lg">
        {title}
      </h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-ink-soft">None in this range.</p>
      ) : (
        <table className="mt-3 w-full text-left">
          <thead>
            <tr className="border-b border-cool-gray text-small">
              <th scope="col" className="py-2 pr-3 font-semibold">{keyHeading}</th>
              <th scope="col" className="py-2 pr-3 text-right font-semibold">Views</th>
              <th scope="col" className="py-2 text-right font-semibold">Visitors</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-fair-gray last:border-0">
                <th scope="row" className="py-2 pr-3 font-normal break-all">{label(r.key)}</th>
                <td className="py-2 pr-3 text-right tabular-nums">{number.format(r.views)}</td>
                <td className="py-2 text-right tabular-nums">{number.format(r.uniques)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Tiles({ stats }: { stats: VisitorStats }) {
  const conversions = totalConversions(stats);
  const rate = conversionRate(stats);
  const tiles = [
    { id: "tile-views", value: number.format(stats.views), label: "Page views" },
    { id: "tile-uniques", value: number.format(stats.uniques), label: "Unique visitors", note: "Counted per day: someone who visits on two days counts twice." },
    {
      id: "tile-conversions",
      value: number.format(conversions),
      label: "Registered, wrote or RSVP'd",
      note: `${stats.conversions.guestRegistration} guest registrations, ${stats.conversions.contact} contact messages, ${stats.conversions.rsvp} RSVPs.`,
    },
    { id: "tile-rate", value: rate === null ? "0%" : `${rate}%`, label: "Of visitors went on to register, write or RSVP" },
  ];
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Totals">
      {tiles.map((t) => (
        <li key={t.id} className={cardClass} data-testid={t.id}>
          <p className="font-heading text-h1 font-bold text-loyal-blue tabular-nums">{t.value}</p>
          <p className="font-semibold text-ink">{t.label}</p>
          {t.note && <p className="mt-1 text-small text-ink-soft">{t.note}</p>}
        </li>
      ))}
    </ul>
  );
}

/** The body of /admin/visitors under the heading: range picker, then the error, the empty state or the tiles, chart and tables. */
export function VisitorsView({ range, stats, error }: { range: VisitorRange; stats: VisitorStats | null; error: string | null }) {
  const rangeLabel = VISITOR_RANGES.find((r) => r.id === range)!.label;
  const empty = stats !== null && stats.views === 0 && totalConversions(stats) === 0;
  return (
    <>
      <nav aria-label="Time range">
        <ul className="flex flex-wrap gap-2">
          {VISITOR_RANGES.map((r) => (
            <li key={r.id}>
              <Link
                href={r.id === "30d" ? "/admin/visitors" : `/admin/visitors?range=${r.id}`}
                aria-current={r.id === range ? "page" : undefined}
                className={`inline-flex min-h-12 items-center rounded-button border-2 px-4 font-heading font-semibold ${
                  r.id === range ? "border-loyal-blue bg-loyal-blue text-white" : "border-loyal-blue bg-white text-loyal-blue hover:bg-fair-gray"
                }`}
              >
                Last {r.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {error && <Notice tone="error">{error}</Notice>}

      {stats && empty && (
        <div data-testid="visitors-empty">
          <EmptyState>No visits counted in the last {rangeLabel} yet. Counts show here once people open the public website.</EmptyState>
        </div>
      )}

      {stats && !empty && (
        <>
          <Tiles stats={stats} />

          <section aria-labelledby="daily-title" className={cardClass}>
            <h2 id="daily-title" className="mb-4 text-h3 font-semibold text-loyal-blue md:text-h3-lg">
              Page views per day
            </h2>
            <VisitorChart daily={stats.daily} rangeLabel={rangeLabel} />
          </section>

          <div className="grid gap-4 md:grid-cols-2">
            <CountTable id="top-pages" title="Top pages" keyHeading="Page" rows={stats.pages} label={(k) => k} />
            <CountTable id="top-sources" title="Where visits started" keyHeading="Source" rows={stats.sources} label={sourceLabel} />
            <CountTable id="top-campaigns" title="Campaigns" keyHeading="Campaign" rows={stats.campaigns} label={(k) => k} />
            <CountTable id="top-devices" title="Devices" keyHeading="Device" rows={stats.devices} label={deviceLabel} />
            <CountTable id="top-countries" title="Countries" keyHeading="Country" rows={stats.countries} label={countryLabel} />
          </div>
        </>
      )}
    </>
  );
}
