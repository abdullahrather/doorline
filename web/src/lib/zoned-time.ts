// Organisers type an event's times as they read on a clock at the venue: the API stores the
// moment in UTC with the event's IANA time zone. These convert between the two.

function wallClock(utcMs: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
  return { year: part("year"), month: part("month"), day: part("day"), hour: part("hour"), minute: part("minute"), second: part("second") };
}

/** How far the time zone's clocks are ahead of UTC at that moment, in milliseconds. */
function offsetAt(utcMs: number, timeZone: string): number {
  const c = wallClock(utcMs, timeZone);
  return Date.UTC(+c.year, +c.month - 1, +c.day, +c.hour, +c.minute, +c.second) - utcMs;
}

export function isTimeZone(value: string): boolean {
  if (!value) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * The UTC moment, as ISO 8601, of a wall-clock time such as "2027-05-01T19:30" in the time zone;
 * null when the text isn't such a time, or the date doesn't exist. A time skipped when clocks go forward moves on by the gap.
 */
export function zonedToUtc(local: string, timeZone: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const wall = Date.parse(`${local}:00Z`);
  // Date.parse rolls impossible dates such as 30 February over; only real ones come back the same.
  if (Number.isNaN(wall) || new Date(wall).toISOString().slice(0, 16) !== local) return null;
  let utc = wall - offsetAt(wall, timeZone);
  const offset = offsetAt(utc, timeZone);
  if (wall - offset !== utc) utc = wall - offset;
  return new Date(utc).toISOString();
}

/** The wall-clock time of a UTC moment in the time zone, as a datetime-local input wants it. */
export function utcToZoned(iso: string, timeZone: string): string {
  const c = wallClock(Date.parse(iso), timeZone);
  return `${c.year}-${c.month}-${c.day}T${c.hour}:${c.minute}`;
}
