"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { checkPlace, joinQueue, startQueue, type Place } from "@/lib/waiting-room";
import { Spinner } from "../../forms";
import { buttonClass } from "../../styles";
import type { SeatMap } from "@/lib/checkout";
import { TicketPicker, type PickerTax, type PickerTicket } from "./ticket-picker";

/** The buyer's place, kept for the tab so a reload doesn't lose it. */
type Kept = { token: string; firstAhead: number };

type Stage =
  | { kind: "start"; note?: string }
  | { kind: "joining" }
  | { kind: "waiting"; kept: Kept; place: Place; offline?: boolean }
  | { kind: "in"; token: string };

const keyFor = (slug: string) => `doorline.queue.${slug}`;

function load(slug: string): Kept | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(keyFor(slug)) ?? "null");
    return typeof kept?.token === "string" ? kept : null;
  } catch {
    return null;
  }
}

/** Solves the puzzle in a worker, so the page stays smooth. */
function solveAway(challenge: string, bits: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./proof.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<string>) => {
      worker.terminate();
      resolve(event.data);
    };
    worker.onerror = (error) => {
      worker.terminate();
      reject(error);
    };
    worker.postMessage({ challenge, bits });
  });
}

/** How often to ask for the place: sooner near the front, with a little spread so a crowd doesn't ask at once. */
function pollDelay(place: Place): number {
  const base = place.wait_seconds <= 15 ? 2000 : 5000;
  return base + Math.random() * 1000;
}

/**
 * The event's waiting room: the buyer joins the queue, watches their place, and gets the ticket
 * picker when it is their turn. The picker sends the queue token with the order.
 */
