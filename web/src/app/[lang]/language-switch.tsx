"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Links to the same page in the other language. */
export function LanguageSwitch({ label, className }: { label: string; className?: string }) {
  const pathname = usePathname();
  const [, lang, ...rest] = pathname.split("/");
  const other = lang === "de" ? "en" : "de";
  return (
    <Link href={["", other, ...rest].join("/")} lang={other} className={className}>
      {label}
    </Link>
  );
}
