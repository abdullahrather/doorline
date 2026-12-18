"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { formatPrice } from "@/lib/money";
import { barPath, checkInColumns, labelEvery, namedEntrances, niceTicks, salesDays, type EventReport } from "@/lib/report";

type Strings = Dictionary["dashboard"]["reports"];

/**
 * The event's sales and check-ins, kept current: the page brings the report as it was, and the
 * live stream brings each change. Numbers that change count up to their new value.
 */
export function Reports({
  t,
  lang,
  organisation,
  event,
  initial,
}: {
  t: Strings;
  lang: Locale;
  organisation: string;
  event: string;
  initial: EventReport;
}) {
  const [report, setReport] = useState(initial);
  // null while the stream first connects: "Live" in grey rather than "Reconnecting".
  const [live, setLive] = useState<boolean | null>(null);
  useEffect(() => {
    const source = new EventSource(`/${lang}/dashboard/${organisation}/events/${event}/live`);
    source.addEventListener("open", () => setLive(true));
    source.addEventListener("error", () => setLive(false));
    source.addEventListener("report", (message) => {
      setReport(JSON.parse((message as MessageEvent<string>).data) as EventReport);
      setLive(true);
    });
    return () => source.close();
  }, [lang, organisation, event]);

  const { totals } = report;
  const price = (minor: number) => formatPrice(minor, report.currency, lang);
  const count = (n: number) => n.toLocaleString(lang);
  const percent = (part: number, whole: number) =>
    (whole === 0 ? 0 : part / whole).toLocaleString(lang, { style: "percent", maximumFractionDigits: 0 });
  const updated = new Intl.DateTimeFormat(lang, { timeStyle: "medium", timeZone: report.time_zone }).format(new Date(report.generated_at));

  return (
    <section className="flex flex-col gap-6 rounded-2xl border border-line bg-surface p-6 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold tracking-tight">{t.title}</h2>
        <p className="flex items-center gap-3 text-sm text-muted">
          <span>{t.updated.replace("{time}", updated)}</span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium ${live ? "bg-success-bg text-success-fg" : "bg-surface-2"}`}
          >
            <span className={`size-2 rounded-full ${live ? "animate-pulse bg-primary" : "bg-input"}`} aria-hidden="true" />
            {live === false ? t.offline : t.live}
          </span>
        </p>
      </div>

      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label={t.sold} value={totals.sold} show={count} note={t.ofCapacity.replace("{total}", count(totals.capacity))}>
          <Meter value={totals.sold} of={totals.capacity} />
        </Tile>
        <Tile
          label={t.revenue}
          value={totals.revenue_minor}
          show={price}
          note={totals.refunded_minor > 0 ? t.refunded.replace("{amount}", price(totals.refunded_minor)) : undefined}
        />
        <Tile label={t.checkedIn} value={totals.checked_in} show={count} note={t.ofSold.replace("{percent}", percent(totals.checked_in, totals.sold))}>
          <Meter value={totals.checked_in} of={totals.sold} />
        </Tile>
        <Tile label={t.held} value={totals.held} show={count} note={t.heldNote} />
      </dl>

      {report.ticket_types.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="font-display font-bold">{t.byType}</h3>
          <ul className="grid gap-3 md:grid-cols-2">
            {report.ticket_types.map((type) => (
              <li key={type.id} className="flex flex-col gap-2 rounded-xl bg-surface-2 p-4">
                <p className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{type.name}</span>
                  <span className="text-sm text-muted tabular-nums">
                    {count(type.sold)} / {count(type.capacity)}
                  </span>
                </p>
                <Meter value={type.sold} of={type.capacity} />
                <p className="text-sm text-muted">
                  {t.typeLine
                    .replace("{checked}", count(type.checked_in))
                    .replace("{held}", count(type.held))
                    .replace("{revenue}", price(type.revenue_minor))}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <SalesChart t={t} lang={lang} report={report} price={price} />
        <CheckInChart t={t} lang={lang} report={report} />
      </div>
    </section>
  );
}

function Tile({
  label,
  value,
  show,
  note,
  children,
}: {
  label: string;
  value: number;
  show: (n: number) => string;
  note?: string;
  children?: ReactNode;
}) {
  const shown = useTween(value);
  return (
    <div className="flex flex-col gap-1.5 rounded-xl bg-surface-2 p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="font-display text-3xl font-bold tracking-tight">{show(Math.round(shown))}</dd>
      {children}
      {note && <dd className="text-sm text-muted">{note}</dd>}
    </div>
  );
}

/** A thin track filled to value's share of of. */
function Meter({ value, of }: { value: number; of: number }) {
  const share = of === 0 ? 0 : Math.min(1, value / of);
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
      <div
        className="h-full rounded-full bg-(--series) transition-[width] duration-700 ease-(--ease-out-soft)"
        style={{ width: `${share * 100}%` }}
      />
    </div>
  );
}

/** value, counting from the last value shown to the new one; at once for people who want less motion. */
function useTween(value: number): number {
  const [shown, setShown] = useState(value);
  const current = useRef(value);
  useEffect(() => {
    const from = current.current;
    if (from === value) return;
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700;
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = duration === 0 ? 1 : Math.min(1, (now - began) / duration);
      current.current = from + (value - from) * (1 - (1 - progress) ** 3);
      setShown(current.current);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown;
}

function SalesChart({ t, lang, report, price }: { t: Strings; lang: Locale; report: EventReport; price: (minor: number) => string }) {
  const days = salesDays(report.days);
  const date = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(lang, { ...options, timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
  const total = days.reduce((sum, day) => sum + day.tickets, 0);
  return (
    <ChartCard title={t.sales}>
      {days.length === 0 ? (
        <p className="text-sm text-muted">{t.noSales}</p>
      ) : (
        <>
          <Columns
            summary={t.salesChart.replace("{total}", total.toLocaleString(lang)).replace("{days}", String(days.length))}
            columns={days.map((day) => [day.tickets])}
            colors={["var(--series)"]}
            axisLabel={(i) => date(days[i].date, { day: "numeric", month: "short" })}
            tooltip={(i) => (
              <>
                <p className="font-medium">{date(days[i].date, { weekday: "short", day: "numeric", month: "long" })}</p>
                <p className="text-muted">
                  {t.tickets.replace("{count}", days[i].tickets.toLocaleString(lang))} · {price(days[i].revenue_minor)}
                </p>
              </>
            )}
          />
          <TableView label={t.table}>
            <thead>
              <tr>
                <th className="text-left">{t.day}</th>
                <th className="text-right">{t.ticketsColumn}</th>
                <th className="text-right">{t.revenueColumn}</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.date}>
                  <td>{date(day.date, { day: "numeric", month: "short", year: "numeric" })}</td>
                  <td className="text-right">{day.tickets.toLocaleString(lang)}</td>
                  <td className="text-right">{price(day.revenue_minor)}</td>
                </tr>
              ))}
            </tbody>
          </TableView>
        </>
      )}
    </ChartCard>
  );
}

function CheckInChart({ t, lang, report }: { t: Strings; lang: Locale; report: EventReport }) {
  const { series, columns } = checkInColumns(report);
  const time = new Intl.DateTimeFormat(lang, { timeStyle: "short", timeZone: report.time_zone });
  const span = (at: string) => `${time.format(new Date(at))}–${time.format(new Date(Date.parse(at) + 15 * 60_000))}`;
  const colors = series.map((s) => (s.color === "other" ? "var(--series-other)" : `var(--series-${s.color + 1})`));
  const names = series.map((s) => s.name ?? (report.entrances.length > namedEntrances ? t.other : t.noEntrance));
  const total = columns.reduce((sum, column) => sum + column.total, 0);
  return (
    <ChartCard title={t.checkIns}>
      {columns.length === 0 ? (
        <p className="text-sm text-muted">{t.noCheckIns}</p>
      ) : (
        <>
          {series.length > 1 && (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
              {names.map((name, i) => (
                <li key={series[i].key} className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm" style={{ background: colors[i] }} aria-hidden="true" />
                  {name}
                </li>
              ))}
            </ul>
          )}
          <Columns
            summary={t.checkInsChart.replace("{total}", total.toLocaleString(lang))}
            columns={columns.map((column) => column.counts)}
            colors={colors}
            axisLabel={(i) => time.format(new Date(columns[i].at))}
            tooltip={(i) => (
              <>
                <p className="font-medium">{span(columns[i].at)}</p>
                {series.length > 1 &&
                  names.map((name, s) => (
                    <p key={series[s].key} className="flex items-center gap-1.5 text-muted">
                      <span className="size-2 rounded-sm" style={{ background: colors[s] }} aria-hidden="true" />
                      <span className="flex-1">{name}</span>
                      <span className="tabular-nums">{columns[i].counts[s].toLocaleString(lang)}</span>
                    </p>
                  ))}
                <p className="flex justify-between gap-3">
                  <span className="text-muted">{t.total}</span>
                  <span className="font-medium tabular-nums">{columns[i].total.toLocaleString(lang)}</span>
                </p>
              </>
            )}
          />
          <TableView label={t.table}>
            <thead>
              <tr>
                <th className="text-left">{t.time}</th>
                {names.map((name, i) => (
                  <th key={series[i].key} className="text-right">
                    {name}
                  </th>
                ))}
                {series.length > 1 && <th className="text-right">{t.total}</th>}
              </tr>
            </thead>
            <tbody>
              {columns
                .filter((column) => column.total > 0)
                .map((column) => (
                  <tr key={column.at}>
                    <td>{span(column.at)}</td>
                    {column.counts.map((n, i) => (
                      <td key={series[i].key} className="text-right">
                        {n.toLocaleString(lang)}
                      </td>
                    ))}
                    {series.length > 1 && <td className="text-right">{column.total.toLocaleString(lang)}</td>}
                  </tr>
                ))}
            </tbody>
          </TableView>
        </>
      )}
    </ChartCard>
  );
}

function ChartCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h3 className="font-display font-bold">{title}</h3>
      {children}
    </div>
  );
}

function TableView({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group text-sm">
      <summary className="cursor-pointer text-muted transition-colors hover:text-foreground">{label}</summary>
      <div className="mt-2 max-h-72 overflow-auto rounded-xl border border-line">
        <table className="w-full tabular-nums [&_td]:px-3 [&_td]:py-1.5 [&_th]:bg-surface-2 [&_th]:px-3 [&_th]:py-2 [&_th]:font-medium [&_tr]:border-b [&_tr]:border-line [&_tr:last-child]:border-0">
          {children}
        </table>
      </div>
    </details>
  );
}

const height = 200;
const pad = { top: 8, right: 4, bottom: 22, left: 36 };
const gap = 2;

/**
 * Columns on one axis, each a stack of values in the given colours. Hovering a column, or
 * moving along them with the arrow keys, shows tooltip(i) above it.
 */
function Columns({
  summary,
  columns,
  colors,
  axisLabel,
  tooltip,
}: {
  summary: string;
  columns: number[][];
  colors: string[];
  axisLabel: (i: number) => string;
  tooltip: (i: number) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const element = box.current!;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const n = columns.length;
  const totals = columns.map((values) => values.reduce((sum, v) => sum + v, 0));
  const ticks = niceTicks(Math.max(...totals));
  const top = ticks[ticks.length - 1];
  const plotWidth = Math.max(0, width - pad.left - pad.right);
  const plotHeight = height - pad.top - pad.bottom;
  const step = plotWidth / n;
  const barWidth = Math.max(1, Math.min(24, step * 0.7, step - gap));
  const y = (value: number) => pad.top + plotHeight - (value / top) * plotHeight;
  const every = labelEvery(n, plotWidth, 56);
  const at = (i: number) => pad.left + step * i + step / 2;

  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left - pad.left;
    setActive(Math.min(n - 1, Math.max(0, Math.floor(x / step))));
  };
  const move = (event: KeyboardEvent<SVGSVGElement>) => {
    const next = { ArrowLeft: (active ?? n) - 1, ArrowRight: (active ?? -1) + 1, Home: 0, End: n - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(Math.min(n - 1, Math.max(0, next)));
  };

  return (
    <div ref={box} className="relative" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={summary}
          tabIndex={0}
          className="overflow-visible rounded-md outline-offset-4"
          onPointerMove={pick}
          onPointerLeave={() => setActive(null)}
          onKeyDown={move}
          onFocus={() => setActive((i) => i ?? n - 1)}
          onBlur={() => setActive(null)}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={pad.left} x2={width - pad.right} y1={Math.round(y(tick)) + 0.5} y2={Math.round(y(tick)) + 0.5} stroke="var(--line)" />
              <text x={pad.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-muted text-[11px] tabular-nums">
                {tick.toLocaleString()}
              </text>
            </g>
          ))}
          {active !== null && <rect x={pad.left + step * active} y={pad.top} width={step} height={plotHeight} fill="var(--surface-2)" />}
          {columns.map((values, i) => {
            const x = at(i) - barWidth / 2;
            const last = values.findLastIndex((v) => v > 0);
            let base = 0;
            return (
              <g key={i}>
                {values.map((value, s) => {
                  if (value <= 0) return null;
                  const bottom = y(base);
                  base += value;
                  const topY = y(base);
                  // A segment under another leaves a surface-coloured gap above it.
                  const room = s === last ? 0 : Math.min(gap, (bottom - topY) / 2);
                  const h = bottom - topY - room;
                  return s === last ? (
                    <path key={s} d={barPath(x, topY, barWidth, h)} fill={colors[s]} />
                  ) : (
                    <rect key={s} x={x} y={topY + room} width={barWidth} height={h} fill={colors[s]} />
                  );
                })}
              </g>
            );
          })}
          {columns.map((_, i) =>
            i % every === 0 ? (
              <text key={i} x={at(i)} y={height - 6} textAnchor="middle" className="fill-muted text-[11px]">
                {axisLabel(i)}
              </text>
            ) : null,
          )}
        </svg>
      )}
      {active !== null && (
        <div
          className="pointer-events-none absolute z-10 flex w-max max-w-56 -translate-x-1/2 -translate-y-full flex-col gap-0.5 rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-pop"
          style={{ left: Math.min(Math.max(at(active), 112), width - 112), top: y(totals[active]) - 8 }}
          aria-live="polite"
        >
          {tooltip(active)}
        </div>
      )}
    </div>
  );
}
