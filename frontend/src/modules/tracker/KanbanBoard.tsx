import { useMemo, useState, type DragEvent } from "react";
import { CalendarDays, ListChecks, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorState, PageLoader } from "@/components/ui/Feedback";
import { SearchInput, Select } from "@/components/ui/Form";
import { Menu, type MenuItem } from "@/components/ui/Menu";
import { Page, Toolbar } from "@/components/ui/Page";
import { PriorityLabel, TaskModal, isOverdue, useTracker } from "@/modules/tracker/shared";
import { errorMessage } from "@/services/api";
import { toast } from "@/stores/toastStore";
import type { Task, TaskInput, TaskStatus } from "@/types/tracker";
import { cn } from "@/utils/cn";
import { TASK_STATUSES } from "@/utils/constants";
import { formatDateOnly, initials } from "@/utils/format";

const GAP = 1024;
const byPosition = (a: Task, b: Task) => a.position - b.position || b.id - a.id;

export default function KanbanBoard() {
  const { tasks, projects, users, loaded, error, load, updateTask, deleteTask } = useTracker();
  const [q, setQ] = useState("");
  const [project, setProject] = useState("");
  const [dragId, setDragId] = useState<number | null>(null);
  const [over, setOver] = useState<{ status: TaskStatus; beforeId: number | null } | null>(null);
  const [modal, setModal] = useState<{ open: boolean; taskId: number | null; defaults?: Partial<TaskInput> }>({ open: false, taskId: null });
  const [removing, setRemoving] = useState<Task | null>(null);

  const columns = useMemo(() => {
    const s = q.trim().toLowerCase();
    const visible = tasks.filter(
      (t) =>
        (!project || (project === "none" ? t.project_id === null : String(t.project_id) === project)) &&
        (!s || t.title.toLowerCase().includes(s) || t.code.toLowerCase().includes(s)),
    );
    return TASK_STATUSES.map((st) => ({ ...st, tasks: visible.filter((t) => t.status === st.value).sort(byPosition) }));
  }, [tasks, q, project]);

  /** Move a task into a column, before `beforeId` (or to the end). Renumbers the column only when no gap is left. */
  const move = async (taskId: number, status: TaskStatus, beforeId: number | null) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task || taskId === beforeId) return;
    const col = tasks.filter((t) => t.status === status && t.id !== taskId).sort(byPosition);
    const idx = beforeId === null ? col.length : Math.max(0, col.findIndex((t) => t.id === beforeId));
    const prev = col[idx - 1];
    const next = col[idx];
    let position: number | null = null;
    if (!prev && !next) position = GAP;
    else if (!next) position = prev.position + GAP;
    else if (!prev) position = next.position - GAP;
    else if (next.position - prev.position > 1) position = Math.floor((prev.position + next.position) / 2);

    try {
      if (position !== null) {
        if (task.status === status && task.position === position) return;
        await updateTask(taskId, task.status === status ? { position } : { status, position });
        return;
      }
      const order = [...col.slice(0, idx), task, ...col.slice(idx)];
      await Promise.all(
        order.map((t, i) => {
          const pos = (i + 1) * GAP;
          if (t.id === taskId) return updateTask(t.id, task.status === status ? { position: pos } : { status, position: pos });
          return t.position === pos ? null : updateTask(t.id, { position: pos });
        }),
      );
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const onDragStart = (e: DragEvent, t: Task) => {
    e.dataTransfer.setData("text/plain", String(t.id));
    e.dataTransfer.effectAllowed = "move";
    setDragId(t.id);
  };

  const onDrop = (e: DragEvent, status: TaskStatus, beforeId: number | null) => {
    e.preventDefault();
    e.stopPropagation();
    const id = Number(e.dataTransfer.getData("text/plain")) || dragId;
    setDragId(null);
    setOver(null);
    if (id) void move(id, status, beforeId);
  };

  const allow = (e: DragEvent, status: TaskStatus, beforeId: number | null) => {
    if (dragId === null) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    if (over?.status !== status || over.beforeId !== beforeId) setOver({ status, beforeId });
  };

  if (!loaded) return error ? <ErrorState message={error} onRetry={() => void load(true)} /> : <PageLoader />;

  const projectName = (id: number | null) => projects.find((p) => p.id === id)?.name;
  const userName = (id: number | null) => users.find((u) => u.id === id)?.name;

  return (
    <Page wide className="flex h-full flex-col">
      <Toolbar>
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks" className="sm:w-56" aria-label="Search tasks" />
        <Select value={project} onChange={(e) => setProject(e.target.value)} className="sm:w-48" aria-label="Project">
          <option value="">All projects</option>
          <option value="none">No project</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </Toolbar>

      <div className="scroll-thin -mx-3 flex min-h-0 flex-1 snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-3 sm:-mx-5 sm:px-5 lg:-mx-6 lg:snap-none lg:px-6">
        {columns.map((col) => {
          const isOver = over?.status === col.value;
          return (
            <section
              key={col.value}
              aria-label={col.label}
              onDragOver={(e) => allow(e, col.value, null)}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
              }}
              onDrop={(e) => onDrop(e, col.value, null)}
              className={cn(
                "flex w-[84vw] max-w-[300px] shrink-0 snap-start flex-col rounded-lg border bg-surface sm:w-[272px]",
                isOver ? "border-accent/50" : "border-line",
              )}
            >
              <header className="flex h-11 shrink-0 items-center justify-between gap-2 px-3">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-ink">{col.label}</span>
                  <span className="text-xs text-muted">{col.tasks.length}</span>
                </div>
                <button
                  type="button"
                  aria-label={`Add task to ${col.label}`}
                  onClick={() => setModal({ open: true, taskId: null, defaults: { status: col.value, ...(project && project !== "none" ? { project_id: Number(project) } : {}) } })}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </header>
              <div className="scroll-thin flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
                {col.tasks.map((t) => {
                  const done = t.subtasks.filter((s) => s.is_done).length;
                  const assignee = userName(t.assignee_id);
                  const items: MenuItem[] = [
                    { label: "Edit", icon: Pencil, onClick: () => setModal({ open: true, taskId: t.id }) },
                    ...TASK_STATUSES.filter((s) => s.value !== t.status).map((s) => ({
                      label: `Move to ${s.label}`,
                      onClick: () => void move(t.id, s.value, null),
                    })),
                    { label: "Delete", icon: Trash2, danger: true, onClick: () => setRemoving(t) },
                  ];
                  return (
                    <div key={t.id}>
                      {isOver && over?.beforeId === t.id && <div className="mb-2 h-0.5 rounded bg-accent" />}
                      <article
                        draggable
                        onDragStart={(e) => onDragStart(e, t)}
                        onDragEnd={() => {
                          setDragId(null);
                          setOver(null);
                        }}
                        onDragOver={(e) => allow(e, col.value, t.id)}
                        onDrop={(e) => onDrop(e, col.value, t.id)}
                        onClick={() => setModal({ open: true, taskId: t.id })}
                        className={cn(
                          "cursor-grab rounded-md border border-line bg-white p-3 shadow-xs transition-opacity hover:border-gray-300 active:cursor-grabbing",
                          dragId === t.id && "opacity-40",
                        )}
                      >
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="font-mono text-[11px] text-muted">{t.code}</div>
                            <div className="mt-0.5 line-clamp-3 text-sm font-medium text-ink">{t.title}</div>
                          </div>
                          <div onClick={(e) => e.stopPropagation()} className="-mr-1.5 -mt-1">
                            <Menu items={items} label={`Actions for ${t.code}`} />
                          </div>
                        </div>
                        {projectName(t.project_id) && <div className="mt-1.5 truncate text-xs text-muted">{projectName(t.project_id)}</div>}
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                          <PriorityLabel priority={t.priority} />
                          {t.due_date && (
                            <span className={cn("inline-flex items-center gap-1 text-xs", isOverdue(t) ? "font-medium text-danger" : "text-muted")}>
                              <CalendarDays className="h-3.5 w-3.5" />
                              {formatDateOnly(t.due_date)}
                            </span>
                          )}
                          {t.subtasks.length > 0 && (
                            <span className="inline-flex items-center gap-1 text-xs text-muted">
                              <ListChecks className="h-3.5 w-3.5" />
                              {done}/{t.subtasks.length}
                            </span>
                          )}
                          {assignee && (
                            <span title={assignee} className="ml-auto">
                              <Badge className="h-6 w-6 justify-center rounded-full p-0 text-[10px]">{initials(assignee)}</Badge>
                            </span>
                          )}
                        </div>
                      </article>
                    </div>
                  );
                })}
                {isOver && over?.beforeId === null && dragId !== null && <div className="h-0.5 rounded bg-accent" />}
                {!col.tasks.length && !isOver && <div className="py-6 text-center text-xs text-subtle">No tasks</div>}
              </div>
            </section>
          );
        })}
      </div>

      <TaskModal open={modal.open} taskId={modal.taskId} defaults={modal.defaults} onClose={() => setModal({ open: false, taskId: null })} />
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Delete task"
        message={<>{removing?.code} “{removing?.title}” will be permanently deleted.</>}
        confirmLabel="Delete"
        onConfirm={async () => {
          if (!removing) return;
          await deleteTask(removing.id);
          toast.success("Task deleted");
        }}
      />
    </Page>
  );
}
