import { ListSkeleton, Skeleton } from "../ui";

/** A tab's stand-in while its data loads, under the organisation's name and tabs. */
export default function OrganisationLoading() {
  return (
    <div aria-busy className="flex flex-col gap-6">
      <Skeleton className="h-8 w-40" />
      <ListSkeleton />
    </div>
  );
}
