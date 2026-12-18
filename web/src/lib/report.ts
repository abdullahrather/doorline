import type { components } from "./api/schema";

export type EventReport = components["schemas"]["EventReport"];
export type ReportDay = components["schemas"]["ReportDay"];

// Turns an event report into what its charts draw. Nothing here touches the page, so the charts'
// arithmetic is tested on its own.

/** Round whole steps for an axis that reaches at least max: 0, 5, 10, 15 rather than 0, 4.25, 8.5. */
export function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  // Whole steps: the axes count tickets and check-ins, never quarters of one.
  const step = Math.max(1, Math.ceil([1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough)!));
  const ticks = [];
  for (let tick = 0; tick < max + step; tick += step) ticks.push(Math.round(tick * 1e6) / 1e6);
  return ticks;
}

/** Every day from the first sale to the last, with the days without sales as zero. */
export function salesDays(days: ReportDay[]): ReportDay[] {
  if (days.length === 0) return [];
  const sales = new Map(days.map((day) => [day.date, day]));
  const all: ReportDay[] = [];
  const last = Date.parse(`${days[days.length - 1].date}T00:00:00Z`);
  for (let at = Date.parse(`${days[0].date}T00:00:00Z`); at <= last; at += 86_400_000) {
    const date = new Date(at).toISOString().slice(0, 10);
    all.push(sales.get(date) ?? { date, tickets: 0, revenue_minor: 0 });
  }
  return all;
}

/** The most entrances the check-in chart names; the rest share "Other". */
export const namedEntrances = 4;

export type CheckInSeries = { key: string; name: string | null; color: number | "other" };
export type CheckInColumn = { at: string; counts: number[]; total: number };

const quarter = 15 * 60_000;

/**
 * Check-ins as stacked columns, one per 15 minutes from the first check-in to the last. An
 * entrance keeps the colour of its place in the event's list, whether or not others have
 * check-ins yet; entrances past the named ones and check-ins at no entrance share "Other".
 */
export function checkInColumns(report: Pick<EventReport, "check_ins" | "entrances">): { series: CheckInSeries[]; columns: CheckInColumn[] } {
  const place = new Map(report.entrances.map((entrance, index) => [entrance.id, index]));
  const keyOf = (entranceId?: string) => {
    const index = entranceId === undefined ? undefined : place.get(entranceId);
    return index !== undefined && index < namedEntrances ? report.entrances[index].id : "other";
  };
  const used = new Set(report.check_ins.map((row) => keyOf(row.entrance_id)));
  const series: CheckInSeries[] = report.entrances
    .slice(0, namedEntrances)
    .map((entrance, index) => ({ key: entrance.id, name: entrance.name, color: index }) as CheckInSeries)
    .filter((s) => used.has(s.key));
  if (used.has("other")) series.push({ key: "other", name: null, color: "other" });
  if (report.check_ins.length === 0) return { series, columns: [] };

  const column = new Map(series.map((s, index) => [s.key, index]));
  const times = report.check_ins.map((row) => Date.parse(row.at));
  const first = Math.min(...times);
  const last = Math.max(...times);
  const columns: CheckInColumn[] = [];
  for (let at = first; at <= last; at += quarter) {
    columns.push({ at: new Date(at).toISOString(), counts: series.map(() => 0), total: 0 });
  }
  report.check_ins.forEach((row, i) => {
    const target = columns[Math.round((times[i] - first) / quarter)];
    target.counts[column.get(keyOf(row.entrance_id))!] += row.count;
    target.total += row.count;
  });
  return { series, columns };
}

/** A bar standing on the baseline, its top corners rounded and its foot square. */
export function barPath(x: number, y: number, width: number, height: number, radius = 4): string {
  if (height <= 0) return "";
  const r = Math.min(radius, width / 2, height);
  return `M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`;
}

/** Which of n labels along an axis to write so that none crowds the next, each needing room px. */
export function labelEvery(n: number, width: number, room: number): number {
  if (n === 0 || width <= 0) return 1;
  return Math.max(1, Math.ceil(n / Math.max(1, Math.floor(width / room))));
}
