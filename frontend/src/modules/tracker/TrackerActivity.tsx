import { useMemo } from "react";
import { History } from "lucide-react";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Page } from "@/components/ui/Page";
import { useResource } from "@/hooks/useResource";
import { trackerApi } from "@/services/tracker";
import type { ActivityItem } from "@/types/whatsapp";
import { cn } from "@/utils/cn";
import { addDays, dateKeyOf, formatDate, formatTime, todayKey } from "@/utils/format";

const TONE: Record<string, string> = {
  task_created: "bg-accent",
  project_created: "bg-accent",
  task_status: "bg-amber-500",
  task_deleted: "bg-danger",
  project_deleted: "bg-danger",
};

export default function TrackerActivity() {
  const { data, loading, error, reload } = useResource(trackerApi.activity);

  const groups = useMemo(() => {
    const today = todayKey();
    const yesterday = addDays(today, -1);
    const out: { label: string; items: ActivityItem[] }[] = [];
    for (const item of data ?? []) {
      const key = dateKeyOf(item.created_at);
      const label = key === today ? "Today" : key === yesterday ? "Yesterday" : formatDate(item.created_at);
      const last = out[out.length - 1];
      if (last?.label === label) last.items.push(item);
      else out.push({ label, items: [item] });
    }
    return out;
  }, [data]);

  if (loading && !data) return <PageLoader />;
  if (error && !data) return <ErrorState message={error} onRetry={reload} />;
  if (!data?.length) return <EmptyState icon={History} title="No activity yet" />;

  return (
    <Page className="max-w-3xl">
      <div className="flex flex-col gap-5">
        {groups.map((g) => (
          <section key={g.label}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{g.label}</h3>
            <ul className="divide-y divide-line rounded-lg border border-line bg-white">
              {g.items.map((a) => (
                <li key={a.id} className="flex items-start gap-3 px-4 py-3">
                  <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", TONE[a.action] ?? "bg-gray-400")} />
                  <span className="min-w-0 flex-1 text-sm text-ink">{a.summary}</span>
                  <span className="shrink-0 text-xs text-muted">{formatTime(a.created_at)}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Page>
  );
}
