import { Skeleton } from "../../dashboard/ui";
import { Hero, PageSlide } from "../../motion";

/** While the event page is on its way. */
export default function EventLoading() {
  return (
    <PageSlide>
      <EventSkeleton />
    </PageSlide>
  );
}

/** The event page's stand-in: a dark hero and the two columns. */
export function EventSkeleton() {
  return (
    <div aria-busy className="flex flex-col">
      <Hero>
        <div className="bg-night">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 pt-10 pb-14">
            <div className="h-4 w-24 animate-pulse rounded-lg bg-white/10" />
            <div className="flex gap-5">
              <div className="size-16 animate-pulse rounded-xl bg-white/10" />
              <div className="flex flex-1 flex-col gap-3">
                <div className="h-10 w-2/3 animate-pulse rounded-lg bg-white/10" />
                <div className="h-4 w-1/2 animate-pulse rounded-lg bg-white/10" />
              </div>
            </div>
          </div>
        </div>
      </Hero>
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-6 py-12 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
        </div>
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    </div>
  );
}
