import { Fragment, useMemo, useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { SearchInput, Select } from "@/components/ui/Form";
import { Page, Toolbar } from "@/components/ui/Page";
import { Table } from "@/components/ui/Table";
import { TASK_COLUMNS, TASK_TABLE_WIDTH, TaskRow, TaskTableHead, sortTasks, toggleSort, type TaskSort } from "@/modules/tracker/TaskTable";
import { TaskModal, useTracker } from "@/modules/tracker/shared";
import { toast } from "@/stores/toastStore";
import type { Task, TaskInput, TaskStatus } from "@/types/tracker";
import { cn } from "@/utils/cn";
import { TASK_STATUSES } from "@/utils/constants";

/** All tasks in one table, grouped by status. Changing a row's status moves it to that group. */
export default function TableView() {
  const { tasks, projects, loaded, error, load, deleteTask } = useTracker();
  const [q, setQ] = useState("");
  const [project, setProject] = useState("");
  const [sort, setSort] = useState<TaskSort>({ key: "due_date", dir: "asc" });
  const [collapsed, setCollapsed] = useState<TaskStatus[]>([]);
  const [modal, setModal] = useState<{ open: boolean; taskId: number | null; defaults?: Partial<TaskInput> }>({ open: false, taskId: null });
  const [removing, setRemoving] = useState<Task | null>(null);

  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const visible = tasks.filter(
      (t) =>
        (!project || (project === "none" ? t.project_id === null : String(t.project_id) === project)) &&
        (!s || t.title.toLowerCase().includes(s) || t.code.toLowerCase().includes(s)),
    );
    const sorted = sortTasks(visible, sort, projects);
    return TASK_STATUSES.map((st) => ({ ...st, tasks: sorted.filter((t) => t.status === st.value) }));
  }, [tasks, projects, q, project, sort]);

  if (!loaded) return error ? <ErrorState message={error} onRetry={() => void load(true)} /> : <PageLoader />;

  const addTask = (status?: TaskStatus) =>
    setModal({
      open: true,
      taskId: null,
      defaults: { ...(status && { status }), ...(project && project !== "none" && { project_id: Number(project) }) },
    });

  const toggle = (status: TaskStatus) =>
    setCollapsed((c) => (c.includes(status) ? c.filter((s) => s !== status) : [...c, status]));

  const noMatches = tasks.length > 0 && groups.every((g) => !g.tasks.length);

  return (
    <Page wide>
      <Toolbar
        actions={
          <Button variant="primary" icon={Plus} onClick={() => addTask()}>
            New task
          </Button>
        }
      >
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

      {noMatches ? (
        <EmptyState
          title="No matching tasks"
          action={
            <Button
              size="sm"
              onClick={() => {
                setQ("");
                setProject("");
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <Table minWidth={TASK_TABLE_WIDTH}>
          <TaskTableHead sort={sort} onSort={(key) => setSort((s) => toggleSort(s, key))} />
          <tbody>
            {groups.map((g) => {
              const open = !collapsed.includes(g.value);
              return (
                <Fragment key={g.value}>
                  <tr>
                    <th colSpan={TASK_COLUMNS} scope="colgroup" className="border-b border-line bg-surface px-2 py-1.5 text-left font-normal">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-expanded={open}
                          onClick={() => toggle(g.value)}
                          className="flex h-8 items-center gap-2 rounded-md px-2 hover:bg-hover"
                        >
                          <ChevronDown className={cn("h-4 w-4 text-muted transition-transform", !open && "-rotate-90")} />
                          {/* Fixed widths keep the tags, counts and add buttons in straight columns. */}
                          <Badge tone={g.tone} dot className="w-28">
                            {g.label}
                          </Badge>
                          <span className="min-w-8 text-center text-xs tabular-nums text-muted">{g.tasks.length}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Add task to ${g.label}`}
                          title={`Add task to ${g.label}`}
                          onClick={() => addTask(g.value)}
                          className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-ink"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                    </th>
                  </tr>
                  {open &&
                    g.tasks.map((t) => (
                      <TaskRow key={t.id} task={t} onEdit={() => setModal({ open: true, taskId: t.id })} onDelete={() => setRemoving(t)} />
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </Table>
      )}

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
