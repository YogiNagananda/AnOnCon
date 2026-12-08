export default function DashboardLoading() {
  return (
    <div role="status" className="mx-auto max-w-3xl space-y-4 px-4 py-6 sm:px-6">
      <span className="sr-only">Loading page…</span>
      <div aria-hidden="true" className="space-y-4 motion-safe:animate-pulse">
        <div className="h-8 w-36 rounded-md bg-[var(--color-surface-raised)]" />
        <div className="h-28 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]" />
        <div className="h-28 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]" />
      </div>
    </div>
  );
}
