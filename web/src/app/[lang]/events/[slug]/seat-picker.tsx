"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { SeatMap } from "@/lib/checkout";
import { bestAvailable, bounds, neighbour, toggleSeat, type Direction, type PickableSeat, type SeatKind } from "@/lib/seat-map";
import { buttonClass } from "../../styles";

type Section = SeatMap["sections"][number];

const arrows: Record<string, Direction> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
const zooms = [1, 1.5, 2, 3, 4];

/** A seat's name as the buyer reads it, such as "Stalls · Row C, seat 12". */
export function seatName(t: Dictionary, section: Section, seat: PickableSeat & { number: string }): string {
  return t.checkout.seats.seat.replace("{section}", section.name).replace("{row}", seat.row).replace("{number}", seat.number);
}

/**
 * The seats chosen for one seated ticket type, and the map to choose them on: a dialog, full screen
 * on a phone, that can zoom and is worked with arrow keys and Space as well as clicks.
 */
export function SeatPicker({
  t,
  ticket,
  count,
  chosen,
  taken,
  sections,
  onChange,
  onOpen,
}: {
  t: Dictionary;
  ticket: { id: string; name: string };
  count: number;
  chosen: string[];
  /** Seats chosen for the order's other ticket types. */
  taken: ReadonlySet<string>;
  sections: Section[];
  onChange: (ids: string[]) => void;
  /** Called as the map opens, to fetch which seats are free now. */
  onOpen: () => void;
}) {
  const s = t.checkout.seats;
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  // Where the middle of the view was on the map, as fractions of it, so a zoom keeps it in the middle.
  const centre = useRef({ x: 0.5, y: 0.5 });
  const zoomBy = (by: number) => {
    const el = scroller.current;
    if (el) centre.current = { x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth, y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight };
    setZoom((z) => z + by);
  };
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo(centre.current.x * el.scrollWidth - el.clientWidth / 2, centre.current.y * el.scrollHeight - el.clientHeight / 2);
  }, [zoom]);
  const [notice, setNotice] = useState("");
  const zone = sections.filter((section) => section.ticket_type_ids.includes(ticket.id));
  const names = chosen.flatMap((id) => {
    const section = zone.find((z) => z.seats.some((seat) => seat.id === id));
    const seat = section?.seats.find((x) => x.id === id);
    return section && seat ? [seatName(t, section, seat)] : [];
  });

  const show = () => {
    setNotice("");
    onOpen();
    dialog.current?.showModal();
    setOpen(true);
  };
  const best = () => {
    const ids = bestAvailable(zone, count, taken);
    if (ids) onChange(ids);
    setNotice(ids ? "" : s.noneTogether.replace("{count}", String(count)));
  };

  return (
    <div className="flex flex-col gap-2">
      {names.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={s.yours}>
          {names.map((name) => (
            <li key={name} className="animate-pop rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
              {name}
            </li>
          ))}
        </ul>
      )}
      <button type="button" onClick={show} className={`${buttonClass(chosen.length === count ? "secondary" : "primary", "sm")} self-start`}>
        <SeatIcon />
        {chosen.length === 0 ? s.choose.replace("{count}", String(count)) : s.change}
      </button>

      <dialog
        ref={dialog}
        onClose={() => setOpen(false)}
        aria-labelledby={`seats-${ticket.id}-title`}
        className="m-0 h-dvh max-h-none w-full max-w-none bg-surface text-foreground backdrop:bg-night/60 backdrop:backdrop-blur-sm open:flex open:animate-enter open:flex-col sm:m-auto sm:h-[88vh] sm:max-w-5xl sm:rounded-2xl sm:border sm:border-line sm:shadow-card"
      >
        {open && (
          <>
            <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
              <div className="flex flex-col gap-0.5">
                <h2 id={`seats-${ticket.id}-title`} className="font-display text-lg font-bold tracking-tight">
                  {s.title.replace("{name}", ticket.name)}
                </h2>
                <p aria-live="polite" className="text-sm text-muted tabular-nums">
                  {s.progress.replace("{chosen}", String(chosen.length)).replace("{count}", String(count))}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <ZoomButton label={s.zoomOut} disabled={zoom === 0} onClick={() => zoomBy(-1)}>
                  −
                </ZoomButton>
                <ZoomButton label={s.zoomIn} disabled={zoom === zooms.length - 1} onClick={() => zoomBy(1)}>
                  +
                </ZoomButton>
                <button
                  type="button"
                  aria-label={s.close}
                  onClick={() => dialog.current?.close()}
                  className="ml-2 flex size-9 items-center justify-center rounded-full text-xl text-muted transition-colors hover:bg-surface-2 hover:text-foreground"
                >
                  ×
                </button>
              </div>
            </header>

            <div ref={scroller} className="min-h-0 flex-1 overflow-auto bg-surface-2/50 p-4">
              <Map
                t={t}
                label={s.map.replace("{name}", ticket.name)}
                sections={sections}
                zone={zone}
                chosen={chosen}
                taken={taken}
                zoom={zooms[zoom]}
                onPick={(id) => {
                  setNotice("");
                  onChange(toggleSeat(chosen, id, count));
                }}
              />
            </div>

            <footer className="flex flex-col gap-3 border-t border-line px-5 py-4">
              <Legend t={t} />
              {notice && (
                <p role="status" className="animate-enter text-sm text-danger">
                  {notice}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button type="button" onClick={best} className={buttonClass("secondary")}>
                  {s.best}
                </button>
                <button type="button" onClick={() => dialog.current?.close()} className={buttonClass()}>
                  {s.done}
                </button>
              </div>
            </footer>
          </>
        )}
      </dialog>
    </div>
  );
}

function ZoomButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex size-9 items-center justify-center rounded-full border border-line text-lg transition-[background-color,transform] duration-150 hover:bg-surface-2 active:scale-90 disabled:opacity-30"
    >
      {children}
    </button>
  );
}

type State = "available" | "chosen" | "held" | "sold";

/** Every section of the event, with the ticket type's own to pick from and the rest greyed. */
function Map({
  t,
  label,
  sections,
  zone,
  chosen,
  taken,
  zoom,
  onPick,
}: {
  t: Dictionary;
  label: string;
  sections: Section[];
  zone: Section[];
  chosen: string[];
  taken: ReadonlySet<string>;
  zoom: number;
  onPick: (id: string) => void;
}) {
  const s = t.checkout.seats;
  const box = bounds(sections.flatMap((section) => section.seats));
  // The stage is drawn above the front row.
  const stage = { x: box.x + box.width * 0.2, y: box.y - 22, width: box.width * 0.6, height: 9 };
  const stateOf = (seat: Section["seats"][number]): State =>
    chosen.includes(seat.id) ? "chosen" : taken.has(seat.id) ? "held" : seat.status;

  return (
    <svg
      viewBox={`${box.x} ${stage.y - 4} ${box.width} ${box.height + (box.y - stage.y) + 4}`}
      // At first the whole map fits the dialog; zoomed in, it grows past it and scrolls.
      style={zoom === 1 ? undefined : { width: `${zoom * 100}%` }}
      className={`mx-auto block touch-manipulation select-none ${zoom === 1 ? "size-full" : "min-w-full"}`}
      role="group"
      aria-label={label}
    >
      <g aria-hidden>
        <rect {...stage} rx={4.5} className="fill-foreground/10" />
        <text x={stage.x + stage.width / 2} y={stage.y + 6.2} textAnchor="middle" className="fill-muted font-sans text-[5px] font-semibold tracking-[0.2em] uppercase">
          {s.stage}
        </text>
      </g>
      {sections.map((section) =>
        zone.includes(section) ? (
          <Zone key={section.id} t={t} section={section} stateOf={stateOf} onPick={onPick} />
        ) : (
          <g key={section.id} aria-hidden className="opacity-30">
            <SectionName section={section} />
            {section.seats.map((seat) => (
              <SeatMark key={seat.id} x={seat.x} y={seat.y} kind={seat.kind} state="sold" />
            ))}
          </g>
        ),
      )}
    </svg>
  );
}

function SectionName({ section }: { section: Section }) {
  const top = bounds(section.seats, 0);
  return (
    <text x={top.x} y={top.y - 6} className="fill-muted font-sans text-[6px] font-medium">
      {section.name}
    </text>
  );
}

