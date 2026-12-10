import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Select } from "@/components/ui/Form";
import { Page, Toolbar } from "@/components/ui/Page";
import { useBreakpoint } from "@/hooks/useMediaQuery";
import { PriorityLabel, TaskModal, TaskStatusBadge, isClosed, isOverdue, useTracker } from "@/modules/tracker/shared";
import { useAppSettings } from "@/stores/appSettingsStore";
import type { Task, TaskInput } from "@/types/tracker";
import { cn } from "@/utils/cn";
import { priorityMeta } from "@/utils/constants";
import { addDays, formatDateOnly, todayKey } from "@/utils/format";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MAX_CHIPS = 3;

const pad = (n: number) => String(n).padStart(2, "0");
const weekday = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

export default function CalendarView() {
  const { tasks, projects, loaded, error, load } = useTracker();
  const weekStart = useAppSettings((s) => (s.app.week_starts_on === "sunday" ? 0 : 1));
  const bp = useBreakpoint();
  const today = todayKey();
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const [selected, setSelected] = useState<string>(today);
  const [project, setProject] = useState("");
  const [modal, setModal] = useState<{ open: boolean; taskId: number | null; defaults?: Partial<TaskInput> }>({ open: false, taskId: null });

  const [year, mon] = month.split("-").map(Number);

  const byDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of tasks) {
      if (project && (project === "none" ? t.project_id !== null : String(t.project_id) !== project)) continue;
      const key = t.due_date ?? t.start_date;
      if (!key) continue;
      const list = map.get(key) ?? [];
      list.push(t);
      map.set(key, list);
    }
    for (const list of map.values()) list.sort((a, b) => Number(isClosed(a)) - Number(isClosed(b)) || priorityMeta(b.priority).rank - priorityMeta(a.priority).rank);
    return map;
  }, [tasks, project]);

  const cells = useMemo(() => {
    const first = `${year}-${pad(mon)}-01`;
    const offset = (weekday(first) - weekStart + 7) % 7;
    const start = addDays(first, -offset);
    const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
    const count = Math.ceil((offset + daysInMonth) / 7) * 7;
    return Array.from({ length: count }, (_, i) => addDays(start, i));
  }, [year, mon, weekStart]);

  const shift = (delta: number) => {
    const d = new Date(Date.UTC(year, mon - 1 + delta, 1));
    setMonth(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`);
  };

  if (!loaded) return error ? <ErrorState message={error} onRetry={() => void load(true)} /> : <PageLoader />;

  const compact = bp === "mobile";
  const weekdays = Array.from({ length: 7 }, (_, i) => WEEKDAYS[(i + weekStart) % 7]);
  const dayTasks = byDay.get(selected) ?? [];
  const openTask = (id: number) => setModal({ open: true, taskId: id });
  const projectId = project && project !== "none" ? Number(project) : null;

  return (
    <Page wide>
      <Toolbar
        actions={
          <Select value={project} onChange={(e) => setProject(e.target.value)} className="w-full sm:w-48" aria-label="Project">
            <option value="">All projects</option>
            <option value="none">No project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        }
      >
        <div className="flex items-center gap-1">
          <Button size="icon" variant="ghost" icon={ChevronLeft} aria-label="Previous month" onClick={() => shift(-1)} />
          <Button size="icon" variant="ghost" icon={ChevronRight} aria-label="Next month" onClick={() => shift(1)} />
          <h2 className="ml-1 min-w-36 text-base font-semibold text-ink">
            {MONTHS[mon - 1]} {year}
          </h2>
          <Button
            size="sm"
            className="ml-2"
            onClick={() => {
              setMonth(today.slice(0, 7));
              setSelected(today);
            }}
          >
            Today
          </Button>
        </div>
      </Toolbar>

      <div className="overflow-hidden rounded-lg border border-line bg-white">
        <div className="grid grid-cols-7 border-b border-line bg-surface/70">
          {weekdays.map((d) => (
            <div key={d} className="py-2 text-center text-xs font-medium text-muted">
              {compact ? d[0] : d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((key, i) => {
            const inMonth = key.slice(0, 7) === month;
            const list = byDay.get(key) ?? [];
            const isToday = key === today;
            const isSelected = key === selected;
            const day = Number(key.slice(8));
            return (
              <div
                key={key}
                role="button"
                tabIndex={0}
                aria-label={`${formatDateOnly(key)}, ${list.length} task${list.length === 1 ? "" : "s"}`}
                aria-pressed={isSelected}
                onClick={() => setSelected(key)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setSelected(key))}
                className={cn(
                  "flex cursor-pointer flex-col border-line text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40",
                  i % 7 !== 6 && "border-r",
                  i < cells.length - 7 && "border-b",
                  compact ? "h-14 items-center p-1" : "min-h-28 p-1.5",
                  !inMonth && "bg-surface/50",
                  isSelected ? "bg-accent-soft/60" : "hover:bg-surface/60",
                )}
              >
                <span
                  className={cn(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs",
                    isToday ? "bg-accent font-semibold text-white" : inMonth ? "text-ink" : "text-subtle",
                  )}
                >
                  {day}
                </span>
                {compact ? (
                  list.length > 0 && (
                    <div className="mt-1 flex gap-0.5">
                      {list.slice(0, 3).map((t) => (
                        <span key={t.id} className={cn("h-1.5 w-1.5 rounded-full", isClosed(t) ? "bg-gray-300" : priorityMeta(t.priority).dot)} />
                      ))}
                    </div>
                  )
                ) : (
                  <div className="mt-1 flex min-w-0 flex-col gap-1">
                    {list.slice(0, MAX_CHIPS).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openTask(t.id);
                        }}
                        title={`${t.code} · ${t.title}`}
                        className={cn(
                          "flex min-w-0 items-center gap-1.5 rounded-[4px] border px-1.5 py-0.5 text-left text-xs",
                          isClosed(t)
                            ? "border-line bg-surface text-muted line-through"
                            : isOverdue(t)
                              ? "border-red-100 bg-danger-soft text-danger"
                              : "border-line bg-white text-ink hover:border-gray-300",
                        )}
                      >
                        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", priorityMeta(t.priority).dot)} />
                        <span className="truncate">{t.title}</span>
                      </button>
                    ))}
                    {list.length > MAX_CHIPS && <span className="px-1.5 text-xs text-muted">+{list.length - MAX_CHIPS} more</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <Card className="mt-4">
        <CardHeader
          title={formatDateOnly(selected)}
          actions={
            <Button size="sm" icon={Plus} onClick={() => setModal({ open: true, taskId: null, defaults: { due_date: selected, project_id: projectId } })}>
              Add task
            </Button>
          }
        />
        {!dayTasks.length ? (
          <p className="px-4 py-6 text-center text-sm text-muted">No tasks on this day.</p>
        ) : (
          <ul className="divide-y divide-line">
            {dayTasks.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => openTask(t.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface/60">
                  <div className="min-w-0 flex-1">
                    <div className={cn("truncate text-sm font-medium", isClosed(t) && "text-muted line-through")}>{t.title}</div>
                    <div className="truncate text-xs text-muted">
                      {t.code}
                      {!t.due_date && " · starts"}
                      {projects.find((p) => p.id === t.project_id) ? ` · ${projects.find((p) => p.id === t.project_id)!.name}` : ""}
                    </div>
                  </div>
                  <PriorityLabel priority={t.priority} className="hidden sm:inline-flex" />
                  <TaskStatusBadge status={t.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <TaskModal open={modal.open} taskId={modal.taskId} defaults={modal.defaults} onClose={() => setModal({ open: false, taskId: null })} />
    </Page>
  );
}
