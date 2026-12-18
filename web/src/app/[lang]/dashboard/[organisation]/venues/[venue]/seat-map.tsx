"use client";

import { useActionState, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { deleteSection, saveSection } from "@/lib/organisers";
import {
  bounds,
  counted,
  layoutProblem,
  layoutSection,
  neighbour,
  nextKind,
  nextPlace,
  type Direction,
  type Layout,
  type SeatDraft,
  type SeatKind,
} from "@/lib/seat-map";
import { Done, Message, Submit } from "../../../../forms";
import { buttonClass, inputClass } from "../../../../styles";
import { ActionButton } from "../../../forms";

type Seat = SeatDraft & { id: string };
export type SectionData = { id: string; name: string; seats: Seat[] };
type Ids = { lang: Locale; organisation: string; venue: string };

const arrows: Record<string, Direction> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };

/** The venue's seat map, with an editor for owners and managers. */
export function SeatMap({
  t,
  ids,
  venueName,
  sections,
  manage,
}: {
  t: Dictionary;
  ids: Ids;
  venueName: string;
  sections: SectionData[];
  manage: boolean;
}) {
  const s = t.dashboard.seats;
  const [editing, setEditing] = useState<string | null>(null);
  // Seats marked in the editor, by section and seat index, until they are saved.
  const [marked, setMarked] = useState<Record<string, SeatKind[]>>({});
  const all = sections.flatMap((section) => section.seats);
  const [layout, setLayout] = useState<Layout>(() => ({ rows: 5, perRow: 12, firstRow: "A", curve: 0, ...nextPlace(all) }));
  const [adding, setAdding] = useState(sections.length === 0);
  const draft = useMemo(() => (adding && manage && !layoutProblem(layout) ? layoutSection(layout) : []), [adding, manage, layout]);

  const kinds = (section: SectionData) => marked[section.id] ?? section.seats.map((seat) => seat.kind);
  const mark = (section: SectionData, index: number) =>
    setMarked((m) => {
      const next = [...kinds(section)];
      next[index] = nextKind(next[index]);
      return { ...m, [section.id]: next };
    });

  const box = bounds([...all, ...draft]);
  return (
    <div className="flex flex-col gap-6">
      <figure className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-6">
        <SeatCanvas
          t={t}
          label={s.map.replace("{venue}", venueName)}
          box={box}
          sections={sections}
          kinds={kinds}
          editing={editing}
          onMark={mark}
          draft={draft}
        />
        <Legend t={t} />
      </figure>

      {sections.length === 0 && !manage && (
        <p className="rounded-2xl border border-dashed border-line p-8 text-center text-muted">{s.none}</p>
      )}

      {sections.length > 0 && (
        <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {sections.map((section) => {
            const current = kinds(section);
            const wheelchair = current.filter((k) => k === "wheelchair").length;
            const open = editing === section.id;
            return (
              <li key={section.id} className="flex flex-col gap-4 px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-medium">{section.name}</p>
                    <p className="text-sm text-muted tabular-nums">
                      {counted(section.seats.length, s.counts.seat, ids.lang)}
                      {wheelchair > 0 && <> · {counted(wheelchair, s.counts.wheelchair, ids.lang)}</>}
                    </p>
                  </div>
                  {manage && (
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setEditing(open ? null : section.id)}
                      className="rounded-lg px-3 py-1.5 text-sm font-medium text-primary transition-colors hover:bg-surface-2"
                    >
                      {s.edit}
                    </button>
                  )}
                </div>
                {open && (
                  <div className="flex max-w-xl animate-enter flex-col gap-4">
                    <p className="text-sm text-muted">{s.markHint}</p>
                    <SectionForm t={t} ids={ids} section={section} kinds={current} />
                    <ActionButton
                      action={deleteSection}
                      fields={{ ...ids, section: section.id }}
                      label={t.dashboard.delete}
                      confirm={s.confirmDelete}
                      hold={t.dashboard.hold}
                      danger
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {manage && !adding && (
        <button
          type="button"
          onClick={() => {
            setLayout((l) => ({ ...l, ...nextPlace(all) }));
            setAdding(true);
          }}
          className={`self-start ${buttonClass("secondary")}`}
        >
          {s.add}
        </button>
      )}
      {manage && adding && (
        <section className="flex animate-enter flex-col gap-5 rounded-2xl border border-line bg-surface p-6 shadow-card">
          <h2 className="font-display text-lg font-bold tracking-tight">{s.add}</h2>
          {sections.length === 0 && <p className="text-muted">{s.none}</p>}
          <AddSectionForm t={t} ids={ids} layout={layout} setLayout={setLayout} onAdded={() => setAdding(false)} />
        </section>
      )}
    </div>
  );
}

/** The map: every section's seats, the new section drawn faintly, and the edited one to mark. */
function SeatCanvas({
  t,
  label,
  box,
  sections,
  kinds,
  editing,
  onMark,
  draft,
}: {
  t: Dictionary;
  label: string;
  box: ReturnType<typeof bounds>;
  sections: SectionData[];
  kinds: (section: SectionData) => SeatKind[];
  editing: string | null;
  onMark: (section: SectionData, index: number) => void;
  draft: SeatDraft[];
}) {
  const s = t.dashboard.seats;
  const refs = useRef<(SVGGElement | null)[]>([]);
  const [active, setActive] = useState(0);
  const edited = sections.find((section) => section.id === editing);

  const onKey = (e: KeyboardEvent, section: SectionData, index: number) => {
    const direction = arrows[e.key];
    if (direction) {
      e.preventDefault();
      const next = neighbour(section.seats, index, direction);
      setActive(next);
      refs.current[next]?.focus();
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      onMark(section, index);
    }
  };

  return (
    <svg
      viewBox={`${box.x} ${box.y - 10} ${box.width} ${box.height + 10}`}
      // A small map isn't blown up past a comfortable seat size.
      style={{ maxWidth: `${box.width * 2.5}px` }}
      className="mx-auto max-h-[70vh] w-full touch-manipulation select-none"
      role={edited ? "group" : "img"}
      aria-label={edited ? `${label}: ${edited.name}` : label}
    >
      {sections.map((section) => {
        const isEdited = section === edited;
        const current = kinds(section);
        const top = bounds(section.seats, 0);
        return (
          <g
            key={section.id}
            className={`transition-opacity duration-200 ${edited && !isEdited ? "opacity-30" : ""}`}
            aria-hidden={isEdited ? undefined : true}
          >
            <text x={top.x} y={top.y - 6} className="fill-muted font-sans text-[6px] font-medium">
              {section.name}
            </text>
            {section.seats.map((seat, i) =>
              isEdited ? (
                <g
                  key={seat.id}
                  ref={(el) => {
                    refs.current[i] = el;
                  }}
                  role="button"
                  tabIndex={i === Math.min(active, section.seats.length - 1) ? 0 : -1}
                  aria-label={`${s.seatLabel.replace("{row}", seat.row).replace("{number}", seat.number)}: ${s.kinds[current[i]]}`}
                  onClick={() => {
                    setActive(i);
                    onMark(section, i);
                  }}
                  onKeyDown={(e) => onKey(e, section, i)}
                  className="cursor-pointer outline-none [&:focus-visible>.ring]:opacity-100"
                >
                  <circle cx={seat.x} cy={seat.y} r={5.5} className="ring fill-none stroke-primary opacity-0" strokeWidth={1.2} />
                  <SeatMark x={seat.x} y={seat.y} kind={current[i]} />
                </g>
              ) : (
                <SeatMark key={seat.id} x={seat.x} y={seat.y} kind={current[i]} />
              ),
            )}
          </g>
        );
      })}
      {draft.length > 0 && (
        <g aria-hidden className="animate-enter">
          <text x={draft[0].x} y={bounds(draft, 0).y - 6} className="fill-primary font-sans text-[6px] font-medium">
            {s.draft}
          </text>
          {draft.map((seat) => (
            <circle key={`${seat.row}-${seat.number}`} cx={seat.x} cy={seat.y} r={3.6} className="fill-primary/15 stroke-primary" strokeWidth={0.6} strokeDasharray="1.2 1" />
          ))}
        </g>
      )}
    </svg>
  );
}

/** A seat as drawn: a dot, a square for a wheelchair space, a ring for a companion seat. */
function SeatMark({ x, y, kind }: { x: number; y: number; kind: SeatKind }) {
  if (kind === "wheelchair") return <rect x={x - 3.6} y={y - 3.6} width={7.2} height={7.2} rx={1.6} className="fill-primary transition-colors" />;
  if (kind === "companion") return <circle cx={x} cy={y} r={3} className="fill-surface stroke-primary transition-colors" strokeWidth={1.4} />;
  return <circle cx={x} cy={y} r={3.6} className="fill-foreground/25 transition-colors" />;
}

function Legend({ t }: { t: Dictionary }) {
  const kinds = t.dashboard.seats.kinds;
  return (
    <figcaption className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
      {(["standard", "wheelchair", "companion"] as const).map((kind) => (
        <span key={kind} className="inline-flex items-center gap-2">
          <svg viewBox="0 0 10 10" className="size-3.5" aria-hidden>
            <SeatMark x={5} y={5} kind={kind} />
          </svg>
          {kinds[kind]}
        </span>
      ))}
    </figcaption>
  );
}

/** Renames a section and saves the seats marked on the map. */
function SectionForm({ t, ids, section, kinds }: { t: Dictionary; ids: Ids; section: SectionData; kinds: SeatKind[] }) {
  const s = t.dashboard.seats;
  const [state, action, pending] = useActionState(saveSection, {});
  const seats = section.seats.map((seat, i) => ({ row: seat.row, number: seat.number, x: seat.x, y: seat.y, kind: kinds[i] }));
  const id = `section-${section.id}`;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="lang" value={ids.lang} />
      <input type="hidden" name="organisation" value={ids.organisation} />
      <input type="hidden" name="venue" value={ids.venue} />
      <input type="hidden" name="section" value={section.id} />
      <input type="hidden" name="seats" value={JSON.stringify(seats)} />
      <TextField id={`${id}-name`} name="name" label={s.name} initial={state.values?.name ?? section.name} error={state.fields?.name} maxLength={40} />
      <Message state={state} />
      {state.done && <Done>{t.dashboard.saved}</Done>}
      <Submit pending={pending}>{s.save}</Submit>
    </form>
  );
}

/** Draws a new section as rows of seats, shown on the map while it is typed. */
function AddSectionForm({
  t,
  ids,
  layout,
  setLayout,
  onAdded,
}: {
  t: Dictionary;
  ids: Ids;
  layout: Layout;
  setLayout: (update: (l: Layout) => Layout) => void;
  onAdded: () => void;
}) {
  const s = t.dashboard.seats;
  const [state, action, pending] = useActionState(async (previous: Parameters<typeof saveSection>[0], form: FormData) => {
    const next = await saveSection(previous, form);
    if (next.done) onAdded();
    return next;
  }, {});
  const problem = layoutProblem(layout);
  const number = (name: keyof Layout) => (e: { target: { value: string } }) => {
    const value = e.target.value;
    setLayout((l) => ({ ...l, [name]: name === "firstRow" ? value : value === "" ? Number.NaN : Number(value) }));
  };
  const show = (v: number) => (Number.isNaN(v) ? "" : String(v));
  return (
    <form action={action} className="flex max-w-xl flex-col gap-4" noValidate>
      <input type="hidden" name="lang" value={ids.lang} />
      <input type="hidden" name="organisation" value={ids.organisation} />
      <input type="hidden" name="venue" value={ids.venue} />
      <input type="hidden" name="seats" value={problem ? "[]" : JSON.stringify(layoutSection(layout))} />
      <TextField id="new-section-name" name="name" label={s.name} hint={s.nameHint} initial={state.values?.name ?? ""} error={state.fields?.name} maxLength={40} />
      <div className="grid gap-4 sm:grid-cols-3">
        <NumberField id="new-section-rows" label={s.rows} value={show(layout.rows)} onChange={number("rows")} min={1} max={200} />
        <NumberField id="new-section-per-row" label={s.perRow} value={show(layout.perRow)} onChange={number("perRow")} min={1} max={500} />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="new-section-first-row" className="text-sm font-medium">
            {s.firstRow}
          </label>
          <input
            id="new-section-first-row"
            value={layout.firstRow}
            onChange={number("firstRow")}
            maxLength={4}
            aria-describedby="new-section-first-row-hint"
            className={inputClass}
          />
          <p id="new-section-first-row-hint" className="text-sm text-muted">
            {s.firstRowHint}
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="new-section-curve" className="text-sm font-medium">
          {s.curve}
        </label>
        <input
          id="new-section-curve"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={layout.curve}
          onChange={number("curve")}
          className="w-full accent-primary"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField id="new-section-x" label={s.x} value={show(layout.x)} onChange={number("x")} min={0} max={10_000} hint={s.placeHint} />
        <NumberField id="new-section-y" label={s.y} value={show(layout.y)} onChange={number("y")} min={0} max={10_000} />
      </div>
      {problem && (
        <p role="alert" className="animate-enter rounded-lg bg-danger-bg px-3 py-2.5 text-sm text-danger">
          {s.problems[problem]}
        </p>
      )}
      <Message state={state} />
      {state.done && <Done>{t.dashboard.saved}</Done>}
      <Submit pending={pending}>{s.addSubmit}</Submit>
    </form>
  );
}

function TextField({
  id,
  name,
  label,
  hint,
  initial,
  error,
  maxLength,
}: {
  id: string;
  name: string;
  label: string;
  hint?: string;
  initial: string;
  error?: string;
  maxLength: number;
}) {
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        name={name}
        required
        defaultValue={initial}
        key={initial}
        maxLength={maxLength}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
        aria-describedby={described}
        className={inputClass}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function NumberField({
  id,
  label,
  value,
  onChange,
  min,
  max,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (e: { target: { value: string } }) => void;
  min: number;
  max: number;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={onChange}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={`${inputClass} tabular-nums`}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