/** One section the ticket type sells: a group with one tab stop, moved round with the arrow keys. */
function Zone({
  t,
  section,
  stateOf,
  onPick,
}: {
  t: Dictionary;
  section: Section;
  stateOf: (seat: Section["seats"][number]) => State;
  onPick: (id: string) => void;
}) {
  const s = t.checkout.seats;
  const refs = useRef<(SVGGElement | null)[]>([]);
  const [chosenActive, setActive] = useState(() => Math.max(0, section.seats.findIndex((seat) => stateOf(seat) === "available")));
  // The section can be redrawn with fewer seats while the map is open.
  const active = chosenActive < section.seats.length ? chosenActive : 0;

  const onKey = (e: KeyboardEvent, index: number) => {
    const direction = arrows[e.key];
    if (direction) {
      e.preventDefault();
      const next = neighbour(section.seats, index, direction);
      setActive(next);
      refs.current[next]?.focus();
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      const state = stateOf(section.seats[index]);
      if (state === "available" || state === "chosen") onPick(section.seats[index].id);
    }
  };

  return (
    <g role="group" aria-label={section.name}>
      <SectionName section={section} />
      {section.seats.map((seat, i) => {
        const state = stateOf(seat);
        const free = state === "available" || state === "chosen";
        const kind = seat.kind === "standard" ? "" : `, ${t.dashboard.seats.kinds[seat.kind]}`;
        return (
          <g
            key={seat.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="checkbox"
            aria-checked={state === "chosen"}
            aria-disabled={!free || undefined}
            aria-label={`${seatName(t, section, seat)}${kind}: ${s.states[state]}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => {
              setActive(i);
              if (free) onPick(seat.id);
            }}
            onKeyDown={(e) => onKey(e, i)}
            className={`outline-none [&:focus-visible>.ring]:opacity-100 ${free ? "cursor-pointer [&:hover>.mark]:scale-125" : "cursor-not-allowed"}`}
          >
            <title>{`${seat.row}${seat.number}`}</title>
            <circle cx={seat.x} cy={seat.y} r={5.8} className="ring fill-none stroke-foreground opacity-0" strokeWidth={1} />
            <SeatMark x={seat.x} y={seat.y} kind={seat.kind} state={state} />
          </g>
        );
      })}
    </g>
  );
}

const fills: Record<State, string> = {
  available: "fill-surface stroke-primary",
  chosen: "fill-primary stroke-foreground animate-pop",
  held: "fill-foreground/10 stroke-foreground/40 [stroke-dasharray:1.2_1]",
  sold: "fill-foreground/15 stroke-transparent",
};

/** A seat as drawn: its shape says its kind (a square for a wheelchair space, a diamond for a
 * companion seat), its colour whether it can be had. */
function SeatMark({ x, y, kind, state }: { x: number; y: number; kind: SeatKind; state: State }) {
  const className = `mark origin-center transition-transform duration-150 [transform-box:fill-box] ${fills[state]}`;
  const r = state === "sold" ? 2.8 : state === "chosen" ? 4.2 : 3.6;
  if (kind === "wheelchair") return <rect x={x - r} y={y - r} width={2 * r} height={2 * r} rx={1.4} strokeWidth={0.8} className={className} />;
  if (kind === "companion")
    return <path d={`M${x} ${y - r * 1.2}L${x + r * 1.2} ${y}L${x} ${y + r * 1.2}L${x - r * 1.2} ${y}Z`} strokeWidth={0.8} className={className} />;
  return <circle cx={x} cy={y} r={r} strokeWidth={0.8} className={className} />;
}

function Legend({ t }: { t: Dictionary }) {
  const s = t.checkout.seats;
  const items: [string, SeatKind, State][] = [
    [s.states.available, "standard", "available"],
    [s.states.chosen, "standard", "chosen"],
    [s.states.held, "standard", "held"],
    [s.states.sold, "standard", "sold"],
    [t.dashboard.seats.kinds.wheelchair, "wheelchair", "available"],
    [t.dashboard.seats.kinds.companion, "companion", "available"],
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted">
      {items.map(([name, kind, state]) => (
        <li key={name} className="inline-flex items-center gap-1.5">
          <svg viewBox="0 0 10 10" className="size-3.5" aria-hidden>
            <SeatMark x={5} y={5} kind={kind} state={state} />
          </svg>
          {name}
        </li>
      ))}
    </ul>
  );
}

function SeatIcon() {
  return (
    <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
      <path d="M5 10V5.5A2.5 2.5 0 0 1 7.5 3h5A2.5 2.5 0 0 1 15 5.5V10M3.5 10h13v3.5h-13zM5 13.5V17M15 13.5V17" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