export function WaitingRoom({
  t,
  lang,
  slug,
  currency,
  tickets,
  tax,
  seatMap,
}: {
  t: Dictionary;
  lang: Locale;
  slug: string;
  currency: string;
  tickets: PickerTicket[];
  tax: PickerTax;
  seatMap?: SeatMap;
}) {
  const q = t.queue;
  const router = useRouter();
  const [stage, setStage] = useState<Stage>({ kind: "start" });

  const forget = useCallback(() => sessionStorage.removeItem(keyFor(slug)), [slug]);
  const closed = useCallback(() => {
    forget();
    router.refresh();
  }, [forget, router]);

  const show = useCallback(
    (kept: Kept, place: Place) => {
      setStage(place.admitted ? { kind: "in", token: kept.token } : { kind: "waiting", kept, place });
    },
    [],
  );

  // A place kept from before a reload is checked once, then followed below.
  useEffect(() => {
    const kept = load(slug);
    if (!kept) return;
    let gone = false;
    checkPlace(slug, kept.token).then((answer) => {
      if (gone) return;
      if ("problem" in answer) {
        if (answer.problem === "closed") return closed();
        if (answer.problem === "over") return forget();
        return setStage({ kind: "waiting", kept, place: { admitted: false, ahead: kept.firstAhead, wait_seconds: 0 }, offline: true });
      }
      show(kept, answer);
    });
    return () => {
      gone = true;
    };
  }, [slug, closed, forget, show]);

  const waiting = stage.kind === "waiting" ? stage : null;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!waiting) return;
    timer.current = setTimeout(async () => {
      const answer = await checkPlace(slug, waiting.kept.token);
      if ("problem" in answer) {
        if (answer.problem === "closed") return closed();
        if (answer.problem === "over") {
          forget();
          return setStage({ kind: "start", note: q.over });
        }
        return setStage({ ...waiting, offline: true });
      }
      show(waiting.kept, answer);
    }, pollDelay(waiting.place));
    return () => clearTimeout(timer.current);
  }, [waiting, slug, closed, forget, show, q.over]);

  async function join() {
    setStage({ kind: "joining" });
    const puzzle = await startQueue(slug);
    if ("problem" in puzzle) return problem(puzzle.problem);
    let nonce: string;
    try {
      nonce = await solveAway(puzzle.challenge, puzzle.bits);
    } catch {
      return problem("offline");
    }
    const joined = await joinQueue(slug, puzzle.challenge, nonce);
    if ("problem" in joined) return problem(joined.problem);
    const kept = { token: joined.token, firstAhead: joined.ahead };
    sessionStorage.setItem(keyFor(slug), JSON.stringify(kept));
    show(kept, joined);
  }

  function problem(kind: "busy" | "closed" | "over" | "invalid" | "offline") {
    if (kind === "closed") return closed();
    setStage({ kind: "start", note: kind === "busy" ? q.busy : kind === "offline" ? q.offline : t.errors.generic });
  }

  const over = useCallback(() => {
    forget();
    setStage({ kind: "start", note: q.over });
  }, [forget, q.over]);

  if (stage.kind === "in") {
    return (
      <div className="flex flex-col gap-4">
        <div role="status" className="flex animate-pop items-center gap-3 rounded-xl bg-success-bg p-3 text-success-fg">
          <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-white">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <path d="m5 12 5 5 9-10" />
            </svg>
          </span>
          <span className="flex flex-col">
            <span className="font-display font-bold">{q.yourTurn}</span>
            <span className="text-sm">{q.passNote}</span>
          </span>
        </div>
        <TicketPicker t={t} lang={lang} slug={slug} currency={currency} tickets={tickets} tax={tax} seatMap={seatMap} queueToken={stage.token} onQueueOver={over} />
      </div>
    );
  }

  if (stage.kind === "waiting") {
    const { place, kept } = stage;
    const done = kept.firstAhead > 0 ? (kept.firstAhead - place.ahead) / (kept.firstAhead + 1) : 0;
    const minutes = Math.ceil(place.wait_seconds / 60);
    return (
      <div className="flex animate-enter flex-col gap-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-display text-lg font-bold tracking-tight">{q.title}</h3>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted">
            <span aria-hidden className={`size-2 rounded-full ${stage.offline ? "bg-amber-500" : "animate-pulse bg-primary"}`} />
            {stage.offline ? q.offlineShort : q.live}
          </span>
        </div>
        <div className="flex flex-col items-center gap-1 py-2 text-center">
          <span key={place.ahead} className="animate-pop font-display text-5xl font-bold tabular-nums">
            {place.ahead.toLocaleString(lang)}
          </span>
          <span className="text-muted">
            {place.ahead === 0 ? q.next : place.ahead === 1 ? q.aheadOne : q.ahead}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label={q.title}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(done * 100)}
          className="h-2 overflow-hidden rounded-full bg-surface-2"
        >
          <div
            className="h-full origin-left rounded-full bg-primary transition-transform duration-700 ease-out"
            style={{ transform: `scaleX(${Math.max(0.03, done)})` }}
          />
        </div>
        <p className="text-center text-sm font-medium">{minutes <= 1 ? q.waitSoon : q.wait.replace("{minutes}", String(minutes))}</p>
        <p className="text-center text-xs text-muted">{stage.offline ? q.offline : q.keepOpen}</p>
      </div>
    );
  }

  const joining = stage.kind === "joining";
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="6" cy="9" r="2.2" />
            <circle cx="12" cy="9" r="2.2" />
            <circle cx="18" cy="9" r="2.2" />
            <path d="M2.5 18c.6-2.4 2-3.6 3.5-3.6s2.9 1.2 3.5 3.6M8.5 18c.6-2.4 2-3.6 3.5-3.6s2.9 1.2 3.5 3.6M14.5 18c.6-2.4 2-3.6 3.5-3.6s2.9 1.2 3.5 3.6" />
          </svg>
        </span>
        <h3 className="font-display text-lg font-bold tracking-tight">{q.title}</h3>
      </div>
      <p className="text-sm text-muted">{q.intro}</p>
      {stage.kind === "start" && stage.note && (
        <p role="alert" className="animate-enter rounded-xl bg-danger-bg p-3 text-sm text-danger">
          {stage.note}
        </p>
      )}
      <button type="button" onClick={join} disabled={joining} aria-busy={joining || undefined} className={`${buttonClass()} w-full`}>
        {joining && <Spinner />}
        {joining ? q.joining : q.join}
      </button>
      <p className="text-center text-xs text-muted">{q.keepOpen}</p>
    </div>
  );
}
