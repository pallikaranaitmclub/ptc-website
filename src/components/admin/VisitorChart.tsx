import { formatCalendarDate } from "@/lib/datetime";
import type { VisitorStats } from "@/lib/admin/types";

/**
 * Page views per India day as plain SVG bars (no chart library). Loyal Blue
 * bars on a Cool Gray baseline (DESIGN.md 2). The picture has a title and a
 * description for screen readers, and the same numbers are in a table under
 * "Show the daily numbers" for everyone.
 */
export function VisitorChart({ daily, rangeLabel }: { daily: VisitorStats["daily"]; rangeLabel: string }) {
  const max = Math.max(1, ...daily.map((d) => d.views));
  const busiest = daily.reduce<VisitorStats["daily"][number] | null>((best, d) => (d.views > (best?.views ?? 0) ? d : best), null);
  const slot = 10;
  const width = Math.max(daily.length, 1) * slot;
  const height = 100;
  const gap = daily.length > 120 ? 0 : 2;
  const first = daily[0];
  const last = daily[daily.length - 1];

  return (
    <figure className="space-y-2">
      <svg
        role="img"
        aria-labelledby="visitor-chart-title visitor-chart-desc"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="block h-40 w-full md:h-56"
        data-testid="visitor-chart"
      >
        <title id="visitor-chart-title">{`Page views per day, last ${rangeLabel}`}</title>
        <desc id="visitor-chart-desc">
          {busiest
            ? `The busiest day was ${formatCalendarDate(busiest.day, "dayMonthYear")} with ${busiest.views} page views.`
            : "No page views in this range."}
        </desc>
        {daily.map((d, i) => {
          const h = d.views === 0 ? 0 : Math.max(1.5, (d.views / max) * (height - 4));
          return <rect key={d.day} x={i * slot + gap / 2} y={height - h} width={slot - gap} height={h} className="fill-loyal-blue" />;
        })}
        <line x1="0" y1={height - 0.5} x2={width} y2={height - 0.5} className="stroke-cool-gray" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
      {first && last && (
        <figcaption className="flex justify-between gap-4 text-small text-ink-soft">
          <span>{formatCalendarDate(first.day, "dayMonthYear")}</span>
          <span>Most in a day: {busiest?.views ?? 0}</span>
          <span>{formatCalendarDate(last.day, "dayMonthYear")}</span>
        </figcaption>
      )}
      <details className="text-small">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-loyal-blue underline underline-offset-4">Show the daily numbers</summary>
        <div className="mt-2 max-h-80 overflow-y-auto">
          <table className="w-full text-left">
            <caption className="sr-only">Page views and visitors per day</caption>
            <thead>
              <tr className="border-b border-cool-gray">
                <th scope="col" className="py-2 pr-4 font-semibold">Day</th>
                <th scope="col" className="py-2 pr-4 text-right font-semibold">Page views</th>
                <th scope="col" className="py-2 text-right font-semibold">Visitors</th>
              </tr>
            </thead>
            <tbody>
              {[...daily].reverse().map((d) => (
                <tr key={d.day} className="border-b border-fair-gray">
                  <th scope="row" className="py-1 pr-4 font-normal">{formatCalendarDate(d.day, "dayMonthYear")}</th>
                  <td className="py-1 pr-4 text-right tabular-nums">{d.views}</td>
                  <td className="py-1 text-right tabular-nums">{d.uniques}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
