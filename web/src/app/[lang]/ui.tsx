import type { ReactNode } from "react";

/** A narrow page with a heading, for the account forms. */
export function FormPage({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col gap-6 px-6 py-16">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {intro && <p className="text-zinc-600 dark:text-zinc-400">{intro}</p>}
      </div>
      {children}
    </main>
  );
}
