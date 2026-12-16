import { Fragment, useMemo, useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/Feedback";
import { DatePicker, SearchInput, Select } from "@/components/ui/Form";
import { Page, Toolbar } from "@/components/ui/Page";
import { TASK_COLUMNS, TaskRow, TaskTable, sortTasks, toggleSort, type TaskSort } from "@/modules/tracker/TaskTable";
import { TaskModal, TaskViewModal, useTracker } from "@/modules/tracker/shared";
import { toast } from "@/stores/toastStore";
import type { Task, TaskInput, TaskStatus } from "@/types/tracker";
import { cn } from "@/utils/cn";
import { TASK_STATUSES } from "@/utils/constants";
import { addDays, dateKeyOf, formatDateOnly, todayKey } from "@/utils/format";

const DATE_FILTERS = [
  { value: "", label: "Date filter" },
  { value: "today", label: "Created today" },
  { value: "yesterday", label: "Created yesterday" },
  { value: "7d", label: "Created last 7 days" },
  { value: "30d", label: "Created last 30 days" },
  { value: "custom", label: "Custom dates" },
];

/** First and last created day to show (YYYY-MM-DD, inclusive); "" leaves that end open. */
function createdRange(filter: string, from: string, to: string): [string, string] {
  const today = todayKey();
  switch (filter) {
    case "today":
      return [today, today];
    case "yesterday":
      return [addDays(today, -1), addDays(today, -1)];
    case "7d":
      return [addDays(today, -6), today];
    case "30d":
      return [addDays(today, -29), today];
    case "single":
      return [from, from];
    case "custom":
      return from && to && to < from ? [to, from] : [from, to];
    default:
      return ["", ""];
  }
}

/** All tasks in one table, grouped by status. Changing a row's status moves it to that group. */
export default function TableView() {
  const { tasks, projects, loaded, error, load, deleteTask } = useTracker();
  const [q, setQ] = useState("");
  const [project, setProject] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [singleDate, setSingleDate] = useState("");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [from, to] = createdRange(dateFilter, dateFilter === "single" ? singleDate : customFrom, customTo);
  const [sort, setSort] = useState<TaskSort>({ key: "due_date", dir: "asc" });
  const [collapsed, setCollapsed] = useState<TaskStatus[]>([]);
  const [modal, setModal] = useState<{ open: boolean; taskId: number | null; defaults?: Partial<TaskInput> }>({ open: false, taskId: null });
  const [viewing, setViewing] = useState<number | null>(null);
  const [removing, setRemoving] = useState<Task | null>(null);

  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const createdInRange = (t: Task) => {
      if (!from && !to) return true;
      const day = dateKeyOf(t.created_at);
      return (!from || day >= from) && (!to || day <= to);
    };
    const visible = tasks.filter(
      (t) =>
        createdInRange(t) &&
        (!project || (project === "none" ? t.project_id === null : String(t.project_id) === project)) &&
        (!s || t.title.toLowerCase().includes(s) || t.code.toLowerCase().includes(s)),
    );
    const sorted = sortTasks(visible, sort, projects);
    return TASK_STATUSES.map((st) => ({ ...st, tasks: sorted.filter((t) => t.status === st.value) }));
  }, [tasks, projects, q, from, to, project, sort]);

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
        <div className="flex items-center gap-2">
          <Select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="min-w-0 flex-1 sm:w-52 sm:flex-none"
            aria-label="Created date"
          >
            {DATE_FILTERS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
            {dateFilter === "single" && <option value="single">{formatDateOnly(singleDate)}</option>}
          </Select>
          <DatePicker
            iconOnly
            aria-label="Pick a creation date"
            className="w-10 shrink-0"
            value={dateFilter === "single" ? singleDate : ""}
            onChange={({ target }) => {
              setSingleDate(target.value);
              setDateFilter(target.value ? "single" : "");
            }}
          />
        </div>
        {dateFilter === "custom" && (
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <DatePicker value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} placeholder="From" className="sm:w-36" aria-label="Created from" />
            <DatePicker value={customTo} onChange={(e) => setCustomTo(e.target.value)} placeholder="To" className="sm:w-36" aria-label="Created to" />
          </div>
        )}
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
                setDateFilter("");
                setSingleDate("");
                setCustomFrom("");
                setCustomTo("");
                setProject("");
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <TaskTable sort={sort} onSort={(key) => setSort((s) => toggleSort(s, key))}>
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
                    <TaskRow
                      key={t.id}
                      task={t}
                      onView={() => setViewing(t.id)}
                      onEdit={() => setModal({ open: true, taskId: t.id })}
                      onDelete={() => setRemoving(t)}
                    />
                  ))}
              </Fragment>
            );
          })}
        </TaskTable>
      )}

      <TaskModal open={modal.open} taskId={modal.taskId} defaults={modal.defaults} onClose={() => setModal({ open: false, taskId: null })} />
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
