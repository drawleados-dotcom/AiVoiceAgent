import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ListChecks, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { SearchInput, Select } from "@/components/ui/Form";
import { Page, Toolbar } from "@/components/ui/Page";
import { useDebounced } from "@/hooks/useDebounced";
import { TaskRow, TaskTable, sortTasks, toggleSort, type TaskSort } from "@/modules/tracker/TaskTable";
import { TaskModal, TaskViewModal, useTracker } from "@/modules/tracker/shared";
import { toast } from "@/stores/toastStore";
import type { Task } from "@/types/tracker";
import { PRIORITIES, TASK_STATUSES } from "@/utils/constants";

export default function Tasks() {
  const [params, setParams] = useSearchParams();
  const { tasks, projects, users, loaded, error, load, deleteTask } = useTracker();
  const [q, setQ] = useState("");
  const search = useDebounced(q, 150);
  const [project, setProject] = useState(params.get("project") ?? "");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [assignee, setAssignee] = useState("");
  const [sort, setSort] = useState<TaskSort>({ key: "code", dir: "desc" });
  const [modal, setModal] = useState<{ open: boolean; taskId: number | null }>({ open: params.get("new") === "1", taskId: null });
  const [viewing, setViewing] = useState<number | null>(null);
  const [removing, setRemoving] = useState<Task | null>(null);

  useEffect(() => {
    const p = params.get("project");
    if (p !== null) setProject(p);
  }, [params]);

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
    return sortTasks(filtered, sort, projects);
  }, [tasks, projects, search, project, status, priority, assignee, sort]);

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
        <TaskTable sort={sort} onSort={(key) => setSort((s) => toggleSort(s, key))}>
          {rows.map((t) => (
            <TaskRow
              key={t.id}
              task={t}
              onView={() => setViewing(t.id)}
              onEdit={() => setModal({ open: true, taskId: t.id })}
              onDelete={() => setRemoving(t)}
            />
          ))}
        </TaskTable>
      )}

      <TaskModal
        open={modal.open}
        taskId={modal.taskId}
        defaults={project && project !== "none" ? { project_id: Number(project) } : undefined}
        onClose={closeModal}
      />
      <TaskViewModal taskId={viewing} onClose={() => setViewing(null)} />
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
