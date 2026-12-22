"use client";

import { ViewTransition, type ReactNode } from "react";

/**
 * The transition's name, or none in the HTML the server sends. On a first visit the content then shows as soon as
 * it arrives, up to half a second earlier on a phone, where there is no page before it to move on from.
 * Going from page to page is drawn in the browser, and moves.
 */
const moving = (name: string) => (typeof window === "undefined" ? "none" : name);

/** The event page's dark hero, and the card or stand-in it grows out of. */
export const heroName = "event-hero";

/**
 * A buyer's page, or the stand-in for one. It slides forward when an event is opened and back on the way to
 * the list; any other change of page, or a stand-in giving way to its page, slips away and rises into place.
 */
export function PageSlide({ children }: { children: ReactNode }) {
  const slides = { "nav-forward": "nav-forward", "nav-back": "nav-back" };
  return (
    <ViewTransition enter={{ ...slides, default: moving("slide-up") }} exit={{ ...slides, default: moving("slide-down") }} default="none">
      {children}
    </ViewTransition>
  );
}

/** A loading stand-in, which slips away when what it stands in for arrives. */
export function StandIn({ children }: { children: ReactNode }) {
  return (
    <ViewTransition exit={moving("slide-down")} default="none">
      {children}
    </ViewTransition>
  );
}

/** What a stand-in stood in for, rising into place. */
export function Arrival({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter={moving("slide-up")} default="none">
      {children}
    </ViewTransition>
  );
}

/** The event's hero, which a clicked card or the page's stand-in grows into. */
export function Hero({ children }: { children: ReactNode }) {
  return (
    <ViewTransition name={heroName} share={moving("morph")} default="none">
      {children}
    </ViewTransition>
  );
}
