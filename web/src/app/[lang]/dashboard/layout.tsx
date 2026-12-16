import { Suspense } from "react";
import { getDictionary } from "@/i18n/dictionaries";
import { localeOf } from "../locale";

// Everything under the dashboard is read per request with the visitor's session.
export default async function DashboardLayout({ children, params }: LayoutProps<"/[lang]/dashboard">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-10">
      <Suspense fallback={<p className="text-muted">{t.dashboard.loading}</p>}>{children}</Suspense>
    </main>
  );
}
