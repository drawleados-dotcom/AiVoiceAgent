import type { ReactNode } from "react";
import { Eye, Pencil, Trash2 } from "lucide-react";
import { Select } from "@/components/ui/Form";
import { IconAction } from "@/components/ui/IconAction";
import { SortHeader, Table, td, th } from "@/components/ui/Table";
import { PriorityLabel, isOverdue } from "@/modules/tracker/shared";
import { errorMessage } from "@/services/api";
import { toast } from "@/stores/toastStore";
import { useTrackerStore } from "@/stores/trackerStore";
import type { Project, Task, TaskStatus } from "@/types/tracker";
import { cn } from "@/utils/cn";
import { TASK_STATUSES, priorityMeta } from "@/utils/constants";
import { formatDate, formatDateOnly, formatTime } from "@/utils/format";

/** Columns, rows and sorting shared by the Tasks list and the Table View. */

export type TaskSortKey = "code" | "title" | "project" | "priority" | "status" | "created" | "due_date";
export interface TaskSort {
  key: TaskSortKey;
  dir: "asc" | "desc";
}

export const TASK_COLUMNS = 10;

const STATUS_ORDER = Object.fromEntries(TASK_STATUSES.map((s, i) => [s.value, i]));

export const toggleSort = (sort: TaskSort, key: TaskSortKey): TaskSort => ({
  key,
  dir: sort.key === key && sort.dir === "asc" ? "desc" : "asc",
});

export function sortTasks(tasks: Task[], sort: TaskSort, projects: Project[]): Task[] {
  const projectName = (id: number | null) => projects.find((p) => p.id === id)?.name ?? "";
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
      case "created":
        return Date.parse(t.created_at);
      case "due_date":
        return t.due_date ?? (sort.dir === "asc" ? "9999" : "0000");
    }
  };
  const dir = sort.dir === "asc" ? 1 : -1;
  return [...tasks].sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    return va < vb ? -dir : va > vb ? dir : b.id - a.id;
  });
}

/** Keeps the row actions in view when the table is wider than the screen (not on phones, where it would cover the row). */
const pinned = "sm:sticky sm:right-0";

export function TaskTable({ sort, onSort, children }: { sort: TaskSort; onSort: (key: TaskSortKey) => void; children: ReactNode }) {
  return (
    <Table minWidth={1100} className="[&_td]:px-3 [&_thead_th]:px-3">
      <thead>
        <tr>
          <SortHeader label="ID" sortKey="code" sort={sort} onSort={onSort} />
          <SortHeader label="Title" sortKey="title" sort={sort} onSort={onSort} />
          <SortHeader label="Project" sortKey="project" sort={sort} onSort={onSort} />
          <th className={th}>Assignee</th>
          <SortHeader label="Priority" sortKey="priority" sort={sort} onSort={onSort} />
          <SortHeader label="Status" sortKey="status" sort={sort} onSort={onSort} />
          <SortHeader label="Created" sortKey="created" sort={sort} onSort={onSort} />
          <th className={th}>Start</th>
          <SortHeader label="Due" sortKey="due_date" sort={sort} onSort={onSort} />
          <th className={cn(th, pinned, "sm:bg-surface")} />
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </Table>
  );
}

export function TaskRow({
  task: t,
  onView,
  onEdit,
  onDelete,
}: {
  task: Task;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { projects, users, updateTask } = useTrackerStore();
  const project = projects.find((p) => p.id === t.project_id)?.name;
  const assignee = users.find((u) => u.id === t.assignee_id)?.name;
  const done = t.subtasks.filter((s) => s.is_done).length;

  const setStatus = async (status: TaskStatus) => {
    try {
      await updateTask(t.id, { status });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <tr className="group hover:bg-surface">
      <td className={`${td} whitespace-nowrap font-mono text-xs text-muted`}>{t.code}</td>
      <td className={`${td} max-w-52 2xl:max-w-80`}>
        <button type="button" title={t.title} onClick={onEdit} className="block max-w-full truncate text-left font-medium hover:text-accent">
          {t.title}
        </button>
        {t.subtasks.length > 0 && (
          <span className="text-xs text-muted">
            {done}/{t.subtasks.length} subtasks
          </span>
        )}
      </td>
      <td className={`${td} max-w-48 truncate text-muted`}>{project || "—"}</td>
      <td className={`${td} whitespace-nowrap text-muted`}>{assignee || "—"}</td>
      <td className={td}>
        <PriorityLabel priority={t.priority} />
      </td>
      <td className={td}>
        <Select
          size="sm"
          value={t.status}
          onChange={(e) => void setStatus(e.target.value as TaskStatus)}
          aria-label={`Status of ${t.code}`}
          className="w-32"
        >
          {TASK_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
      </td>
      <td className={`${td} whitespace-nowrap`}>
        <div>{formatDate(t.created_at)}</div>
        <div className="text-xs text-muted">{formatTime(t.created_at)}</div>
      </td>
      <td className={`${td} whitespace-nowrap text-muted`}>{t.start_date ? formatDateOnly(t.start_date) : "—"}</td>
      <td className={`${td} whitespace-nowrap`}>
        <span className={isOverdue(t) ? "font-medium text-danger" : "text-muted"}>{t.due_date ? formatDateOnly(t.due_date) : "—"}</span>
      </td>
      <td className={cn(td, pinned, "bg-white group-hover:bg-surface")}>
        <div className="flex justify-end">
          <IconAction icon={Eye} label={`View task ${t.code}`} onClick={onView} />
          <IconAction icon={Pencil} label="Edit" onClick={onEdit} />
          <IconAction icon={Trash2} label="Delete" danger onClick={onDelete} />
        </div>
      </td>
    </tr>
  );
}
