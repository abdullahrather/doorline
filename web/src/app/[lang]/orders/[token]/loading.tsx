import { Skeleton } from "../../dashboard/ui";
import { PageSlide } from "../../motion";

/** While an order or a ticket page is on its way. */
export default function OrderLoading() {
  return (
    <PageSlide>
      <OrderSkeleton />
    </PageSlide>
  );
}

/** The order page's stand-in: the payment card and the summary. */
export function OrderSkeleton() {
  return (
    <div aria-busy className="mx-auto grid w-full max-w-6xl gap-8 px-6 py-12 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex flex-col gap-6">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
      <Skeleton className="h-64 rounded-2xl" />
    </div>
  );
}
