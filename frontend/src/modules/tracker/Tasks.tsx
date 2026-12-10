import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ListChecks, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { SearchInput, Select } from "@/components/ui/Form";
import { IconAction } from "@/components/ui/IconAction";
import { Page, Toolbar } from "@/components/ui/Page";
import { SortHeader, Table, td, th } from "@/components/ui/Table";
import { useDebounced } from "@/hooks/useDebounced";
import { PriorityLabel, TaskModal, isOverdue, useTracker } from "@/modules/tracker/shared";
import { errorMessage } from "@/services/api";
import { toast } from "@/stores/toastStore";
import type { Task, TaskStatus } from "@/types/tracker";
import { cn } from "@/utils/cn";
import { PRIORITIES, TASK_STATUSES, priorityMeta } from "@/utils/constants";
import { formatDateOnly } from "@/utils/format";

type SortKey = "code" | "title" | "project" | "priority" | "status" | "due_date";

const STATUS_ORDER = Object.fromEntries(TASK_STATUSES.map((s, i) => [s.value, i]));

export default function Tasks() {
  const [params, setParams] = useSearchParams();
  const { tasks, projects, users, loaded, error, load, updateTask, deleteTask } = useTracker();
  const [q, setQ] = useState("");
  const search = useDebounced(q, 150);
  const [project, setProject] = useState(params.get("project") ?? "");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [assignee, setAssignee] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "code", dir: "desc" });
  const [modal, setModal] = useState<{ open: boolean; taskId: number | null }>({ open: params.get("new") === "1", taskId: null });
  const [removing, setRemoving] = useState<Task | null>(null);

  useEffect(() => {
    const p = params.get("project");
    if (p !== null) setProject(p);
  }, [params]);

  const projectName = (id: number | null) => projects.find((p) => p.id === id)?.name ?? "";
  const userName = (id: number | null) => users.find((u) => u.id === id)?.name ?? "";

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    const filtered = tasks.filter(
      (t) =>
        (!project || (project === "none" ? t.project_id === null : String(t.project_id) === project)) &&
        (!status || t.status === status) &&
        (!priority || t.priority === priority) &&
        (!assignee || (assignee === "none" ? t.assignee_id === null : String(t.assignee_id) === assignee)) &&
        (!s || t.title.toLowerCase().includes(s) || t.code.toLowerCase().includes(s) || t.description.toLowerCase().includes(s)),
    );
    const value = (t: Task): string | number => {
      switch (sort.key) {
        case "code":
          return t.id;
        case "title":
          return t.title.toLowerCase();
        case "project":
          return projectName(t.project_id).toLowerCase() || "￿";
        case "priority":
          return priorityMeta(t.priority).rank;
        case "status":
          return STATUS_ORDER[t.status] ?? 0;
        case "due_date":
          return t.due_date ?? (sort.dir === "asc" ? "9999" : "0000");
      }
    };
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      return va < vb ? -dir : va > vb ? dir : b.id - a.id;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, projects, search, project, status, priority, assignee, sort]);

  const onSort = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : "asc" }));

  const setStatusFor = async (t: Task, next: TaskStatus) => {
    try {
      await updateTask(t.id, { status: next });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const closeModal = () => {
    setModal({ open: false, taskId: null });
    if (params.get("new")) {
      params.delete("new");
      setParams(params, { replace: true });
    }
  };

  const changeProject = (v: string) => {
    setProject(v);
    if (params.get("project")) {
      params.delete("project");
      setParams(params, { replace: true });
    }
  };

  if (!loaded) return error ? <ErrorState message={error} onRetry={() => void load(true)} /> : <PageLoader />;

  const filtersActive = !!(q || project || status || priority || assignee);

  return (
    <Page wide>
      <Toolbar
        actions={
          <Button
            variant="primary"
            icon={Plus}
            onClick={() => setModal({ open: true, taskId: null })}
          >
            New task
          </Button>
        }
      >
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks" className="sm:w-56" aria-label="Search tasks" />
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <Select value={project} onChange={(e) => changeProject(e.target.value)} className="sm:w-44" aria-label="Project">
            <option value="">All projects</option>
            <option value="none">No project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="sm:w-36" aria-label="Status">
            <option value="">All statuses</option>
            {TASK_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
          <Select value={priority} onChange={(e) => setPriority(e.target.value)} className="sm:w-36" aria-label="Priority">
            <option value="">All priorities</option>
            {PRIORITIES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </Select>
          <Select value={assignee} onChange={(e) => setAssignee(e.target.value)} className="sm:w-40" aria-label="Assignee">
            <option value="">All assignees</option>
            <option value="none">Unassigned</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </div>
      </Toolbar>

      {!tasks.length ? (
        <EmptyState icon={ListChecks} title="No tasks" />
      ) : !rows.length ? (
        <EmptyState
          title="No matching tasks"
          action={
            filtersActive && (
              <Button
                size="sm"
                onClick={() => {
                  setQ("");
                  changeProject("");
                  setStatus("");
                  setPriority("");
                  setAssignee("");
                }}
              >
                Clear filters
              </Button>
            )
          }
        />
      ) : (
        <Table minWidth={1040}>
          <thead>
            <tr>
              <SortHeader label="ID" sortKey="code" sort={sort} onSort={onSort} className="w-24" />
              <SortHeader label="Title" sortKey="title" sort={sort} onSort={onSort} />
              <SortHeader label="Project" sortKey="project" sort={sort} onSort={onSort} />
              <th className={th}>Assignee</th>
              <SortHeader label="Priority" sortKey="priority" sort={sort} onSort={onSort} />
              <SortHeader label="Status" sortKey="status" sort={sort} onSort={onSort} />
              <th className={th}>Start</th>
              <SortHeader label="Due" sortKey="due_date" sort={sort} onSort={onSort} />
              <th className={`${th} w-24`} />
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const done = t.subtasks.filter((s) => s.is_done).length;
              return (
                <tr key={t.id} className="hover:bg-surface/50">
                  <td className={`${td} whitespace-nowrap font-mono text-xs text-muted`}>{t.code}</td>
                  <td className={`${td} max-w-80`}>
                    <button type="button" onClick={() => setModal({ open: true, taskId: t.id })} className="block max-w-full truncate text-left font-medium hover:text-accent">
                      {t.title}
                    </button>
                    {t.subtasks.length > 0 && (
                      <span className="text-xs text-muted">
                        {done}/{t.subtasks.length} subtasks
                      </span>
                    )}
                  </td>
                  <td className={`${td} max-w-48 truncate text-muted`}>{projectName(t.project_id) || "—"}</td>
                  <td className={`${td} whitespace-nowrap text-muted`}>{userName(t.assignee_id) || "—"}</td>
                  <td className={td}>
                    <PriorityLabel priority={t.priority} />
                  </td>
                  <td className={td}>
                    <select
                      value={t.status}
                      onChange={(e) => void setStatusFor(t, e.target.value as TaskStatus)}
                      aria-label={`Status of ${t.code}`}
                      className="h-8 rounded-[4px] border border-line bg-white px-2 text-[13px] text-ink focus:border-accent focus:outline-none"
                    >
                      {TASK_STATUSES.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className={`${td} whitespace-nowrap text-muted`}>{t.start_date ? formatDateOnly(t.start_date) : "—"}</td>
                  <td className={cn(td, "whitespace-nowrap", isOverdue(t) ? "font-medium text-danger" : "text-muted")}>
                    {t.due_date ? formatDateOnly(t.due_date) : "—"}
                  </td>
                  <td className={td}>
                    <div className="flex justify-end gap-1">
                      <IconAction icon={Pencil} label="Edit" onClick={() => setModal({ open: true, taskId: t.id })} />
                      <IconAction icon={Trash2} label="Delete" danger onClick={() => setRemoving(t)} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      <TaskModal
        open={modal.open}
        taskId={modal.taskId}
        defaults={project && project !== "none" ? { project_id: Number(project) } : undefined}
        onClose={closeModal}
      />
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
