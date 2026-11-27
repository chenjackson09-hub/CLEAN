export default function AdminAvailabilityLoading() {
  return (
    <div className="animate-pulse px-4 py-6 sm:px-6" aria-hidden="true">
      <div className="mb-6 h-8 w-56 rounded bg-gray-200" />
      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: 35 }).map((_, i) => (
          <div key={i} className="h-14 rounded-xl bg-white md:h-[6.5rem]" />
        ))}
      </div>
    </div>
  )
}
