import { ListSkeleton, Skeleton } from "./ui";

/** A page's stand-in while its data loads; navigations show it at once. */
export default function DashboardLoading() {
  return <Loading />;
}

export function Loading({ label }: { label?: string }) {
  return (
    <div role="status" aria-label={label} aria-busy className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-8 w-64" />
      </div>
      <ListSkeleton />
    </div>
  );
}
