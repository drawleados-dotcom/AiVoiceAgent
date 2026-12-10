import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, FolderKanban } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, ProgressBar, StatCard } from "@/components/ui/Card";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { Page } from "@/components/ui/Page";
import { PriorityLabel, ProjectStatusBadge, TaskModal, isClosed, isOverdue, useTracker } from "@/modules/tracker/shared";
import { cn } from "@/utils/cn";
import { addDays, formatDateOnly, todayKey } from "@/utils/format";

export default function TrackerOverview() {
  const navigate = useNavigate();
  const { projects, tasks, loaded, error, load } = useTracker();
  const [editing, setEditing] = useState<number | null>(null);

  const stats = useMemo(() => {
    const today = todayKey();
    const weekEnd = addDays(today, 7);
    return {
      projects: projects.length,
      activeProjects: projects.filter((p) => p.status === "active").length,
      tasks: tasks.length,
      completed: tasks.filter((t) => t.status === "completed").length,
      inProgress: tasks.filter((t) => t.status === "in_progress").length,
      overdue: tasks.filter(isOverdue).length,
      dueSoon: tasks
        .filter((t) => t.due_date && !isClosed(t) && t.due_date <= weekEnd)
        .sort((a, b) => (a.due_date! < b.due_date! ? -1 : 1)),
    };
  }, [projects, tasks]);

  if (!loaded) return error ? <ErrorState message={error} onRetry={() => void load(true)} /> : <PageLoader />;

  if (!projects.length && !tasks.length)
    return (
      <EmptyState
        icon={FolderKanban}
        title="No projects or tasks yet"
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="primary" onClick={() => navigate("/tracker/projects?new=1")}>
              New project
            </Button>
            <Button onClick={() => navigate("/tracker/tasks?new=1")}>New task</Button>
          </div>
        }
      />
    );

  const projectName = (id: number | null) => projects.find((p) => p.id === id)?.name;

  return (
    <Page>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
        <StatCard label="Projects" value={stats.projects} />
        <StatCard label="Active projects" value={stats.activeProjects} />
        <StatCard label="Tasks" value={stats.tasks} />
        <StatCard label="In progress" value={stats.inProgress} />
        <StatCard label="Completed" value={stats.completed} />
        <StatCard label="Overdue" value={<span className={cn(stats.overdue > 0 && "text-danger")}>{stats.overdue}</span>} />
        <StatCard label="Due in 7 days" value={stats.dueSoon.filter((t) => !isOverdue(t)).length} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Project progress"
            actions={
              <Button size="sm" variant="ghost" onClick={() => navigate("/tracker/projects")}>
                All projects <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            }
          />
          {!projects.length ? (
            <p className="px-4 py-10 text-center text-sm text-muted">No projects.</p>
          ) : (
            <ul className="divide-y divide-line">
              {projects
                .filter((p) => p.status !== "cancelled")
                .slice(0, 8)
                .map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/tracker/tasks?project=${p.id}`)}
                      className="flex w-full flex-col gap-2 px-4 py-3 text-left hover:bg-surface/60"
                    >
                      <div className="flex w-full items-center justify-between gap-3">
                        <span className="truncate text-sm font-medium">{p.name}</span>
                        <ProjectStatusBadge status={p.status} />
                      </div>
                      <div className="flex w-full items-center gap-3">
                        <ProgressBar value={p.progress} className="flex-1" />
                        <span className="w-24 shrink-0 text-right text-xs text-muted">
                          {p.completed_count}/{p.task_count} · {p.progress}%
                        </span>
                      </div>
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Overdue and due soon"
            actions={
              <Button size="sm" variant="ghost" onClick={() => navigate("/tracker/calendar")}>
                Calendar <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            }
          />
          {!stats.dueSoon.length ? (
            <p className="px-4 py-10 text-center text-sm text-muted">Nothing due in the next 7 days.</p>
          ) : (
            <ul className="divide-y divide-line">
              {stats.dueSoon.slice(0, 10).map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => setEditing(t.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface/60">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{t.title}</div>
                      <div className="truncate text-xs text-muted">
                        {t.code}
                        {projectName(t.project_id) ? ` · ${projectName(t.project_id)}` : ""}
                      </div>
                    </div>
                    <PriorityLabel priority={t.priority} className="hidden sm:inline-flex" />
                    <span className={cn("w-24 shrink-0 text-right text-xs", isOverdue(t) ? "font-medium text-danger" : "text-muted")}>
                      {formatDateOnly(t.due_date)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <TaskModal open={editing !== null} taskId={editing} onClose={() => setEditing(null)} />
    </Page>
  );
}
