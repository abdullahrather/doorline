"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import type { Locale } from "@/i18n/locales";
import { signOut } from "@/lib/accounts";
import { initials } from "./styles";

/** The signed-in person's avatar, opening their account links and sign out. */
export function AccountMenu({ t, lang, name, email }: { t: Dictionary; lang: Locale; name: string; email: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useId();
  const pathname = usePathname();

  // Following a link closes the menu.
  const [shownFor, setShownFor] = useState(pathname);
  if (shownFor !== pathname) {
    setShownFor(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const item = "flex w-full items-center rounded-md px-3 py-2 text-left text-sm hover:bg-surface-2";
  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        // Starts with the initials it shows, so people who say what they see can name it (WCAG 2.5.3).
        aria-label={`${initials(name)}, ${t.account.menu}`}
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((o) => !o)}
        className="flex size-9 items-center justify-center rounded-full bg-primary font-display text-sm font-bold text-on-primary shadow-sm ring-offset-2 ring-offset-background transition-transform duration-150 hover:scale-105 aria-expanded:ring-2 aria-expanded:ring-primary/40"
      >
        {initials(name)}
      </button>
      {/* Grows out of the avatar and shrinks back into it; hidden, it can't be reached. */}
      <div
        id={panel}
        className={`absolute right-0 z-50 mt-2 w-64 origin-top-right rounded-xl border border-line bg-surface p-1.5 shadow-pop transition-[opacity,scale,translate,visibility] duration-150 ease-(--ease-out-soft) ${
          open ? "visible scale-100 opacity-100" : "invisible -translate-y-1 scale-95 opacity-0"
        }`}
      >
        <div className="px-3 py-2">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="truncate text-sm text-muted">{email}</p>
        </div>
        <div className="my-1 h-px bg-line" />
        <Link href={`/${lang}/dashboard`} className={item}>
          {t.account.dashboard}
        </Link>
        <Link href={`/${lang}/account`} className={item}>
          {t.account.title}
        </Link>
        <div className="my-1 h-px bg-line" />
        <form action={signOut}>
          <input type="hidden" name="lang" value={lang} />
          <button type="submit" className={`${item} text-danger`}>
            {t.account.signOut}
          </button>
        </form>
      </div>
    </div>
  );
}
