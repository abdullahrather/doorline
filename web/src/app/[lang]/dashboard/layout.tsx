import { Suspense } from "react";
import { getDictionary } from "@/i18n/dictionaries";
import { localeOf } from "../locale";
import { Loading } from "./loading";

// Everything under the dashboard is read per request with the visitor's session.
export default async function DashboardLayout({ children, params }: LayoutProps<"/[lang]/dashboard">) {
  const lang = await localeOf(params);
  const t = getDictionary(lang);
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 animate-enter @container flex-col gap-8 px-6 py-10">
      <Suspense fallback={<Loading label={t.dashboard.loading} />}>{children}</Suspense>
    </main>
  );
}
