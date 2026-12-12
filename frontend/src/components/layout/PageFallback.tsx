import { Skeleton, TableSkeleton } from '../ui/Skeleton'

/** Sayfa parçası (chunk) indirilirken gösterilen yükleme iskeleti. */
export function PageFallback() {
  return (
    <div className="flex flex-col gap-5">
      <div aria-hidden="true">
        <Skeleton className="h-7 w-56" />
        <Skeleton className="mt-2 h-4 w-full max-w-md" />
      </div>
      <TableSkeleton rows={6} columns={4} label="Sayfa yükleniyor" />
    </div>
  )
}
