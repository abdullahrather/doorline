"use client";

import Link from "next/link";
import { createContext, use, useState, ViewTransition, type CSSProperties, type ReactNode } from "react";
import { heroName } from "./motion";

const Chosen = createContext(false);

/** An event card's link. The card clicked lends its poster to the event page's hero. */
export function CardLink({ href, className, children }: { href: string; className: string; children: ReactNode }) {
  const [chosen, setChosen] = useState(false);
  return (
    <Chosen value={chosen}>
      <Link href={href} className={className} transitionTypes={["nav-forward"]} onClick={() => setChosen(true)}>
        {children}
      </Link>
    </Chosen>
  );
}

/** A card's poster, which grows into the event page's hero when its card was clicked. */
export function CardPoster({ className, style, children }: { className: string; style: CSSProperties; children: ReactNode }) {
  const chosen = use(Chosen);
  return (
    <ViewTransition name={chosen ? heroName : undefined} share="morph" default="none">
      <div className={className} style={style}>
        {children}
      </div>
    </ViewTransition>
  );
}
