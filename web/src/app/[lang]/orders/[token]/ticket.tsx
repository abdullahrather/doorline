import { qrPath } from "@/lib/qr";

/** A ticket's entry code, black on white with the quiet zone scanners need, sharp at any size. */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const { size, d } = qrPath(value);
  const quiet = 4;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${-quiet} ${-quiet} ${size + 2 * quiet} ${size + 2 * quiet}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect x={-quiet} y={-quiet} width={size + 2 * quiet} height={size + 2 * quiet} fill="#fff" />
      <path d={d} fill="#0B1220" />
    </svg>
  );
}

/** One admission as a pass: what it is above the tear line, its code below. */
export function TicketPass({
  event,
  when,
  name,
  seat,
  position,
  code,
  codeLabel,
  notch = "bg-night/90",
}: {
  event: string;
  when: string;
  name: string;
  /** Where it sits, written out, for a seated ticket. */
  seat?: string;
  position: string;
  code: string;
  codeLabel: string;
  /** The colour behind the card, which shows through the notches. */
  notch?: string;
}) {
  return (
    <div className="flex w-72 flex-col overflow-hidden rounded-2xl bg-white text-left text-night shadow-2xl">
      <div className="flex flex-col gap-1 px-5 pt-5 pb-4">
        <span className="text-xs font-medium tracking-wide text-night/50 uppercase">{event}</span>
        <span className="font-display text-xl leading-tight font-bold">{name}</span>
        {seat && <span className="mt-1 self-start rounded-md bg-night px-2 py-1 text-sm font-semibold text-mint">{seat}</span>}
        <span className="text-sm text-night/70">{when}</span>
      </div>
      <div className="relative border-t-2 border-dashed border-night/15">
        <span className={`absolute -top-3 -left-3 size-6 rounded-full ${notch}`} />
        <span className={`absolute -top-3 -right-3 size-6 rounded-full ${notch}`} />
      </div>
      <div className="flex flex-col items-center gap-2 px-5 pt-4 pb-5">
        <QrCode value={code} label={codeLabel} className="size-48" />
        <span className="text-xs font-medium text-night/60 tabular-nums">{position}</span>
      </div>
    </div>
  );
}
